# InsightForge core verification

This follows roadmap Phases 1–4 in `docs/product-blueprint`. The v1 backend can be exercised separately from the existing prototype. The prototype’s n8n workflow and SQLite database are independent of these migrations.

## Start and verify the development core

Create a disposable PostgreSQL database with separate migration, API, relay and worker connections. A database administrator provisions `insightforge_api`, `insightforge_relay` and `insightforge_worker` as non-superuser, non-bypass roles. The migration login owns schema migrations. Keep these role passwords in secret storage. The SQL migrations grant only the tables and operations each runtime requires.

Set `MIGRATION_DATABASE_URL` and run `npm run db:migrate` in `backend`. For the API process use `DATABASE_URL` with the API role, `APP_ORIGIN`, and the approved provider’s `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`. The registered callback is `/api/v1/auth/callback` on the application origin. The API listener defaults to loopback port 3002. Run `npm run dev:core` locally. The implemented HTTP contract is served at `/api/v1/openapi.json`.

The relay uses `RELAY_DATABASE_URL`, `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE` and `TEMPORAL_TASK_QUEUE`. Temporal Cloud additionally requires its authorised `TEMPORAL_API_KEY`. Start the worker with `npm run start:worker` after building the backend. The worker should use a distinct `WORKER_DATABASE_URL` and the same Temporal namespace and task queue as the relay. New workspaces start at zero. The integration test supplies controlled activities and verifies dispatch, idempotency and replay on a local Temporal service.

Run the original regression suite and the new core tests using installed backend dependencies.

```sh
node --test n8n/tests/research-regression.test.cjs
cd backend
npm run build
./node_modules/.bin/tsx --test tests/report-completeness.test.ts tests/agent-discovery.test.ts
./node_modules/.bin/tsx --test tests/core-postgres.test.ts
```

The last suite needs `CORE_TEST_ADMIN_URL` and `CORE_TEST_API_URL` pointing to a migrated disposable PostgreSQL database. Set `CORE_TEST_RELAY_URL` and `CORE_TEST_TEMPORAL_ADDRESS` to exercise Temporal dispatch and replay. Set `CORE_TEST_WORKER_URL` to exercise the worker’s publication and export commands under the restricted database role.

The read-only command `npm run db:legacy-inventory -- <snapshot.sqlite> <report-directory>` inventories jobs and computes the artifact digests. It excludes records from import until ownership is verified. The rehearsal read 34 jobs and 14 available PDFs without importing or sending them.

## Verification boundaries

The PostgreSQL and Temporal tests exercise real local services. They use seeded sessions and controlled research activities. A hosted Cognito account, provider-approved private S3 storage, account-specific connector terms and live credentials are required for external integration verification. The Brave and Tavily discovery adapters have fixture coverage. Their results carry URLs and provenance; evidence collection still requires the approved extractor and source rights checks.

The research worker is wired through collection, draft, review and PDF export. Hosted OIDC, the authorised artifact bucket and ownership-based import remain open. Independent model review requires an approved model route separate from the author. Public-facing customer features and commercial launch remain gated by the roadmap.

References: [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [Temporal development server](https://docs.temporal.io/cli/command-reference/server), [Brave Search API](https://api-dashboard.search.brave.com/documentation/services/web-search), [Tavily Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search).

## Live worker configuration

Set `WORKER_DATABASE_URL`, `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TASK_QUEUE`, `AWS_REGION` and `S3_REPORT_BUCKET`. The worker needs write access to its scoped object prefix and read access to that prefix for optional email delivery. The API uses a read-capable role for downloads. `S3_ENDPOINT` is available for isolated S3-compatible worker tests. The model defaults to local `gemma3:4b`, configurable with `OLLAMA_MODEL`.

Set `WORLD_BANK_WDI_APPROVED=true` after confirming terms for the two implemented India WDI indicators. API queries contain fixed public indicator identifiers. Enable discovery per contract with `BRAVE_DISCOVERY_APPROVED` and `TAVILY_DISCOVERY_APPROVED` and their API keys from secret storage. Candidate URLs are discovery records and are not fetched by this worker. The official adapter currently covers India’s national population and GDP.

Independent Anthropic review requires `ANTHROPIC_PRIVATE_REVIEW_APPROVED=true`, an approved model in `ANTHROPIC_REVIEW_MODEL`, and the provider key in secret storage. Without an approved independent route, the reviewed publication boundary stays closed and the workflow waits for review. A regulated objective also stays behind the human-review gate. An operator review interface is still pending.

With disposable local services and the core test environment described above, run `npm run build` and `RUN_LIVE_RESEARCH=true ./node_modules/.bin/tsx --test --test-concurrency=1 tests/*.test.ts`. Set `CORE_TEST_S3_ENDPOINT` to the local S3 emulator for the storage fixtures. The live test uses local Gemma and the public World Bank API. Separate controlled review emits a PDF and checks storage and authorised readback. The OIDC fixture uses a loopback issuer with signed test tokens. Hosted Cognito, real bucket-policy enforcement and authenticated search and review provider calls remain separate staging checks.
