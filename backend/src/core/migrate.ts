import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error('MIGRATION_DATABASE_URL is required.');
const pool = new Pool({ connectionString });
const directory = new URL('../../migrations/', import.meta.url);
const db = await pool.connect();
try {
  await db.query("select pg_advisory_lock(hashtext('insightforge schema migrations'))");
  await db.query('create table if not exists public.insightforge_migrations (name text primary key, applied_at timestamptz default now() not null)');
  for (const name of (await readdir(directory)).filter(file => /^\d+_[a-z]+\.sql$/.test(file)).sort()) {
    if ((await db.query('select 1 from public.insightforge_migrations where name=$1', [name])).rowCount) continue;
    const sql = await readFile(fileURLToPath(new URL(name, directory)), 'utf8');
    await db.query('begin');
    try {
      await db.query(sql);
      await db.query('insert into public.insightforge_migrations(name) values($1)', [name]);
      await db.query('commit');
    } catch (error) {
      await db.query('rollback');
      throw error;
    }
    console.log(`Applied ${name}`);
  }
} finally {
  db.release(true);
  await pool.end();
}
