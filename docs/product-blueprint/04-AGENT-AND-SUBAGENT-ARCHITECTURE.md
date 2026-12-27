# Agent and subagent architecture

The pipeline export contains staged prompts and a shared quality controller. The proposed 20-role registry describes bounded responsibilities, including two infrastructure functions. A typical run activates one Lead, one Planner, 3–7 relevant research/analysis roles, one Report Architect, one independent QA function and one supervising function. A scope-based plan may skip specialist roles if their outputs are immaterial or prohibited. Delivery runs only after publication and export.

```mermaid
flowchart TD
  T[Temporal and backend policy] --> L[A01 Lead]
  L --> P[A02 Planner]
  L --> S[A03 to A16 selected specialists]
  L --> D[A17 Report Architect]
  T --> Q[A18 Independent QA]
  Q --> H[Human reviewer on escalation]
  T --> E[A19 Delivery service]
  O[Full-system telemetry] --> W[A20 Workflow Supervisor]
  W --> T
```

## Shared contract and permission profiles

A task envelope contains `orgId, jobId, taskId, roleId, objectiveIds, questionIds, dependencyOutputRefs, evidenceBundleId, approvedToolIds, inputRevision, budgetReservationId, deadline, schemaVersion, promptVersion`. Scope is minted by the backend. Outputs contain `taskId, candidateType, schemaVersion, questionIds, structuredPayload, claimEvidenceEdges, assumptions, openIssues, coverage, usage`. Worker validates schema/reference/tenant/authorization/caps before promotion from staging to accepted output. Typed reads are filtered by job and by role. Agents communicate by revisioned outputs and issue records. Tool calls require scoped grants and deterministic policy checks.

Context tiers below: **J** is immutable job snapshot and objective; **E** is approved evidence slices with anchors, coverage and freshness; **A** is accepted analytic outputs; **D** is candidate and manifests; **O** is redacted operations telemetry. Agents use only job-scoped scratch until terminal state. Saved artifacts follow [retention](06-DATABASE-AND-DATA-DICTIONARY.md). A19 persists the delivery ledger, and A20 persists incident fingerprints and counters. No cross-tenant conversational memory. Model bands **L** lightweight JSON/classification, **R** stronger structured reasoning, **Q** independently evaluated QA, **Det** deterministic code.

## Primary roles

Metrics below are evaluation targets. A01 owns plan amendments; every shared failure is returned as an issue with code, scope and next action. A20 deals with runtime failure; A18 owns report quality.

