# InsightForge Backend API Contract

Source of truth for the frontend (Phase 2) and n8n (Phase 3) to build
against. This documents exactly what is implemented in `backend/src` as of
Phase 1 — not an aspirational future shape. Phase 1 ships every route below
against a **stub job runner** (see "Phase 1 stub" note in each relevant
section) — the request/response shapes are final, the pipeline behind them
is not.

Base URL (local dev): `http://localhost:3001`

All request/response bodies are JSON. All timestamps are ISO 8601 UTC
strings (`YYYY-MM-DDTHH:mm:ss.sssZ`).

## Job state machine

```
queued -> researching -> synthesizing -> writing_report -> generating_pdf
       -> sending_email -> complete
   (or `failed` from any non-terminal state)
```

`complete` and `failed` are terminal. As of Phase 4, the backend itself sets
`sending_email` internally (not via an n8n progress callback) once PDF
generation succeeds and it starts attempting real SMTP delivery, then moves
to `complete` regardless of send outcome (see the internal callback
`result` handler below and `email_sent`/`email_error` on the job object).

## Job object shape

Returned by every endpoint that returns a job (in list form from `GET
/api/reports`, or as the full shape — object below plus `events` — from `GET
/api/reports/:jobId` and the internal callback route):

```jsonc
{
  "id": "uuid",
  "businessName": "string",
  "industry": "string",
  "location": "string",
  "recipientEmail": "string",
  "websiteUrl": "string | null",
  "competitors": ["string", "..."],
  "targetMarketDescription": "string | null",
  "status": "queued | researching | synthesizing | writing_report | generating_pdf | sending_email | complete | failed",
  "failedStage": "string | null",   // set only when status = failed
  "errorCode": "string | null",     // set only when status = failed
  "errorMessage": "string | null",  // set only when status = failed
  "emailSent": false,               // boolean; true once a real send succeeded
  "emailError": null,               // string | null; set when the last send attempt failed (Phase 4)
  "createdAt": "ISO 8601",
  "updatedAt": "ISO 8601"
}
```

`GET /api/reports/:jobId` additionally includes:

```jsonc
"events": [
  {
    "type": "status_change | stage_ping | error",
    "fromStatus": "string | null",
    "toStatus": "string | null",
    "message": "string | null",
    "createdAt": "ISO 8601"
  }
]
```

in chronological order (full audit trail, from `job_events`).

---

## `POST /api/reports`

Submit a new report job.

### Request body

```jsonc
{
  "businessName": "string, required, non-empty",
  "industry": "string, required, non-empty",
  "location": "string, required, non-empty",
  "recipientEmail": "string, required, must match a basic email pattern",
  "websiteUrl": "string, optional, must be a valid http(s) URL if present",
  "competitors": "string[], optional",
  "targetMarketDescription": "string, optional",
  "customQuestions": "{question: string, answer: string}[], optional, 0-10 items. question required non-empty (max 300 chars); answer optional (max 1000 chars, defaults to ''). The answer is the submitter's own unverified context about their business -- never treated as a confirmed fact by the pipeline, and the report says so explicitly next to each answer."
}
```

### Responses

- **201 Created** — always returned once the job row is persisted,
  regardless of whether the pipeline trigger itself succeeded. Body is the
  job object (no `events`). Check `status`/`errorCode` in the body to see
  whether the job actually started:
  - `status: "queued"` — job persisted; will start immediately if no other
    job is active, or wait if one is (see Concurrency below).
  - `status: "failed"`, `errorCode: "n8n_unreachable"` — the job row was
    persisted but the pipeline trigger threw. (Phase 1: the stub trigger
    practically never throws; this path exists so Phase 3's real n8n HTTP
    call can fail the same way without an API-shape change.)
- **400 Bad Request** — validation failure. Body:
  ```jsonc
  { "error": "validation_failed", "fields": { "<field>": "<message>", "...": "..." } }
  ```
- **400 Bad Request** — malformed JSON body: `{ "error": "invalid_json", "message": "..." }`

### Concurrency

At most one non-terminal job runs at a time. If another job is already
active (any status other than `complete`/`failed`, including another
job still sitting in `queued`), the new job is still created with
`status: "queued"` but its runner is not started. When any job reaches
`complete` or `failed`, the oldest still-`queued` job is automatically
started.

---

## `GET /api/reports/:jobId`

Poll full status for one job.

- **200 OK** — job object + `events` (see shape above).
- **404 Not Found** — `{ "error": "not_found", "message": "No job with id <id>" }`

---

## `GET /api/reports/:jobId/pdf`

Download the generated report file.

- **200 OK** — binary file stream, `Content-Type: application/pdf`,
  `Content-Disposition: attachment; filename="insightforge-report-<id>.pdf"`.
  **Phase 4**: the file served is a real PDF generated server-side via
  Puppeteer from the pipeline's structured `reportJson` (see the internal
  callback's `result` payload below) — no longer a placeholder.
- **404 Not Found** — unknown `jobId`: `{ "error": "not_found", "message": "..." }`
- **409 Conflict** — job exists but is not yet `complete`:
  ```jsonc
  { "error": "not_ready", "message": "Job is not complete (status=<status>)", "status": "<status>" }
  ```
- **500 Internal Server Error** — job is `complete` but the file is missing
  from disk (or `pdf_path` was never recorded):
  ```jsonc
  { "error": "PDF_MISSING", "message": "..." }
  ```

---

## `GET /api/reports`

List jobs, most recent first.

### Query parameters

