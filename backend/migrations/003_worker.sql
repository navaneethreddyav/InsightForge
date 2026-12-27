SET LOCAL search_path = insightforge, pg_catalog;

CREATE TABLE job_checkpoints (
  org_id uuid NOT NULL,
  job_id uuid NOT NULL,
  stage text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,job_id,stage),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id) ON DELETE CASCADE
);
CREATE TABLE reports (
  org_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,id),
  FOREIGN KEY (org_id,business_id) REFERENCES business_profiles(org_id,id)
);
CREATE TABLE report_versions (
  org_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL,
  job_id uuid NOT NULL,
  document jsonb NOT NULL,
  document_digest text NOT NULL CHECK (document_digest ~ '^[0-9a-f]{64}$'),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  export_status text NOT NULL DEFAULT 'pending' CHECK (export_status IN ('pending','ready','failed')),
  pdf_digest text CHECK (pdf_digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (org_id,id),
  UNIQUE (org_id,job_id),
  FOREIGN KEY (org_id,report_id) REFERENCES reports(org_id,id),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id),
  CHECK ((export_status='ready') = (pdf_digest IS NOT NULL))
);

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['job_checkpoints','reports','report_versions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('CREATE POLICY tenant_scope ON %I USING (org_id = current_org()) WITH CHECK (org_id = current_org())',relation);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA insightforge TO insightforge_worker;
GRANT SELECT ON research_requests, custom_questions, reports, report_versions, reservations, job_checkpoints TO insightforge_worker;
GRANT SELECT ON research_jobs TO insightforge_worker;
GRANT UPDATE(status,state_version) ON research_jobs TO insightforge_worker;
GRANT SELECT, UPDATE(available) ON org_credits TO insightforge_worker;
GRANT UPDATE(disposition) ON reservations TO insightforge_worker;
GRANT INSERT ON job_events, job_checkpoints, reports, report_versions TO insightforge_worker;
GRANT UPDATE(export_status,pdf_digest) ON report_versions TO insightforge_worker;
GRANT SELECT ON reports, report_versions TO insightforge_api;
