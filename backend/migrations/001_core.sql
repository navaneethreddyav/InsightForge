CREATE SCHEMA insightforge;
SET LOCAL search_path = insightforge, pg_catalog;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuer text NOT NULL,
  subject text NOT NULL,
  email text NOT NULL,
  UNIQUE (issuer, subject)
);
CREATE TABLE sessions (
  token_digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions (expires_at);
CREATE TABLE oidc_attempts (
  token_digest text PRIMARY KEY,
  state text NOT NULL,
  nonce text NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON oidc_attempts (expires_at);

CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memberships (
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','analyst','viewer')),
  PRIMARY KEY (org_id,user_id)
);
CREATE INDEX ON memberships(user_id,org_id);

CREATE FUNCTION current_actor() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('insightforge.actor',true),'')::uuid $$;
CREATE FUNCTION current_org() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('insightforge.org',true),'')::uuid $$;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_actor_read ON memberships FOR SELECT USING (user_id = current_actor());
CREATE POLICY membership_bootstrap ON memberships FOR INSERT WITH CHECK (
  user_id = current_actor() AND role = 'owner' AND org_id = current_org()
  AND EXISTS (SELECT 1 FROM organisations o WHERE o.id = org_id AND o.created_by = current_actor())
);
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
CREATE POLICY organisations_read ON organisations FOR SELECT USING (
  created_by = current_actor() OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = id)
);
CREATE POLICY organisations_create ON organisations FOR INSERT WITH CHECK (created_by = current_actor());

CREATE TABLE business_profiles (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object'),
  archived_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,id)
);
CREATE INDEX ON business_profiles(org_id,id) WHERE archived_at IS NULL;

CREATE TABLE research_requests (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  business_id uuid NOT NULL,
  profile_snapshot jsonb NOT NULL,
  objective text NOT NULL,
  scope jsonb NOT NULL,
  depth text NOT NULL CHECK (depth IN ('standard','deep')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,id),
  FOREIGN KEY (org_id,business_id) REFERENCES business_profiles(org_id,id)
);
CREATE TABLE custom_questions (
  org_id uuid NOT NULL,
  request_id uuid NOT NULL,
  ordinal smallint NOT NULL CHECK (ordinal BETWEEN 1 AND 10),
  question text NOT NULL,
  PRIMARY KEY (org_id,request_id,ordinal),
  FOREIGN KEY (org_id,request_id) REFERENCES research_requests(org_id,id) ON DELETE CASCADE
);
CREATE TABLE research_jobs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  request_id uuid NOT NULL,
  workflow_id text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued','planning','researching','analysing','drafting','reviewing','awaiting_review','exporting','complete','failed','cancelled'
  )),
  state_version integer NOT NULL DEFAULT 1 CHECK (state_version > 0),
  deadline timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,id),
  FOREIGN KEY (org_id,request_id) REFERENCES research_requests(org_id,id)
);
CREATE INDEX ON research_jobs(org_id,status,created_at,id);

CREATE TABLE job_events (
  org_id uuid NOT NULL,
  job_id uuid NOT NULL,
  seq integer NOT NULL CHECK (seq > 0),
  status text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id,job_id,seq),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id) ON DELETE CASCADE
);
CREATE TABLE org_credits (
  org_id uuid PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  available integer NOT NULL CHECK (available >= 0)
);
CREATE TABLE reservations (
  org_id uuid NOT NULL,
  job_id uuid NOT NULL,
  credits integer NOT NULL CHECK (credits > 0),
  disposition text NOT NULL DEFAULT 'reserved' CHECK (disposition IN ('reserved','released','settled')),
  PRIMARY KEY (org_id,job_id),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id)
);
CREATE TABLE idempotency_keys (
  org_id uuid NOT NULL,
  key text NOT NULL,
  fingerprint text NOT NULL,
  job_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (org_id,key),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id)
);
CREATE INDEX ON idempotency_keys (expires_at);

CREATE TABLE outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL,
  job_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('start','cancel')),
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  UNIQUE (org_id,job_id,operation),
  FOREIGN KEY (org_id,job_id) REFERENCES research_jobs(org_id,id)
);
CREATE INDEX ON outbox(available_at,id) WHERE delivered_at IS NULL;

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['business_profiles','research_requests','custom_questions',
    'research_jobs','job_events','org_credits','reservations','idempotency_keys','outbox']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('CREATE POLICY tenant_scope ON %I USING (org_id = current_org()) WITH CHECK (org_id = current_org())',relation);
  END LOOP;
END $$;
