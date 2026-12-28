import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { setOrganisation, transaction } from './db.js';
import type { ResearchRun } from './workflow.js';
import { validateReportCompleteness, validateReportJson } from '../services/report/types.js';

const transitions = {
  planning: ['queued'], researching: ['planning','reviewing'],
  analysing: ['researching'], drafting: ['analysing'],
  reviewing: ['drafting','awaiting_review'], awaiting_review: ['reviewing'],
} as const;

function jobCommand<T>(pool: Pool, run: ResearchRun, command: (db: PoolClient) => Promise<T>) {
  return transaction(pool, async db => {
    await setOrganisation(db, run.orgId);
    return command(db);
  });
}

async function lockJob(db: PoolClient, run: ResearchRun) {
  return (await db.query<{ status: string; request_id: string }>(
    'select status,request_id from research_jobs where org_id=$1 and id=$2 for update', [run.orgId, run.jobId],
  )).rows[0];
}

async function writeStage(db: PoolClient, run: ResearchRun, status: string): Promise<void> {
  await db.query(
    `with changed as (update research_jobs set status=$3,state_version=state_version+1 where org_id=$1 and id=$2 returning state_version)
     insert into job_events(org_id,job_id,seq,status) select $1,$2,state_version,$3 from changed`,
    [run.orgId, run.jobId, status],
  );
}

export function advanceStage(pool: Pool, run: ResearchRun, stage: keyof typeof transitions): Promise<boolean> {
  return jobCommand(pool, run, async db => {
    const job = await lockJob(db, run);
    if (!job || ['cancelled','failed','complete','exporting'].includes(job.status)) return false;
    if (job.status === stage) return true;
    const allowed: readonly string[] = transitions[stage];
    if (!allowed.includes(job.status)) return false;
    await writeStage(db, run, stage);
    await db.query(
      'insert into job_checkpoints(org_id,job_id,stage) values ($1,$2,$3) on conflict do nothing',
      [run.orgId, run.jobId, stage],
    );
    return true;
  });
}

export interface ReviewApproval {
  outcome: 'approved';
  candidateDigest: string;
}

export function candidateDigest(document: unknown): string {
  return createHash('sha256').update(JSON.stringify(document, (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    const entries = Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    return Object.fromEntries(entries);
  })).digest('hex');
}

/** Called by the trusted worker only after independent review of the exact candidate. */
export async function publishReviewedCandidate(pool: Pool, run: ResearchRun, candidate: unknown, approval: ReviewApproval) {
  const digest = candidateDigest(candidate);
  if (approval.outcome !== 'approved' || approval.candidateDigest !== digest) {
    throw new Error('The approval does not cover this report.');
  }
  return jobCommand(pool, run, async db => {
    const job = await lockJob(db, run);
    if (!job || job.status === 'cancelled') return null;
    const { rows: [published] } = await db.query<{ id: string; document_digest: string }>(
      'select id,document_digest from report_versions where org_id=$1 and job_id=$2', [run.orgId,run.jobId],
    );
    if (published) {
      if (published.document_digest !== digest) throw new Error('The job already published a different report.');
      return published.id;
    }
    if (job.status !== 'reviewing') return null;
    const parsed = validateReportJson(candidate);
    if (!parsed.ok) throw new Error('Invalid report candidate.');
    if (parsed.value.insufficientEvidence) throw new Error('The report has no decision-useful evidence.');
    const request = await db.query<{ business_id: string; email_requested: boolean }>(
      'select business_id,recipient_email is not null as email_requested from research_requests where org_id=$1 and id=$2', [run.orgId, job.request_id],
    );
    const questions = await db.query<{ question: string }>(
      'select question from custom_questions where org_id=$1 and request_id=$2 order by ordinal', [run.orgId, job.request_id],
    );
    if (Object.keys(validateReportCompleteness(parsed.value, questions.rows)).length) {
      throw new Error('The report does not meet publication checks.');
    }
    const reportId = randomUUID();
    const versionId = randomUUID();
    await db.query('insert into reports(org_id,id,business_id) values ($1,$2,$3)', [run.orgId, reportId, request.rows[0].business_id]);
    await db.query(
      'insert into report_versions(org_id,id,report_id,job_id,document,document_digest,email_status) values ($1,$2,$3,$4,$5,$6,$7)',
      [run.orgId, versionId, reportId, run.jobId, JSON.stringify(parsed.value), digest, request.rows[0].email_requested ? 'pending' : null],
    );
    await writeStage(db, run, 'exporting');
    return versionId;
  });
}

export function finishExport(pool: Pool, run: ResearchRun, digest: string | null): Promise<boolean> {
  if (digest !== null && !/^[0-9a-f]{64}$/.test(digest)) throw new Error('Invalid export digest.');
  return jobCommand(pool, run, async db => {
    await db.query('select available from org_credits where org_id=$1 for update', [run.orgId]);
    const job = await lockJob(db, run);
    if (job?.status === 'complete') return true;
    if (job?.status !== 'exporting') return false;
    const updated = await db.query(
      `update report_versions set export_status=$3,pdf_digest=$4,
       email_status=case when $3='failed' and email_status='pending' then 'failed' else email_status end where org_id=$1 and job_id=$2`,
      [run.orgId, run.jobId, digest ? 'ready' : 'failed', digest],
    );
    if (updated.rowCount !== 1) throw new Error('Job has no published version.');
    await db.query("update reservations set disposition='settled' where org_id=$1 and job_id=$2 and disposition='reserved'", [run.orgId, run.jobId]);
    await writeStage(db, run, 'complete');
    return true;
  });
}

export function recordResearchFailure(pool: Pool, run: ResearchRun, code: string): Promise<void> {
  return jobCommand(pool, run, async db => {
    await db.query('select available from org_credits where org_id=$1 for update', [run.orgId]);
    const job = await lockJob(db, run);
    if (!job || ['complete', 'failed', 'cancelled'].includes(job.status)) return;
    if (job.status === 'exporting') {
      await db.query(
        `update report_versions set export_status='failed',email_status=case when email_status='pending' then 'failed' else email_status end
         where org_id=$1 and job_id=$2 and export_status='pending'`,
        [run.orgId, run.jobId],
      );
      await db.query("update reservations set disposition='settled' where org_id=$1 and job_id=$2 and disposition='reserved'", [run.orgId, run.jobId]);
      await writeStage(db, run, 'complete');
      return;
    }
    await db.query(
      `with released as (update reservations set disposition='released'
        where org_id=$1 and job_id=$2 and disposition='reserved' returning credits)
       update org_credits set available=available+released.credits from released where org_id=$1`,
      [run.orgId, run.jobId],
    );
    await db.query('update research_jobs set failure_code=$3 where org_id=$1 and id=$2', [run.orgId, run.jobId, code]);
    await writeStage(db, run, 'failed');
  });
}
