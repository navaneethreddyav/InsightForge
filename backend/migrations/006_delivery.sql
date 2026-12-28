SET LOCAL search_path = insightforge, pg_catalog;

ALTER TABLE research_requests ADD COLUMN recipient_email text;
ALTER TABLE report_versions ADD COLUMN email_status text
  CHECK (email_status IN ('pending', 'sending', 'sent', 'failed', 'unconfirmed'));

GRANT UPDATE (email_status) ON report_versions TO insightforge_worker;