| ID / mission and type | Inputs and dependencies; tools/context | Outputs and validation | Failure, escalation and metric |
|---|---|---|---|
| A01 Lead Contractor / Chief AI Orchestrator · AI · R | J, A02 plan, issue summaries and A18 verdict; task registry and policy preview | Proposes bounded plan, priorities and conflict-resolution requests. Backend validates DAG, scopes, cost and staffing | Over budget/cycle/conflict → request one plan repair then product reviewer; 100% plans respect budget and dependency graph |
| A02 Research Planner · AI · R | J, A01 decision brief, source catalogue; query template tool | Objective/question map with required categories, freshness and frame; coverage check for each ID | Missing scope → ask for clarification or declare default for review; 100% IDs mapped |
| A03 Market Research · AI · R | J/E from broker with statistics and methodology | Market definitions, demand and bounds with as-of/unit/region; denominators verified | No comparable measures → A01 targeted pass or gap; 95% audited claims dimensionally matched |
| A04 Competitor Intelligence · AI · R | J/E and accepted entity resolution; approved discovery and price listing tools | Competitor set, identity keys, tiers and positioning observations with dates | Brand ambiguity or stale offer → request disambiguation; ≥95% identity precision on fixture |
| A05 Customer Intelligence · AI · R | J/E, A07 aggregate if available; survey/segment dataset references | Needs, purchase behavior and persona hypotheses with sample and uncertainty | Weak segment sample → qualify and propose validation; 100% personas labeled by evidence strength |
| A06 Industry Analyst · AI · R | J/E from primary releases, industry datasets and licensed news | Trend and sector context with period and corroboration | Syndicated-only coverage → broker alternate and disclose; ≥95% trend claims have dates and scope |
| A07 Customer Sentiment · AI · L/R | J/E from permitted review aggregates; text taxonomy and aggregation tools | Themes, counts, selection and sample biases; no personal identifiers | License restriction or insufficient sample → omit quotes and flag; ≥0.85 theme agreement on labeled set |
| A08 Geographic Intelligence · AI · R | J/E with census and geographic scope; geocoder and unit normalization | Comparable geographies, coverage and location assumptions | Boundary/vintage mismatch → request corrected series; 100% geo comparisons identify geography/version |
| A09 Growth Strategist · AI · R | J/E/A from market, customer and competitor work; strategy rubric | Positioning and acquisition options with impact, cost, dependency and measurement | Unsupported upside → retain as hypothesis or remove; ≥90% pilot recommendations independently actionable |
| A10 Risk Analyst · AI · R | J/A and contradictions, evidence lookups | Ranked risks, challenged assumptions, probability rationale, mitigation and trigger | Material unresolved risk → A18 and human review; all critical risks have ownership and trigger |
| A11 Financial Intelligence · AI + deterministic calculator · R | J/E/A, user assumptions, Decimal calculator | Unit economics, break-even and cash scenarios; reproducible formula refs and currency | Input gap or nonpositive margin → show invalid break-even reason; 100% fixtures reconcile |
| A12 Pricing and Revenue Optimisation · AI · R | A04 price observations, A05 segments, A11 margin, normalized calculator | Price options, comparable units, revenue sensitivity and experiment design | Taxes/tiers/units unclear → no quantitative comparison; 100% comparisons date and normalize units |
| A13 Business Model Analyst · AI · R | A03 demand, A05 customer fit, A11 financial drivers and E | Revenue logic, feasibility assumptions, weaknesses and validation path | Core dependency unsupported → escalate to A01 and A18; all critical assumptions have tests |
| A14 Regulatory and Compliance · AI · R | J jurisdiction/activity, E official law and regulator data; date/authority resolver | Potential requirements, effective dates, jurisdiction and qualified review triggers | Ambiguity or stale authority → human review, then limitations or block; 100% material entries link primary authority |
| A15 Scenario Simulation · AI + deterministic calculator · R | A11/A12 assumptions, numeric engine, provenance | Base/upside/downside and explicit sensitivities from versioned inputs | Inconsistent inputs → A11 repair, then omit invalid scenario; 100% reruns reproduce numbers |
| A16 Opportunity Discovery · AI · R | J/E and market/customer/risk A; scoring rubric | Gaps and partnerships with weighted score, evidence, cost and validation experiment | No corroboration → keep hypothetical or drop; all scored opportunities have evidence and rubric inputs |
| A17 Report Architect · AI · R | J/E/A and answer ledger; candidate document schema | Sectioned narrative, charts, actions, evidence references; assertions cannot add evidence IDs | Missing answer or invented edge → QA rejects candidate; 100% ledger IDs round-trip |
| A18 Independent Quality Assurance · isolated AI + deterministic checks; human by exception · Q | D/E/J read-only with rubric and calculator; no authoring or delivery permission | Pass/repair/escalate/reject findings bound to candidate digest, checks claim entailment, completeness, consistency and numerics | Unsupported fact, missing answer, false citation, immaterial output or unresolved regulated issue → fail closed; zero seeded critical false accepts |
| A19 Delivery and Communication · deterministic background services · Det | D approval and PDF manifest, verified member preference, outbox, approved provider adapter | Validate and send approved message, record receipt and events; dedupe by intent | Ambiguous acknowledgment → reconcile; invalid artifact blocks send; zero duplicate automatic sends in replay suite |
| A20 Workflow Supervisor · deterministic monitoring and restricted remediation worker with optional incident summarizer · Det/L | O across API, DB, queue, n8n, model, connector, export, email, storage and infra; allowlisted ops commands | Incident, alert and bounded remediation proposal; policy checks and audit for every operation | Unknown state, repeating failures, auth/cost/security signals → on-call; detect seeded major failures within five minutes |

## On-demand library

| Owner | Subagents or controlled workers | Boundary |
|---|---|---|
| A02 | Search Query Designer, Research Coverage Checker | Draft queries and coverage intent. A18 verifies final completeness |
| A03 | Market Data Analyst, Demand Researcher | Produce source-grounded market denominators and demand signals |
| A04 | Competitor Discovery Specialist, Competitor Pricing Analyst | Observe competitor identity and listed prices; A12 owns pricing choices |
| A05 | Customer Segmentation Analyst | Propose segments; A07 owns review-theme evidence |
| A06 | Industry Trends Researcher, Source Discovery Specialist | Supply trend sources and shared discovery templates; broker executes calls |
| A07 | Customer Review Analyst | Code permitted themes; deterministic aggregation |
| A08 | Geographic Data Analyst, Location Comparison Analyst | Resolve geography and compare consistent units |
| A09 | Positioning Strategist, Acquisition Strategist | Propose options scoped to named customer segments |
| A10 | Risk Validation Specialist | Challenge assumptions; no QA release authority |
| A11 | Financial Modeller, Unit Economics Analyst, Cash Flow Analyst | Propose input models; calculator owns arithmetic |
| A12 | Pricing Analyst | Normalize and score proposals; reuse A04 observations |
| A14 | Regulatory Researcher | Primary-source retrieval; human decides escalated interpretation |
| A15 | Scenario Analyst | Choose sensitivity variables; reuse shared financial calculator |
| A16 | Opportunity Scoring Specialist | Apply versioned rubric |
| A17 | Report Data Synthesiser, Report Formatter | Produce approved data model and deterministic layout version |
| A18 | Evidence Verification Specialist, Citation Verifier, Completeness Tester, Consistency Tester | Check entailment; deterministic foreign refs, schema and counts |
| A19 | PDF Specialist, Email Delivery Specialist, Delivery Monitor | Sandbox/render, send and reconcile as deterministic workers |
| A20 | Web Extraction Specialist, Security Review Specialist | Isolated extraction admin ownership; security specialist triages telemetry and escalates to humans |

