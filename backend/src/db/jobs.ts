import { randomUUID } from 'node:crypto';
import { db } from './client.js';

export type JobStatus =
  | 'queued'
  | 'researching'
  | 'synthesizing'
  | 'writing_report'
  | 'generating_pdf'
  | 'sending_email'
  | 'complete'
  | 'failed';

export const TERMINAL_STATUSES: readonly JobStatus[] = ['complete', 'failed'];

export interface ReportJobRow {
  id: string;
  business_name: string;
  industry: string;
  location: string;
  recipient_email: string;
  website_url: string | null;
  competitors_json: string;
  target_market_description: string | null;
  custom_questions_json: string;
  status: JobStatus;
  failed_stage: string | null;
  error_code: string | null;
  error_message: string | null;
  pdf_path: string | null;
  email_sent: 0 | 1;
  email_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobEventRow {
  id: number;
  job_id: string;
  event_type: 'status_change' | 'stage_ping' | 'error';
  from_status: string | null;
  to_status: string | null;
  message: string | null;
  created_at: string;
}

export interface CustomQuestionInput {
  question: string;
  answer: string;
}

export interface NewJobInput {
  businessName: string;
  industry: string;
  location: string;
  recipientEmail: string;
  websiteUrl?: string | null;
  competitors?: string[];
  targetMarketDescription?: string | null;
  customQuestions?: CustomQuestionInput[];
}

const insertJobStmt = db.prepare<[
  string, // id
  string, // business_name
  string, // industry
  string, // location
  string, // recipient_email
  string | null, // website_url
  string, // competitors_json
  string | null, // target_market_description
  string, // custom_questions_json
]>(`
  INSERT INTO report_jobs (
    id, business_name, industry, location, recipient_email,
    website_url, competitors_json, target_market_description, custom_questions_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

export function insertJob(input: NewJobInput): ReportJobRow {
  const id = randomUUID();
  insertJobStmt.run(
    id,
    input.businessName,
    input.industry,
    input.location,
    input.recipientEmail,
    input.websiteUrl ?? null,
    JSON.stringify(input.competitors ?? []),
    input.targetMarketDescription ?? null,
    JSON.stringify(input.customQuestions ?? []),
  );
  return getJobById(id)!;
}

const getJobByIdStmt = db.prepare<[string]>(`SELECT * FROM report_jobs WHERE id = ?`);

export function getJobById(id: string): ReportJobRow | undefined {
  return getJobByIdStmt.get(id) as ReportJobRow | undefined;
}

export interface UpdateJobStatusInput {
  status: JobStatus;
  failedStage?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  pdfPath?: string | null;
  emailSent?: boolean;
  emailError?: string | null;
}

// Updates only the columns explicitly present in `fields`, always bumping
// updated_at. Used for every status transition (stub runner + callback).
export function updateJobStatus(id: string, fields: UpdateJobStatusInput): ReportJobRow {
  const sets: string[] = ['status = ?', "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"];
  const params: unknown[] = [fields.status];

  if ('failedStage' in fields) {
    sets.push('failed_stage = ?');
    params.push(fields.failedStage ?? null);
  }
  if ('errorCode' in fields) {
    sets.push('error_code = ?');
    params.push(fields.errorCode ?? null);
  }
  if ('errorMessage' in fields) {
    sets.push('error_message = ?');
    params.push(fields.errorMessage ?? null);
  }
  if ('pdfPath' in fields) {
    sets.push('pdf_path = ?');
    params.push(fields.pdfPath ?? null);
  }
  if ('emailSent' in fields) {
    sets.push('email_sent = ?');
    params.push(fields.emailSent ? 1 : 0);
  }
  if ('emailError' in fields) {
    sets.push('email_error = ?');
    params.push(fields.emailError ?? null);
  }

  params.push(id);
  db.prepare(`UPDATE report_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getJobById(id)!;
}

const insertEventStmt = db.prepare<[
  string,
  string,
  string | null,
  string | null,
  string | null,
]>(`
  INSERT INTO job_events (job_id, event_type, from_status, to_status, message)
  VALUES (?, ?, ?, ?, ?)
`);

export function insertEvent(
  jobId: string,
  eventType: JobEventRow['event_type'],
  opts: { fromStatus?: string | null; toStatus?: string | null; message?: string | null } = {},
): void {
  insertEventStmt.run(
    jobId,
    eventType,
    opts.fromStatus ?? null,
    opts.toStatus ?? null,
    opts.message ?? null,
  );
}

const listEventsStmt = db.prepare<[string]>(
  `SELECT * FROM job_events WHERE job_id = ? ORDER BY created_at ASC, id ASC`,
);

export function listEventsForJob(jobId: string): JobEventRow[] {
  return listEventsStmt.all(jobId) as JobEventRow[];
}

export interface ListJobsOptions {
  limit: number;
  offset: number;
  status?: JobStatus;
}

export function listJobs(opts: ListJobsOptions): { items: ReportJobRow[]; total: number } {
  if (opts.status) {
    const items = db
      .prepare(
        `SELECT * FROM report_jobs WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      )
      .all(opts.status, opts.limit, opts.offset) as ReportJobRow[];
    const { count } = db
      .prepare(`SELECT COUNT(*) as count FROM report_jobs WHERE status = ?`)
      .get(opts.status) as { count: number };
    return { items, total: count };
  }
  const items = db
    .prepare(`SELECT * FROM report_jobs ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(opts.limit, opts.offset) as ReportJobRow[];
  const { count } = db.prepare(`SELECT COUNT(*) as count FROM report_jobs`).get() as {
    count: number;
  };
  return { items, total: count };
}

// Any job not in a terminal state counts as "active" for the single-
// active-job concurrency rule, including other jobs still sitting in
// `queued` (they just haven't been dispatched to a runner yet).
const activeJobStmt = db.prepare(
  `SELECT * FROM report_jobs WHERE status NOT IN ('complete', 'failed') ORDER BY created_at ASC LIMIT 1`,
);

export function findAnyActiveJob(): ReportJobRow | undefined {
  return activeJobStmt.get() as ReportJobRow | undefined;
}

const oldestQueuedStmt = db.prepare(
  `SELECT * FROM report_jobs WHERE status = 'queued' ORDER BY created_at ASC, id ASC LIMIT 1`,
);

export function findOldestQueuedJob(): ReportJobRow | undefined {
  return oldestQueuedStmt.get() as ReportJobRow | undefined;
}
