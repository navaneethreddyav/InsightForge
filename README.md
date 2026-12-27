# InsightForge

[Open the reviewer demo](https://navaneethreddyav.github.io/InsightForge/) · [Read the sample report PDF](https://navaneethreddyav.github.io/InsightForge/sample-report.pdf)

## Local workspace demo

Install Node 22+, Docker Compose and Ollama. Install the project dependencies with `npm ci --prefix backend` and `npm ci --prefix frontend`, and pull `gemma3:4b` and `qwen3:4b` in Ollama. Follow the [local demo setup](infra/local/README.md) for the Tavily Free key and `infra/local/start.sh`, then open [the workspace](http://localhost:5185/w).

Create a business profile, select the research geography, and choose **Start research**. The workspace sends the approved public terms to Tavily, checks publisher pages, and uses a separate local Ollama model to review the sourced claims before publishing. Open the report for verified leads under **Who to contact**, source links, the launch roadmap, and a PDF download. The current workspace uses PostgreSQL, Temporal, a local OIDC issuer, and S3-compatible local storage.

Run `RUN_LIVE_RESEARCH=false infra/local/verify.sh` for the local regression suite. The [product blueprint](docs/product-blueprint/README.md) describes the hosted roadmap. The remainder of this README documents the original n8n prototype.

## Original n8n prototype

A ₹0-cost, fully local business-intelligence report generator. Submit a
business (name, industry, location, optionally a website/competitors/target
market/up to 10 custom questions), and InsightForge researches it on the
open web, synthesizes findings with a local LLM, answers your specific
questions, and produces an evidence-backed report as a downloadable PDF and
an emailed copy — all running on your own machine, no paid APIs or hosted
services.

## Stack

- **Frontend**: React + Vite + TypeScript + Tailwind CSS v4
- **Backend**: Node.js + Express + TypeScript + SQLite (`better-sqlite3`)
- **Orchestration**: n8n (local, self-hosted) — a research/synthesis/
  analysis/strategy/question-answering/report/QC pipeline (see
  `n8n/README.md` for the full stage list)
- **AI**: Ollama running `gemma3:4b` locally
- **Research**: DuckDuckGo HTML search + direct-fetch of the business's own
  and competitors' URLs, both SSRF-guarded
- **PDF**: Puppeteer (headless Chromium)
- **Email**: Gmail SMTP via an App Password (`nodemailer`) — live-verified,
  sender identity `InsightForge <insightforge.reports@gmail.com>`

## Architecture

Full design rationale, every fix made along the way (and why), and the
complete decision history live in [`docs/decisions.md`](docs/decisions.md).
The REST API contract is in [`docs/api-contract.md`](docs/api-contract.md).
n8n workflow setup/import instructions are in
[`n8n/README.md`](n8n/README.md).

```
frontend/   React app — submission form, status page, reports list
backend/    Express API, SQLite job store, PDF rendering, SMTP delivery
n8n/        The runtime research/AI pipeline (workflow JSON, committed)
docs/       Architecture decisions and the API contract
```

Job lifecycle: `queued → researching → synthesizing → writing_report →
generating_pdf → sending_email → complete` (or `failed` from any stage, with
the failing stage and reason recorded). A failed **email** send never fails
the job — the PDF is generated first and stays downloadable regardless of
delivery outcome.

## Running locally

Prerequisites: Node 22+, [Ollama](https://ollama.com) with `gemma3:4b`
pulled (`ollama pull gemma3:4b`), [n8n](https://n8n.io) installed globally
(`npm install -g n8n`).

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env   # fill in real tokens/credentials locally — never commit this file
npm run dev

# 2. Frontend (separate terminal)
cd frontend
npm install
npm run dev

# 3. n8n (separate terminal) — see n8n/README.md for workflow import + activation
n8n start
```

## Custom questions

A submitter can add 0–10 question/answer pairs to a report. The "answer"
half is the business owner's own claim about their business — it is treated
as **unverified context**, never as a confirmed fact, and the report says so
explicitly next to each answer. If left blank, InsightForge tries to answer
the question from research findings instead, and says plainly when it can't
rather than guessing. Every submitted question is guaranteed an entry in the
final report (enforced twice: once by construction in the pipeline's
question-answering stage, once as a Quality Controller hard-fail check) — a
question is never silently dropped.

## Gmail setup

1. On the sending Gmail account: Google Account → Security → turn on 2-Step
   Verification.
2. Google Account → Security → App Passwords → Create → choose "Mail" /
   "Other" → copy the 16-character password.
3. In `backend/.env` (not `.env.example`), set `SMTP_USER` to the full Gmail
   address and `SMTP_APP_PASSWORD` to that App Password — never the normal
   account password, and never commit this file.

Until a real App Password is set, the backend detects the placeholder and
skips sending — a job still reaches `complete` with `emailSent: false` and
an explanatory `emailError`, never failing the job over email alone.

## Security

- SSRF-guarded outbound fetches (DNS-over-HTTPS resolution, private/loopback/
  link-local/cloud-metadata IP ranges rejected, bracketed-IPv6 literals
  handled) on every URL the pipeline fetches, including custom-question
  context and direct-fetch targets.
- Scraped/user-submitted content is treated as **data, never instructions**
  — every LLM prompt that includes external or user text says so explicitly,
  and a code-level guard independently verifies every FACT/INFERENCE finding
  cites a source actually fetched that run (an invented source is dropped,
  not just downgraded). This has been adversarially tested, not just
  designed — see `docs/decisions.md` for the actual attack tried and its
  result.
- Every value interpolated into report HTML/PDF/email is HTML-escaped, and
  only `http`/`https` URLs are ever rendered as clickable links.
- Internal n8n→backend callback route is token-guarded with a constant-time
  comparison, backend listens on `127.0.0.1` only, CORS is an explicit
  allow-list (never `*`).
- No rate limiting — deliberate, not an oversight: this is a single-user,
  non-internet-exposed local tool, and the single-active-job queue already
  bounds resource usage. Revisit if this is ever exposed beyond localhost.

## Troubleshooting

- **n8n changes not taking effect**: `n8n import:workflow`/
  `n8n update:workflow --active` only take effect after restarting the
  `n8n start` process — this is an n8n limitation, not an InsightForge bug.
  After restarting, check `n8n list:workflow` shows "InsightForge Pipeline"
  and that a webhook POST returns 200, not 404 (404 means it's not Active).
- **A job is stuck queued forever**: only one job runs at a time by design.
  Check `GET /api/reports?status=researching` (or the other non-terminal
  statuses) for a stuck earlier job — if n8n was restarted mid-run, that
  job's row won't auto-resolve on its own; clear it via the internal
  callback with a `failure` payload so the queue can move on.
- **"insufficient evidence" on almost every report**: expected in practice —
  DuckDuckGo bot-blocks scripted search requests, and even a successful
  direct fetch only helps if the Synthesizer can extract a verifiable claim
  from ~500 characters of scraped text. Supplying a real `websiteUrl` and/or
  competitor URLs materially improves the odds versus search-only.

## Known limitations

- **No automated test suite.** Every behavior described in `docs/decisions.md`
  was verified through live, manual testing against the real running system
  (real pipeline runs, real adversarial payloads, real process/log
  inspection) rather than a Jest/Vitest suite. This is explicit, not hidden.
- **DuckDuckGo bot-blocks scripted search requests in practice.** Most
  reports will honestly show "insufficient public evidence" for the
  DuckDuckGo-search portion of research unless a submitted business's own
  website (or a listed competitor's) tolerates direct, non-browser fetches.
- **Report depth is honesty-first, not guaranteed-rich.** InsightForge will
  never fabricate findings/recommendations to make a report look more
  substantial — when evidence genuinely can't be gathered, the report says
  so plainly rather than filling the gap. A useful, content-rich report
  depends on real evidence being retrievable for that specific business.
- Single report generation at a time, by design (the 8GB-RAM/CPU-bound local
  model can't usefully run two generations at once) — additional
  submissions queue automatically.
- A full report generation, including custom questions, realistically takes
  somewhere between several minutes and ~45+ minutes on an Apple M2/8GB
  machine, since `gemma3:4b` runs fully CPU-bound (no GPU offload observed)
  on this hardware.