Each child inherits the parent's approved scope, has a child budget and timeout, returns typed output to the parent and has no delegation rights. Shared extraction worker runs on demand for any specialist and reports operational failures to A20.

```mermaid
sequenceDiagram
  participant T as Workflow
  participant L as Lead and Planner
  participant B as Connector broker
  participant S as Selected specialists
  participant Q as Independent QA
  T->>L: Objective and question IDs
  L-->>T: Proposed DAG and budgets
  T->>B: Validated query batches
  B-->>T: Scoped evidence and diagnostics
  par Parallel specialist activities
    T->>S: Independent tasks with evidence references
  and Coverage validation
    T->>T: Check dispositions and coverage
  end
  S-->>T: Versioned staged outputs
  T->>Q: Bound candidate and evidence
  Q-->>T: Verdict and scoped issues
```

## Models and allocation

Use `generateStructured(taskProfile, messages, outputSchema, approvedTools, limits)` returning structured output, usage, finish reason and model revision. Capture token/cost latency, cache policy and region routing without raw private content in telemetry. Separate capability tests for JSON schema, tool missing/malformed outputs, context truncation and regional retention. Keep prompts versioned and freeze model per logical attempt. One schema repair, then eligible fallback within original budget. Provider outages trip tenant/region-specific circuit, cancel or downgrade only transparent noncritical roles; independent QA may fail closed.

Default to 3 parallel provider calls per job and 10 concurrent jobs pilot-wide; throttle by provider/account quota. Standard reserve 100k input and 20k output total across model activities, 24 search queries and up to 30 extraction operations. Deep allows up to 3× subject to a separate credit quote. Agent model call default 90 s, research fan-out constrained by workflow deadline. Truncate by relevance and source diversity, with question-by-question bundles and no reduction of question IDs. Money and forecasts use deterministic arithmetic; models contextualize ranges. A18 gets candidate and evidence, not the author's hidden reasoning. QA calibration uses a distinct prompt, isolated permissions and separate approved model family where feasible.

| Candidate | Allocation and published snapshot | Gate and fallback |
|---|---|---|
| OpenAI GPT-6.1 Terra | Planning, extraction/structured analysis and drafting after benchmark; $1 input/$5 output per MTok standard, 1.05M advertised context, tool calls via Responses API. [Model specs](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | Prefer smaller chunks; test schema and region. Sonnet if policy permits |
| Anthropic Claude Sonnet 5.5 | Independent QA and harder strategic reasoning candidate, $2/$10 per MTok published, 1M context; Messages plus structured outputs. [Model specs](https://platform.claude.com/docs/en/models/sonnet-5-5/overview) | Distinct QA model and prompt, same evidence. Terra alternate only with independent QA evaluation |
| Anthropic Claude Haiku 5.5 | Classification and evidence candidate extraction, published from $0.10/$0.50 per MTok depending on route/conditions. [Model specs](https://platform.claude.com/docs/en/models/haiku-5-5/overview) | Confirm exact account rate and measured quality; use Terra for ambiguous decisions |
| Ollama Gemma 3 4B | Local dev comparison, lightweight privacy-restricted classification candidate; no per-token API fee, compute and ops still apply. [Model library](https://ollama.com/library/gemma3) · [Structured outputs](https://docs.ollama.com/capabilities/structured-outputs) | Verify tags, local hardware, licensing and schema pass rate; no automatic cloud routing when tenant forbids it |
| Google Gemini Developer API or enterprise route | Alternately benchmark low-cost extraction and long-context synthesis; free/paid tiers and rates vary by model. [Pricing](https://aistudio.google.com/docs/pricing) | Free tier content handling is unsuitable for private customer data; verify paid region, terms and quota before routing |

Public documentation confirms listed model offerings, not this project's account access or benchmark results. Larger context limits do not override application budgets. Billing forecasts use the standard token routes below the long-context surcharge threshold. Verify model revisions and regional processing in staging. See [unit economics](11-COMMERCIAL-AND-UNIT-ECONOMICS.md).
