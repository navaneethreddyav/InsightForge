# InsightForge n8n pipeline

## Phase 1 research reliability

The webhook receives a validated research request. The planner reserves a public search for each submitted question, then adds up to six general queries. Identical queries share a search while retaining their separate question IDs. Discovery gives the workflow URLs. Only usable page text fetched by the existing guarded fetch path qualifies as an evidence passage. Google News RSS links are counted as discovery signals because the workflow does not retrieve the publisher article behind the redirect.

The model selects passages using short source IDs. The workflow checks each quote against the retrieved page text and constructs one disposition per original question ID. Missing, malformed, duplicated or unsupported answers become explicit gaps with the search attempt or retrieval limitation. The backend repeats completeness and citation checks against the stored request before it generates a PDF or calls email delivery.

To run the offline regression tests from the repository root:

```bash
node --test n8n/tests/research-regression.test.cjs
cd backend
npm run typecheck
./node_modules/.bin/tsx --test tests/report-completeness.test.ts
```

The regression tests cover discovery, source provenance, 10-question ordering, fallback and backend publication checks. For a local smoke run, use the import/publish instructions below, a temporary database and report directory, a synthetic email address, and disabled SMTP. Update the pipeline and backend together because new factual reports require source passages at the backend boundary.

## Workflows

- **`insightforge-pipeline.json`** — "InsightForge Pipeline". The main webhook workflow calls the planner, discovery and extraction, synthesis, analysis, strategy and question answering. It assembles a source ledger and a deterministic summary before Quality Controller checks the report. The result callback hands PDF generation and delivery to the backend.
- **`insightforge-call-ollama-safely.json`** — "InsightForge - Call Ollama
  Safely". Shared sub-workflow (called via `Execute Workflow` nodes) that
  every Ollama `/api/generate` call goes through: 1 repair-reprompt retry on
  malformed/empty output, distinguishes `ollama_unreachable` (connection-level
  failure) from `ollama_malformed_json` (bad output after retry).
- **`insightforge-error-workflow.json`** — "InsightForge - Error Workflow".
  Last-resort safety net wired as the main workflow's `Settings → Error
  Workflow`. Catches any unhandled exception and posts a generic `failure`
  callback so a bug never leaves a job silently stuck.

## Import (headless, via CLI)

```bash
n8n import:credentials --input=<your-credential-file>.json --projectId=<your-project-id>
n8n import:workflow --input=n8n/workflows/insightforge-call-ollama-safely.json --projectId=<your-project-id>
n8n import:workflow --input=n8n/workflows/insightforge-error-workflow.json --projectId=<your-project-id>
n8n import:workflow --input=n8n/workflows/insightforge-pipeline.json --projectId=<your-project-id>

# Sub-workflow calls (Execute Workflow nodes) require the CALLEE workflow to
# be "published", which unlike "active" (below) IS a CLI-doable operation in
# regular (non-queue) n8n deployments:
n8n publish:workflow --id=IFcallollamasafe01
n8n publish:workflow --id=IFerrorworkflow0001
n8n publish:workflow --id=IFpipeline000000001
```

Find your project ID with `n8n list:workflow` after importing anything once
(the exported JSON's `shared[0].projectId` also has it), or omit
`--projectId` to import into your default personal project.

### Webhook credential

The `Webhook` node uses n8n's native Header Auth (`httpHeaderAuth`
credential type) rather than checking the token in a Code node, so n8n
itself rejects unauthenticated calls with no custom logic needed. Create it
with:

```bash
cat > /tmp/if-webhook-cred.json <<'EOF'
[{"id":"IFwebhooktokencred1","name":"InsightForge Webhook Token","type":"httpHeaderAuth","data":{"name":"X-N8N-Webhook-Token","value":"<same value as backend/.env's N8N_WEBHOOK_TOKEN>"}}]
EOF
n8n import:credentials --input=/tmp/if-webhook-cred.json --projectId=<your-project-id>
rm /tmp/if-webhook-cred.json
```

The credential ID (`IFwebhooktokencred1`) must match what
`insightforge-pipeline.json`'s Webhook node references, and the header value
must match `backend/.env`'s `N8N_WEBHOOK_TOKEN`, so the backend's real POST
to the webhook authenticates correctly. **A decrypted credential export was
not committed to this repo** (n8n `export:credentials --decrypted` writes
the secret in plaintext to disk — not something to commit) — recreate it
locally with the command above.

## Required environment (baked into the workflow, not read from n8n's env)

n8n's Code-node JS sandbox on this machine runs with the default (most
restrictive) settings — no `require()` of builtins, no global `fetch` — and
the already-running n8n process could not be restarted during this build to
add new environment variables (see "Known limitations" below). Because of
that, the workflow does **not** read `$env` for its configuration; the
following values are baked directly into the `Parse Input` Code node's
`config` object and the `Call Ollama Safely`/callback nodes:

| Value | Where it's used | Current baked value |
|---|---|---|
| Backend base URL | all internal-callback HTTP nodes | `http://127.0.0.1:3001` |
| `INTERNAL_CALLBACK_TOKEN` | `X-Internal-Token` header on every callback | must match `backend/.env` |
| Ollama URL | healthcheck + every generate call | `http://127.0.0.1:11434` (see IPv6 note below) |
| Ollama model | every generate call | `gemma3:4b` |

