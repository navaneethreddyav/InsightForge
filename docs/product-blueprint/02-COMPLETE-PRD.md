# Complete product requirements

## Scope, actors and success

Owners set decision objectives, approve workspace membership, buy credits and govern business data. Analysts submit research and record outcomes. Viewers read approved reports. Staff reviewers approve escalated cases through a private interface. Support can see masked operational records under audited permissions. Platform ops owns the release and incident response. Baseline limitations are detailed in the [repository audit](13-ARCHITECTURAL-DECISIONS-AND-OPEN-QUESTIONS.md).

| Module | MVP and acceptance | Later stage |
|---|---|---|
| Onboarding (IF-01, 02) | As a founder, verify identity, create an organisation and save a business with name, industry, location, stage, audience, objectives and optional budget/currency. Return to the last profile without re-entry | Invitations, templates, multiple locale variants, enterprise SSO |
| Configuration (IF-03, 04) | Draft objectives, choose country/region/city, depth, seed competitors and 0–10 ordered questions. Preview credits and reuse profile. Save a stable snapshot and immediately display a receipt | Private uploads after scanning gate, extra research packs, shared drafts |
| Research execution (IF-05–10) | As an analyst, observe stages, specialist statuses, source counts, retry and quality states. Cancel until publish. See a calculated ETA range only with enough stage data | Priority queue, scheduled runs, reviewer collaboration |
| Intelligence report (IF-11–14) | As an owner, inspect versioned report, citations and answer ledger in browser and PDF, and opt in to secure email. Each question has an explicit outcome | Comparative views, richer charts, private distribution, export formats |
| Follow-up (IF-15) | Entry point links to new research with the same business and parent version; source context is re-evaluated | Section reruns, compare assumptions, inherited evidence mapped per child version; no history rewrite |
| Continuous intelligence (IF-16) | On-demand rerun from history | Licensed monitoring of specific competitors, prices, market changes and industry; digest or alert on verified material changes |
| Execution tracking (IF-17) | Report suggests priority, named role, next step, timeframe and proposed KPI | Assign owners, track milestones, KPI target vs. actual, evidence of outcome and user-approved feedback |
| Admin and monetisation (IF-18–23) | Restricted operational lookup, trial credit caps, consent settings, alerting and metering | Paid subscriptions, invoices, quotas, support views, staff workflow and enterprise controls |

Report success is measured by answer disposition completeness, verified-claim evidence coverage, percentage of useful decisions, time to publication, cost per approved report, report reuse and monitored outcome completion. No published report depends on a single custom input field or a specific model name.

## Report schema and review

A version declares schema version, locale, currency, profile snapshot, objective IDs, limitations, methodologies, timestamps, coverage status, sections, claim IDs, citations, charts with table equivalents, assumptions and recommendations. Include executive summary, business understanding, market, competitors, customers, industry, financial assessment, pricing, opportunities, risks, recommendations, scenarios, answer ledger, action plan, methodology and sources. Each section is `complete, partial, insufficient, not_applicable`; non-complete has reason and impact. A shorter report with explicitly defined omissions is acceptable only after the gate below. Reports with zero decision-useful validated findings fail review and surface a research diagnostic in the job detail. If usable findings support other objectives, publish a limitations-aware report with individually flagged gaps after QA.

For each question persist `questionId, questionText, status, response, claimIds[], investigatedCategories[], attemptedQueryIds[], missingEvidence, reasonCode, suggestedNextStep`. Answered questions require a direct response and traceable support, with uncertainty where warranted. Insufficient outcomes identify attempted avenues and what was absent, stale, restricted or contradictory. Original user answers are context and label as user-provided assumptions unless independently substantiated.

Every externally verified factual statement has a claim and one or more evidence links with passage anchors. Estimates include formula, input provenance, currency and time range. Hypotheses state validation conditions. Contradictions link the competing records and explain an adjudication or remain explicitly unresolved. Confidence uses transparent high/medium/low bands tied to scope, source independence and relevance. Charts are derived from approved data with provenance and time/unit labels.

