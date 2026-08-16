# Performance — Apple M2, 8GB RAM (measured, not estimated)

## Ollama / gemma3:4b

- Confirmed via `ollama ps` during active generation: runs **100% CPU**, no
  GPU offload observed on this machine.
- Measured cold-load: ~135s first call. Warm (within `keep_alive: 15m`):
  load overhead drops to ~1s.
- Measured throughput: ~0.9s/token prefill, ~2.8s/token generation.
- Resident memory: ~2.9–3.3GB for the model itself; combined with the
  backend, n8n, and a browser tab, this stays comfortably under 8GB **only**
  because nothing else heavy runs concurrently (see Concurrency below).

## Real end-to-end report generation times (observed, this session)

| Scenario | Time | Notes |
|---|---|---|
| No usable evidence found (DDG blocked, no direct-fetch target) | ~2–3 min | Deterministic bypasses skip the Analyst/Strategy LLM calls entirely when there's nothing to ground them in |
| Real evidence found, 0 custom questions | ~6–11 min | Full Synthesizer → Analyst → Strategy → Exec Summary chain runs for real |
| Real evidence found, 5 custom questions | ~10–44 min | The additional Question-Answering LLM call adds real generation time; one run took 44 min after a mid-run token-budget miss required a repair-reprompt retry |

**Practical range: a few minutes to ~45 minutes per report**, depending
almost entirely on whether real evidence was found (which determines how
many of the 6 possible LLM calls actually run) and how much content each
call has to produce.

## Concurrency / resource discipline

- **Single-active-job enforced at the application level** — confirmed
  correct under real concurrent-submission testing (Phase 5): additional
  submissions queue and auto-dispatch in order, never running two Ollama
  generations at once. This is load-bearing for staying within 8GB, not just
  a nice-to-have.
- PDF generation (Puppeteer/Chromium) only ever runs after the pipeline has
  fully finished for that job, so it never overlaps an active Ollama call.
- No process leaks observed in this session's extensive testing, once
  cleanup discipline (checking `ps`/`lsof` after every test rather than
  trusting a self-report) was consistently applied.

## What wasn't measured

- No formal load/stress test beyond the required concurrency case (3+ rapid
  submissions). Sustained multi-hour, many-job operation has not been
  observed.
- Frontend/backend resource usage (both lightweight Node processes) was not
  separately profiled — they were never the bottleneck in any observed run.
