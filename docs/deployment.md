# Deployment options (₹0 constraint) — honest assessment

InsightForge has only been proven as a **local** system on this specific
machine (Apple M2, 8GB RAM). This document is a candid look at what it would
take to run it anywhere else for ₹0, and where that breaks down. None of
this has been built or tested — it's a plan, not a claim.

## Why this is genuinely hard at ₹0

InsightForge's core cost driver is Ollama running `gemma3:4b` — confirmed on
this machine to run **fully CPU-bound** (no GPU offload), taking real
minutes per generation and up to ~45+ minutes for a full report. That rules
out almost every free hosting tier outright:

- **Free web/app hosting tiers** (Render, Railway, Fly.io free tiers,
  Heroku-likes) universally cap CPU, memory, and — critically — **request/
  process wall-clock time** far below what a single InsightForge report
  needs. A report generation is not a request-response cycle; it's a
  ~5–45+ minute background job. Most free tiers will kill or sleep the
  process long before that finishes.
- **Free tiers "sleep" idle instances** (common on Render/Railway/Fly free
  plans) — a sleeping instance mid-generation would simply lose the job.
- **n8n itself needs a long-lived process**, not a serverless function — it
  holds workflow state and receives webhooks/callbacks continuously. Most
  ₹0 "serverless" offerings are the wrong shape for this by design.
- **Ollama hosting**: no mainstream free tier realistically hosts a
  CPU-bound 3GB+ model for sustained multi-minute generations without
  hitting a timeout, memory cap, or cold-start penalty that defeats the
  purpose. A hosted-Ollama free tier that actually works at this scale is
  not known to exist as of this writing.
- **Email**: Gmail's own daily sending limits apply (roughly 500/day on a
  standard consistent-use account) — irrelevant at this project's current
  scale (one report at a time, low volume) but a real ceiling, not "free
  forever, unlimited."
- **Storage**: generated PDFs and the SQLite DB are unbounded on local disk
  today; any free-tier host's disk allocation is finite and this system has
  no retention/cleanup policy yet.

**Bottom line**: there is no honest ₹0 path to a fully-hosted, always-on
InsightForge with today's architecture and Ollama's CPU-bound performance
on affordable hardware. Claiming otherwise would be dishonest.

## What's realistically achievable at ₹0

1. **Stay local, make it reachable** — run InsightForge as it runs today,
   but exposed via a free tunnel (e.g. `cloudflared tunnel` / ngrok free
   tier) so it's reachable from outside your home network while your own
   machine is on. Zero new infrastructure cost, but availability is tied
   to your machine being on and awake, and free tunnel tiers often have
   their own connection/bandwidth caps.
2. **Split the architecture**: host the lightweight parts (frontend static
   build, backend API + SQLite) on a genuinely free static/small-app tier
   (e.g. a free Cloudflare Pages / Vercel hobby tier for the frontend), but
   keep Ollama + n8n running locally, with the hosted backend calling back
   to your local machine over a tunnel for the actual generation work. This
   is more resilient for the UI/API surface but doesn't solve the core
   problem: the expensive part still needs your local machine on.
3. **Accept a smaller/faster model** if wider hosting is a hard requirement
   — a smaller quantized model could plausibly fit a more constrained free
   tier's time/memory budget, at a real cost to report quality. Not
   attempted or benchmarked in this project.

## Recommendation

For now, InsightForge should be described honestly as a **local-first
tool**, not a hosted product. If always-on public access becomes a real
requirement, the actual likely path is a small paid VM (breaking the ₹0
constraint) sized for a CPU-bound 3GB model doing multi-minute generations
— which is a different project decision than what's been built here, and
should be made explicitly by the product owner, not assumed.
