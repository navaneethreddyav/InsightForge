# UX and frontend specification

Use React/TypeScript, Vite, React Router and Tailwind from the existing stack. Adopt accessible primitives (Radix or React Aria after keyboard testing) in a small shared component system with semantic tokens. Prefer a focused workspace shell with breadcrumbs, a business selector and a primary New research action. Navigation is Home, Businesses, Research, Reports, then Monitoring and Actions when entitled. Account menu groups preferences and billing. Admin navigation belongs to a separate restricted entry point.

```mermaid
flowchart LR
  L[Landing] --> A[Create account or sign in]
  A --> B[Create or choose business]
  B --> Q[Configure research and questions]
  Q --> J[Live progress and recoverable failures]
  J --> R[Read approved report]
  R --> E[Inspect evidence]
  R --> D[Download or receive secure email]
  R --> F[Ask a follow-up]
  R --> M[Monitor changes and track actions]
  F --> Q
```

## Sitemap and screen contracts

Paths under `/w/:org` are tenant-scoped. Displays use authorized projections only.

| Page and path | Purpose/components | Data and interactions |
|---|---|---|
| 1 Landing `/` | Benefit, sample report, pricing entry, primary signup | Public sample data; no private report sharing. Track consented conversion |
| 2 Register/login `/auth` | Managed identity form, verification and reset | OIDC callback, safe return path, expired/denied state, invite claims |
| 3 Onboarding `/w/:org/onboarding` | Progressive profile fields and validation summary | Industry, stage, location, audience, budget and currency, objective; save/resume draft |
| 4 Research request `…/research/new` | Scope/depth, competitor seeds, optional file area and cost preview | Business revision, entitlements, scan status, retryable submit, immutable receipt |
| 5 Question builder `…/research/new#questions` | Ordered questions, count, optional assumptions | Add/remove/reorder by keyboard, max 10, field errors inline; 300 character question, 1,000 character context initially |
| 6 Progress `…/jobs/:id` | Status banner, accessible timeline, evidence count, estimate range | Snapshot and SSE; resume by sequence, show queued/degraded/cancelled; link to report or safe recovery |
| 7 Agent activity `…/jobs/:id/activity` | Filterable role activity with status and retry labels | Redacted task names, durations, status and counts; exclude internal prompts |
| 8 Report dashboard `…/reports` | Filterable list of published versions and export/delivery status | Business, date and tags; restore selection from route, paginate |
| 9 Interactive report `…/reports/:r/v/:v` | Section jump links, answer ledger, charts, assumptions, citations, actions, export | Immutable typed document; show confidence, gaps and conflicts; follow-up from section |
| 10 Evidence explorer `…/reports/:r/v/:v/evidence` | Search and filter by question, claim, publisher/date, evidence stance | Show permitted quote and context, original source and retrieval date; direct link to citation anchor |
| 11 Follow-up `…/reports/:r/v/:v/follow-up` | Preload objective and selected sections; edit assumptions and ask | Parent version and reuse preview; create child run and show version lineage |
| 12 Businesses/history `…/businesses[/:id]` | Profile list, detail, research history and versions | Search/filter, edit with concurrency check, archive and select business; history snapshots unchanged |
| 13 Monitoring `…/monitoring` | Monitors, last check, changes and schedules | Create/pause watch, set thresholds, compare old and new evidence, read stale/degraded status |
| 14 Actions/KPIs `…/actions` | Prioritised tasks, owners, target vs actual and trend | Assign/update tasks, record measured KPI and period, compare approved scenario with consented outcomes |
| 15 Notifications `…/notifications` | Inbox and delivery states | Read/ack, open related object, retry eligible email, preference controls |
| 16 Settings `…/settings` | Profile, members, locale, data controls and consent | Invite/revoke, access requests, export/delete, channel preferences, retention controls |
| 17 Billing `…/billing` | Plan summary, credits, invoices and upgrade | Hosted checkout, entitlements and grace states, pending webhook reconciliation |
| 18 Admin `/ops` | Private job triage, alerts, review queue and usage | Staff MFA, masked views, audit, approval escalation and permitted replay; review must bind candidate ID |

MVP ships pages 1–10 and 12, core settings and basic report-ready notification. Follow-up prefill can use the intake component. Advanced monitors/actions and billing get entitlement gates. See [module phases](12-PHASED-IMPLEMENTATION-ROADMAP.md).

## Interaction and implementation choices

| Area | Existing and recommendation | Alternative or transition |
|---|---|---|
| App data | Basic fetch and polling. Use TanStack Query with generated OpenAPI types. Key cache by tenant and resource version, clear on scope change or sign-out | Keep plain fetch for trivial public content; prefer query cache for reconnect and retries |
| State/forms | Local component state and separate validation. React Hook Form plus shared Zod contracts; URL for filters and tabs | Global Redux unneeded initially; durable server drafts after pilot |
| Live progress | Polling now. Authorized SSE with sequence cursors, backoff and 10 s polling fallback | WebSocket if bidirectional collaboration arrives |
| Charts | Use accessible HTML tables and limited Recharts or equivalent components, labels, summaries and responsive bounds | ECharts if later datasets require density; load chart code on report pages |
| Transfers | Constrained signed uploads to quarantine and approved downloads via authenticated API/short-lived grants | Server proxy for small files if presign adds complexity; never render untrusted uploaded HTML |
| Testing | Existing Oxlint and TypeScript. Add Vitest, Testing Library, axe and Playwright | Cross-browser Safari/Chromium/Firefox on CI release matrix |

Shared primitives include FilePicker, EvidenceCard, ClaimLink, QuestionList, EventTimeline, StatusBanner, MetricTable, VersionPicker and Empty/ErrorPanel. Use system font or Inter, high-contrast semantic tokens and stable log/metric number formatting. Support mobile 320 px through desktop with one-column form, scrollable tables plus alternative summaries, sticky action only when it does not obscure focus, and no colour-only status. Show empty, queued, preserved draft, stale, partial, insufficient evidence, billing-blocked and recoverable states explicitly. Use error summary focus on failed submit, status `aria-live` with throttled updates, normal keyboard order, reduced motion and low-bandwidth placeholders. Confirm destructive membership changes or job cancellation in a dialog with focus return. [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