**If you change `backend/.env`'s `INTERNAL_CALLBACK_TOKEN`, or move Ollama,
you must edit the `Parse Input` node's `config` object (and the two
Error-Workflow constants) and re-import** — this is a real, documented
limitation of not being able to use `$env` here (see below), not an
oversight.

**Why `127.0.0.1`, not `localhost`:** confirmed empirically during this
build — n8n's HTTP Request node resolves `localhost` to the IPv6 loopback
(`::1`) first on this machine, and Ollama listens on the IPv4 loopback only,
producing a spurious `ECONNREFUSED` even though `curl http://localhost:11434`
succeeds. All internal URLs use `127.0.0.1` to avoid this.

## Activate the webhook (the one manual step)

`POST /api/reports` on the backend calls the workflow's **production**
webhook (`http://localhost:5678/webhook/insightforge-report`). For that URL
to respond instead of 404, the workflow must be **Active**, which requires
registering the route in whatever n8n process is actually listening on
port 5678.

This could not be done headlessly for the already-running n8n instance on
this machine. What was tried, and why each didn't work, in case it's useful
context:

- `n8n import:workflow --activeState=fromJson` → explicitly refused:
  *"The `--activeState=fromJson` flag can only be used when n8n is running
  in queue or multi-main mode. In regular deployment mode, workflow
  activation is not supported."*
- `n8n publish:workflow --id=...` (a newer, CLI-doable operation, confirmed
  to work for **sub-workflow** calls via `Execute Workflow` nodes, which
  resolve their target dynamically per call) → does **not** hot-register a
  webhook route on an already-running server; the CLI itself prints *"Note:
  changes will not take effect if n8n is running. Please restart n8n."*
  Confirmed by curling the webhook immediately after publishing: still 404.
- Directly authenticating to the live server's REST API to toggle Active
  (the mechanism the n8n Editor UI itself uses, which **does** hot-register
  without a restart) requires an owner session/API key for this specific
  n8n instance, which this build did not have and could not create without
  either resetting user management (destructive to the existing owner
  account) or restarting the process to add an API-key env var — both
  avoided as out of scope for a build task on someone else's running
  instance.

**What actually activates it (either one, one-time):**

1. Restart n8n (`Ctrl-C` in its terminal, then `n8n start` again) — on
   startup, n8n loads and registers every workflow whose `active` column is
   `true`, which `insightforge-pipeline.json` already is (as imported +
   published above); **or**
2. Open `http://localhost:5678` in a browser, open "InsightForge Pipeline",
   and click the **Active** toggle once.

After either step, `POST /api/reports` reaches the real webhook with no
further changes needed — this was verified structurally (see the Phase 3
report): with the workflow inactive, the real backend call correctly fails
with `n8n_unreachable` and n8n's own 404 body ("workflow must be active");
the pipeline logic itself was fully verified via direct `n8n execute`
against the same, unmodified, already-imported workflow.

## Testing without the webhook active

`n8n execute --id=<workflow-id>` runs a workflow directly from the CLI
without needing an active webhook — this is how every test in the Phase 3
report was actually run. It needs its own Task Broker port (the live server
already owns the default 5679):

```bash
export N8N_RUNNERS_BROKER_PORT=5680
n8n execute --id=IFpipeline000000001 --rawOutput
```

Note: the shipped workflow's trigger is a `Webhook` node, and `n8n execute`
cannot seed a Webhook node with test data (only `Manual Trigger` /
`Execute Workflow Trigger` nodes accept CLI-supplied/pinned input in this
n8n version) — the report's test variants swapped the `Webhook` node for a
`Manual Trigger` + a `Code` "Seed" node emitting the same
`{ headers, params, query, body }` shape a real webhook call produces, wired
into the same downstream `Parse Input` node. The **shipped**
`insightforge-pipeline.json` in this directory is the real Webhook-triggered
version; the Manual-Trigger test variants used for CLI verification were not
committed (they exist only as scratch files used during the build).

## Known limitations / deviations from the plan

