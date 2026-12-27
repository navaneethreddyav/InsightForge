# InsightForge product blueprint

Version 1.0 · 21 December 2026 · Proposed for implementation review. The baseline audit is anchored to repository commit `838d2e9`. Proposed capabilities and service targets require implementation and validation.

| Document | Reading purpose |
|---|---|
| [01 Executive summary](01-EXECUTIVE-SUMMARY.md) | Product, launch wedge, value |
| [02 Complete PRD](02-COMPLETE-PRD.md) | Scope, acceptance, report and delivery contracts |
| [03 Technical architecture](03-TECHNICAL-ARCHITECTURE.md) | Runtime components, endpoints, state and recovery |
| [04 Agent and subagent architecture](04-AGENT-AND-SUBAGENT-ARCHITECTURE.md) | Role registry, task contract, routing and quality |
| [05 Research and connectors](05-RESEARCH-AND-CONNECTOR-ARCHITECTURE.md) | Provider selection, evidence processing and rights |
| [06 Database and data dictionary](06-DATABASE-AND-DATA-DICTIONARY.md) | Persistence, tenancy, migration and retention |
| [07 UX and frontend](07-UX-AND-FRONTEND-SPECIFICATION.md) | Navigation, screens, interaction and accessibility |
| [08 Security, privacy and compliance](08-SECURITY-PRIVACY-AND-COMPLIANCE.md) | Threat controls and release obligations |
| [09 Testing and quality](09-TESTING-AND-QUALITY-STRATEGY.md) | Fixtures, metrics and release gates |
| [10 Deployment and DevOps](10-DEPLOYMENT-AND-DEVOPS-PLAN.md) | Hosting, observability and operations |
| [11 Commercial strategy](11-COMMERCIAL-AND-UNIT-ECONOMICS.md) | Tiers, cost model and experiments |
| [12 Roadmap](12-PHASED-IMPLEMENTATION-ROADMAP.md) | Dependencies and phase exit criteria |
| [13 Decisions and repository audit](13-ARCHITECTURAL-DECISIONS-AND-OPEN-QUESTIONS.md) | Verified baseline, ADRs and approval topics |
| [14 Requirements traceability](14-REQUIREMENTS-TRACEABILITY-MATRIX.md) | Requirements, components and planned tests |

Start with 01, 13 and 02. Implement using 03–10, sequence with 12 and verify against 14. P0 is essential for a reliable MVP, P1 is important for commercial production, P2 is advanced, and P3 is future expansion. All prices are planning snapshots or explicit assumptions, in USD unless specified. Provider contracts, regions, prices and quotas require account-level confirmation before procurement.

## Review record

| Perspective | Checked and resolved | Remains to validate |
|---|---|---|
| Product | All 18 areas mapped to MVP or phased scope, all questions require dispositions, and unusable runs show a diagnostic | Local relevance and usefulness with early customers |
| Principal architecture | API is authoritative, Temporal owns durable scheduling, state transitions include export and cancellation, data schema supplies stable evidence refs | Provider integration and migration rehearsal |
| AI systems | 20 roles, 33 on-demand specialists or workers, selected fan-out, independent QA and bounded budgets | Entailment calibration, structured-output pass rate and latency |
| Security | No public internal infrastructure route, scoped tenancy and tool authority, rights checks and delivery gating | Account-level contracts, region proof and security release testing |
| Commercial | Quotas, credits and ledgers align with async execution. Unit costs expose fixed-cost and utilization sensitivity | Actual paid rates, willingness to pay and support workload |
