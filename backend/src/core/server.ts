import 'dotenv/config';
import * as oidc from 'openid-client';
import { S3Client } from '@aws-sdk/client-s3';
import { Pool } from 'pg';
import { coreApp } from './api.js';
import { verifyApplicationRole } from './db.js';
import { PdfArtifacts } from './artifacts.js';
import { tavilyDiscovery } from '../research/discovery.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

const origin = new URL(required('APP_ORIGIN'));
if (origin.protocol !== 'https:' && (origin.protocol !== 'http:' || origin.hostname !== 'localhost')) {
  throw new Error('APP_ORIGIN must use HTTPS except on localhost.');
}
const pool = new Pool({ connectionString: required('DATABASE_URL') });
await verifyApplicationRole(pool);
const issuer = new URL(required('OIDC_ISSUER'));
const demo = process.env.INSIGHTFORGE_LOCAL_DEMO === 'true';
const endpoint = process.env.S3_ENDPOINT;
const isLoopback = (url: URL) => ['localhost', '127.0.0.1'].includes(url.hostname);
if (demo && (!isLoopback(origin) || !isLoopback(issuer) || !endpoint || !isLoopback(new URL(endpoint)) ||
    !isLoopback(new URL(required('DATABASE_URL'))))) {
  throw new Error('The local demo requires loopback services.');
}
const config = await oidc.discovery(issuer, required('OIDC_CLIENT_ID'), required('OIDC_CLIENT_SECRET'), undefined, {
  execute: demo ? [oidc.enableNonRepudiationChecks, oidc.allowInsecureRequests] : [oidc.enableNonRepudiationChecks],
});
const bucket = process.env.S3_REPORT_BUCKET;
const s3 = bucket ? new S3Client({
  region: required('AWS_REGION'), ...(demo && endpoint ? { endpoint, forcePathStyle: true } : {}),
}) : undefined;
const artifacts = s3 && bucket ? new PdfArtifacts(s3, bucket) : undefined;
const discovery = process.env.TAVILY_DISCOVERY_APPROVED === 'true' ? [tavilyDiscovery(required('TAVILY_API_KEY'))] : [];
const server = coreApp(pool, config, origin, artifacts, { ...(demo && { localStarterCredits: 10 }), discovery })
  .listen(Number(process.env.CORE_PORT ?? 3002), '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => { s3?.destroy(); void pool.end(); }));
}
