SET LOCAL search_path = insightforge, pg_catalog;

ALTER TABLE job_checkpoints ADD COLUMN payload jsonb;
ALTER TABLE research_jobs ADD COLUMN failure_code text;
GRANT UPDATE (payload) ON job_checkpoints TO insightforge_worker;
GRANT UPDATE (failure_code) ON research_jobs TO insightforge_worker;

CREATE TABLE connector_attempts (
  org_id uuid NOT NULL,
  job_id uuid NOT NULL,
  provider text NOT NULL,
  query_key text NOT NULL,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,job_id,provider,query_key),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id) ON DELETE CASCADE
);
ALTER TABLE connector_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON connector_attempts
  USING (org_id = current_org()) WITH CHECK (org_id = current_org());
GRANT SELECT, INSERT ON connector_attempts TO insightforge_worker;
