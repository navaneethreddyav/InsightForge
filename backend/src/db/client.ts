import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_PATH } from '../config/env.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Ensure the directory holding the DB file exists before better-sqlite3
// tries to open/create it.
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Apply schema.sql on every startup. Every statement in schema.sql is
// written as CREATE TABLE/INDEX IF NOT EXISTS, so re-running it against an
// already-initialized database is a no-op.
const schemaPath = join(__dirname, 'schema.sql');
const schemaSql = readFileSync(schemaPath, 'utf8');
db.exec(schemaSql);

// Phase 4 migration: `email_error` was added to report_jobs after real jobs
// already existed on disk (Phase 3 test runs). SQLite's ALTER TABLE has no
// "ADD COLUMN IF NOT EXISTS" clause (confirmed: it's a syntax error, unlike
// CREATE TABLE/INDEX IF NOT EXISTS used elsewhere in schema.sql), and
// CREATE TABLE IF NOT EXISTS is a no-op against an already-existing table,
// so it never picks up new columns on its own -- this explicit check+ALTER
// step is required for existing databases to gain the column.
const reportJobsColumns = db.prepare('PRAGMA table_info(report_jobs)').all() as Array<{ name: string }>;
if (!reportJobsColumns.some((c) => c.name === 'email_error')) {
  db.exec('ALTER TABLE report_jobs ADD COLUMN email_error TEXT');
}
// Same migration need for the custom-questions feature added post-launch.
if (!reportJobsColumns.some((c) => c.name === 'custom_questions_json')) {
  db.exec("ALTER TABLE report_jobs ADD COLUMN custom_questions_json TEXT NOT NULL DEFAULT '[]'");
}
