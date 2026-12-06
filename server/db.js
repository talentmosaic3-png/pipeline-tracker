import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

/**
 * Database access.
 *  - DATABASE_URL set (Supabase / any Postgres)  -> node-postgres pool
 *  - otherwise                                    -> embedded PGlite (local dev / tests), stored in ./data/pglite
 * SQL is written with "?" placeholders and converted to $1..$n here.
 */
const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

let driver = null;
let ready = null;

async function connect() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.PG_POOL_MAX || 3), ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false } });
    return {
      name: 'postgres',
      query: async (sql, p = []) => (await pool.query(toPg(sql), p)).rows,
      exec: async (sql) => { await pool.query(sql); },
      tx: async (fn) => {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const r = await fn(async (sql, p = []) => (await c.query(toPg(sql), p)).rows); await c.query('COMMIT'); return r; }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      },
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = path.join(DATA_DIR, 'pglite'); fs.mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  await lite.waitReady;
  return {
    name: 'pglite',
    query: async (sql, p = []) => (await lite.query(toPg(sql), p)).rows,
    exec: async (sql) => { await lite.exec(sql); },
    tx: (fn) => lite.transaction(async (t) => fn(async (sql, p = []) => (await t.query(toPg(sql), p)).rows)),
  };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS positions (
  id SERIAL PRIMARY KEY, req_id TEXT NOT NULL UNIQUE, role TEXT NOT NULL, bu TEXT NOT NULL,
  location TEXT DEFAULT '', hiring_manager TEXT DEFAULT '', recruiter TEXT DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'Medium', opening_date TEXT NOT NULL, target_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open', closed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY, position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  name TEXT DEFAULT '', email TEXT DEFAULT '', phone TEXT DEFAULT '', current_company TEXT DEFAULT '',
  previous_companies TEXT DEFAULT '', total_experience TEXT DEFAULT '', relevant_experience TEXT DEFAULT '',
  education TEXT DEFAULT '', location TEXT DEFAULT '', linkedin TEXT DEFAULT '',
  resume_file TEXT DEFAULT '', resume_name TEXT DEFAULT '', extraction_mode TEXT DEFAULT 'manual',
  stage TEXT NOT NULL DEFAULT 'Screening', prev_stage TEXT DEFAULT '',
  stage_changed_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cand_pos ON candidates(position_id);
CREATE TABLE IF NOT EXISTS stage_history (
  id SERIAL PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  from_stage TEXT, to_stage TEXT NOT NULL, changed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS interviews (
  id SERIAL PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  round TEXT NOT NULL, scheduled_at TEXT NOT NULL, interviewer TEXT DEFAULT '', interviewer_email TEXT DEFAULT '',
  mode TEXT DEFAULT 'Video', status TEXT NOT NULL DEFAULT 'Scheduled', feedback_status TEXT NOT NULL DEFAULT 'Pending',
  feedback_text TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_drafts (
  id SERIAL PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  stage TEXT NOT NULL, to_email TEXT DEFAULT '', subject TEXT NOT NULL, body TEXT NOT NULL,
  generated_by TEXT NOT NULL DEFAULT 'template', status TEXT NOT NULL DEFAULT 'Draft',
  created_at TEXT NOT NULL, reviewed_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weekly_reports (
  id SERIAL PRIMARY KEY, bu TEXT NOT NULL, week_start TEXT NOT NULL, week_end TEXT NOT NULL,
  generated_at TEXT NOT NULL, metrics TEXT NOT NULL, summary TEXT NOT NULL, summary_mode TEXT NOT NULL
);
`;

/** Connects and creates tables once per process. */
export function init() {
  if (!ready) ready = (async () => { driver = await connect(); await driver.exec(SCHEMA); return driver.name; })();
  return ready;
}

export const query = async (sql, p) => { await init(); return driver.query(sql, p); };
export const one = async (sql, p) => (await query(sql, p))[0] || null;
export const tx = async (fn) => { await init(); return driver.tx(fn); };
export const dbName = () => driver?.name;

export const STAGES = ['Screening', 'L1 Interview', 'L2 Interview', 'HR Round', 'Offer', 'Joined', 'Rejected', 'On Hold', 'Withdrawn'];
export const TERMINAL = ['Joined', 'Rejected', 'Withdrawn'];
export const INTERVIEW_ROUNDS = ['L1 Interview', 'L2 Interview', 'HR Round', 'Other'];

export const DEFAULT_SETTINGS = {
  tat_days: { 'Screening': 3, 'L1 Interview': 5, 'L2 Interview': 5, 'HR Round': 4, 'Offer': 7, 'On Hold': 14 },
  reminder_hours: 24, feedback_sla_hours: 24, position_warning_days: 7,
};

export async function getSettings() {
  const row = await one("SELECT value FROM settings WHERE key='config'");
  const saved = row ? JSON.parse(row.value) : {};
  return { ...DEFAULT_SETTINGS, ...saved, tat_days: { ...DEFAULT_SETTINGS.tat_days, ...(saved.tat_days || {}) } };
}
export async function saveSettings(s) {
  await query("INSERT INTO settings(key,value) VALUES('config',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [JSON.stringify(s)]);
}

export const nowIso = () => new Date().toISOString();