1. **SSRF guard uses DNS-over-HTTPS instead of a `dns` module lookup.** The
   plan says "resolve the host and check, don't just string-match." A
   literal `require('dns')` inside a Code node is blocked by n8n's default
   JS-sandbox builtin allowlist on this machine (confirmed empirically:
   `Module 'dns' is disallowed`), and that sandbox's permissions cannot be
   loosened for the live server without a restart (same restart constraint
   as webhook activation, above). Real resolution is still performed — for
   any hostname that isn't a blocked literal, the `DoH Lookup A` node queries
   Cloudflare's DNS-over-HTTPS resolver (`cloudflare-dns.com/dns-query`, a
   free, ¥0, no-key public JSON API) via n8n's native (non-sandboxed) HTTP
   Request node, and the resolved A-record IPs are checked against the same
   private/loopback/link-local/metadata ranges as literal-IP inputs. DNS
   lookup failure (including the DoH call itself erroring) fails closed
   (rejects the fetch), and only IPv4 (A records) is resolved — a hostname
   that only has AAAA records is rejected rather than allowed through
   unchecked. This is a real behavioral difference from a from-the-`dns`-
   module implementation, not a silent gap: it's a genuine resolve-then-check
   guard, implemented differently because of a platform sandbox constraint
   discovered during this build.
2. **All outbound HTTP (Ollama, DDG, page fetches, DoH lookups, backend
   callbacks) uses n8n's native `HTTP Request` node, never a Code node.**
   Confirmed empirically that this n8n instance's Code node sandbox has no
   `fetch`, no `require('http'/'https'/'dns'/'net'/'url'/'crypto')` — even
   `URL` is not a global in this sandbox. This shaped the whole workflow
   toward native nodes for networking and Code nodes for pure-JS
   orchestration/validation/regex parsing only.
3. **Config values are baked into the workflow instead of read from n8n's
   `$env`**, for the reasons in the "Required environment" section above.
4. **Superseded, kept for history**: earlier in this project n8n itself
   rendered an HTML stand-in and wrote it to disk directly, because n8n's
   own default security policy (`N8N_RESTRICT_FILE_ACCESS_TO`) blocks its
   nodes from writing outside `~/.n8n-files` (confirmed via n8n's own
   execution error log). **This is no longer how it works.** As of Phase 4,
   `result` callback's `Prepare Result Callback` node sends the **structured
   `reportJson`** (not pre-rendered HTML) straight from the Quality
   Controller node; the backend renders the real HTML template and generates
   a real PDF via Puppeteer itself (`backend/src/services/report/renderHtml.ts`,
   `backend/src/services/pdf/generate.ts`) — see the root `README.md`'s
   "backend owns PDF generation and email, not n8n" note. `GET
   /api/reports/:jobId/pdf` serves a genuine PDF binary today.
5. **Sub-workflow calls require the callee to be `n8n publish:workflow`'d,
   not just imported.** `Execute Workflow` nodes (used for the shared "Call
   Ollama Safely" pattern) throw "Workflow is not active and cannot be
   executed" against an unpublished target — this is unrelated to the
   webhook-activation limitation above (publishing sub-workflows for
   `Execute Workflow` calls IS fully CLI-doable and takes effect immediately,
   confirmed by testing), but it's an extra step beyond a plain
   `import:workflow` that's easy to miss, so it's called out explicitly in
   the import steps above.

## Prompts and schemas

Ollama calls use a JSON schema, bounded context and output, and one shared repair attempt on malformed output. Calls use a 15-minute keep-alive.

| Stage | Output tokens | Context tokens | Fallback |
|---|---:|---:|---|
| Research planner | 150 | 2048 | Targeted question queries and deterministic general query templates |
| Evidence synthesis | 650 | 6144 | Skip when there is no usable text. A failed call yields no findings and records an unavailable synthesis stage |
| Business analyst | 220 | 3072 | Empty SWOT sections if a usable response is unavailable |
| Strategy | 900 | 6144 | Empty proposed actions if inference fails. Retained actions must name an existing sourced finding |
| Question answers | 1100 | 8192 | Skip inference when no question has eligible sources. Every unanswered question still gets a deterministic disposition |
| Executive summary | — | — | Built directly from the accepted report inventory |

The synthesizer selects passages from up to eight captured excerpts of up to 700 characters each. The question stage receives at most two eligible excerpts per question, truncated to 420 characters each. The model sees short IDs. The workflow checks exact passage text and source identity, and the callback validates the output against the stored request. Exact matching confirms attribution. Semantic relevance and source reliability still need evaluation.

Search requests use small batches. HTTP errors, including rate limits, preserve the query and provider association and contribute no evidence. The report shows what was attempted and which providers returned recognizable results.
