import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'resumes');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
for (const d of [DATA_DIR, UPLOAD_DIR, TMP_DIR]) fs.mkdirSync(d, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'tracker.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  req_id TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  bu TEXT NOT NULL,
  location TEXT DEFAULT '',
  hiring_manager TEXT DEFAULT '',
  recruiter TEXT DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'Medium',
  opening_date TEXT NOT NULL,
  target_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open',
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  name TEXT DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  current_company TEXT DEFAULT '',
  previous_companies TEXT DEFAULT '',
  total_experience TEXT DEFAULT '',
  relevant_experience TEXT DEFAULT '',
  education TEXT DEFAULT '',
  location TEXT DEFAULT '',
  linkedin TEXT DEFAULT '',
  resume_file TEXT DEFAULT '',
  resume_name TEXT DEFAULT '',
  extraction_mode TEXT DEFAULT 'manual',
  stage TEXT NOT NULL DEFAULT 'Screening',
  prev_stage TEXT DEFAULT '',
  stage_changed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cand_pos ON candidates(position_id);
CREATE TABLE IF NOT EXISTS stage_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  from_stage TEXT,
  to_stage TEXT NOT NULL,
  changed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS interviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  round TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  interviewer TEXT DEFAULT '',
  interviewer_email TEXT DEFAULT '',
  mode TEXT DEFAULT 'Video',
  status TEXT NOT NULL DEFAULT 'Scheduled',
  feedback_status TEXT NOT NULL DEFAULT 'Pending',
  feedback_text TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  to_email TEXT DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  generated_by TEXT NOT NULL DEFAULT 'template',
  status TEXT NOT NULL DEFAULT 'Draft',
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weekly_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bu TEXT NOT NULL,
  week_start TEXT NOT NULL,
  week_end TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  metrics TEXT NOT NULL,
  summary TEXT NOT NULL,
  summary_mode TEXT NOT NULL
);
`);

export const STAGES = ['Screening', 'L1 Interview', 'L2 Interview', 'HR Round', 'Offer', 'Joined', 'Rejected', 'On Hold', 'Withdrawn'];
export const TERMINAL = ['Joined', 'Rejected', 'Withdrawn'];
export const INTERVIEW_ROUNDS = ['L1 Interview', 'L2 Interview', 'HR Round', 'Other'];

export const DEFAULT_SETTINGS = {
  tat_days: { 'Screening': 3, 'L1 Interview': 5, 'L2 Interview': 5, 'HR Round': 4, 'Offer': 7, 'On Hold': 14 },
  reminder_hours: 24,
  feedback_sla_hours: 24,
  position_warning_days: 7,
};

export function getSettings() {
  const row = db.prepare("SELECT value FROM settings WHERE key='config'").get();
  const saved = row ? JSON.parse(row.value) : {};
  return { ...DEFAULT_SETTINGS, ...saved, tat_days: { ...DEFAULT_SETTINGS.tat_days, ...(saved.tat_days || {}) } };
}
export function saveSettings(s) {
  db.prepare("INSERT INTO settings(key,value) VALUES('config',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(s));
}

export const nowIso = () => new Date().toISOString();

/** Run fn inside a transaction. */
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
