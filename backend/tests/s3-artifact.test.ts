import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectCommand, GetPublicAccessBlockCommand,
  PutPublicAccessBlockCommand, S3Client } from '@aws-sdk/client-s3';
import { Configuration } from 'openid-client';
import { Pool } from 'pg';
import { coreApp } from '../src/core/api.js';
import { PdfArtifacts, pdfObjectKey } from '../src/core/artifacts.js';
import { transaction } from '../src/core/db.js';
import { generatePdfFromHtml } from '../src/services/pdf/generate.js';

const endpoint = process.env.CORE_TEST_S3_ENDPOINT;
test('private PDF round trip validates bytes and gates the download by tenant', {
  skip: !endpoint || !process.env.CORE_TEST_ADMIN_URL || !process.env.CORE_TEST_API_URL,
}, async () => {
  const admin = new Pool({ connectionString: process.env.CORE_TEST_ADMIN_URL });
  const api = new Pool({ connectionString: process.env.CORE_TEST_API_URL });
  const client = new S3Client({
    endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });
  const bucket = 'insightforge-fixture-' + randomUUID();
  const artifacts = new PdfArtifacts(client, bucket);
  const org = randomUUID();
  const owners = [randomUUID(), randomUUID()];
  const business = randomUUID();
  const request = randomUUID();
  const job = randomUUID();
  const report = randomUUID();
  const version = randomUUID();
  const sessions = owners.map(() => randomBytes(32).toString('base64url'));
  const hashes = sessions.map(value => createHash('sha256').update(value).digest('hex'));
  let digest: string | undefined;
  await client.send(new CreateBucketCommand({ Bucket: bucket }));
  try {
    const pdf = await generatePdfFromHtml('<!DOCTYPE html><html><body><p>Artifact fixture</p></body></html>', { offline: true });
    const stored = await artifacts.store(org, version, pdf);
    digest = stored.digest;
    assert.equal(stored.size, pdf.byteLength);
    assert.equal(stored.digest, createHash('sha256').update(pdf).digest('hex'));
    const source = await artifacts.read(org, version, stored.digest);
    assert.deepEqual(Buffer.from(await source!.transformToByteArray()), pdf);
    const protection = { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true };
    await client.send(new PutPublicAccessBlockCommand({ Bucket: bucket, PublicAccessBlockConfiguration: protection }));
    const retrieved = await client.send(new GetPublicAccessBlockCommand({ Bucket: bucket }));
    assert.deepEqual(retrieved.PublicAccessBlockConfiguration, protection);

    await transaction(admin, async db => {
      for (const [i, actor] of owners.entries()) {
        await db.query("insert into users values ($1,'https://fixture.invalid',$2,'test@example.invalid')", [actor, actor]);
        await db.query("insert into sessions values ($1,$2,now()+interval '10 minutes')", [hashes[i], actor]);
      }
      await db.query("insert into organisations values ($1,'fixture',$2,now())", [org, owners[0]]);
      await db.query("insert into memberships values ($1,$2,'owner')", [org, owners[0]]);
      await db.query("insert into business_profiles (id,org_id,profile) values ($1,$2,'{}')", [business, org]);
      await db.query(`insert into research_requests(id,org_id,business_id,profile_snapshot,objective,scope,depth,created_by)
        values ($1,$2,$3,'{}','fixture','{}','standard',$4)`, [request, org, business, owners[0]]);
      await db.query("insert into research_jobs(id,org_id,request_id,workflow_id,deadline) values ($1,$2,$3,$4,now())",
        [job, org, request, job]);
      await db.query('insert into reports values ($1,$2,$3,now())', [org, report, business]);
      await db.query(`insert into report_versions(org_id,id,report_id,job_id,document,document_digest,export_status,pdf_digest)
        values ($1,$2,$3,$4,'{}',$5,'ready',$5)`, [org, version, report, job, stored.digest]);
    });
    const config = new Configuration({ issuer: 'https://fixture.invalid' }, 'fixture');
    const server = coreApp(api, config, new URL('http://localhost:5173'), artifacts).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/orgs/${org}/reports/${report}/versions/${version}/exports/pdf`;
      assert.equal((await fetch(url)).status, 401);
      assert.equal((await fetch(url, { headers: { cookie: 'insightforge_session=' + sessions[1] } })).status, 404);
      const authorised = await fetch(url, { headers: { cookie: 'insightforge_session=' + sessions[0] } });
      assert.equal(authorised.status, 200);
      assert.match(authorised.headers.get('content-type') ?? '', /^application\/pdf/);
      assert.deepEqual(Buffer.from(await authorised.arrayBuffer()), pdf);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  } finally {
    await transaction(admin, async db => {
      for (const table of ['report_versions','reports','research_jobs','research_requests','business_profiles']) {
        await db.query(`delete from ${table} where org_id=$1`, [org]);
      }
      await db.query('delete from organisations where id=$1', [org]);
      await db.query('delete from users where id=any($1::uuid[])', [owners]);
    });
    if (digest) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: pdfObjectKey(org, version, digest) }));
    await client.send(new DeleteBucketCommand({ Bucket: bucket }));
    client.destroy();
    await Promise.all([api.end(), admin.end()]);
  }
});
