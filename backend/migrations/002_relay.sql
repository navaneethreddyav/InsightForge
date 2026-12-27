SET LOCAL search_path = insightforge, pg_catalog;
ALTER TABLE outbox ADD COLUMN lease_token uuid;
ALTER TABLE outbox ADD COLUMN lease_until timestamptz;
CREATE POLICY relay_read ON outbox FOR SELECT TO insightforge_relay USING (true);
CREATE POLICY relay_update ON outbox FOR UPDATE TO insightforge_relay USING (true) WITH CHECK (true);

GRANT USAGE ON SCHEMA insightforge TO insightforge_api, insightforge_relay;
GRANT SELECT, INSERT, UPDATE ON users TO insightforge_api;
GRANT SELECT, INSERT, DELETE ON sessions, oidc_attempts TO insightforge_api;
GRANT SELECT, INSERT ON organisations, memberships TO insightforge_api;
GRANT SELECT, INSERT, UPDATE ON business_profiles, research_jobs, org_credits, reservations TO insightforge_api;
GRANT SELECT, INSERT ON research_requests, custom_questions, job_events, outbox TO insightforge_api;
GRANT SELECT, INSERT, DELETE ON idempotency_keys TO insightforge_api;
GRANT USAGE ON SEQUENCE outbox_id_seq TO insightforge_api;
GRANT SELECT ON outbox TO insightforge_relay;
GRANT UPDATE(attempts,available_at,delivered_at,lease_token,lease_until) ON outbox TO insightforge_relay;
