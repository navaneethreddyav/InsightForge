# Database and data dictionary

Use PostgreSQL as the authoritative store, managed PITR and versioned SQL migrations. Blob payloads use private S3-compatible storage and tenant-scoped prefixes. Use UUID IDs, `timestamptz` UTC timestamps, currency codes and numeric values for currency. Every tenant row includes `org_id`; composite foreign keys include it on both sides. Unstructured payloads are validated and versioned JSONB with typed relational keys for lookup and enforcement.

```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : joins
  ORGANISATION ||--o{ MEMBERSHIP : grants
  ORGANISATION ||--o{ BUSINESS : owns
  BUSINESS ||--o{ REQUEST : scopes
  REQUEST ||--o{ QUESTION : contains
  REQUEST ||--o{ JOB : runs
  JOB ||--o{ AGENT_EXECUTION : schedules
  JOB ||--o{ QUERY : discovers
  QUERY ||--o{ QUERY_RESULT : yields
  SOURCE ||--o{ SOURCE_VERSION : versions
  SOURCE_VERSION ||--o{ QUERY_RESULT : discovered
  SOURCE_VERSION ||--o{ EVIDENCE : anchors
  JOB ||--o{ CLAIM : proposes
  CLAIM ||--o{ CLAIM_EVIDENCE : cites
  EVIDENCE ||--o{ CLAIM_EVIDENCE : supports
  JOB ||--o| REPORT_VERSION : publishes
  REPORT ||--o{ REPORT_VERSION : versions
  REPORT_VERSION ||--o{ ANSWER : dispositions
  QUESTION ||--o{ ANSWER : referenced
  REPORT_VERSION ||--o{ DELIVERY : notifies
  REPORT_VERSION ||--o{ RECOMMENDATION : contains
  RECOMMENDATION ||--o{ ACTION : creates
  ACTION ||--o{ KPI : measures
```

## Tables and integrity

| Entity | Fields beyond ID and timestamps | Ownership, constraints and indexes |
|---|---|---|
| users | issuer, subject, verified_email, locale, status | Identity namespace unique issuer/subject; minimal PII |
| organisations, memberships | org plan/status/residency; user_id, role_id, invited_at, active | Unique active user/org; owner preservation constraint through command |
| roles, permissions, role_permissions | role, operation | Seeded system catalogue; custom tenant roles later |
| business_profiles | name, industry_code, locale geography, stage, budget/currency, audience, objectives, revision | Tenant master, index org/updated/id |
| research_requests, custom_questions | business, profile_snapshot, scope, depth, input_revision, parent_version, created_by; question text, position, user_context | Immutable submission; unique request/ordinal 1–10; enforce count and ordered IDs on insert |
| research_jobs, job_events | request, run_no, workflow_id, status, state_version, deadline, budget, error code; seq, from/to state, payload | Unique workflow ID and request/run; job+event seq; org/status/created index |
| agent_executions, agent_outputs | job, role, task_key, attempt, model/config/prompt versions, latency and cost; schema, input_revision, payload_ref, output status | Unique job/task/attempt; only one accepted output per logical task revision |
| research_queries, query_results | job, objective/question, connector, normalized query, query hash, timing, status; position, source_version, discovery metadata | Unique job/connector/query signature; full query tenant-private; bridge supports multiple discovery paths |
| sources, source_versions | canonical URL, publisher, category, license policy; original URL, retrieved_at, published_at, content fingerprint, extractor, status, object reference | Public reuse only via verified registry; scoped dedupe URL + fingerprint; indexes on publisher/date/retention expiry |
| extracted_evidence, job_evidence | source_version, locator, passage, quote fingerprint, extraction quality; job, evidence, relevance, freshness, credibility | Store passages only when permitted; index source+locator and job+objective; expired source excluded from new use |
| findings, claims, claim_evidence | topic, scope, statement; claim type, verification status, scope/time/unit, confidence; evidence, stance, verification result | Unique claim/evidence/stance; findings link to claims many-to-many; indexed job/question, claim and evidence reverse refs |
| contradictions | normalized subject, variable, scope, supporting and conflicting claim IDs, rationale, status | Job-scoped; unique normalized conflict set |
| competitors, market_observations | org/business, name, identity keys; competitor, metric, value, unit, validity window, evidence, observed_at | Effective-dated, index business/metric/observed_at; never overwrite prior time series |
| reports, report_versions, question_answers | business, current published pointer; job, sequence, review decision, schema, document reference, export state; status, content, investigation refs | Unique report/rev, job unique publish, question answer unique version/question; enforce submitted count at publish |
| recommendations, action_plans, kpis, kpi_measurements | report version, support refs, expected impact, effort, confidence; assignee, due, status; formula, baseline, target, unit; measured value/time/provenance | Recommendations versioned, execution records mutable with audit. Denominator and comparison window explicit |
| report_artifacts, uploads | version, type, size, digest, object key, scan/export status; declared media type, real type, expiry | Unique version/artifact type/revision; upload ownership and scan gate |
| email_deliveries, provider_events | version, recipient identity, intent, provider, message ID, state; provider, event ID, timestamp, verified | Unique version/recipient/channel/intent; unique provider/event ID. Reconcile accepted/unknown |
| subscriptions, entitlements, usage_records | PSP links, status, period/version; plan/quotas; reserve/settle/release entries, quantity, cost and idempotency ref | Append-only usage ledger, unique logical operation; account entitlements and reservations serialized |
| audit_logs | actor, role, operation, target, result, request ID, safe metadata | Tenant and separate ops scopes; append-only audited reads; time partitions when warranted |
| monitors, monitoring_events, notifications | schedule, competitor/metric, last checked, policy; old/new evidence, delta, materiality, dedupe key; channel, read, delivery state | Lease via Temporal schedules; unique monitor/change fingerprint; user/org preferences |
| job_tasks, outbox, idempotency_keys, review_decisions | task status, checkpoint refs; operation, locked lease, delivery result; owner, body fingerprint, response ID, expiry; candidate digest and approver | Uniqueness at effect boundary; partial ready-outbox index, expiry/scope indexes, row version for guarded transition |

