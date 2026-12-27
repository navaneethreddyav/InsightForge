# Testing and quality strategy

## Test layers and fixtures

Prioritize deterministic fixture runs for PRs, controlled provider canaries for staging, and recorded replay with synthetic or licensed content. Vitest for TS unit and workflow activity tests, Supertest for HTTP contract tests, PostgreSQL ephemeral test DB for constraints/RLS, Temporal test environment for time-skipped retries, Testing Library and axe for components, Playwright for E2E, and k6 for load. Use stored anonymized manifests with versioned expected evidence, negative examples and known conflicts. CI receives synthetic credentials only for isolated test services.

| Suite | Coverage and failure oracle |
|---|---|
| T01 Identity and tenancy | Matrix of owner, analyst, viewer, staff and revoked member against every lookup/write/stream/download; RLS pooled-connection reset and guessed ID deny. No cross-tenant response |
| T02 Intake and UI | Forms, draft recovery, 0, 1, 5, 10 and 11 questions, ordering, duplicate submissions, profile revision and upload state. Stable IDs for all accepted questions |
| T03 Workflow | Simulate crash before/after enqueue, worker interruption, retried result commit, callback duplicates, long wait, cancellation/publication race and deployment replay. Stable state and one effect per intent |
| T04 Research connectors | Stubs for 429, temporary outage, malformed response, stale metadata, rights denied, empty result and conflicting scope. Bounded fallback and truthful diagnostics |
| T05 Evidence security | Verify fixture passage anchors, dedupe syndication, verify permission boundary, safe text handling, SSRF denial and sandbox isolation with controlled defensive fixtures |
| T06 Agent and numeric eval | Golden objective maps, structured shape, missing/tool failures, currency and unit normalization, exact decimal scenarios, unsupported citation regression, critical QA rejection. Calibrate blind human adjudication |
| T07 Report E2E | Interactive HTML and PDF parity, citation links, charts with data alternatives, 10 question answer ledger, explicit gaps, zero-evidence blocked and no unapproved version |
| T08 Delivery | Mock provider and sandbox, dropped acknowledgments, duplicate and out-of-order events, failed PDF retry, bounce and manual resend, invalid signature. One send per automatic intent, no QA-rejected report sent |
| T09 UX/accessibility | Keyboard end-to-end, focus reset, axe, screen reader checks, 320 px and desktop. Reconnect SSE, old cursor and polling; job progress visible per target |
| T10 Load and resilience | 50 API req/s, 10 concurrent standard jobs, 20-minute burst; quotas, DB pool, queue and renderer resource recovery. Validate p95 latency and predicted cost |
| T11 Privacy and security | Threat control evidence, isolation and secret scan, rights request E2E, restore with deletion ledger and staff audit. Critical/high unresolved risks block release |
| T12 Billing/admin | Verified idempotent webhook provisioning, expired/trial caps, reserve/settle/refund, failed payment grace and support replay audit |
| T13 Continuity products | Follow-up lineage, evidence freshness, monitor dedupe, authorization revoked before alert, action/KPI comparisons, opt-out feedback |
| T14 Operations | Alert instrumentation via controlled fault injection across all system layers; RTO/RPO restore exercise; runbook and authorized automated remediation |

| Scenario | Anchor questions and adversarial quality fixture | Acceptance |
|---|---|---|
| Hyderabad healthy meal subscription | Local demand evidence, CAC and operational constraints; weak municipal sources and ambiguous geography | Label estimates and missing local coverage with query and source attempt log |
| Bengaluru clothing expansion | Which comparable price bands, locations and segments? Duplicate press coverage and inconsistent price units | Preserve scope/tax/unit, merge syndication, show price effective dates |
| Local services competitor review | Where can a repair business differentiate? Review sample bias and ambiguous company names | Show observation dates, sample and unresolved identities; preserve restrictions |
| Established business pricing | What happens at +5% and +10%? Conflicting competitor prices and demand assumptions | Use reproducible arithmetic and display dated pricing contradictions |
| Startup financial viability | Which break-even volume and costs? Missing cost and nonpositive contribution | Flag invalid assumptions, reconcile best/base/worst case and avoid spurious break-even |

## Release evidence and ownership

P0 requires 100% question accounting, 100% traceable support for facts designated verified, zero silently empty reports, versioned source lists for every published report and zero duplicate auto-delivery intents under fault injection. Human QA audits source entailment on a stratified sample of at least 100 claims and reviews the entire set of critical claims. Candidate quality target ≥95% entailment agreement on the sample and zero critical unsupported claims. Report sample sizes and failure distribution. Replay all failed fixture cases through subsequent builds. Minimum staging set includes 100 workloads across the five businesses, including 30 with 10 questions and 15 with degraded providers. Live data tests record retrieval time and avoid hardcoding unstable result order.

Product owns pilot UAT and usability score, platform owns operational readiness, security signs data and network gates, research owns evidence fixtures and provider rights, and finance validates usage/revenue reconciliation. Deployment proceeds from synthetic canary to limited tenant cohort only after CI, security review and staging checkout. Test inventory maps to [requirements](14-REQUIREMENTS-TRACEABILITY-MATRIX.md). Baseline static verification is in the [audit](13-ARCHITECTURAL-DECISIONS-AND-OPEN-QUESTIONS.md).
