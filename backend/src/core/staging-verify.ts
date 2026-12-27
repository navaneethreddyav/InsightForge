import 'dotenv/config';
import { randomUUID, createHash } from 'node:crypto';
import {
  DeleteObjectCommand, GetObjectCommand, GetPublicAccessBlockCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import * as oidc from 'openid-client';
import { z } from 'zod';
import { generateStructured } from '../agents/gateway.js';
import { anthropicReview, localOllama } from '../agents/model-routes.js';
import { braveDiscovery, discover, tavilyDiscovery } from '../research/discovery.js';

if (process.env.INSIGHTFORGE_ALLOW_PAID_SERVICES !== 'true') {
  console.error('Hosted checks are disabled under the $0 budget. Use infra/local/verify.sh.');
  process.exit(1);
}

function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`Missing ${key}.`);
  return value;
}

async function identity() {
  const issuer = new URL(required('OIDC_ISSUER'));
  const appOrigin = new URL(required('APP_ORIGIN'));
  const redirectUri = new URL('/api/v1/auth/callback', appOrigin);
  const config = await oidc.discovery(issuer, required('OIDC_CLIENT_ID'), required('OIDC_CLIENT_SECRET'), undefined, {
    execute: [oidc.enableNonRepudiationChecks],
  });
  const authorization = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri.href,
    scope: 'openid email',
    state: oidc.randomState(),
    nonce: oidc.randomNonce(),
    code_challenge: await oidc.calculatePKCECodeChallenge(oidc.randomPKCECodeVerifier()),
    code_challenge_method: 'S256',
  });
  if (authorization.protocol !== 'https:' || authorization.searchParams.get('response_type') !== 'code') {
    throw new Error('Unexpected Cognito authorization endpoint.');
  }
  console.log('Cognito discovery and PKCE authorization URL passed. Hosted sign-in and callback are a separate browser check.');
}

async function storage() {
  const bucket = required('S3_REPORT_BUCKET');
  const owner = required('STAGING_AWS_ACCOUNT_ID');
  const region = required('AWS_REGION');
  if (!/^\d{12}$/.test(owner)) throw new Error('Expected an AWS account ID.');
  const s3 = new S3Client({ region });
  const key = `staging-probe/${randomUUID()}.txt`;
  const body = Buffer.from('InsightForge hosted staging verification fixture.\n');
  let versionId: string | undefined;
  try {
    const access = (await s3.send(new GetPublicAccessBlockCommand({ Bucket: bucket, ExpectedBucketOwner: owner }))).PublicAccessBlockConfiguration;
    if (!access?.BlockPublicAcls || !access.BlockPublicPolicy || !access.IgnorePublicAcls || !access.RestrictPublicBuckets) {
      throw new Error('S3 bucket public access blocks are incomplete.');
    }
    const stored = await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: key, Body: body, ExpectedBucketOwner: owner,
      ChecksumSHA256: createHash('sha256').update(body).digest('base64'),
    }));
    versionId = stored.VersionId;
    const copy = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, ExpectedBucketOwner: owner }));
    if (!copy.Body || !Buffer.from(await copy.Body.transformToByteArray()).equals(body)) throw new Error('S3 readback mismatch.');
    const anonymous = await fetch(`https://${bucket}.s3.${region}.amazonaws.com/${key}`, {
      method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (anonymous.status !== 403) throw new Error('S3 anonymous access was not denied as expected.');
    console.log('S3 public access settings, write, checksum readback, and anonymous denial passed.');
  } finally {
    try {
      if (versionId) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key, ExpectedBucketOwner: owner, VersionId: versionId }));
    } finally { s3.destroy(); }
  }
}

async function connectors() {
  const query = { text: 'World Bank World Development Indicators India population', approvedForDiscovery: true, questionIds: [] };
  const providers = [
    { approval: 'BRAVE_DISCOVERY_APPROVED', credential: 'BRAVE_SEARCH_API_KEY', factory: braveDiscovery },
    { approval: 'TAVILY_DISCOVERY_APPROVED', credential: 'TAVILY_API_KEY', factory: tavilyDiscovery },
  ] as const;
  for (const provider of providers) {
    if (required(provider.approval) !== 'true') throw new Error('The discovery account requires approval.');
    const adapter = provider.factory(required(provider.credential));
    const result = await discover(query, [adapter], new Set([adapter.id]), async () => true, AbortSignal.timeout(15000));
    if (!result.candidates.length) throw new Error(`${adapter.id} returned no usable staging results (${result.attempts[0]?.outcome ?? 'unknown'}).`);
    console.log(`${adapter.id} authenticated search passed with ${result.candidates.length} candidates.`);
  }
}

async function review() {
  if (required('ANTHROPIC_PRIVATE_REVIEW_APPROVED') !== 'true') throw new Error('The independent review route requires approval.');
  const author = localOllama(process.env.OLLAMA_MODEL || 'gemma3:4b');
  const reviewer = anthropicReview(required('ANTHROPIC_API_KEY'), required('ANTHROPIC_REVIEW_MODEL'));
  const result = await generateStructured([author, reviewer], {
    capability: 'review', authorRouteId: author.id, containsPrivateData: false,
    instruction: 'Review a synthetic report excerpt. Return approved if the passage supports the proposed statement.',
    data: { passage: 'The survey covered ten fictional businesses.', claim: 'The survey covered ten fictional businesses.' },
    signal: AbortSignal.timeout(60_000),
  }, z.strictObject({ approved: z.boolean(), issues: z.array(z.string()) }), { inputTokens: 5000, outputTokens: 400 });
  if (!result.value.approved || result.value.issues.length) throw new Error('Independent review rejected the known synthetic example.');
  console.log('Anthropic authenticated structured independent review passed.');
}

for (const check of [identity, storage, connectors, review]) {
  try { await check(); }
  catch (error) {
    const message = error instanceof Error && /^Missing [A-Z0-9_]+\.$/.test(error.message) ? ' ' + error.message : '';
    console.error(`Staging ${check.name} check failed.${message}`);
    process.exitCode = 1;
  }
}
