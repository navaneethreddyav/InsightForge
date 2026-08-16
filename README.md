# InsightForge

A ₹0-cost, fully local business-intelligence report generator. Submit a
business (name, industry, location, optionally a website/competitors/target
market), and InsightForge researches it on the open web, synthesizes
findings with a local LLM, and produces an evidence-backed report as a
downloadable PDF and an emailed copy — all running on your own machine, no
paid APIs or hosted services.

## Stack

- **Frontend**: React + Vite + TypeScript + Tailwind CSS v4
- **Backend**: Node.js + Express + TypeScript + SQLite (`better-sqlite3`)
- **Orchestration**: n8n (local, self-hosted) — a 7-stage research/synthesis/
  strategy/report pipeline
- **AI**: Ollama running `gemma3:4b` locally
- **Research**: DuckDuckGo HTML search + direct-fetch of provided URLs, both
  SSRF-guarded
- **PDF**: Puppeteer (headless Chromium)
- **Email**: Gmail SMTP via an App Password (`nodemailer`)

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

## Known limitations

- **No automated test suite.** Every behavior described in `docs/decisions.md`
  was verified through live, manual testing against the real running system
  (real pipeline runs, real adversarial payloads, real process/log
  inspection) rather than a Jest/Vitest suite. This is explicit, not hidden.
- **DuckDuckGo bot-blocks scripted search requests in practice.** Most
  reports will honestly show "insufficient public evidence" for the
  DuckDuckGo-search portion of research unless a submitted business's own
  website (or a listed competitor's) tolerates direct, non-browser fetches.
- **Live Gmail delivery has not been end-to-end verified** — SMTP sending
  was verified against a local throwaway test SMTP server, not a real Gmail
  account. See `backend/.env.example` for setup.
- Single report generation at a time, by design (the 8GB-RAM/CPU-bound local
  model can't usefully run two generations at once) — additional
  submissions queue automatically.
