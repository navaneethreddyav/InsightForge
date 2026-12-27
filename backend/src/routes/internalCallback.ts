import { Router } from 'express';
import { writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { REPORTS_DIR } from '../config/env.js';
import { getJobById, insertEvent, TERMINAL_STATUSES, updateJobStatus } from '../db/jobs.js';
import { requireInternalToken } from '../middleware/requireInternalToken.js';
import { sendReportEmail } from '../services/email/send.js';
import { dispatchNextQueuedJob } from '../services/jobRunner.js';
import { generatePdfFromHtml } from '../services/pdf/generate.js';
import { renderReportHtml } from '../services/report/renderHtml.js';
import { validateReportCompleteness, validateReportJson } from '../services/report/types.js';
import type { CustomQuestion } from '../services/validation.js';
import { serializeJobSummary } from '../services/serialize.js';

export const internalCallbackRouter = Router();

// Non-terminal, non-`queued` stages a `progress` payload may report.
const PROGRESS_STAGES = [
  'researching',
  'synthesizing',
  'writing_report',
  'generating_pdf',
  'sending_email',
] as const;
type ProgressStage = (typeof PROGRESS_STAGES)[number];

const REPORTS_DIR_RESOLVED = resolve(REPORTS_DIR);

// Confirmed exploitable in review: a `result` callback with
// pdfPath: "../../../../etc/hosts" was accepted and later served back
// verbatim by GET /api/reports/:jobId/pdf (arbitrary local file read). This
// endpoint is token-guarded and meant to be called only by our own n8n
// workflow, but pdfPath still crosses a trust boundary (it's attacker-
// reachable if the token ever leaks, and defense-in-depth costs nothing
// here) -- so it must resolve to a path inside REPORTS_DIR, no exceptions.
function resolvePdfPathWithinReportsDir(pdfPath: string): string | null {
  const resolved = resolve(REPORTS_DIR, pdfPath);
  if (resolved !== REPORTS_DIR_RESOLVED && !resolved.startsWith(REPORTS_DIR_RESOLVED + sep)) {
    return null;
  }
  return resolved;
}

/**
 * POST /api/internal/reports/:jobId/callback
 *
 * n8n -> backend only. Guarded by X-Internal-Token (see
 * requireInternalToken).
 *
 * Body is one of three shapes, discriminated by `type`:
 *   { type: "progress", stage: <non-terminal stage>, message?: string }
 *   { type: "result",   reportJson: ReportJson }
 *   { type: "failure",  stage: string, errorCode: string, errorMessage: string }
 *
 * Phase 4 change: `result` now carries the structured `reportJson` produced
 * by n8n's Quality Controller node instead of a pre-rendered `pdfPath`/
 * `reportHtml`. The backend (not n8n) now owns rendering the HTML template,
 * generating the real PDF via Puppeteer, writing it to
 * backend/storage/reports/<jobId>.pdf, and attempting SMTP delivery -- see
 * docs/decisions.md "Phase 4" entry and the "backend owns PDF generation
 * and email, not n8n" architecture decision this completes.
 */
internalCallbackRouter.post(
  '/api/internal/reports/:jobId/callback',
  requireInternalToken,
  async (req, res) => {
    const job = getJobById(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'not_found', message: `No job with id ${req.params.jobId}` });
      return;
    }

    if (TERMINAL_STATUSES.includes(job.status)) {
      res.status(409).json({
        error: 'already_terminal',
        message: `Job ${job.id} is already ${job.status}; callback ignored`,
        status: job.status,
      });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const type = body?.type;

    if (type === 'progress') {
      const stage = body?.stage;
      if (typeof stage !== 'string' || !PROGRESS_STAGES.includes(stage as ProgressStage)) {
        res.status(400).json({
          error: 'validation_failed',
          fields: { stage: `stage must be one of: ${PROGRESS_STAGES.join(', ')}` },
        });
        return;
      }
      const message = typeof body?.message === 'string' ? body.message : null;

      updateJobStatus(job.id, { status: stage as ProgressStage });
      insertEvent(job.id, 'stage_ping', {
        fromStatus: job.status,
        toStatus: stage,
        message,
      });
      res.status(200).json(serializeJobSummary(getJobById(job.id)!));
      return;
    }

    if (type === 'result') {
      const validation = validateReportJson(body?.reportJson);
      const submitted = JSON.parse(job.custom_questions_json) as CustomQuestion[];
      const fields = validation.ok ? validateReportCompleteness(validation.value, submitted) : validation.errors;
      if (!validation.ok || Object.keys(fields).length) {
        const message = 'The workflow returned an incomplete or unsubstantiated report. No PDF was generated.';
        updateJobStatus(job.id, {
          status: 'failed',
          failedStage: 'writing_report',
          errorCode: 'report_quality_failed',
          errorMessage: message,
        });
        insertEvent(job.id, 'error', { fromStatus: job.status, toStatus: 'failed', message });
        dispatchNextQueuedJob();
        res.status(422).json({ error: 'report_quality_failed', fields });
        return;
      }
      const report = validation.value;

      // pdfPath is derived from the (already-validated, DB-generated) jobId,
      // never taken from the request body -- this closes the same class of
      // path-traversal issue fixed for the old body-supplied pdfPath (see
      // docs/decisions.md "path traversal in internal callback"). The
      // containment check is kept anyway as defense-in-depth.
      const pdfPath = `${job.id}.pdf`;
      const fullPath = resolvePdfPathWithinReportsDir(pdfPath);
      if (!fullPath) {
        res.status(500).json({
          error: 'internal_error',
          message: 'Computed PDF path escaped the reports directory',
        });
        return;
      }

      let pdfBuffer: Buffer;
      try {
        const html = renderReportHtml(report);
        pdfBuffer = await generatePdfFromHtml(html, { headerFooter: true });
        writeFileSync(fullPath, pdfBuffer);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        updateJobStatus(job.id, {
          status: 'failed',
          failedStage: 'generating_pdf',
          errorCode: 'pdf_generation_failed',
          errorMessage: message,
        });
        insertEvent(job.id, 'error', {
          fromStatus: job.status,
          toStatus: 'failed',
          message: `[pdf_generation_failed] ${message}`,
        });
        dispatchNextQueuedJob();
        res.status(500).json({ error: 'pdf_generation_failed', message });
        return;
      }

      // PDF exists on disk from here on -- per the architecture doc, an
      // email failure from this point must never fail the job.
      const fromStatusBeforeEmail = job.status;
      updateJobStatus(job.id, { status: 'sending_email' });
      insertEvent(job.id, 'stage_ping', {
        fromStatus: fromStatusBeforeEmail,
        toStatus: 'sending_email',
        message: `PDF generated (${pdfPath}); attempting email delivery`,
      });

      let emailResult: { sent: boolean; error: string | null };
      try {
        emailResult = await sendReportEmail({
          recipientEmail: job.recipient_email,
          businessName: job.business_name,
          pdfBuffer,
          jobId: job.id,
        });
      } catch (err) {
        emailResult = { sent: false, error: err instanceof Error ? err.message : String(err) };
      }

      updateJobStatus(job.id, {
        status: 'complete',
        pdfPath,
        emailSent: emailResult.sent,
        emailError: emailResult.error,
      });
      insertEvent(job.id, 'status_change', {
        fromStatus: 'sending_email',
        toStatus: 'complete',
        message: emailResult.sent
          ? `Result received; PDF generated (${pdfPath}); email sent`
          : `Result received; PDF generated (${pdfPath}); email NOT sent: ${emailResult.error}`,
      });
      dispatchNextQueuedJob();
      res.status(200).json(serializeJobSummary(getJobById(job.id)!));
      return;
    }

    if (type === 'failure') {
      const stage = body?.stage;
      const errorCode = body?.errorCode;
      const errorMessage = body?.errorMessage;
      const fields: Record<string, string> = {};
      if (typeof stage !== 'string' || stage.trim() === '') fields.stage = 'stage is required';
      if (typeof errorCode !== 'string' || errorCode.trim() === '')
        fields.errorCode = 'errorCode is required';
      if (typeof errorMessage !== 'string' || errorMessage.trim() === '')
        fields.errorMessage = 'errorMessage is required';
      if (Object.keys(fields).length > 0) {
        res.status(400).json({ error: 'validation_failed', fields });
        return;
      }

      updateJobStatus(job.id, {
        status: 'failed',
        failedStage: stage as string,
        errorCode: errorCode as string,
        errorMessage: errorMessage as string,
      });
      insertEvent(job.id, 'error', {
        fromStatus: job.status,
        toStatus: 'failed',
        message: `[${errorCode}] ${errorMessage}`,
      });
      dispatchNextQueuedJob();
      res.status(200).json(serializeJobSummary(getJobById(job.id)!));
      return;
    }

    res.status(400).json({
      error: 'validation_failed',
      fields: { type: 'type must be one of: progress, result, failure' },
    });
  },
);
