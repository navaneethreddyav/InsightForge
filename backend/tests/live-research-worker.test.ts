import assert from 'node:assert/strict';
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PdfArtifacts, pdfObjectKey } from '../src/core/artifacts.js';
import type { ModelRoute } from '../src/agents/gateway.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import { simpleParser, type ParsedMail } from 'mailparser';
import { Client, Connection } from '@temporalio/client';
import { NativeConnection } from '@temporalio/worker';
import { Pool } from 'pg';
import { localOllama } from '../src/agents/model-routes.js';
import { setActor, setOrganisation, transaction, workspace } from '../src/core/db.js';
import { dispatchResearch } from '../src/core/relay.js';
import { cancelResearch, readJob, submitResearch } from '../src/core/research.js';
import { worldBankIndia } from '../src/research/official-evidence.js';
import { sendReportEmail } from '../src/services/email/send.js';

async function exerciseWorker(exportFixture: boolean, rejectsEmail = false, withoutEvidence = false) {
  const { startResearchWorker } = await import('../dist/core/worker.js');
  const { researchActivities } = await import('../dist/core/research-activities.js');
  const address = process.env.CORE_TEST_TEMPORAL_ADDRESS!;
  const admin = new Pool({ connectionString: process.env.CORE_TEST_ADMIN_URL });
  const api = new Pool({ connectionString: process.env.CORE_TEST_API_URL });
  const relay = new Pool({ connectionString: process.env.CORE_TEST_RELAY_URL });
  const pool = new Pool({ connectionString: process.env.CORE_TEST_WORKER_URL });
  const connection = await Connection.connect({ address });
  const workerConnection = await NativeConnection.connect({ address });
  const client = new Client({ connection });
  const org = randomUUID();
  const actor = randomUUID();
  const business = randomUUID();
  const queue = 'insightforge-live-' + org;
  const bucket = queue;
  const s3 = exportFixture ? new S3Client({
    endpoint: process.env.CORE_TEST_S3_ENDPOINT, forcePathStyle: true, region: 'us-east-1',
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  }) : undefined;
  const artifacts = s3 ? new PdfArtifacts(s3, bucket) : undefined;
  if (s3) await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  const delivered: ParsedMail[] = [];
  const recipient = 'reviewer@example.test';
  const smtp = exportFixture ? new SMTPServer({
    disabledCommands: ['STARTTLS'], allowInsecureAuth: true,
    onAuth(_auth, _session, callback) { callback(null, { user: 'fixture' }); },
    onRcptTo(_address, _session, callback) {
      callback(rejectsEmail ? Object.assign(new Error('Recipient refused'), { responseCode: 550 }) : undefined);
    },
    onData(stream, _session, callback) {
      void simpleParser(stream).then(mail => { delivered.push(mail); callback(); }, callback);
    },
  }) : undefined;
  const previousEnv = new Map<string, string | undefined>();
  if (smtp) {
    const listening = once(smtp.server, 'listening');
    smtp.listen(0, '127.0.0.1');
    await listening;
    const fixtureEnv = { SMTP_HOST: '127.0.0.1', SMTP_PORT: String((smtp.server.address() as AddressInfo).port),
      SMTP_SECURE: 'false', SMTP_USER: 'forge@example.test', SMTP_APP_PASSWORD: 'fixture-value' };
    for (const [name, value] of Object.entries(fixtureEnv)) { previousEnv.set(name, process.env[name]); process.env[name] = value; }
  }
  let cleanup: { version: string; digest: string } | undefined;
  try {
    await transaction(admin, async db => {
      await db.query("insert into users values ($1,'https://fixture.invalid',$2,'fixture@example.invalid')", [actor, 'worker-' + actor]);
    });
    await transaction(api, async db => {
      await setActor(db, actor);
      await setOrganisation(db, org);
      await db.query("insert into organisations(id,name,created_by) values ($1,'Fixture',$2)", [org, actor]);
      await db.query("insert into memberships values ($1,$2,'owner')", [org, actor]);
      await db.query('insert into org_credits values ($1,1)', [org]);
      await db.query('insert into business_profiles(id,org_id,profile) values ($1,$2,$3)', [business, org, JSON.stringify({
        name: 'Worker Fixture', location: 'India', industry: 'Statistics', stage: 'Planning', audience: 'Pilot', objectives: 'Validate national population',
      })]);
    });
    const job = await workspace(api, actor, org, ['owner'], db => submitResearch(db, actor, org, 'live-fixture-key', {
      businessId: business, objective: 'Find the current national population of India',
      questions: ['What is the population of India as reported by World Development Indicators?'],
      ...(exportFixture && { recipientEmail: recipient }),
      scope: { geography: 'India', competitors: [] }, depth: 'standard', fileIds: [],
    }));
    let reviewCalls = 0;
    const controlledModels: ModelRoute[] = [
      { id: 'author-fixture', provider: 'author-fixture', capabilities: ['reasoning'], allowPrivateData: true,
        async generate() { return { value: { findings: ['S1'], answers: [{ questionId: 'Q1', sourceId: 'S1' }] }, inputTokens: 5, outputTokens: 5 }; } },
      { id: 'review-fixture', provider: 'review-fixture', capabilities: ['review'], allowPrivateData: true,
        async generate(call) {
          reviewCalls++;
          const claims = (call.data as { claims: { target: string }[] }).claims;
          assert.equal(claims.some(row => row.target === 'Q1'), reviewCalls === 1);
          return { value: reviewCalls === 1
            ? { approved: false, issues: [{ target: 'Q1', reason: 'The answer needs to be withheld in this fixture.' }] }
            : { approved: true, issues: [] }, inputTokens: 5, outputTokens: 5 };
        } },
    ];
    const worker = await startResearchWorker(workerConnection, 'default', queue, researchActivities({
      pool, models: exportFixture ? controlledModels : [localOllama('gemma3:4b')],
      discovery: [], approvedDiscovery: new Set(), officialSource: withoutEvidence ? async () => null : exportFixture ? async () => ({
        title: 'World Bank World Development Indicators · India · Total population',
        sourceUrl: 'https://api.worldbank.org/v2/country/IND/indicator/SP.POP.TOTL',
        fetchedAt: '2026-12-21T10:00:00.000Z',
        passage: 'World Development Indicators records India’s total population in 2024 as 1000000 people. This fixture is national in scope.',
      }) : worldBankIndia,
      sendEmail: exportFixture ? sendReportEmail : undefined,
      artifacts: artifacts ?? { async store() { throw new Error('Publishing must wait for review'); } },
    }));
    await worker.runUntil(async () => {
      assert.equal(await dispatchResearch(relay, client, queue), true);
      const handle = client.workflow.getHandle(`research/${org}/${job.id}`);
      if (exportFixture) {
        await client.withDeadline(Date.now() + 40000, () => handle.result());
        const version = await transaction(admin, async db => (await db.query(
          'select id,document,pdf_digest,export_status,email_status from report_versions where org_id=$1 and job_id=$2', [org, job.id],
        )).rows[0]);
        assert.equal(version.export_status, 'ready');
        cleanup = { version: version.id, digest: version.pdf_digest };
        assert.equal(reviewCalls, withoutEvidence ? 0 : 2);
        assert.equal(version.document.customQuestionAnswers[0].basis, 'INSUFFICIENT_EVIDENCE');
        if (withoutEvidence) {
          assert.equal(version.document.insufficientEvidence, true);
          assert.equal(version.document.evidenceSourceCount, 0);
          assert.ok(version.document.businessPlaybook.roadmap.length);
        } else {
          assert.equal(version.document.findings[0].sourceId, 'S1');
          assert.ok(version.document.evidenceGaps.some((gap: { topic: string; nextStep: string }) =>
            gap.topic.startsWith('Unanswered question') && gap.nextStep.includes('dated source')));
          assert.match(version.document.evidenceSources[0].sourceUrl, /^https:\/\/api\.worldbank\.org\//);
        }
        const body = await artifacts!.read(org, version.id, version.pdf_digest);
        const pdf = Buffer.from(await body!.transformToByteArray());
        assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
        assert.equal(version.email_status, rejectsEmail ? 'failed' : 'sent');
        assert.equal(delivered.length, rejectsEmail ? 0 : 1);
        if (!rejectsEmail) {
          assert.match(JSON.stringify(delivered[0].to), /reviewer@example\.test/);
          assert.deepEqual(delivered[0].attachments[0].content, pdf);
          assert.equal(JSON.stringify(version.document).includes(recipient), false);
        }
        return;
      }
      const started = Date.now();
      while (Date.now() - started < 600000) {
        const state = await workspace(api, actor, org, ['owner'], db => readJob(db, org, job.id));
        if (state.status === 'awaiting_review' || state.status === 'failed') break;
        await delay(2000);
      }
      const snapshot = await transaction(admin, async db => ({
        job: (await db.query('select status,failure_code from research_jobs where org_id=$1 and id=$2', [org, job.id])).rows[0],
        stages: (await db.query('select stage,payload from job_checkpoints where org_id=$1 and job_id=$2', [org, job.id])).rows,
        published: (await db.query('select 1 from report_versions where org_id=$1 and job_id=$2', [org, job.id])).rowCount,
      }));
      assert.equal(snapshot.job.status, 'awaiting_review', JSON.stringify({
        ...snapshot.job, stages: snapshot.stages.map(stage => stage.stage),
      }));
      const stages = new Map(snapshot.stages.map(row => [row.stage, row.payload]));
      const draft = stages.get('drafting').document;
      assert.equal(stages.get('analysing').authorRouteId, 'ollama:gemma3:4b');
      assert.match(stages.get('researching').evidence[0].sourceUrl, /^https:\/\/api\.worldbank\.org\//);
      assert.equal(draft.customQuestionAnswers.length, 1);
      assert.equal(snapshot.published, 0);
      await workspace(api, actor, org, ['owner'], db => cancelResearch(db, org, job.id));
      assert.equal(await dispatchResearch(relay, client, queue), true);
      await assert.rejects(handle.result());
      console.log(`Live model and source verified. Draft contained ${draft.evidenceSourceCount} cited sources before review.`);
    });
  } finally {
    if (smtp) await new Promise<void>(resolve => smtp.close(() => resolve()));
    for (const [name, value] of previousEnv) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (s3) {
      if (cleanup) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: pdfObjectKey(org, cleanup.version, cleanup.digest) }));
      await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
      s3.destroy();
    }
    await workerConnection.close();
    await connection.close();
    await Promise.all([admin.end(), api.end(), relay.end(), pool.end()]);
  }
}

test('live Temporal worker collects official data and runs Gemma before review',
  { skip: process.env.RUN_LIVE_RESEARCH !== 'true', timeout: 650000 }, () => exerciseWorker(false));
test('worker repairs a rejected answer, uploads a reviewed PDF and emails the exact attachment',
  { skip: !process.env.CORE_TEST_S3_ENDPOINT || !process.env.CORE_TEST_TEMPORAL_ADDRESS, timeout: 60000 }, () => exerciseWorker(true));
test('SMTP rejection preserves the reviewed downloadable PDF',
  { skip: !process.env.CORE_TEST_S3_ENDPOINT || !process.env.CORE_TEST_TEMPORAL_ADDRESS, timeout: 60000 }, () => exerciseWorker(true, true));
test('a run without verified evidence delivers the validation plan and its PDF',
  { skip: !process.env.CORE_TEST_S3_ENDPOINT || !process.env.CORE_TEST_TEMPORAL_ADDRESS, timeout: 60000 }, () => exerciseWorker(true, false, true));