## Scope, deletion and reuse

Permanent business information lives in revisioned tenant profiles. Job-specific facts and context live in the immutable snapshot; private user data, uploads and queries never enter the shared catalogue. Public source versions can be reused by evidence reference only when retention, use, locality and display rights permit it. A tenant-scoped join grants visibility; shared cache response cannot reveal who else used it. Time-sensitive observations have an as-of timestamp and domain TTL. Start price observations at 7 days, news 7 days, market statistics at next publication date or 90 days, and regulation recheck before every regulated report.

A single evidence write service normalizes URL, checks content fingerprints, appends source versions and validates quote anchors. Agents propose candidates concurrently. Merge by scope/time/units and publisher family. Preserve attribution across overlapping observations and store conflicts separately. Prevent simultaneous write duplication with unique indexes and transactional upsert of the discovery edge. Never attach newer bytes to an older published citation.

Use forced RLS with non-owner query roles and transaction-local tenant context, verified with pooled connections. Service roles use least privilege. Blob key possession is never authorization. Keep source rights policy and access log per object.

Initial retention proposal: private uploads 30 days after processing unless explicitly retained; job prompts/diagnostics 30 days redacted, transient raw public extracts 30 days or provider limit, approved content until tenant deletion or contract expiry, audit 365 days subject to approved policy, encrypted backups 35 days. Financial records follow statutory requirements confirmed by counsel. Deletion revokes live access immediately, deletes eligible live data within 30 days, destroys export grants, replays deletion tombstones on restore and tracks expiry of backups. When rights expire, revoke excerpts and cached bodies according to contract and show unavailable-source metadata where allowed. See [privacy](08-SECURITY-PRIVACY-AND-COMPLIANCE.md).

## Migration

Export only authorised SQLite data using a read-consistent snapshot. Map recipients to verified owners via an explicit manifest and quarantine ambiguous rows. Import profiles, requests, ordered legacy questions as user context, job history and eligible artifacts. Label surviving PDFs legacy and unverifiable where provenance is missing. Validate row counts, file existence, checksums, tenant scope and no notification side effects. Dry-run first, then drain the legacy queue, final export, compare manifests and switch routing. Keep encrypted rollback snapshot and avoid dual writes. Reconcile newly accepted records before any rollback. See [deployment](10-DEPLOYMENT-AND-DEVOPS-PLAN.md).
