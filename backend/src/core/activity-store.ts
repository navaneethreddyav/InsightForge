import type { Pool } from 'pg';
import { z } from 'zod';
import { businessInput, researchInput } from './contracts.js';
import { setOrganisation, transaction } from './db.js';
import type { ResearchRun } from './workflow.js';

export async function loadBrief(pool: Pool, run: ResearchRun) {
  return transaction(pool, async db => {
    await setOrganisation(db, run.orgId);
    const { rows: [row] } = await db.query(
      `select r.business_id,r.profile_snapshot,r.objective,r.scope,r.depth,j.deadline,
        array(select q.question from custom_questions q where q.org_id=r.org_id and q.request_id=r.id order by ordinal) as questions
       from research_jobs j join research_requests r on (r.org_id,r.id)=(j.org_id,j.request_id)
       where j.org_id=$1 and j.id=$2`, [run.orgId, run.jobId],
    );
    if (!row) throw new Error('Job does not exist.');
    return {
      profile: businessInput.parse(row.profile_snapshot?.profile),
      input: researchInput.parse({
        businessId: row.business_id, objective: row.objective, scope: row.scope, depth: row.depth, questions: row.questions,
      }),
      deadline: z.date().parse(row.deadline),
    };
  });
}

export async function checkpoint<T>(pool: Pool, run: ResearchRun, stage: string): Promise<T | null> {
  return transaction(pool, async db => {
    await setOrganisation(db, run.orgId);
    return (await db.query<{ payload: T | null }>('select payload from job_checkpoints where org_id=$1 and job_id=$2 and stage=$3',
      [run.orgId, run.jobId, stage])).rows[0]?.payload ?? null;
  });
}

export async function saveCheckpoint(pool: Pool, run: ResearchRun, stage: string, payload: unknown): Promise<boolean> {
  return transaction(pool, async db => {
    await setOrganisation(db, run.orgId);
    const { rows: [job] } = await db.query<{ status: string }>(
      'select status from research_jobs where org_id=$1 and id=$2 for update', [run.orgId, run.jobId],
    );
    if (job?.status !== stage) return false;
    await db.query('update job_checkpoints set payload=$4 where org_id=$1 and job_id=$2 and stage=$3 and payload is null',
      [run.orgId, run.jobId, stage, JSON.stringify(payload)]);
    return true;
  });
}

export async function reserveConnector(pool: Pool, run: ResearchRun, provider: string, key: string): Promise<boolean> {
  return transaction(pool, async db => {
    await setOrganisation(db, run.orgId);
    const { rows: [job] } = await db.query<{ status: string }>(
      'select status from research_jobs where org_id=$1 and id=$2 for update', [run.orgId, run.jobId],
    );
    if (job?.status !== 'researching') return false;
    const result = await db.query(
      'insert into connector_attempts(org_id,job_id,provider,query_key) values ($1,$2,$3,$4) on conflict do nothing',
      [run.orgId, run.jobId, provider, key],
    );
    return result.rowCount === 1;
  });
}