Publication requires stable question coverage; no dangling or unauthorized citations; correct numerical reconciliation; independent QA pass on the exact candidate; human approval for configured cases; and an immutable approved report version. On edit or evidence change, create a new candidate and rerun QA. HTML and PDF use the same approved model. PDF gate checks parseability, expected page and section coverage, citation links, type, bytes, job/version association and required text. Broken export leaves approved HTML available, surfaces a retry and blocks delivery until PDF is ready.

## Delivery

```mermaid
flowchart LR
  QA[QA and required human approval] --> V[Immutable approved version]
  V --> H[Interactive report]
  V --> P[Sandboxed PDF render]
  P --> C[Validate content and manifest]
  C --> S[Private PDF storage]
  S --> O[Delivery outbox after preference check]
  O --> M[Deterministic email adapter]
  M --> W[Verified provider events]
  W --> L[Delivery ledger and alerts]
```

Send a link to the authenticated version page after report approval and export validation. Sending requires a verified recipient, current membership and opted-in delivery. Keep attachment support out of the standard launch path. Delivery unique key is version + recipient + channel + intent; one automatic intent, independent explicit resends subject to role, rate limit, verified address and audit. Outbox record and row creation are atomic. Events move through queued, sending, accepted, delivered, bounced, suppressed, failed or unknown. Provider confirmation is a transport signal. Persist verified provider event IDs and allow duplicate or out-of-order receipt without state regression. For ambiguity query status or await webhook, then escalate before resending. Stable idempotency provider key and pinned provider are mandatory for automatic retry. Audit all sends and delivery outcomes. Alert after bounded temporary retries or delivery endpoint outage.

| Option | Launch use and commercial checks |
|---|---|
| Resend | First candidate for transactional reporting API, webhooks and request idempotency. Free plan advertises 3,000/month and 100/day, Pro $20 for 50,000/month. Verify retention and sender domain. [Pricing](https://resend.com/pricing) · [Idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys) |
| Amazon SES | Published à-la-carte outbound pricing is $0.10/1,000 and the Essentials plan lists $0.16/1,000 at initial volume. New accounts can default to Essentials. Confirm plan and data charges. Verify region, requested production access and sandbox limits (200/day, 1/sec by default). Integrate SNS or event destinations and reconcile before retry. [Pricing](https://aws.amazon.com/ses/pricing/) · [Sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) |
| SendGrid | Alternative with event webhooks and sender tooling. 60-day trial at 100 emails/day; Essentials starts at $19.95/month and Pro at $89.95/month. Confirm volume, sender verification and account restrictions. [Pricing](https://www.twilio.com/en-us/products/email-api/pricing) |
| SMTP | Retain local sink for tests and a contracted relay where approved. Pricing, quotas, permitted automation and transport-level signals depend on relay. Prototype Gmail path is unsuitable as the production delivery ledger. [Gmail limits](https://support.google.com/a/answer/166852) |

## Non-functional requirements

| Measure | Initial validation target |
|---|---|
| Core API availability | 99.9% monthly commercial target; customer requests excluding expected auth/validation/throttle errors |
| Async latency | Intake acknowledgment P95 < 1 s; reads < 400 ms P95, excluding download bytes, at 50 API req/s staging |
| Research | Within 15 min P95 standard at 10 concurrent jobs on agreed fixture mix; deep has separate 35 min deadline. Report provider outages separately from normal baselines |
| Status freshness | Committed stage visible within 5 s P95 on SSE and 15 s by fallback polling |
| Quality | 100% questions accounted for; 100% verified claims have traceable evidence; 0 silently empty or QA-rejected automatic sends |
| Recovery | No duplicate business effects under replay; pilot RPO 1 h, RTO 4 h, measured by restoration drill |
| Accessibility | WCAG 2.2 AA interactive journey; logical print order, safe link text, chart summaries |
| Privacy | Tenant deletion and export exercised in staging; no leaked private content to unapproved providers |

See the [UX specification](07-UX-AND-FRONTEND-SPECIFICATION.md), [test criteria](09-TESTING-AND-QUALITY-STRATEGY.md) and [traceability matrix](14-REQUIREMENTS-TRACEABILITY-MATRIX.md).
