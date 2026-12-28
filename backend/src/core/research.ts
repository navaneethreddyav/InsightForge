import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { CoreError } from './db.js';
import type { ResearchInput } from './contracts.js';

export interface Job {
  id: string;
  status: string;
  state_version: number;
  failure_code: string | null;
  deadline: Date;
  created_at: Date;
}

const terminal = ['complete', 'failed', 'cancelled'];
const projection = 'id, status, state_version, failure_code, deadline, created_at';

export async function submitResearch(db: PoolClient, actor: string, org: string, key: string, input: ResearchInput): Promise<Job> {
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  // The credit row serializes concurrent reservations and idempotency checks for this organisation.
  const account = await db.query('select available from org_credits where org_id=$1 for update', [org]);
  if (!account.rowCount) throw new CoreError(409, 'credits_unavailable', 'Workspace credits have not been provisioned.');
  await db.query('delete from idempotency_keys where org_id=$1 and key=$2 and expires_at<=now()', [org, key]);
  const prior = await db.query<{ fingerprint: string; job_id: string }>(
    'select fingerprint, job_id from idempotency_keys where org_id=$1 and key=$2', [org, key],
  );
  if (prior.rows[0]) {
    if (prior.rows[0].fingerprint !== fingerprint) {
      throw new CoreError(409, 'idempotency_conflict', 'This key was used with a different request.');
    }
    return readJob(db, org, prior.rows[0].job_id);
  }
  const profile = await db.query(
    'select profile, revision from business_profiles where org_id=$1 and id=$2 and archived_at is null',
    [org, input.businessId],
  );
  if (!profile.rowCount) throw new CoreError(404, 'business_not_found', 'Business not found.');
  const credits = input.depth === 'deep' ? 3 : 1;
  const reserved = await db.query('update org_credits set available=available-$2 where org_id=$1 and available >= $2', [org, credits]);
  if (!reserved.rowCount) throw new CoreError(409, 'credits_exhausted', 'This workspace lacks research credits.');
  const { rows: [request] } = await db.query<{ id: string }>(
    `insert into research_requests(org_id,business_id,profile_snapshot,objective,scope,depth,created_by,recipient_email)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [org, input.businessId, JSON.stringify(profile.rows[0]), input.objective, JSON.stringify(input.scope), input.depth, actor, input.recipientEmail ?? null],
  );
  await db.query(
    `insert into custom_questions(org_id,request_id,ordinal,question)
     select $1,$2,ordinal,question from unnest($3::text[]) with ordinality as item(question,ordinal)`,
    [org, request.id, input.questions],
  );
  const id = randomUUID();
  const { rows: [job] } = await db.query<Job>(
    `insert into research_jobs(org_id,id,request_id,workflow_id,deadline)
     values ($1,$2,$3,$4,now()+make_interval(mins => $5)) returning ${projection}`,
    [org, id, request.id, `research/${org}/${id}`, input.depth === 'deep' ? 35 : 15],
  );
  await db.query("insert into job_events(org_id,job_id,seq,status) values ($1,$2,1,'queued')", [org, id]);
  await db.query('insert into reservations(org_id,job_id,credits) values ($1,$2,$3)', [org, id, credits]);
  await db.query(
    "insert into idempotency_keys(org_id,key,fingerprint,job_id,expires_at) values ($1,$2,$3,$4,now()+interval '7 days')",
    [org, key, fingerprint, id],
  );
  await db.query("insert into outbox(org_id,job_id,operation) values ($1,$2,'start')", [org, id]);
  return job;
}

export async function readJob(db: PoolClient, org: string, id: string): Promise<Job> {
  const { rows: [job] } = await db.query<Job>(`select ${projection} from research_jobs where org_id=$1 and id=$2`, [org, id]);
  if (!job) throw new CoreError(404, 'job_not_found', 'Job not found.');
  return job;
}

export async function cancelResearch(db: PoolClient, org: string, id: string): Promise<Job> {
  // Use the same lock order as submission. Worker transitions are guarded by the job version.
  await db.query('select available from org_credits where org_id=$1 for update', [org]);
  const { rows: [job] } = await db.query<Job>(`select ${projection} from research_jobs where org_id=$1 and id=$2 for update`, [org, id]);
  if (!job) throw new CoreError(404, 'job_not_found', 'Job not found.');
  if (job.status === 'cancelled') return job;
  if (terminal.includes(job.status) || job.status === 'exporting') {
    throw new CoreError(409, 'cancel_conflict', 'This job can no longer be cancelled.');
  }
  const { rows: [cancelled] } = await db.query<Job>(
    `update research_jobs set status='cancelled',state_version=state_version+1 where org_id=$1 and id=$2 returning ${projection}`,
    [org, id],
  );
  await db.query("insert into job_events(org_id,job_id,seq,status) values ($1,$2,$3,'cancelled')", [org, id, cancelled.state_version]);
  await db.query(
    `with released as (update reservations set disposition='released'
      where org_id=$1 and job_id=$2 and disposition='reserved' returning credits)
     update org_credits set available=available+released.credits from released where org_id=$1`,
    [org, id],
  );
  await db.query("insert into outbox(org_id,job_id,operation) values ($1,$2,'cancel') on conflict do nothing", [org, id]);
  return cancelled;
}
