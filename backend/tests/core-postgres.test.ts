import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { Client, Connection } from '@temporalio/client';
import { NativeConnection, Worker } from '@temporalio/worker';
import { fileURLToPath } from 'node:url';
import { Configuration } from 'openid-client';
import { Pool } from 'pg';
import { advanceStage, candidateDigest, finishExport, publishReviewedCandidate } from '../src/core/commands.js';
import { dispatchResearch } from '../src/core/relay.js';
import { coreApp } from '../src/core/api.js';
import { transaction, verifyApplicationRole } from '../src/core/db.js';

const apiDsn = process.env.CORE_TEST_API_URL;
const adminDsn = process.env.CORE_TEST_ADMIN_URL;
test('core API isolates tenants and uses atomic job and reservation writes', { skip: !(apiDsn && adminDsn) }, async () => {
  const api = new Pool({ connectionString: apiDsn, max: 4 });
  const admin = new Pool({ connectionString: adminDsn });
  await verifyApplicationRole(api);
  const issuer = 'https://identity.example.invalid';
  const config = new Configuration({ issuer }, 'fixture', 'unused');
  const origin = new URL('http://localhost:5173');
  const searches: string[] = [];
  const server = coreApp(api, config, origin, undefined, { discovery: [{
    id: 'tavily', async search(query) {
      searches.push(query);
      return [{ url: 'https://example.test/retail', title: 'Public retail listing' },
        { url: 'http://example.test/retail', title: 'Unencrypted listing' }];
    },
  }] }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const ids: string[] = [];
  const orgs: string[] = [];

  async function identity() {
    const id = randomUUID();
    ids.push(id);
    const session = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(session).digest('hex');
    await transaction(admin, async db => {
      await db.query('insert into users values ($1,$2,$3,$4)', [id, issuer, id, 'example@example.test']);
      await db.query("insert into sessions values ($1,$2,now()+interval '1 hour')", [digest, id]);
    });
    return { cookie: 'insightforge_session=' + session, origin: origin.origin, 'content-type': 'application/json' };
  }

  async function submit(path: string, body: unknown, headers: Record<string, string>) {
    return fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers });
  }

  try {
    assert.equal((await fetch(base + '/me')).status, 401);
    const a = await identity();
    const b = await identity();
    assert.equal((await fetch(base + '/me', { headers: a })).status, 200);
    assert.equal((await submit('/orgs', { name: 'Cross origin' }, { ...a, origin: 'https://unknown.example' })).status, 403);

    const created = await submit('/orgs', { name: 'Research fixture' }, a);
    assert.equal(created.status, 201, await created.clone().text());
    const org = (await created.json()).id;
    orgs.push(org);
    const workspace = `/orgs/${org}`;
    const rename = (headers: Record<string, string>) => fetch(base + workspace, {
      method: 'PATCH', headers, body: JSON.stringify({ name: 'Renamed fixture' }),
    });
    assert.equal((await rename(b)).status, 404);
    const analyst = await identity();
    await transaction(admin, db => db.query("insert into memberships values ($1,$2,'analyst')", [org, ids.at(-1)]));
    assert.equal((await rename(analyst)).status, 403);
    const renamed = await rename(a);
    assert.equal(renamed.status, 200, await renamed.clone().text());
    assert.deepEqual(await renamed.json(), { id: org, name: 'Renamed fixture', role: 'owner' });
    const search = { query: ' Affordable footwear Bengaluru ' };
    assert.equal((await submit(workspace + '/public-search', search, b)).status, 404);
    assert.equal((await submit(workspace + '/public-search', { ...search, objective: 'do not send' }, a)).status, 422);
    assert.deepEqual(searches, []);
    const found = await submit(workspace + '/public-search', search, a);
    assert.equal(found.status, 200);
    assert.deepEqual(searches, ['Affordable footwear Bengaluru']);
    assert.deepEqual((await found.json()).candidates.map((candidate: { url: string }) => candidate.url), ['https://example.test/retail']);
    assert.equal((await submit(workspace + '/public-search', search, a)).status, 429);
    await transaction(admin, db => db.query('update org_credits set available=3 where org_id=$1', [org]));
    const createdBusiness = await submit(workspace + '/businesses', {
      name: 'Fixture', industry: 'Retail', location: 'Bengaluru', stage: 'Planning', audience: 'Local families', objectives: 'Find demand',
    }, a);
    assert.equal(createdBusiness.status, 201, await createdBusiness.clone().text());
    const businessId = (await createdBusiness.json()).id;
    assert.equal((await fetch(base + workspace + '/businesses/' + businessId, { headers: b })).status, 404);
    assert.equal((await transaction(api, db => db.query('select * from business_profiles'))).rowCount, 0);
    const payload = {
      businessId, objective: 'Understand pricing', questions: Array.from({ length: 10 }, (_, i) => `Question ${i + 1}?`),
      scope: { geography: 'Bengaluru' },
    };
    const headers = { ...a, 'Idempotency-Key': 'integration_same_key' };
    assert.equal((await submit(workspace + '/research-requests', { ...payload, recipientEmail: 'one@example.test, two@example.test' }, headers)).status, 422);
    const requests = await Promise.all([1, 2, 3].map(() => submit(workspace + '/research-requests', payload, headers)));
    for (const response of requests) assert.equal(response.status, 202, await response.clone().text());
    const jobs = await Promise.all(requests.map(response => response.json()));
    assert.equal(new Set(jobs.map(job => job.id)).size, 1);
    const jobPath = workspace + '/jobs/' + jobs[0].id;
    assert.equal((await submit(workspace + '/research-requests', { ...payload, objective: 'Changed' }, headers)).status, 409);
    assert.equal((await fetch(base + jobPath, { headers: b })).status, 404);

    const temporalAddress = process.env.CORE_TEST_TEMPORAL_ADDRESS;
    const relayDsn = process.env.CORE_TEST_RELAY_URL;
    if (temporalAddress && relayDsn) {
      const relay = new Pool({ connectionString: relayDsn });
      const conn = await Connection.connect({ address: temporalAddress });
      const workerConn = await NativeConnection.connect({ address: temporalAddress });
      try {
        const client = new Client({ connection: conn, namespace: 'default' });
        const queue = 'phase2-fixture-' + org;
        const workflowId = `research/${org}/${jobs[0].id}`;
        const calls: string[] = [];
        const activities = Object.fromEntries(
          ['plan','collect','analyse','draft','reviewAndPublish','exportReport','deliverReport','recordFailure']
            .map(name => [name, async () => { calls.push(name); return true; }]),
        );
        const workflowsPath = fileURLToPath(new URL('../dist/core/workflow.js', import.meta.url));
        const worker = await Worker.create({ connection: workerConn, taskQueue: queue, workflowsPath, activities });
        await worker.runUntil(async () => {
          assert.equal(await dispatchResearch(relay, client, queue), true);
          const handle = client.workflow.getHandle(workflowId);
          await handle.result();
          const first = await handle.describe();
          // Simulate loss of the relay acknowledgement after Temporal committed the start.
          await transaction(admin, db => db.query(
            "update outbox set delivered_at=null where org_id=$1 and operation='start'", [org],
          ));
          assert.equal(await dispatchResearch(relay, client, queue), true);
          assert.equal((await handle.describe()).runId, first.runId);
          assert.deepEqual(calls, ['plan','collect','analyse','draft','reviewAndPublish','exportReport','deliverReport']);
          await Worker.runReplayHistory({ workflowsPath }, await handle.fetchHistory(), workflowId);
        });
      } finally {
        await workerConn.close();
        await conn.close();
        await relay.end();
      }
    }

    const cancellation = await Promise.all([1, 2].map(() => submit(jobPath + '/cancel', {}, a)));
    for (const response of cancellation) {
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal((await response.json()).status, 'cancelled');
    }
    const events = await fetch(base + jobPath + '/events', { headers: { ...a, 'last-event-id': '1' } });
    assert.equal(events.status, 200);
    const stream = await events.text();
    assert.match(stream, /id: 2\nevent: status/);
    assert.match(stream, /"status":"cancelled"/);
    assert.doesNotMatch(stream, /id: 1\n/);

    await transaction(admin, async db => {
      const state = (await db.query(
        `select c.available,
          (select count(*)::int from research_jobs where org_id=c.org_id) jobs,
          (select count(*)::int from custom_questions where org_id=c.org_id) questions,
          (select count(*)::int from outbox where org_id=c.org_id) pending
         from org_credits c where c.org_id=$1`, [org],
      )).rows[0];
      assert.deepEqual(state, { available: 3, jobs: 1, questions: 10, pending: 2 });
    });

    const workerDsn = process.env.CORE_TEST_WORKER_URL;
    if (workerDsn) {
      const workerDb = new Pool({ connectionString: workerDsn });
      try {
        await verifyApplicationRole(workerDb);
        const created = await submit(workspace + '/research-requests', { ...payload, questions: [] },
          { ...a, 'Idempotency-Key': 'publish_fixture' });
        assert.equal(created.status, 202);
        const run = { orgId: org, jobId: (await created.json()).id };
        for (const stage of ['planning','researching','analysing','drafting','reviewing'] as const) {
          assert.equal(await advanceStage(workerDb, run, stage), true);
        }
        const claim = 'The public survey explicitly covers the Bengaluru pilot.';
        const sourceUrl = 'https://example.test/research';
        const createdAt = new Date().toISOString();
        const document = {
          businessName: 'Fixture', industry: 'Retail', location: 'Bengaluru', generatedAt: createdAt,
          executiveSummary: 'A scoped survey was available.', insufficientEvidence: false,
          findings: [{ claim, tag: 'FACT', sourceId: 'S1', sourceUrl }],
          evidenceSources: [{ sourceId: 'S1', sourceUrl, title: 'Survey', passage: claim, fetchedAt: createdAt }],
          evidenceSourceCount: 1, rejectedSourceCount: 0, droppedRecommendationsCount: 0,
          recommendations: [], customQuestionAnswers: [],
          swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] },
        };
        await assert.rejects(publishReviewedCandidate(workerDb, run, document, { outcome: 'approved', candidateDigest: 'bad' }));
        const approval = { outcome: 'approved' as const, candidateDigest: candidateDigest(document) };
        const version = await publishReviewedCandidate(workerDb, run, document, approval);
        assert.ok(version);
        assert.equal(await publishReviewedCandidate(workerDb, run, document, approval), version);
        assert.equal((await submit(workspace + '/jobs/' + run.jobId + '/cancel', {}, a)).status, 409);
        assert.equal(await finishExport(workerDb, run, null), true);
        const report = await transaction(admin, async db => (await db.query(
          'select report_id from report_versions where org_id=$1 and id=$2', [org, version],
        )).rows[0]);
        const versionPath = workspace + '/reports/' + report.report_id + '/versions/' + version;
        assert.equal((await fetch(base + versionPath, { headers: b })).status, 404);
        const ok = await fetch(base + versionPath, { headers: a });
        assert.equal(ok.status, 200);
        assert.equal((await ok.json()).export_status, 'failed');
      } finally {
        await workerDb.end();
      }
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await transaction(admin, async db => {
      for (const org of orgs) {
        for (const table of ['outbox', 'report_versions', 'reports', 'job_checkpoints', 'idempotency_keys', 'reservations', 'job_events', 'custom_questions',
          'research_jobs', 'research_requests', 'business_profiles', 'org_credits']) {
          await db.query(`delete from ${table} where org_id=$1`, [org]);
        }
        await db.query('delete from organisations where id=$1', [org]);
      }
      await db.query('delete from users where id=any($1::uuid[])', [ids]);
    });
    await api.end();
    await admin.end();
  }
});
