// ---------------------------------------------------------------------------
// PHASE 3: the Phase 1 stub's fake `setTimeout`-driven stage progression
// (`runJob`/`startJobRunner`/`writeStubPdf`) has been removed -- it's dead
// code now that the real n8n pipeline drives stage progression via
// POST /api/internal/reports/:jobId/callback (see internalCallback.ts).
//
// What's kept from Phase 1, unchanged in behavior: the single-active-job
// dispatcher. `dispatchNextQueuedJob()` is still called from the same three
// places (POST /api/reports never calls it directly -- it triggers its own
// job inline; the internal callback route calls it after every `result`/
// `failure` callback) whenever a job reaches a terminal state, so the queue
// keeps draining exactly as it did in Phase 1 -- it just calls the real
// `triggerPipeline()` now instead of the removed stub runner.
// ---------------------------------------------------------------------------

import { findOldestQueuedJob, updateJobStatus, insertEvent } from '../db/jobs.js';
import { triggerPipeline } from './n8nClient.js';

/**
 * Single-active-job dispatcher. Called whenever a job reaches a terminal
 * state (complete/failed) to pick up the oldest still-queued job, if any,
 * and start it via the real n8n webhook trigger. Never blocks the caller --
 * fires the async trigger and returns immediately. If the trigger itself
 * throws (n8n unreachable), the picked-up job is marked `failed` with
 * `error_code: n8n_unreachable`, mirroring the handling in
 * POST /api/reports, and the dispatcher moves on (it does NOT recursively
 * retry the next job synchronously here, to avoid a tight failure loop if
 * n8n is down for an extended period -- the next dispatch will happen the
 * next time a job reaches a terminal state, e.g. via a fresh submission or
 * this same failure recorded just now).
 */
export function dispatchNextQueuedJob(): void {
  const next = findOldestQueuedJob();
  if (!next) return;

  void triggerPipeline(next.id).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[jobRunner] failed to trigger pipeline for queued job ${next.id}:`, message);
    updateJobStatus(next.id, {
      status: 'failed',
      failedStage: 'queued',
      errorCode: 'n8n_unreachable',
      errorMessage: message,
    });
    insertEvent(next.id, 'error', {
      fromStatus: 'queued',
      toStatus: 'failed',
      message: `Pipeline trigger failed: ${message}`,
    });
  });
}
