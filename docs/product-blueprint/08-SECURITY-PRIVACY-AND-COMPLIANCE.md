# Security, privacy and compliance

## Trust boundaries

```mermaid
flowchart LR
  subgraph Public
    U[Customer browser]
    H[Signed provider webhooks]
  end
  subgraph Application
    G[Gateway and public allowlist]
    A[Identity and API policy]
    D[(Tenant database)]
    O[(Private objects)]
  end
  subgraph PrivateWorkers
    J[Scoped workflow workers]
    X[Quarantine and isolated render]
  end
  subgraph ExternalResearch
    E[Policy enforced egress broker]
    P[Approved providers and public sources]
  end
  U --> G
  H --> G
  G --> A
  A --> D
  A --> O
  J --> D
  J --> X
  X --> O
  J --> E
  E --> P
```

Gateway exposes intentional customer API, public marketing and signed webhook routes. Keep database, admin APIs, n8n editor and Ollama network-private. Separate admin gateway/identity group, MFA and least privilege. Workload identities establish explicit API vs worker vs delivery vs renderer privileges. No infrastructure mutation via AI. The broker is the only component allowed to connect to untrusted public sources, with an isolated network and no application storage credentials.

| Threat | Required control and release proof |
|---|---|
| Cross-tenant identity/resource access | OIDC state/nonce and PKCE, rotate session on login, secure HttpOnly SameSite cookie, short session refresh and server revocation. Recheck active membership and scope for every query, stream, download and resend, and use RLS. Cross-tenant fixture suite must pass on all object types |
| Impersonation and privilege abuse | Owner/admin, analyst and viewer permissions, separate staff operations and MFA, scoped support grants, separation of review and delivery authorization; audit impersonation or elevated actions |
| SSRF/private network | Egress policy for public HTTPS destinations only, resolver and network enforcement for address and port policy, check resolved addresses and bind approved connection; check every redirect. Block local/internal/link-local/metadata/public-to-private mappings. Disable broker access to internal VPC, secrets or task roles with sensitive access. Prove denied network policy in controlled tests |
| Prompt injection or tool misuse | Feed external content as delimited data with provenance. Allowlisted typed tools via backend authorization, no model-generated permission changes or calls to arbitrary URLs. Strip active document content, isolate QA, fail unsupported evidence and record injection signals |
| Malicious uploads and browser rendering | Quarantine with unique keys, fixed size cap initially 10 MB and permitted PDF/TXT at launch enablement, type inspection and malware scan, reject encrypted or unsupported files, parser resource caps and isolated nonroot workers. Chromium sandbox and zero network for print |
| SQL injection and race conditions | Parameterized SQL, allowlisted sort names, transactional state, tenancy constraints and idempotency. Test concurrent submits, cancellation/publication race and pooled sessions |
| XSS, CSRF and unsafe links | Escape structured text, avoid arbitrary HTML rendering, CSP, frame and MIME controls, CSRF token/origin checks for write routes; validate outward URL schemes and use safe external link attributes |
| Billing and mail replay | Verify signature and freshness with managed libraries, persist provider event IDs and reconcile state changes. Use PSP-hosted payment details and verify final entitlement against provider records |
| Quota and operational abuse | Gateway body/IP limits, verified account, per-user and per-org job/concurrency caps and global provider reservations. Escalate anomalous spend and block new usage when reconciliation fails |
| Secrets exposure | Secret manager and KMS, per-environment credentials and service identities, dependency and secret scanning, redacted logs, no environment values in build assets |
| Browser or data theft | TLS across connections, managed encryption at rest, private objects, short-lived download grants, strong audit and restore tests |
| Misleading or unlicensed research | Approved sources, immutable provenance, rights checks, normalization, independent QA, claim gates and human review for material regulated interpretations |

## Privacy operations

Catalogue data class, processing purpose, recipient, location, lawful basis, owner and expiry. Collect identifiers and business context necessary for the product. Require explicit choices for email delivery, uploads where applicable, feedback use and marketing. Search queries should omit private budgets, recipient data and sensitive customer content. Route to a model vendor only after obtaining approved contractual retention and handling, including geographically constrained fallback. Publish clear privacy notices and terms, including sourcing and AI limitations, acceptable use, billing/cancellation and circumstances requiring human review.

Implement rights requests with identity verification, export manifests, correction and deletion workflows. Maintain subprocessor register, processing agreements, endpoint/region controls, incident escalation and data retention ledger. Escalate legal holds and preserve applicable audit/billing records separately. Control access during restoration with deletion tombstones and test exercise. Treat personal data in public sources as personal data requiring policy review.

India launch counsel must map DPDP Act and 2025 Rules phased commencement, notices, obligations, rights, grievance handling, safeguards, processor contracts and transfers. The Gazette phases include immediate, one-year and eighteen-month Act provisions. Design to the full expected requirements and confirm effective dates, notifications, scope and any exemptions before launch. Determine CERT-In applicability and operationalize statutory timelines where required, including six-hour incident reporting for specified reportable incidents and compliant log retention. [DPDP framework](https://www.meity.gov.in/data-protection-framework) · [Commencement Gazette](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf#page=2) · [CERT-In directions](https://www.cert-in.org.in/Directions70B.jsp).

For EU/EEA reach, assess territorial scope, controller/processor roles, contractual terms, data rights, privacy by design, transfer mechanism and risk assessment. Where required, route qualifying incidents to authority within the GDPR Article 33 clock and support customer notification obligations. Use counsel to assess UK GDPR and US state requirements before regional sales, with subscription/tax and consumer terms reviewed by launch market. Keep reviewer approval for regulated outputs. [EU GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj).

See [data dictionary](06-DATABASE-AND-DATA-DICTIONARY.md), [test gates](09-TESTING-AND-QUALITY-STRATEGY.md) and [operations](10-DEPLOYMENT-AND-DEVOPS-PLAN.md).
