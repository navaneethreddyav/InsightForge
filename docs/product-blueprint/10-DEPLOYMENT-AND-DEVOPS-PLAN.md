# Deployment and DevOps plan

```mermaid
flowchart LR
  DNS[DNS and TLS] --> CDN[CloudFront and WAF]
  CDN --> STATIC[Private S3 frontend origin]
  CDN --> ALB[Application origin gateway]
  subgraph VPC[Private AWS runtime]
    ALB --> API[ECS Fargate API]
    API --> RDS[(RDS Postgres)]
    WRK[ECS worker pools] --> RDS
    WRK --> B[Isolated egress broker]
    WRK --> PDF[Network isolated renderer]
    PDF --> WRK
    API --> S[Private artifacts]
    WRK --> S
  end
  WRK --> T[Temporal Cloud approved region]
  B --> P[Approved model and connector services]
  WRK --> Mail[Approved email service]
  WRK --> O[OpenTelemetry collector]
  API --> O
```

## Environments and infrastructure

| Environment | Topology and use |
|---|---|
| Developer Mac | Existing Vite/Express/n8n/Ollama baseline remains useful for fixture comparison. Later use local Postgres, Temporal dev server, object emulator and mail sink with mock providers; local services bind loopback |
| CI and staging | Synthetic/consented sanitized datasets; distinct AWS account or isolated equivalent, DB, secrets, queues, email sandbox and test PSP. Run representative load and restore before customer launch |
| Production | Terraform for AWS network, IAM, task services, log rules, RDS, object storage and gateway. Two AZs, redundant API tasks, multi-AZ DB at paid launch. Private worker pools by responsibility, workload IAM, signed images, scoped egress and verified TLS. AWS Mumbai preferred if procurement and vendor routes permit |
| Recovery | Encrypted snapshots and versioned objects; secondary region only when residency permits. Restore into isolated environment and switch DNS after provenance, receipt and deletion checks |

Use automatic HTTPS and hostname validation, private bucket origins, and edge allowlists so callbacks and privileged interfaces have no public route. Keep API, background execution, connector broker, render and email concurrency independently tunable. Limit pool connections by DB capacity; scale on queue age, activity latency and worker utilization, constrained by provider accounts and budget. Start with research workers bounded at 10 jobs across pilot and renderer concurrency 2. Backlog is a capacity indicator; throttle new tenant reservations before breaching SLA.

| Option | Planning envelope and fit |
|---|---|
| AWS ECS/RDS/S3 + Temporal Cloud | $200–450/month for modest pilot runtime, DB, networking, artifact storage, observability and orchestration, with an additional $80–180 for intermittent staging if useful. HA paid launch scenario $450–1,000/month across production/staging. Region-specific task, DB, NAT, load balancer, egress and backup prices drive range. These are estimates, not quotes. [Fargate](https://aws.amazon.com/fargate/pricing/) · [RDS](https://aws.amazon.com/rds/postgresql/pricing/) · [Temporal](https://temporal.io/pricing) |
| Render services/Postgres + external storage/Temporal | Indicative $90–250/month for a paid low-volume pilot once API, workers, DB, logs and external services are included. Simplifies deployment, verify private connectivity, region and browser resource sizing. [Render pricing](https://render.com/pricing) |
| Vercel or similar static hosting plus separate backend | Static app can start low-cost; budget for managed runtime and queues anyway. Keep long-running jobs out of request path and test SSE proxy/auth behavior. [Vercel pricing](https://vercel.com/pricing) |
| Local tunnel | Development demonstration using synthetic inputs; limited uptime, single point of failure and no commercial isolation baseline |

Example $300 pilot monthly envelope: API $45, workers/render $60, DB+backups $55, egress/gateway $70, artifact and logs $30, workflow/identity contingency $40. Region calculator, dedicated egress caps, lifecycle rules and log sampling must be approved before launch. Cloud cost per report depends heavily on throughput and always-on resources. No use of production credentials in developer workflows.

CI/CD: pin lockfiles and base images, run compile, lint, unit, contract, replay, browser, IaC policy, dependency/secret and image checks. Apply expand/contract migrations using a dedicated migration identity. Build one approved image per service, promote by digest, canary application and Temporal workers with replay/version compatibility. Drain old workers before removing legacy stage handlers. Roll back executable changes first; data requires migration-specific forward fix or fenced restoration. Trigger point-in-time restore drills quarterly and document measured RPO/RTO. Reconcile ambiguous sends and PSP events before enabling writes after restore.

## Supervisor and observability

```mermaid
flowchart LR
  A[API DB and storage telemetry] --> D[Metrics logs traces and synthetics]
  B[Connectors models and workers] --> D
  C[n8n PDF email and infrastructure] --> D
  D --> R[Deterministic alert rules]
  R --> S[Workflow Supervisor]
  S --> P{Permitted remediation}
  P -->|Transient and eligible| T[Retry pause or circuit breaker]
  P -->|Uncertain or privileged| H[On call and human approval]
  T --> L[Audited incident state]
  H --> L
```

Instrument structured API/DB/worker/n8n/connector/model/PDF/mail logs with request, job, attempt and trace IDs; aggregate by service, status, model and provider rather than tenant label cardinality. Status and audit events are distinct. Redact prompt bodies, source text, credentials and recipient addresses. Use OpenTelemetry with CloudWatch initially, Grafana or hosted backend when trace needs justify it. n8n metrics remain during transition only. Track model latency/tokens/cost, per-stage deadlines and retries, API SLO error budget, connection saturation, backup age, queue age, worker heartbeats, PDF latency/failure, mail feedback and end-to-end synthetics.

| Dashboard and initial alert | Response |
|---|---|
| API >2% 5xx for 5 min; DB connections >80% for 10 min | On-call examines release and pool; automated admission throttle with bounded expiry |
| Queue oldest >3 min or stale heartbeat >2 min | Reconcile durable step, allow eligible retry, page if sustained. No replay of completed effects |
| Connector/model failures >25% over 5 min with at least 20 requests | Circuit and alternate authorized provider; alert on no usable research path or spend anomaly |
| PDF failure >5% over 20 renders or missing artifact on approved version | Replay export only if candidate digest matches and persisted state is eligible |
| Any ambiguous email beyond 10 min; bounce >5% across 20 sends | Reconcile, suppress known bounces, page unresolved delivery; no blind resends |
| Storage read/write failures, backup older than 24 h, degraded deployment or unexpected n8n execution errors | Alert platform; safe retries for transient errors, human approval for recovery/rollback |
| Security alert or suspected data leak | Immediate security on-call, revoke/contain via incident command and assess notifications |

Supervisor may request bounded idempotent retry, circuit changes, bounded feature pause, queue scheduling pause or incident creation for allowlisted scopes. Audit who/what triggered it and the subsequent outcome. Re-execute a changed evidence or model input via new revision. Human intervention for security, provider contract breach, invalid data, suspected duplicate charges, unknown external commit, infrastructure changes and deleted tenant data. See [state machine](03-TECHNICAL-ARCHITECTURE.md) and [security controls](08-SECURITY-PRIVACY-AND-COMPLIANCE.md).
