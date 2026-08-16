-- InsightForge report_jobs + job_events schema.
-- Applied idempotently on every server startup (CREATE TABLE IF NOT EXISTS).
--
-- Job state machine (see docs/api-contract.md and the build plan):
--   queued -> researching -> synthesizing -> writing_report -> generating_pdf
--          -> sending_email -> complete
--   ... or `failed` from any non-terminal stage.
--
-- Phase 1 note: the stub job-runner (src/services/jobRunner.ts) only ever
-- drives queued -> researching -> synthesizing -> writing_report ->
-- generating_pdf -> complete. `sending_email` is reserved in the CHECK
-- constraint for the real SMTP integration landing in Phase 4 so the schema
-- does not need to change shape then.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS report_jobs (
  id                          TEXT PRIMARY KEY,

  -- Required submission fields
  business_name               TEXT NOT NULL,
  industry                    TEXT NOT NULL,
  location                    TEXT NOT NULL,
  recipient_email             TEXT NOT NULL,

  -- Optional submission fields
  website_url                 TEXT,
  competitors_json            TEXT NOT NULL DEFAULT '[]', -- JSON-encoded string[]
  target_market_description   TEXT,
  custom_questions_json        TEXT NOT NULL DEFAULT '[]', -- JSON-encoded {question,answer}[], 0-10 items

  -- State machine
  status                       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
                                  'queued',
                                  'researching',
                                  'synthesizing',
                                  'writing_report',
                                  'generating_pdf',
                                  'sending_email',
                                  'complete',
                                  'failed'
                                )),
  failed_stage                 TEXT,
  error_code                   TEXT,
  error_message                TEXT,

  -- Output
  pdf_path                     TEXT,          -- path relative to backend/storage/reports/
  email_sent                   INTEGER NOT NULL DEFAULT 0 CHECK (email_sent IN (0, 1)),
  email_error                  TEXT,          -- Phase 4: set when an email send attempt failed;
                                               -- cleared (NULL) on a successful send. Never fails
                                               -- the job -- see docs/decisions.md Phase 4 entry.

  -- Bookkeeping
  created_at                   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at                   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_report_jobs_status_created_at
  ON report_jobs (status, created_at);

-- Full audit trail: every status transition, stage ping, and error, not just
-- the live snapshot on report_jobs. Never updated in place, only appended to.
CREATE TABLE IF NOT EXISTS job_events (
  id                            INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id                        TEXT NOT NULL REFERENCES report_jobs(id) ON DELETE CASCADE,
  event_type                    TEXT NOT NULL CHECK (event_type IN (
                                   'status_change',
                                   'stage_ping',
                                   'error'
                                 )),
  from_status                   TEXT,
  to_status                     TEXT,
  message                       TEXT,
  created_at                    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_job_events_job_id_created_at
  ON job_events (job_id, created_at);
