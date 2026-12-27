# Architectural decisions and repository audit

## Audit scope and verification

Inspected the source tree, dependency manifests, workflows and tracked documentation under the local InsightForge repository. History begins at `f67904c`, followed by fabrication fixes (`bfea182`, `9a06022`), question support (`d4d3a76`), prompt budget fixes (`ea10aee`), performance measurements (`d52cd7a`), live research changes (`a55d2d8`), insufficient-evidence diagnostics (`f5e2057`) and SMTP connectivity handling (`838d2e9`). There were pre-existing untracked tunnel binaries, a tunnel script and root npm artifacts. They are outside the tracked application release baseline and were neither executed nor changed.

Backend TypeScript and the frontend app TypeScript checks exited 0 using installed dependencies with no emitted output. Frontend Oxlint exited 0. SQLite DDL executed in memory, creating the two application tables. All three n8n exports parsed and node connections resolved. A synthetic fixture exercised backend validation with 0, 1, 5, 10 and 11 questions, verified the expected boundary, validated report JSON, rendered the question in HTML and generated a nonempty PDF with the existing sandboxed Puppeteer path. Local `ollama list` returned a connection failure, so installed models could not be inventoried. Export active flags are metadata. No live pipeline, public tunnel, SMTP delivery or paid calls were executed. Historical measurements in the repository’s `docs/performance.md` describe an M2 with 8 GB RAM: 2–3 min for no-evidence paths, 6–11 min for evidence with no questions, 10–44 min for five questions. They are historical observations with small samples, not release SLOs.

| Component | Current implementation | Status | Problem | Proposed improvement |
|---|---|---|---|---|
| Frontend compilation | React 19, TS, Vite, Tailwind 4, React Router, Oxlint | Implemented and verified | Static checks cover compilation and lint only | Keep stack; add browser and accessibility tests |
| App UX | New report, history, polled job detail, email resend and PDF actions; `frontend/src/App.tsx` and pages | Implemented but not verified | No workspace, evidence interface or interactive report | Tenant routes, SSE, structured report |
| Intake and custom questions | Mirrored validation, 10 pairs of question and optional user answer; backend validation and n8n QuestionAnswers stage | Partially implemented | Legacy user answer can be confused with researched answer; no stable question/evidence relationship | Immutable IDs and typed dispositions |
| HTTP surface | Express 4 and TS; POST/GET `/api/reports`, GET `/api/reports/:jobId` and its `/pdf`, POST its `/resend-email`, POST `/api/internal/reports/:jobId/callback`, GET `/health` | Implemented but not verified | Public app routes lack caller identity and tenant authorization | Versioned routes and private worker interface |
| Persistence DDL | better-sqlite3, WAL, `report_jobs`, `job_events`, local report directory; schema at startup | Implemented and verified | DDL only verified; jobs and event rows lack tenancy, evidence and migration history | PostgreSQL, migrations, object storage |
| Execution | Single active job, queued rows, webhook callback, next-job dispatch, loopback server | Partially implemented | Process loss, concurrent callbacks and ambiguous triggers can leave or duplicate work | Temporal plus transactional state and idempotency |
| n8n | Pipeline, safe Ollama callable with JSON repair, error workflow | Implemented but not verified | Imported node IDs, runtime configuration and retries unverified | Transition with fixtures; remove from core path |
| Research | DDG HTML, Wikipedia search, Google News RSS, submitted/discovered URLs, extraction, source IDs, filtering and diagnostics | Partially implemented | Fragile search and coverage; no provider contracts or persisted normalized evidence | Contracted multi-provider layer and append-only provenance |
| Fetch controls | URL classification and DoH A-record checks before fetch; workflow code | Partially implemented | Requires proof of enforcement at connection and redirect boundaries | Private, isolated, policy-enforced fetch broker |
| Models | Configurable Ollama endpoint/model; export defaults to `gemma3:4b`, local Ollama executable | Implemented but not verified | Endpoint unreachable during audit; throughput and tags unknown | Typed provider router with evaluated task profiles |
| Agent prompts and QA | Planner, Synthesizer, Analyst, Strategy, executive summary, QuestionAnswers and workflow Quality Controller | Partially implemented | Structural and evidence heuristics share the pipeline; no independent claim gate or role registry | Separate restricted QA and schema-based contracts |
| Developer agent definitions | `.claude/agents/` holds contributor role prompts | Implemented but not verified | These are repository authoring aids | Treat runtime roles as a separately versioned registry |
| Report renderer | JSON validation, escaped HTML template and sandboxed Puppeteer | Implemented and verified | Synthetic render only; no approved immutable version or structured evidence graph | Same render input for app and print; isolated export worker |
| PDF integration | Callback writes local PDF, report route downloads it | Implemented but not verified | File persistence and delivery not exercised end to end | Versioned object manifest and authorized download |
| Email | Nodemailer SMTP with connection handling, attachment, resend, send/error fields | Implemented but not verified | SMTP result is provider acceptance at best; no durable idempotency or provider feedback ledger | Deterministic email worker with verified events |
| Auth and organisations | Internal callback token only | Not implemented | Public lookup/list/download/resend have no tenant identity | Managed OIDC, membership checks and RLS |
| Environment | Example file, ignored local configuration, backend env loader, Vite proxy and n8n configuration | Implemented but not verified | No production secret rotation or environment isolation demonstrated | Secret manager and environment-specific service identities |
| Test automation | Static scripts, documentation of manual checks and SMTP-related dev dependencies | Partially implemented | No tracked executable test suite or CI found | Fixture, integration and E2E gates |
| Deployment | Local-first runbook and measured performance docs; no tracked IaC or CI/CD | Partially implemented | Local Mac and optional tunnels do not meet tenancy or recovery goals | Managed private cloud deployment |
| Monitoring, billing, action tracking | Job events and n8n failures only | Not implemented | No customer modules or full-system supervision | Roadmap phases 6–9 |
| Production residency and rights | No deployment contract or sourcing registry evidenced | Requires architectural decision | Jurisdiction and provider permissions affect architecture | Close OQ-01–03 before commercial data is enabled |

