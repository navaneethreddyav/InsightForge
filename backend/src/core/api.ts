import { createHash, randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import type { Configuration } from 'openid-client';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import { CoreError, setActor, setOrganisation, transaction, workspace } from './db.js';
import { identityRouter, actorFromSession } from './identity.js';
import { coreOpenApi } from './openapi.js';
import type { PdfArtifacts } from './artifacts.js';
import { asyncRoute } from './http.js';
import { businessInput, publicSearchInput, researchInput, uuid, workspaceInput } from './contracts.js';
import { cancelResearch, readJob, submitResearch } from './research.js';
import { discover, type DiscoveryProvider } from '../research/discovery.js';

const allRoles = ['owner', 'analyst', 'viewer'] as const;
const writerRoles = ['owner', 'analyst'] as const;

export function coreApp(pool: Pool, oidc: Configuration, origin: URL, artifacts?: Pick<PdfArtifacts, 'read'>, options: {
  localStarterCredits?: number; discovery?: readonly DiscoveryProvider[];
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ ok: true }));
  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store').set('X-Request-Id', randomUUID());
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('Origin') !== origin.origin) {
      return next(new CoreError(403, 'origin_required', 'This request must come from the application origin.'));
    }
    next();
  });
  api.use(express.json({ limit: '32kb' }));
  api.use(identityRouter(pool, oidc, origin));
  const discovery = options.discovery ?? [];
  const approvedDiscovery = new Set(discovery.map(provider => provider.id));
  let nextSearchAt = 0;
  let searching = false;
  api.get('/openapi.json', (_req, res) => res.json({ ...coreOpenApi, 'x-public-search-enabled': discovery.length > 0 }));
  api.use(asyncRoute(async (req, res, next) => {
    res.locals.actor = await actorFromSession(pool, req);
    next();
  }));

  api.get('/me', asyncRoute(async (_req, res) => {
    const user = await transaction(pool, async db => (await db.query('select id,email from users where id=$1', [res.locals.actor])).rows[0]);
    if (!user) throw new CoreError(401, 'session_required', 'Sign in to continue.');
    res.json(user);
  }));
  api.get('/orgs', asyncRoute(async (_req, res) => {
    const actor = res.locals.actor as string;
    const organisations = await transaction(pool, async db => {
      await setActor(db, actor);
      return (await db.query(
        'select o.id,o.name,m.role from memberships m join organisations o on o.id=m.org_id where m.user_id=$1 order by o.id limit 100',
        [actor],
      )).rows;
    });
    res.json({ items: organisations });
  }));
  api.post('/orgs', asyncRoute(async (req, res) => {
    const { name } = workspaceInput.parse(req.body);
    const actor = res.locals.actor as string;
    const org = randomUUID();
    await transaction(pool, async db => {
      await setActor(db, actor);
      await setOrganisation(db, org);
      await db.query('insert into organisations(id,name,created_by) values ($1,$2,$3)', [org, name, actor]);
      await db.query("insert into memberships values ($1,$2,'owner')", [org, actor]);
      await db.query('insert into org_credits values ($1,$2)', [org, options.localStarterCredits ?? 0]);
    });
    res.status(201).json({ id: org, name, role: 'owner' });
  }));
  api.patch('/orgs/:org', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const { name } = workspaceInput.parse(req.body);
    const result = await workspace(pool, res.locals.actor, org, ['owner'], db => db.query(
      'update organisations set name=$2 where id=$1 returning id,name', [org, name],
    ));
    if (!result.rowCount) throw new CoreError(404, 'workspace_not_found', 'Workspace not found.');
    res.json({ ...result.rows[0], role: 'owner' });
  }));
  api.get('/orgs/:org/businesses', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const after = req.query.after === undefined ? null : uuid.parse(req.query.after);
    const items = await workspace(pool, res.locals.actor, org, allRoles, async db => (await db.query(
      `select id, revision, profile from business_profiles where org_id=$1 and archived_at is null
       and ($2::uuid is null or id>$2) order by id limit 101`, [org, after],
    )).rows);
    res.json({ items: items.slice(0, 100), next: items.length > 100 ? items[99].id : null });
  }));
  api.post('/orgs/:org/businesses', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const profile = businessInput.parse(req.body);
    const business = await workspace(pool, res.locals.actor, org, writerRoles, async db => (await db.query(
      'insert into business_profiles(org_id,profile) values ($1,$2) returning id,revision,profile', [org, JSON.stringify(profile)],
    )).rows[0]);
    res.set('ETag', '"1"').status(201).json(business);
  }));
  api.get('/orgs/:org/businesses/:id', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const id = uuid.parse(req.params.id);
    const business = await workspace(pool, res.locals.actor, org, allRoles, async db => (await db.query(
      'select id,revision,profile from business_profiles where org_id=$1 and id=$2 and archived_at is null', [org, id],
    )).rows[0]);
    if (!business) throw new CoreError(404, 'business_not_found', 'Business not found.');
    res.set('ETag', `"${business.revision}"`).json(business);
  }));
  api.patch('/orgs/:org/businesses/:id', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const id = uuid.parse(req.params.id);
    const version = /^"([1-9][0-9]{0,8})"$/.exec(req.get('If-Match') ?? '')?.[1];
    if (!version) throw new CoreError(428, 'revision_required', 'Send the business revision in If-Match.');
    const patch = businessInput.partial().parse(req.body);
    const business = await workspace(pool, res.locals.actor, org, writerRoles, async db => {
      const { rows: [current] } = await db.query(
        'select revision,profile from business_profiles where org_id=$1 and id=$2 and archived_at is null for update', [org, id],
      );
      if (!current) throw new CoreError(404, 'business_not_found', 'Business not found.');
      if (current.revision !== Number(version)) throw new CoreError(409, 'revision_conflict', 'Refresh the business before editing.');
      const updated = businessInput.parse({ ...current.profile, ...patch });
      return (await db.query(
        'update business_profiles set profile=$3,revision=revision+1,updated_at=now() where org_id=$1 and id=$2 returning id,revision,profile',
        [org, id, JSON.stringify(updated)],
      )).rows[0];
    });
    res.set('ETag', `"${business.revision}"`).json(business);
  }));
  api.delete('/orgs/:org/businesses/:id', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const id = uuid.parse(req.params.id);
    const result = await workspace(pool, res.locals.actor, org, writerRoles, db => db.query(
      'update business_profiles set archived_at=now() where org_id=$1 and id=$2 and archived_at is null', [org, id],
    ));
    if (!result.rowCount) throw new CoreError(404, 'business_not_found', 'Business not found.');
    res.sendStatus(204);
  }));
  api.post('/orgs/:org/research-requests', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const input = researchInput.parse(req.body);
    const key = req.get('Idempotency-Key');
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
      throw new CoreError(422, 'idempotency_key_required', 'Supply a valid Idempotency-Key.');
    }
    const job = await workspace(pool, res.locals.actor, org, writerRoles, db => submitResearch(db, res.locals.actor, org, key, input));
    res.location(`/api/v1/orgs/${org}/jobs/${job.id}`).status(202).json(job);
  }));
  api.post('/orgs/:org/public-search', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const { query } = publicSearchInput.parse(req.body);
    await workspace(pool, res.locals.actor, org, writerRoles, async () => undefined);
    if (!discovery.length) throw new CoreError(503, 'search_unavailable', 'Public web search is not connected.');
    if (searching || Date.now() < nextSearchAt) {
      throw new CoreError(429, 'search_busy', 'A public search was just requested. Try again in a moment.');
    }
    searching = true;
    nextSearchAt = Date.now() + 3000;
    try {
      const result = await discover({ text: query, approvedForDiscovery: true, questionIds: [] },
        discovery, approvedDiscovery, async () => true, AbortSignal.timeout(25_000));
      res.json({ ...result, candidates: result.candidates.filter(candidate => candidate.url.startsWith('https://') && candidate.url.length <= 500) });
    } finally { searching = false; }
  }));
  api.get('/orgs/:org/jobs/:id', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const id = uuid.parse(req.params.id);
    res.json(await workspace(pool, res.locals.actor, org, allRoles, async db => {
      const job = await readJob(db, org, id);
      const report = (await db.query(
        "select report_id,id as version_id,export_status,email_status,document ? 'evidenceGaps' as partial from report_versions where org_id=$1 and job_id=$2", [org, id],
      )).rows[0] ?? null;
      return { ...job, report };
    }));
  }));
  api.get('/orgs/:org/jobs', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const items = await workspace(pool, res.locals.actor, org, allRoles, async db => (await db.query(
      `select j.id,j.status,j.created_at,r.objective
       from research_jobs j join research_requests r on (r.org_id,r.id)=(j.org_id,j.request_id)
       where j.org_id=$1 order by j.created_at desc,j.id desc limit 40`, [org],
    )).rows);
    res.json({ items });
  }));
  api.post('/orgs/:org/jobs/:id/cancel', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const id = uuid.parse(req.params.id);
    res.json(await workspace(pool, res.locals.actor, org, writerRoles, db => cancelResearch(db, org, id)));
  }));
  api.get('/orgs/:org/reports/:report/versions/:version', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const report = uuid.parse(req.params.report);
    const version = uuid.parse(req.params.version);
    const item = await workspace(pool, res.locals.actor, org, allRoles, async db => (await db.query(
      `select id,report_id,job_id,document,reviewed_at,export_status
       from report_versions where org_id=$1 and report_id=$2 and id=$3`, [org, report, version],
    )).rows[0]);
    if (!item) throw new CoreError(404, 'report_not_found', 'Report version not found.');
    res.json(item);
  }));
  api.get('/orgs/:org/reports/:report/versions/:version/exports/pdf', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const report = uuid.parse(req.params.report);
    const version = uuid.parse(req.params.version);
    const item = await workspace(pool, res.locals.actor, org, allRoles, async db => (await db.query<{ pdf_digest: string | null }>(
      'select pdf_digest from report_versions where org_id=$1 and report_id=$2 and id=$3', [org, report, version],
    )).rows[0]);
    if (!item) throw new CoreError(404, 'report_not_found', 'Report version not found.');
    if (!item.pdf_digest) throw new CoreError(409, 'export_unavailable', 'The PDF export is unavailable.');
    if (!artifacts) throw new CoreError(503, 'artifact_store_unavailable', 'The artifact store is unavailable.');
    const body = await artifacts.read(org, version, item.pdf_digest);
    const pdf = body && Buffer.from(await body.transformToByteArray());
    if (!pdf || pdf.length > 25 * 1024 * 1024 || createHash('sha256').update(pdf).digest('hex') !== item.pdf_digest) {
      throw new CoreError(502, 'export_integrity_failed', 'The stored artifact failed integrity verification.');
    }
    res.attachment(`insightforge-report-${version}.pdf`).type('application/pdf').send(pdf);
  }));
  api.get('/orgs/:org/jobs/:id/events', asyncRoute(async (req, res) => {
    const org = uuid.parse(req.params.org);
    const id = uuid.parse(req.params.id);
    const actor = res.locals.actor as string;
    const lastEvent = req.get('Last-Event-ID') ?? '0';
    if (!/^\d{1,9}$/.test(lastEvent)) throw new CoreError(422, 'invalid_cursor', 'Refresh the job before reconnecting.');
    let cursor = Number(lastEvent);
    let closed = false;
    res.once('close', () => { closed = true; });
    const events = () => workspace(pool, actor, org, allRoles, async db => {
      const job = await readJob(db, org, id);
      if (cursor > job.state_version) throw new CoreError(409, 'cursor_expired', 'Refresh the job before reconnecting.');
      const result = await db.query(
        'select seq,status,occurred_at from job_events where org_id=$1 and job_id=$2 and seq>$3 order by seq',
        [org, id, cursor],
      );
      return { job, events: result.rows };
    });
    let snapshot = await events();
    res.set('Content-Type', 'text/event-stream').set('X-Accel-Buffering', 'no').flushHeaders();
    const expires = Date.now() + 60_000;
    let heartbeat = Date.now();
    while (!closed) {
      for (const event of snapshot.events) {
        res.write(`id: ${event.seq}\nevent: status\ndata: ${JSON.stringify(event)}\n\n`);
        cursor = event.seq;
      }
      if (['complete', 'failed', 'cancelled'].includes(snapshot.job.status) || Date.now() >= expires) break;
      if (Date.now() - heartbeat >= 20_000) {
        res.write(': heartbeat\n\n');
        heartbeat = Date.now();
      }
      await new Promise(resolve => setTimeout(resolve, 2000));
      if (!closed) {
        try {
          if (actor !== await actorFromSession(pool, req)) break;
          snapshot = await events();
        } catch {
          break;
        }
      }
    }
    res.end();
  }));

  api.use((_req, _res, next) => next(new CoreError(404, 'route_not_found', 'Route not found.')));
  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const validation = error instanceof ZodError;
    const invalidJson = error?.type === 'entity.parse.failed';
    const oversized = error?.type === 'entity.too.large';
    const status = error instanceof CoreError ? error.status : validation ? 422 : invalidJson ? 400 : oversized ? 413 : 500;
    const code = error instanceof CoreError ? error.code : validation ? 'validation_failed' :
      invalidJson ? 'malformed_json' : oversized ? 'payload_too_large' : 'internal_error';
    res.status(status).type('application/problem+json').json({
      type: 'about:blank', title: error instanceof CoreError ? error.message : 'Request could not be processed.',
      status, code, requestId: res.getHeader('X-Request-Id'),
      fieldErrors: validation ? error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })) : [],
    });
  };
  api.use(errorHandler);
  app.use('/api/v1', api);
  return app;
}
