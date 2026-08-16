import 'dotenv/config'; // MUST be the first import: loads .env into process.env before ./config/env.js reads it.

import express, { type ErrorRequestHandler } from 'express';
import { mkdirSync } from 'node:fs';
import './db/client.js'; // opens the DB and applies schema.sql on startup (side effect import)
import { PORT, REPORTS_DIR } from './config/env.js';
import { healthRouter } from './routes/health.js';
import { internalCallbackRouter } from './routes/internalCallback.js';
import { reportsRouter } from './routes/reports.js';

mkdirSync(REPORTS_DIR, { recursive: true });

const app = express();

// Phase 5 security review: no CORS was ever configured. Phases 1-4 relied
// entirely on Vite's dev-server proxy (frontend/vite.config.ts) to keep
// requests same-origin, which only covers `vite dev`. Now that the project
// is "done," the frontend can also be served directly (`vite preview`, or a
// static build) with no proxy in front of it, so this needs a real decision
// rather than continuing to defer it. Allow-list only the frontend's known
// local origins (never `*`) -- the internal n8n->backend callback route is
// never called from a browser, so it needs no CORS headers and is
// unaffected by this either way.
const ALLOWED_ORIGINS = new Set(['http://localhost:5173', 'http://localhost:4173']);
app.use((req, res, next) => {
  const origin = req.header('Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json());
app.use(healthRouter);
app.use(reportsRouter);
app.use(internalCallbackRouter);

// Handles malformed JSON bodies (express.json() throws a SyntaxError) with a
// proper JSON 400 instead of Express's default HTML error page, and is a
// catch-all so no route can crash the process with an unhandled error.
const jsonErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'invalid_json', message: 'Request body is not valid JSON' });
    return;
  }
  // body-parser's payload-too-large error (entity.too.large) is not a
  // SyntaxError, so it was previously falling through to the generic 500
  // handler below -- confirmed live in the Phase 5 security/QA pass by
  // sending a 2MB businessName. Give it its own clean 413 instead.
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ error: 'payload_too_large', message: 'Request body exceeds the maximum allowed size' });
    return;
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'internal_error', message: 'Unexpected server error' });
};
app.use(jsonErrorHandler);

// Phase 5 security review: previously bound to all interfaces (0.0.0.0),
// confirmed live via `lsof -i :3001` showing `*:3001`. This is a single-
// user, localhost-only tool (per CLAUDE.md) with no legitimate reason to
// accept connections from other devices on the same network -- the internal
// callback route in particular has no reason to be LAN-reachable. n8n's own
// config already calls this backend via 127.0.0.1 (see n8n/README.md), so
// binding to loopback only doesn't change any real integration.
app.listen(PORT, '127.0.0.1', () => {
  console.log(`InsightForge backend listening on http://localhost:${PORT}`);
});
