import { Router } from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { REPORTS_DIR } from '../config/env.js';
import {
  findAnyActiveJob,
  getJobById,
  insertEvent,
  insertJob,
  listEventsForJob,
  listJobs,
  updateJobStatus,
  type JobStatus,
} from '../db/jobs.js';
import { sendReportEmail } from '../services/email/send.js';
import { triggerPipeline } from '../services/n8nClient.js';
import { serializeEvent, serializeJobSummary } from '../services/serialize.js';
import { validateCreateReportInput } from '../services/validation.js';

export const reportsRouter = Router();

const REPORTS_DIR_RESOLVED = resolve(REPORTS_DIR);

// Defense-in-depth: internalCallback.ts already refuses to persist a
// pdf_path outside REPORTS_DIR, but this route re-checks containment on
// read too, so a bad value reaching the DB by any other path (manual edit,
// future migration, etc.) still can't be used to read arbitrary files.
function resolvePdfPathWithinReportsDir(pdfPath: string): string | null {
  const resolved = resolve(REPORTS_DIR, pdfPath);
  if (resolved !== REPORTS_DIR_RESOLVED && !resolved.startsWith(REPORTS_DIR_RESOLVED + sep)) {
    return null;
  }
  return resolved;
}

const STATUS_VALUES: JobStatus[] = [
  'queued',
  'researching',
  'synthesizing',
  'writing_report',
  'generating_pdf',
  'sending_email',
  'complete',
  'failed',
];

// POST /api/reports
reportsRouter.post('/api/reports', async (req, res) => {
  const validation = validateCreateReportInput(req.body);
  if (!validation.ok) {
    res.status(400).json({ error: 'validation_failed', fields: validation.errors });
    return;
  }

  // Decide dispatch synchronously, before starting the runner: is there
  // already any non-terminal job? Node is single-threaded and both the
  // check and the insert below are synchronous (better-sqlite3), so there
  // is no race window between two concurrent POSTs here.
  const existingActiveJob = findAnyActiveJob();

  const job = insertJob(validation.value);
  insertEvent(job.id, 'status_change', {
    fromStatus: null,
    toStatus: 'queued',
    message: 'Job submitted',
  });

  if (existingActiveJob) {
    // Another job is already in flight (including another still-queued
    // one). Leave this job in `queued`; it will be picked up automatically
    // by dispatchNextQueuedJob() when the active job reaches a terminal
    // state.
    res.status(201).json(serializeJobSummary(getJobById(job.id)!));
    return;
  }

  try {
    await triggerPipeline(job.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateJobStatus(job.id, {
      status: 'failed',
      failedStage: 'queued',
      errorCode: 'n8n_unreachable',
      errorMessage: message,
    });
    insertEvent(job.id, 'error', {
      fromStatus: 'queued',
      toStatus: 'failed',
      message: `Pipeline trigger failed: ${message}`,
    });
  }

  // Always 201: the job row is always persisted, whether or not the
  // pipeline trigger itself succeeded. Client reads the actual status.
  res.status(201).json(serializeJobSummary(getJobById(job.id)!));
});

// GET /api/reports/:jobId
reportsRouter.get('/api/reports/:jobId', (req, res) => {
  const job = getJobById(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'not_found', message: `No job with id ${req.params.jobId}` });
    return;
  }
  const events = listEventsForJob(job.id).map(serializeEvent);
  res.status(200).json({ ...serializeJobSummary(job), events });
});

// GET /api/reports/:jobId/pdf
reportsRouter.get('/api/reports/:jobId/pdf', (req, res) => {
  const job = getJobById(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'not_found', message: `No job with id ${req.params.jobId}` });
    return;
  }

  if (job.status !== 'complete') {
    res.status(409).json({
      error: 'not_ready',
      message: `Job is not complete (status=${job.status})`,
      status: job.status,
    });
    return;
  }

  if (!job.pdf_path) {
    res.status(500).json({ error: 'PDF_MISSING', message: 'Job is complete but has no pdf_path recorded' });
    return;
  }

  const fullPath = resolvePdfPathWithinReportsDir(job.pdf_path);
  if (!fullPath || !existsSync(fullPath)) {
    res.status(500).json({
      error: 'PDF_MISSING',
      message: 'Job is marked complete but the PDF file is missing on disk',
    });
    return;
  }

  res.download(fullPath, `insightforge-report-${job.id}.pdf`);
});

// GET /api/reports
reportsRouter.get('/api/reports', (req, res) => {
  const rawLimit = Number(req.query.limit ?? 20);
  const rawOffset = Number(req.query.offset ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

  let status: JobStatus | undefined;
  if (req.query.status !== undefined) {
    const s = String(req.query.status);
    if (!STATUS_VALUES.includes(s as JobStatus)) {
      res.status(400).json({
        error: 'validation_failed',
        fields: { status: `status must be one of: ${STATUS_VALUES.join(', ')}` },
      });
      return;
    }
    status = s as JobStatus;
  }

  const { items, total } = listJobs({ limit, offset, status });
  res.status(200).json({
    items: items.map(serializeJobSummary),
    total,
    limit,
    offset,
  });
});

// POST /api/reports/:jobId/resend-email
// -----------------------------------------------------------------------
// Phase 4: real send, using the already-generated PDF for this job (no
// pipeline re-run -- that's the whole point of this route, per the
// architecture doc: "SMTP failure must not invalidate an already-generated
// PDF"). Records email_sent/email_error on the job row exactly like the
// internal callback's `result` handler does.
// -----------------------------------------------------------------------
reportsRouter.post('/api/reports/:jobId/resend-email', async (req, res) => {
  const job = getJobById(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'not_found', message: `No job with id ${req.params.jobId}` });
    return;
  }

  if (job.status !== 'complete') {
    res.status(409).json({
      error: 'not_ready',
      message: `Cannot resend email: job is not complete (status=${job.status})`,
      status: job.status,
    });
    return;
  }

  if (!job.pdf_path) {
    res.status(500).json({ error: 'PDF_MISSING', message: 'Job is complete but has no pdf_path recorded' });
    return;
  }
  const fullPath = resolvePdfPathWithinReportsDir(job.pdf_path);
  if (!fullPath || !existsSync(fullPath)) {
    res.status(500).json({
      error: 'PDF_MISSING',
      message: 'Job is marked complete but the PDF file is missing on disk',
    });
    return;
  }

  const pdfBuffer = readFileSync(fullPath);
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
    emailSent: emailResult.sent,
    emailError: emailResult.error,
  });
  insertEvent(job.id, 'status_change', {
    fromStatus: 'complete',
    toStatus: 'complete',
    message: emailResult.sent
      ? 'Resend requested: email sent'
      : `Resend requested: email NOT sent: ${emailResult.error}`,
  });

  res.status(200).json({ sent: emailResult.sent, error: emailResult.error });
});
