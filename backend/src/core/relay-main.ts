import 'dotenv/config';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, Connection } from '@temporalio/client';
import { Pool } from 'pg';
import { dispatchResearch } from './relay.js';
import { verifyApplicationRole } from './db.js';

const dsn = process.env.RELAY_DATABASE_URL;
const address = process.env.TEMPORAL_ADDRESS;
const namespace = process.env.TEMPORAL_NAMESPACE;
const taskQueue = process.env.TEMPORAL_TASK_QUEUE;
if (!dsn || !address || !namespace || !taskQueue) throw new Error('Missing relay connection or queue configuration.');
const pool = new Pool({ connectionString: dsn });
await verifyApplicationRole(pool);
const connection = await Connection.connect({
  address, ...(process.env.TEMPORAL_API_KEY ? { tls: true, apiKey: process.env.TEMPORAL_API_KEY } : {}),
});
const client = new Client({ connection, namespace });
let running = true;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { running = false; });

try {
  while (running) {
    try {
      if (!await dispatchResearch(pool, client, taskQueue)) await delay(1000);
    } catch {
      console.error('Research relay could not process the outbox.');
      await delay(3000);
    }
  }
} finally {
  await connection.close();
  await pool.end();
}
