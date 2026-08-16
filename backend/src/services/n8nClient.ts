// ---------------------------------------------------------------------------
// PHASE 3: real backend -> n8n boundary. Replaces the Phase 1 stub (which
// just started the in-process fake job runner). triggerPipeline() now makes
// a real HTTP POST to n8n's webhook, which kicks off the real
// research/Ollama/report pipeline (n8n/workflows/insightforge-pipeline.json).
//
// Contract preserved from Phase 1 (see docs/api-contract.md): triggerPipeline
// may throw (n8n unreachable, non-2xx response, timeout). Callers (see
// reports.ts) already treat a throw as "the job row is persisted, but the
// pipeline never started" and mark the job `failed` with error_code
// `n8n_unreachable` -- that logic is untouched here.
//
// The webhook itself responds immediately (n8n "Respond: Immediately" mode)
// once it has accepted the job -- it does NOT wait for the 30-90+ minute
// pipeline to finish. All real progress/result/failure reporting after that
// point happens via n8n calling back into
// POST /api/internal/reports/:jobId/callback, independently of this HTTP
// call's lifetime.
// ---------------------------------------------------------------------------

import { N8N_WEBHOOK_TOKEN, N8N_WEBHOOK_URL } from '../config/env.js';
import { getJobById } from '../db/jobs.js';

const TRIGGER_TIMEOUT_MS = 8000;

export async function triggerPipeline(jobId: string): Promise<void> {
  const job = getJobById(jobId);
  if (!job) {
    throw new Error(`Cannot trigger pipeline: job ${jobId} not found`);
  }

  const payload = {
    jobId: job.id,
    businessName: job.business_name,
    industry: job.industry,
    location: job.location,
    recipientEmail: job.recipient_email,
    websiteUrl: job.website_url,
    competitors: JSON.parse(job.competitors_json) as string[],
    targetMarketDescription: job.target_market_description,
    customQuestions: JSON.parse(job.custom_questions_json) as { question: string; answer: string }[],
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TRIGGER_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(N8N_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-N8N-Webhook-Token': N8N_WEBHOOK_TOKEN,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`n8n webhook unreachable at ${N8N_WEBHOOK_URL}: ${message}`);
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(
      `n8n webhook returned non-2xx status ${response.status} for job ${jobId}: ${bodyText.slice(0, 500)}`,
    );
  }
}