- `limit` — integer, default 20, clamped to `[1, 100]`.
- `offset` — integer, default 0, clamped to `>= 0`.
- `status` — optional, one of the state-machine values. Invalid value ->
  **400** `{ "error": "validation_failed", "fields": { "status": "..." } }`.

### Response — 200 OK

```jsonc
{
  "items": [ /* job objects, no events */ ],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

---

## `POST /api/reports/:jobId/resend-email`

**Real send (Phase 4)**, using `nodemailer` and the already-generated PDF at
`job.pdf_path` — no pipeline re-run. Records `email_sent`/`email_error` on
the job row exactly like the internal callback's `result` handler.

- **200 OK** — `{ "sent": boolean, "error": string | null }`. `sent: false`
  means the send attempt was made and failed (e.g. SMTP unreachable or not
  configured) — `error` explains why; this is not the same as a request
  failure.
- **404 Not Found** — unknown `jobId`.
- **409 Conflict** — job is not `complete`:
  ```jsonc
  { "error": "not_ready", "message": "Cannot resend email: job is not complete (status=<status>)", "status": "<status>" }
  ```
- **500 Internal Server Error** — `PDF_MISSING`: job is `complete` but has no
  recorded `pdf_path`, or the file is missing on disk.

---

## `POST /api/internal/reports/:jobId/callback`

**n8n -> backend only.** Not part of the public API surface — the frontend
never calls this. Guarded by a required `X-Internal-Token` header, checked
against `INTERNAL_CALLBACK_TOKEN` from the backend's environment.

Implemented for real in Phase 1 (not stubbed) even though nothing calls it
until Phase 3, because Phase 3's n8n integration depends on this contract
being correct from day one.

### Auth

- Missing header -> **401 Unauthorized**: `{ "error": "unauthorized", "message": "Missing X-Internal-Token header" }`
- Wrong token -> **403 Forbidden**: `{ "error": "forbidden", "message": "Invalid X-Internal-Token" }`

### Request body — one of three shapes, discriminated by `type`

**Progress** — advances the job to a non-terminal stage:
```jsonc
{ "type": "progress", "stage": "researching | synthesizing | writing_report | generating_pdf | sending_email", "message": "string, optional" }
```

**Result** — supplies the structured report and triggers real PDF generation
+ email delivery server-side (Phase 4; previously this carried a
pre-rendered `pdfPath`/`reportHtml` written by n8n — see docs/decisions.md
"Phase 4" entry for why that moved into the backend):
```jsonc
{
  "type": "result",
  "reportJson": {
    "businessName": "string", "industry": "string", "location": "string",
    "generatedAt": "ISO 8601", "executiveSummary": "string",
    "insufficientEvidence": "boolean",
    "findings": [{ "claim": "string", "tag": "FACT|INFERENCE|ASSUMPTION", "sourceUrl": "string?", "date": "string?" }],
    "swot": { "strengths": ["string"], "weaknesses": ["string"], "opportunities": ["string"], "threats": ["string"] },
    "recommendations": [{ "observation": "string", "evidence": "string", "interpretation": "string", "action": "string", "priority": "string", "expectedOutcome": "string", "measurement": "string" }],
    "evidenceSourceCount": "number", "rejectedSourceCount": "number", "droppedRecommendationsCount": "number"
  }
}
```
The backend validates `reportJson`'s shape, renders the HTML report
template, generates a real PDF via Puppeteer, writes it to
`backend/storage/reports/<jobId>.pdf`, transitions the job through
`sending_email` while attempting a real SMTP send, and reaches `complete`
regardless of whether the send succeeded (`email_sent`/`email_error`
reflect the outcome). A `reportJson` validation failure returns **400**; a
PDF-generation failure marks the job `failed` with
`error_code: pdf_generation_failed` and returns **500** (an email-send
failure never does either of these — see architecture doc).

**Failure** — marks the job failed:
```jsonc
{ "type": "failure", "stage": "string, required", "errorCode": "string, required", "errorMessage": "string, required" }
```

### Responses

- **200 OK** — job object (no `events`), reflecting the new state.
- **400 Bad Request** — `{ "error": "validation_failed", "fields": { ... } }` for:
  - unrecognized/missing `type`
  - `progress` with an invalid/missing `stage`
  - `result` with a missing/malformed `reportJson` (see `fields` for the exact path(s) that failed)
  - `failure` with a missing `stage`/`errorCode`/`errorMessage`
- **404 Not Found** — unknown `jobId`.
- **409 Conflict** — job is already `complete`/`failed`; the callback is
  ignored (idempotency guard against duplicate/late n8n callbacks):
  ```jsonc
  { "error": "already_terminal", "message": "Job <id> is already <status>; callback ignored", "status": "<status>" }
  ```

Both `result` and `failure` callbacks trigger the same "start the oldest
queued job" dispatch used by the stub runner and by fresh submissions, so
the single-active-job queue keeps draining regardless of whether a job
finished via the stub timer or a real callback.

---

## `GET /health`

Unchanged from Phase 0. `200 OK` — `{ "ok": true }`.

---

## Environment variables (backend)

See `backend/.env.example`. New in Phase 1: `INTERNAL_CALLBACK_TOKEN` is
**required** — the server throws a startup error and refuses to boot if it
is unset or empty (no silent default auth token). All other vars listed in
`.env.example` (`N8N_WEBHOOK_URL`, `OLLAMA_URL`, `SMTP_*`, etc.) are read by
later phases and unused by Phase 1's stub.
