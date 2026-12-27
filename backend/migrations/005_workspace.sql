SET LOCAL search_path = insightforge, pg_catalog;

GRANT UPDATE (name) ON organisations TO insightforge_api;

CREATE POLICY organisations_rename ON organisations FOR UPDATE TO insightforge_api USING (
  id = current_org() AND EXISTS (
    SELECT 1 FROM memberships m WHERE m.org_id = organisations.id AND m.user_id = current_actor() AND m.role = 'owner'
  )
) WITH CHECK (id = current_org());