## Decision records

| ADR | Existing | Proposed and rationale | Alternative and trade-off | Migration or revisit |
|---|---|---|---|---|
| ADR-01 | React/Vite SPA | Keep SPA and serve behind one origin; private dashboard dominates | Next.js helps SEO/SSR but adds a server surface and little benefit to private reports | Add separate marketing prerender when conversion requires it |
| ADR-02 | Express and duplicated DTO validation | Modular Express/TypeScript, Zod, OpenAPI; low rewrite cost | Fastify offers schema-first hooks; NestJS imposes broader conventions | Add v1 modules beside prototype and retire legacy public mounts |
| ADR-03 | SQLite and filesystem | Managed PostgreSQL/RLS and private S3-compatible objects; transaction and tenancy support | SQLite suits local fixtures; document stores weaken relational guarantees | Import only ownership-mapped legacy records |
| ADR-04 | n8n owns execution | Temporal TypeScript for one durable execution history; backend/Postgres owns policy and public state | DB queue lower initial cost; custom leases and replay increase operational burden | Fixture parity, shadow runs without effects, drain then switch |
| ADR-05 | Gemma 3 4B and single provider | Provider-neutral router, budget and allowed routes per task | Single hosted model simpler; outages and quality regressions become coupled | Evaluate frozen fixture suite before enabling fallback |
| ADR-06 | Partial source grounding | Preserved evidence and independent QA are release prerequisites | Text-only RAG faster to ship but loses lineage and reproducibility | Backfill safely where provenance exists; flag legacy artifacts |
| ADR-07 | Attachment via SMTP | Authenticated report links via Resend; SES alternate after reconciliation review | SMTP stays useful for development sink; limited production signals | Remove SMTP automatic fallback for ambiguous sends |
| ADR-08 | Local Mac runs all components | AWS managed private runtime, DB and object storage; Temporal Cloud if eligible | Render fast for pilots; AWS offers stronger network and region control | Deploy staging first; verify cross-region transfers |
| ADR-09 | No identity or payment | Managed OIDC and hosted checkout; backend retains organisation entitlements | Self-managed passwords and payment capture increase liability | Select identity and PSP during launch procurement |

## Decision owners and closure

| ID | Question | Owner and evidence needed | Deadline |
|---|---|---|---|
| OQ-01 | Are Indian or other contractual residency constraints required across auth, models, email and Temporal? | Privacy + platform inventory and regional/transfer approvals; keep sensitive routes disabled if unmet | Before external staging data |
| OQ-02 | Can Brave, Tavily and extraction partners support required citation storage and commercial display? | Research + counsel obtain plan-specific rights in writing and run rate/corpus test | Before paid provider enablement |
| OQ-03 | Will local data quality support India-first launch in both cities? | Product + research benchmark against primary-source human corpus | Phase 1 exit |
| OQ-04 | Which OIDC vendor and PSP meet entity, recurring payment and regional terms? | Security + finance obtain sandbox evidence and legal/tax review | Before launch |
| OQ-05 | Are speed, full cost and human QA workload acceptable? | Product + ops measure 100 representative staging workloads before pricing | Before commercial commitment |
| OQ-06 | Which historical artifacts have provable ownership and permission for import? | Data owner reconciles manifest and documents deletion/exclusion | Before migration |
| OQ-07 | Which upload formats and languages have sufficient extraction and accessibility quality? | Product + QA evaluate PDF/TXT English baseline and regional-language corpus | Before feature enablement |
| OQ-08 | What disclosure or reviewer qualifications are required for high-stakes content? | Counsel + product set locales, escalation and exclusions | Before enabling regulated modules |
