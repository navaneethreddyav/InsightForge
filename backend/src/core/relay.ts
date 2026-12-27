import { randomUUID } from 'node:crypto';
import { WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError, type Client } from '@temporalio/client';
import type { Pool } from 'pg';
import { transaction } from './db.js';

interface Message {
  id: string;
  org_id: string;
  job_id: string;
  operation: 'start' | 'cancel';
  attempts: number;
}

export async function dispatchResearch(pool: Pool, client: Client, taskQueue: string): Promise<boolean> {
  const lease = randomUUID();
  const message = await transaction(pool, async db => (await db.query<Message>(
    `with next as (
      select o.id from outbox o where o.delivered_at is null and o.available_at <= now()
      and (o.lease_until is null or o.lease_until <= now())
      and (o.operation='start' or not exists (
        select 1 from outbox s where s.org_id=o.org_id and s.job_id=o.job_id and s.operation='start' and s.delivered_at is null
      ))
      order by o.id limit 1 for update of o skip locked
    )
    update outbox o set lease_token=$1,lease_until=now()+interval '60 seconds',attempts=attempts+1
    from next where o.id=next.id returning o.id,o.org_id,o.job_id,o.operation,o.attempts`,
    [lease],
  )).rows[0]);
  if (!message) return false;

  const workflowId = `research/${message.org_id}/${message.job_id}`;
  try {
    await client.withDeadline(Date.now() + 15_000, async () => {
      if (message.operation === 'start') {
        try {
          await client.workflow.start('researchWorkflow', {
            workflowId, taskQueue, args: [{ orgId: message.org_id, jobId: message.job_id }],
            workflowIdReusePolicy: 'REJECT_DUPLICATE',
          });
        } catch (error) {
          if (!(error instanceof WorkflowExecutionAlreadyStartedError)) throw error;
        }
      } else {
        try {
          const handle = client.workflow.getHandle(workflowId);
          const result = await handle.describe();
          if (result.status.name === 'RUNNING') await handle.cancel();
        } catch (error) {
          if (!(error instanceof WorkflowNotFoundError)) throw error;
        }
      }
    });
    await transaction(pool, db => db.query(
      'update outbox set delivered_at=now(),lease_token=null,lease_until=null where id=$1 and lease_token=$2',
      [message.id, lease],
    ));
    return true;
  } catch {
    const delay = Math.min(60, 2 ** Math.min(message.attempts, 6)) + Math.floor(Math.random() * 3);
    await transaction(pool, db => db.query(
      'update outbox set available_at=now()+make_interval(secs=>$3),lease_token=null,lease_until=null where id=$1 and lease_token=$2',
      [message.id, lease, delay],
    ));
    return false;
  }
}
