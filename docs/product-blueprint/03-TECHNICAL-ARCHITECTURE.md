# Technical architecture

## System and responsibilities

```mermaid
flowchart LR
  U[Browser] --> Edge[CDN and application gateway]
  Edge --> SPA[React static app]
  Edge --> API[Express v1 authoritative API]
  API --> IDP[OIDC provider]
  API --> DB[(PostgreSQL)]
  API --> O[Private object store]
  DB --> R[Outbox relay]
  R --> T[Temporal]
  T --> W[Research and analysis workers]
  W --> C[Research connector broker]
  W --> M[Model gateway]
  W --> DB
  T --> E[Export and delivery workers]
  E --> O
  E --> Mail[Email provider]
  API --> Tele[Telemetry]
  W --> Tele
  E --> Tele
  T --> Tele
```

Express owns policy, membership, quotas, state-transition guards, publication and delivery authorization. Workers call a shared typed command layer with workload identity, job scope and restricted DB roles. Temporal owns durable sequencing, timers, signals, workflow replay and task queues. An agent produces structured proposals within one activity, and a validator commits them via the command layer. No agent receives storage, network or payment credentials.

| Area | Existing | Recommended and reason | Alternative and migration |
|---|---|---|---|
| Runtime | Node, Express 4, TS | Supported Node LTS and tested Express release; modular monolith limits boundary overhead | Fastify can replace transport behind commands after load evidence. Add Zod/OpenAPI and retire legacy router after cutover |
| Data | better-sqlite3 and disk | PostgreSQL transactions, SQL migrations, `pg` with typed query layer; private S3 artifacts and lifecycle | Prisma reduces boilerplate; ensure transaction-local RLS context. Migrate via manifest |
| Identity | Internal token | OIDC authorization code + PKCE, encrypted server-side session state or opaque server-side session identifier; team membership stays in PostgreSQL | Cognito first candidate, Auth0 for org UX; benchmark identity region and invite UX |
| Events | Polling | Persist monotonic job events and serve SSE; use polling on reconnect failure | WebSocket adds unnecessary bidirectional state |
| Background | n8n callbacks | Temporal TypeScript activities, separate task queues by resource class; no second scheduler | Backend leases + PostgreSQL, BullMQ/Redis, AWS Step Functions; see below |
| PDF | Puppeteer via callback | Retain Chromium render logic as isolated job; preserve typed data and artifact versions | Playwright Chromium if browser tooling standardization pays off. No remote resources in render |
| Email | Nodemailer/Gmail SMTP | Approved deterministic delivery adapter, Resend pilot, SES after provider evaluation | SendGrid or contracted SMTP; switch only with ambiguity controls |
| Billing | None | Hosted PSP checkout (Razorpay India candidate); authorize using entitlement projection and verified webhooks | Stripe subject to India onboarding; dual adapters justified after cross-border demand |
| Limits | Single global job | Transactional tenant credit reservation, tenant concurrency, gateway throttle; add distributed token bucket only as needed | Redis limiter when gateway/DB prove insufficient |

