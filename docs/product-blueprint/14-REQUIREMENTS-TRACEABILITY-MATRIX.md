# Requirements traceability matrix

Acceptance and test ownership are proposed. Test identifiers refer to planned suites in the [testing strategy](09-TESTING-AND-QUALITY-STRATEGY.md). Dependencies identify key work precedences; P0 reliable MVP, P1 production launch, P2 advanced, P3 future.

| ID | Requirement | Priority | Responsible component | Dependencies | Acceptance | Tests |
|---|---|---|---|---|---|---|
| IF-01 | Identity and tenant roles | P0 | OIDC/API/Postgres | ADR-09/03 | Revocation and cross-org access denied across all surfaces | T01 T11 |
| IF-02 | Profile and immutable job context | P0 | Business module | IF-01 | Profile changes leave historical request snapshot intact | T02 |
| IF-03 | Submit and account for 0–10 ordered questions, objectives and depth | P0 | Intake/Planner/report | IF-02 | 11 rejected, stable ID for each valid question, quote before start | T02 T06 T07 |
| IF-04 | Upload optional documents | P1 | Quarantine pipeline | IF-01 IF-20 | Clean PDF/TXT attaches, unsupported content stays quarantined | T02 T05 |
| IF-05 | Durable execution, replay, deadlines, cancellation | P0 | API/Temporal | IF-01 IF-03 | One job per same key, safe restart and cancellation fence | T03 |
| IF-06 | Live progress, agent statuses and retries | P0 | Events/SPA | IF-05 | SSE resumes by cursor and meets stage freshness target | T09 T10 |
| IF-07 | Multiple provider and primary-source discovery | P0 | Broker and source adapters | IF-03 IF-20 | Alternate path after outage; primary-source scope explicit | T04 |
| IF-08 | Traceable immutable evidence, rights and typed claims | P0 | Evidence service | IF-07 | Correct anchors and date, policy and dedupe validated | T04 T05 T07 |
| IF-09 | Bounded role activation, model routing and budgets | P0 | Agent runtime | IF-05 IF-08 | Scoped worker contracts, per-run spend limit, bounded fallback | T03 T06 T10 |
| IF-10 | Independent QA and applicable human review | P0 | QA/Review API | IF-08 IF-09 | Invalid facts and omitted questions block exact candidate | T06 T07 T08 |
| IF-11 | Interactive, versioned approved report with all answers | P0 | Report service/SPA | IF-03 IF-08 IF-10 | Accurate answers or explained insufficiency, usable report, QA-bound version | T07 T09 |
| IF-12 | Evidence explorer, conflicts and chart context | P0 | Report projections/SPA | IF-08 IF-11 | Users locate permitted source and rationale in context | T07 T09 |
| IF-13 | Safe PDF export | P0 | Render worker/artifacts | IF-11 IF-20 | Same approved version and charts/tables; eligible export recovery | T07 T08 |
| IF-14 | Secure opt-in email, retry and reconciliation | P0 | Delivery ledger and adapter | IF-01 IF-10 IF-13 | One automatic intent, verified receipt signals, QA-rejected version unsendable | T08 |
| IF-15 | Follow-up and selective reruns | P1 | Intake/Workflow/SPA | IF-05 IF-11 | Linked new report version with scoped assumptions and revalidated evidence | T03 T13 |
| IF-16 | Monitoring and significant-change alerts | P2 | Schedules/broker/notifications | IF-07 IF-14 | Compare dated observations and send one eligible alert per material change | T13 |
| IF-17 | Actions, KPIs and feedback from outcomes | P2 | Action module | IF-01 IF-11 IF-21 | Compare baseline with verified period actual and enforce opt-in feedback | T13 |
| IF-18 | Usage, trial, billing and hosted checkout | P1 | Entitlements/PSP | IF-01 IF-05 | Idempotent reserve/settle and verified webhook reconciliation | T03 T12 |
| IF-19 | Support, approval and audited administration | P1 | Private ops and audit | IF-01 IF-10 IF-22 | Staff sees masked jobs, permissioned replay, release approval is auditable | T11 T12 T14 |
| IF-20 | Security boundaries, SSRF and injection controls | P0 | Gateway/broker/renderer | IF-01 | Private infrastructure unreachable from user and model contexts; prohibited data stays isolated | T01 T05 T11 |
| IF-21 | Privacy rights, retention, transfer and deletion | P1 | Governance/data services | IF-01 IF-08 IF-20 | End-to-end access/export/deletion, contracts and restore respected | T11 T14 |
| IF-22 | Availability, observability, supervisor and recovery | P1 | Platform/ops | IF-05 IF-20 | SLOs measured, fault alerts within target, RPO/RTO demonstrated | T10 T14 |
| IF-23 | Mobile, accessible interface | P0 | Frontend | IF-03 IF-06 IF-11 | Intake and evidence flows keyboard-accessible and meet WCAG 2.2 AA gates | T02 T07 T09 |
| IF-24 | Pricing, financial and scenario intelligence | P1 | A08–A16/data calculator | IF-08 IF-09 | Inputs and numbers are scoped, reproducible, dated and qualified | T06 T07 |
| IF-25 | Commercial research scale and enterprise isolation | P3 | Product/platform/sales | IF-18 IF-21 IF-22 | Agreed contract constraints and personalized support cost model verified | T10 T11 T12 |
