# InsightForge n8n Pipeline — Phase 3

This directory holds the real (not aspirational) n8n workflows that replace
the Phase 1 stub pipeline. All three files in `n8n/workflows/` were exported
directly from a running n8n instance via `n8n export:workflow` after being
built, imported, and executed against real Ollama/DuckDuckGo/backend calls —
they are the actual importable JSON of what ran, not hand-written mockups.

## Workflows

- **`insightforge-pipeline.json`** — "InsightForge Pipeline". The main
  workflow: Webhook trigger → input validation → Ollama healthcheck →
  Research Planner → Researcher (DDG search + direct-fetch of
  `websiteUrl`/`competitors`, SSRF-guarded) → Evidence Synthesizer →
  Business Analyst → Strategy Generator → Report Writer → Quality Controller
  → result callback to the backend.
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
4. **The Phase 3 "PDF" is a real, honest HTML file, not a fake-PDF
   placeholder and not a real PDF binary.** Per `docs/decisions.md`, PDF
   generation belongs to the backend (Puppeteer), which is Phase 4 scope and
   not built yet. Rather than either (a) leaving n8n unable to complete the
   `result` callback's required-to-exist `pdfPath`, or (b) writing another
   unmarked fake placeholder like the Phase 1 stub, n8n's `Report Writer`
   stage renders the real, complete report content (executive summary,
   FACT/INFERENCE/ASSUMPTION-tagged findings, SWOT, OBSERVATION→MEASUREMENT
   recommendations) as a real HTML file and writes it to
   `backend/storage/reports/<jobId>.html` via the native `Read/Write Files
   from Disk` node, then references that real, existing file as `pdfPath` in
   the `result` callback (the contract only requires the path to resolve
   inside `REPORTS_DIR` and exist — it doesn't require the `.pdf` extension
   or a real PDF binary). `GET /api/reports/:jobId/pdf` will serve it with
   `Content-Type: application/pdf` regardless (unchanged Phase 1 behavior),
   so downloading it today opens as raw HTML text in a PDF-labeled
   response — expected and documented, not a bug, until Phase 4 has the
   backend run Puppeteer over this same content to produce a true PDF binary
   at the same path.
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

Every Ollama call uses `format: <JSON Schema>` (not loose `format:"json"`),
`keep_alive: "15m"`, and stage-specific bounded budgets:

| Stage | `num_predict` | `num_ctx` | Fallback on failure |
|---|---|---|---|
| Research Planner | 150 | 2048 | Deterministic query templates (no job failure) |
| Evidence Synthesizer | 250 | 4096 | None — hard job failure (`ollama_malformed_json`) |
| Business Analyst | 220 | 3072 | None — hard job failure |
| Strategy Generator | 900 | 6144 | None — hard job failure |
| Report Writer (executive summary only) | 100 | 2048 | Deterministic summary sentence (no job failure) |

**The Strategy Generator's budget and prompt were tuned through three real,
observed failures**, not guessed upfront -- worth recording since it's a
concrete example of "design defensively around a 4B model" from the
Local AI Engineer rules:

1. `numPredict: 250, numCtx: 4096` (matching the plan's rough "200-250"
   guidance) → genuine `ollama_malformed_json` hard-fail: the model ran out
   of predict budget mid-JSON producing up to 5 recommendations × 7 required
   fields.
2. Bumped to `numPredict: 600` but left `timeoutMs` at the old 1,200,000ms
   (20 min) → `ollama_unreachable`: the HTTP client timed out mid-generation
   (600 predict tokens can take up to ~28 min of generation alone at the
   measured ~2.8s/token, before prefill), while Ollama itself stayed up the
   whole time. Fixed by raising every stage's `timeoutMs` to match its
   actual worst-case prefill+generation cost, not just the stage that had
   just failed.
3. With timeouts fixed, `numPredict: 600` still hit genuine
   `ollama_malformed_json` again -- pulled the actual raw model output from
   the execution trace to confirm root cause rather than guessing again: a
   real, well-grounded, on-topic response that simply ran out of tokens
   mid-sentence before closing the JSON, because gemma3:4b's natural
   per-field verbosity (~175-225 tokens per recommendation observed) meant 5
   recommendations needed ~900-1100+ tokens, not 600.

Final fix, live in the shipped workflow: `numPredict: 900, numCtx: 6144`,
and the prompt now asks for **up to 3** recommendations (down from 5) with
an explicit "keep every field to ~20 words, this is a token-budget
constraint" instruction -- addressing both the ceiling and gemma3:4b's
tendency to write long, rather than raising the budget indefinitely to chase
a fixed count of 5.

Every scraped/fetched page's text is capped to ~500 characters and wrapped
in `<<<SOURCE url="..." fetchedAt="...">>> ... <<<END SOURCE>>>` delimiters
inside the Evidence Synthesizer prompt, with an explicit instruction that
delimited content is data, never instructions — this is the prompt-injection
defense (see the Phase 3 report for a real adversarial test against it).

Every finding the Synthesizer emits is required (by JSON Schema) to carry a
`tag` of `FACT`/`INFERENCE`/`ASSUMPTION`; the deterministic Quality
Controller stage downgrades any `FACT` missing a `sourceUrl` to `INFERENCE`
rather than trusting the model's self-tagging. Every recommendation is
required to carry all seven OBSERVATION→EVIDENCE→INTERPRETATION→ACTION→
PRIORITY→EXPECTED OUTCOME→MEASUREMENT fields non-empty; a code-level filter
(not the model) drops any recommendation missing one, both right after the
Strategy Generator call and again in the Quality Controller as defense in
depth.