Reference behavior and current terms. [Temporal TypeScript SDK](https://github.com/temporalio/sdk-typescript) · [n8n licensing](https://docs.n8n.io/sustainable-use-license/) · [Temporal pricing](https://temporal.io/pricing).

## Interface and trust

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant P as Postgres
  participant T as Temporal
  B->>A: Submit with idempotency key
  A->>P: Commit snapshot, reservation, job, event and outbox
  A-->>B: 202 with job location
  P-->>T: Outbox relay starts stable workflow ID
  B->>A: Open status event stream with cursor
  T->>P: Scoped activity commits stage and event
  A-->>B: Replay committed events and stream progress
  B->>A: Request approved report version
  A-->>B: Authorized structured report
```

All customer endpoints use `/api/v1`; paths below are relative. Workspace ID is explicit, membership is rechecked, cross-tenant rows appear as 404. Authenticate event streams and reopen if membership changes. Profile updates use ETags and If-Match. Lists use opaque keyset cursors, maximum 100. Problem responses have `type, title, status, code, requestId, fieldErrors[]`; no raw provider bodies. Return 400 for malformed JSON, 401/403 for identity/role failure, 409 for conflicting request or transition, 413 size, 422 field validation and 429 with Retry-After for throttling.

| Methods and path | Required contract |
|---|---|
| GET `/me`; GET/POST `/orgs`; GET/POST/DELETE `/orgs/{o}/members` | Current profile, org membership, invite, revoke. Owner transfer explicit; preserve last owner |
| GET/POST/PATCH/DELETE `/orgs/{o}/businesses[/{b}]` | Cursor list, create and edit profile, revoke/archive; snapshots survive permitted business edits |
| POST `/orgs/{o}/uploads`; GET `/orgs/{o}/uploads/{u}` | Issue one constrained upload slot and return scan state; attach only accepted version |
| POST `/orgs/{o}/research-requests` | Requires Idempotency-Key, business ID, objective, ordered questions, scope, depth and file IDs; reserve units and return 202 with job location |
| GET `/orgs/{o}/jobs[/{j}]`; GET `/orgs/{o}/jobs/{j}/events` | Snapshot, current stage and degraded status; SSE with Last-Event-ID, 20 s heartbeat, close on terminal state; cursor expiry requests full refresh |
| POST `/orgs/{o}/jobs/{j}/cancel`; POST `/orgs/{o}/jobs/{j}/reruns` | Owner/analyst changes; repeat cancel returns existing state; rerun creates linked job and new reservation |
| GET `/orgs/{o}/reports[/{r}]`; GET `/orgs/{o}/reports/{r}/versions/{v}` | Immutable typed document, status and section references |
| GET `…/versions/{v}/evidence`; GET `…/versions/{v}/exports/pdf` | Filter by claim/question ID, policy-filtered passages and sources; stream or grant short-lived authorized download |
| POST `…/versions/{v}/deliveries`; GET `…/deliveries/{d}` | Records explicit resend intent and verified recipient; delivery state separate from report |
| POST `…/versions/{v}/follow-ups` | Child request with parent version, new questions or selected section/assumption changes |
| GET/POST/PATCH `/orgs/{o}/monitors[/{m}]`; GET `…/{m}/events` | Phase 7 alert subscriptions, schedule, delta and evidence |
| GET/PATCH `/orgs/{o}/actions[/{a}]`; POST `…/{a}/kpi-measurements` | Record tasks and measured outcomes, membership role required |
| GET/PATCH `/orgs/{o}/notifications`; GET `/orgs/{o}/usage`; POST `/orgs/{o}/billing/checkout` | Read/ack notifications, reconciled entitlements and hosted checkout |
| POST `/webhooks/{provider}` | Dedicated handlers, raw-body signature, replay/event dedupe and eventual reconciliation |
| Private review and ops routes | Separate identity and gateway, job approval/rejection, masked telemetry, eligible replay, quarantine and audited support actions |

On intake, canonicalize and fingerprint the validated request (tenant, route and payload), lock credit balance, insert reservation, immutable snapshot, job row and outbox in one transaction. Same key/body returns original result, changed body yields 409. Idempotency key retention initially 7 days. Relay retries independently and treats existing workflow ID as success. Business events and guarded state transition commit together. Cursor payload never includes prompts or private provider details.

## Workflow

```mermaid
flowchart TD
  Q[Queued] --> P[Planning]
  P --> R[Researching]
  R --> A[Analysing]
  A --> D[Drafting]
  D --> V[Reviewing]
  V -->|Bounded repair| R
  V -->|Material uncertainty| H[Awaiting review]
  H --> V
  V -->|Approved| PUB[Publish HTML]
  PUB --> X[Export validated PDF]
  X --> C[Complete]
  X -->|Attempts exhausted| CF[Complete with export failed]
  C --> E[Independent delivery state]
  V --> F[Failed with diagnostics]
```

State is `queued, planning, researching, analysing, drafting, reviewing, awaiting_review, exporting, complete, failed, cancelled`. Approved publication and transition to exporting share one transaction. Export state is `pending, ready, failed`; complete with failed export shows HTML and supports authorized export-only repair. Sending requires PDF ready. Cancel is accepted through review until publication wins the compare-and-swap; later requests return conflict. Prepublication cancellation marks intent, stops pending activities, discards late writes, releases unused reserves and transitions after reconciliation. Failed stage records `stage, code, recoverability, attempt`, without exposing raw provider errors.

Activities use work identity `job/step/inputRevision`. Checkpoints reference immutable rows/object metadata. Postgres unique constraints and optimistic versions prevent stale commits. No prompts or provider bodies in Temporal history. Retry transient network, 429 and 5xx only, respect Retry-After, jitter initial 2 s up to 60 s, max 3 attempts by default. Unknown external commits reconcile before retry. Schema repair once with original evidence and field errors. Hard failures include denied rights, invalid inputs, missing authorization and budget exhaustion. Planned total deadlines 15 min standard, 35 min deep, plus 24 h human-review hold. Failed tasks create a restricted incident record with input references, attempt count and replay eligibility. Workers heartbeat long activities and reconcile stale checkpoints. All reruns reference original attempt and reuse prior artifacts only if scope, policy and freshness match.

n8n remains a private transition harness or later internal notification automation after license review. Do not expose the editor or let webhook events authorize data changes. Postgres queue/BullMQ can schedule tasks but would require hand-built replay and human wait semantics. Step Functions is viable for AWS-centric teams willing to absorb state transition design and limits. LangGraph is suitable for agent-local reasoning graphs; CrewAI is suitable for role experiments; neither is a required second orchestrator. Canary compare structured results without sending duplicate mail or charging twice.

See [agent contracts](04-AGENT-AND-SUBAGENT-ARCHITECTURE.md), [data model](06-DATABASE-AND-DATA-DICTIONARY.md) and [deployment](10-DEPLOYMENT-AND-DEVOPS-PLAN.md).
