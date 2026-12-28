import 'dotenv/config';
import { S3Client } from '@aws-sdk/client-s3';
import { NativeConnection } from '@temporalio/worker';
import { Pool } from 'pg';
import { anthropicReview, localOllama } from '../agents/model-routes.js';
import { braveDiscovery, tavilyDiscovery, tavilyExtract, type DiscoveryProvider } from '../research/discovery.js';
import { worldBankIndia } from '../research/official-evidence.js';
import { collectBusinessResources } from '../research/business-resources.js';
import { PdfArtifacts } from './artifacts.js';
import { verifyApplicationRole } from './db.js';
import { researchActivities } from './research-activities.js';
import { startResearchWorker } from './worker.js';
import { sendReportEmail } from '../services/email/send.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

const pool = new Pool({ connectionString: required('WORKER_DATABASE_URL') });
await verifyApplicationRole(pool);
const address = required('TEMPORAL_ADDRESS');
const namespace = required('TEMPORAL_NAMESPACE');
const taskQueue = required('TEMPORAL_TASK_QUEUE');
const endpoint = process.env.S3_ENDPOINT;
if (endpoint) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' && (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new Error('S3 endpoint must use HTTPS except on loopback.');
  }
}
const s3 = new S3Client({ region: required('AWS_REGION'), ...(endpoint ? { endpoint, forcePathStyle: true } : {}) });
const artifacts = new PdfArtifacts(s3, required('S3_REPORT_BUCKET'));
const models = [localOllama(process.env.OLLAMA_MODEL || 'gemma3:4b')];
if (process.env.INSIGHTFORGE_LOCAL_DEMO === 'true') {
  if (!endpoint || !['127.0.0.1', 'localhost'].includes(new URL(endpoint).hostname) ||
      !/^(127\.0\.0\.1|localhost):\d+$/.test(address) ||
      !['127.0.0.1', 'localhost'].includes(new URL(required('WORKER_DATABASE_URL')).hostname)) {
    throw new Error('Local review requires loopback infrastructure.');
  }
  models.push(localOllama('qwen3:4b', fetch, true));
}
if (process.env.ANTHROPIC_PRIVATE_REVIEW_APPROVED === 'true') {
  models.push(anthropicReview(required('ANTHROPIC_API_KEY'), required('ANTHROPIC_REVIEW_MODEL')));
}
const discovery: DiscoveryProvider[] = [];
if (process.env.BRAVE_DISCOVERY_APPROVED === 'true') discovery.push(braveDiscovery(required('BRAVE_SEARCH_API_KEY')));
const tavilyKey = process.env.TAVILY_DISCOVERY_APPROVED === 'true' ? required('TAVILY_API_KEY') : undefined;
const verifyPublisherPages = process.env.TAVILY_PUBLISHER_EXTRACTION_APPROVED === 'true';
if (tavilyKey) discovery.push(tavilyDiscovery(tavilyKey, fetch, verifyPublisherPages ? 15 : 5));
const activities = researchActivities({
  pool, models, discovery, artifacts, sendEmail: sendReportEmail,
  officialSource: process.env.WORLD_BANK_WDI_APPROVED === 'true' ? worldBankIndia : undefined,
  approvedDiscovery: new Set(discovery.map(provider => provider.id)),
  publisherExtract: tavilyKey && verifyPublisherPages ? tavilyExtract(tavilyKey) : undefined,
  businessResources: process.env.INSIGHTFORGE_LOCAL_DEMO === 'true' || process.env.BUSINESS_RESOURCES_APPROVED === 'true' ? collectBusinessResources : undefined,
});
const connection = await NativeConnection.connect({
  address, ...(process.env.TEMPORAL_API_KEY ? { tls: true, apiKey: process.env.TEMPORAL_API_KEY } : {}),
});

try {
  const worker = await startResearchWorker(connection, namespace, taskQueue, activities);
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal, () => worker.shutdown());
  await worker.run();
} finally {
  await connection.close();
  await pool.end();
  s3.destroy();
}
