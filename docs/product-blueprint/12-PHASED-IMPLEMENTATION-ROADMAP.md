# Phased implementation roadmap

Complexity is relative workload: S ≤1 team-week, M 2–4, L 5–8 and XL 9–14 estimated engineering team-weeks including tests. These are workload bands for planning, contingent on team composition, accounts, legal review and quality evidence. Work can overlap when interfaces are stable. Procurement and research validation start immediately.

```mermaid
flowchart LR
  P0[0 Audit] --> P1[1 Research reliability]
  P1 --> P2[2 Core architecture]
  P2 --> P3[3 Agent intelligence]
  P2 --> P4[4 Connector ecosystem]
  P3 --> P5[5 Customer experience]
  P4 --> P5
  P3 --> P6[6 Business intelligence]
  P5 --> P7[7 Continuous intelligence]
  P6 --> P7
  P5 --> P8[8 Production readiness]
  P8 --> P9[9 Commercial launch]
  P6 -.-> P9
```

| Phase and goal | Deliverables and technical prerequisites | Exit criteria | Complexity, leading dependency and risk |
|---|---|---|---|
| 0 Baseline validation | Inventory, git context, static validation, reproducible fixture plan and change boundaries | Actual versus proposed reviewed; runtime gaps and proof steps recorded | S. This blueprint supplies baseline; Ollama unavailable for current smoke test |
| 1 Research reliability | Golden business fixtures, target question IDs, normalized evidence and source anchors, explicit gap result and quality regression checks. Validate prototype pipeline behavior privately | Questions 0–10 account for all dispositions; no claimed fact uncited; keyword/location corpus validated against human baseline | L. Fixture/rights work first; local market evidence may remain sparse |
| 2 Core architecture | OIDC, org-scoped v1 APIs, Postgres/RLS, object storage, worker commands, Temporal and outbox; migration rehearsal | Tenant isolation, duplicate/restart/cancel tests and replay pass; counts/digests verified for eligible legacy import | XL. Schema and auth before real tenant data; migration provenance risks |
| 3 Agent intelligence | Role registry and scopes, task envelopes, model gateway, selected specialists, independent QA and human review | Budgeted run activates 3–7 selected specialists, can repair once, QA rejection blocks publication and tool permissions fail closed | L. Depends on phase 2 contracts and model eval; provider variance |
| 4 Connector ecosystem | Brave and Tavily adapters, rights-controlled extraction, OGD/RBI/statistics, freshness, source dedupe, operational telemetry | Second provider path and official-source corpus survive synthetic first-provider outage; scope/rights verified | L. Depends on phase 1 fixtures and broker contract; policy/account terms |
| 5 Customer experience | Onboarding, business list, intake, SSE progress, activity, report, citations, PDF, opt-in delivery and follow-up entry | UAT flows, keyboard, 10-question trace, export repair and safe resend pass | L. Requires 2–4 outputs; report UX and citation usability |
| 6 Business intelligence | Deterministic unit economics, pricing, geo, opportunity, risk and scenario components | Five business fixture sets reconcile assumptions, dates, currency, bounds and math | L. Core version may ship with estimates and scoped sections; advanced versions depend on data coverage |
| 7 Continuous intelligence | Scheduled monitors, change baselines, deduped alerts, action/KPI tracking and opt-in outcome evaluation | Correct alert on confirmed delta, no duplicate event or subscription abuse; outcomes reproduce original baseline | XL. Depends on 5/6 and ongoing rights; noisy alerts or support burden |
| 8 Production readiness | AWS staging/hardening, CI/CD, observability and on-call, security/legal review, recovery and full quality/load tests | P0/P1 gates pass; RPO/RTO exercised and provider access confirmed; no unresolved critical security issues | L. Starts alongside phase 2; finale after core experience; procurement and security gates |
| 9 Commercial launch | Hosted checkout, usage plans, trial controls, support, contracts, sales channel tests and staged rollout | Payment reconciliation, stable positive target contribution pilot, reference cohorts and launch approval | L. Depends on 8 and scope of phase 6 promised; phase 7 separately gated; tax and recurring billing readiness |

Critical path is 0 → 1 → 2 → slower of 3/4 → 5 → 8 → 9. Development of core analysis can overlap with 4/5; dependencies for licensed sources and human review may move the critical path. Phase 6 features are launch gated only where sold. Phase 7 can follow launch. Keep post-launch P2/P3 work behind entitlements and rights approval. See [traceability](14-REQUIREMENTS-TRACEABILITY-MATRIX.md).
