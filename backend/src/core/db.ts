import { Pool, type PoolClient } from 'pg';

export class CoreError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export type WorkspaceRole = 'owner' | 'analyst' | 'viewer';

export async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  let broken = false;
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL search_path = insightforge, pg_catalog');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    try { await db.query('ROLLBACK'); } catch { broken = true; }
    throw error;
  } finally {
    db.release(broken);
  }
}

export async function setActor(db: PoolClient, actor: string): Promise<void> {
  await db.query("select set_config('insightforge.actor', $1, true)", [actor]);
}

export async function setOrganisation(db: PoolClient, org: string): Promise<void> {
  await db.query("select set_config('insightforge.org', $1, true)", [org]);
}

export function workspace<T>(
  pool: Pool, actor: string, org: string, roles: readonly WorkspaceRole[],
  work: (db: PoolClient) => Promise<T>,
): Promise<T> {
  return transaction(pool, async db => {
    await setActor(db, actor);
    const { rows: [membership] } = await db.query<{ role: WorkspaceRole }>(
      'select role from memberships where org_id = $1 and user_id = $2', [org, actor],
    );
    if (!membership) throw new CoreError(404, 'workspace_not_found', 'Workspace not found.');
    if (!roles.includes(membership.role)) throw new CoreError(403, 'role_required', 'This role cannot perform this action.');
    await setOrganisation(db, org);
    return work(db);
  });
}

export async function verifyApplicationRole(pool: Pool): Promise<void> {
  const { rows: [result] } = await pool.query<{ bypasses_rls: boolean }>(
    'select rolsuper or rolbypassrls as bypasses_rls from pg_roles where rolname = current_user',
  );
  if (!result || result.bypasses_rls) throw new Error('Core API requires a non-bypass database role.');
}
