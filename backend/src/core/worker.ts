import { NativeConnection, Worker } from '@temporalio/worker';
import { fileURLToPath } from 'node:url';
import type { ResearchActivities } from './workflow.js';

export async function startResearchWorker(
  connection: NativeConnection, namespace: string, taskQueue: string, activities: ResearchActivities,
): Promise<Worker> {
  return Worker.create({
    connection, namespace, taskQueue, activities,
    workflowsPath: fileURLToPath(new URL('./workflow.js', import.meta.url)),
    maxConcurrentActivityTaskExecutions: 10,
  });
}
