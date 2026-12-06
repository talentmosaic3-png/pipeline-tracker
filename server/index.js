import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, tx, nowIso, STAGES, INTERVIEW_ROUNDS, UPLOAD_DIR, TMP_DIR, getSettings, saveSettings } from './db.js';
import { readResumeText, extractCandidate, ExtractError, SUPPORTED } from './extract.js';
import { loadEnriched, buildNotifications, findDuplicates, templateDraft } from './logic.js';
import { buildReport, toCsv, toXlsx, REPORTS, generateWeekly, getWeekly, weeklyPdf, buildInsights, applyFilters } from './reports.js';
import { aiAvailable, aiModel, askText } from './ai.js';
import { seedIfEmpty } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '2mb' }));

const upload = multer({ dest: TMP_DIR, limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

/* ---------- meta ---------- */
app.get('/api/meta', (req, res) => {
  const ps = db.prepare('SELECT bu, recruiter, role, hiring_manager FROM positions').all();
  const uniq = (k) => [...new Set(ps.map((p) => p[k]).filter(Boolean))].sort();
  res.json({
    stages: STAGES, rounds: INTERVIEW_ROUNDS, bus: uniq('bu'), recruiters: uniq('recruiter'), roles: uniq('role'), managers: uniq('hiring_manager'),
    ai: { available: aiAvailable(), model: aiAvailable() ? aiModel() : null },
    settings: getSettings(),
  });
});

app.get('/api/settings', (req, res) => res.json(getSettings()));
app.put('/api/settings', (req, res) => {
  const s = getSettings(); const b = req.body || {};
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  const next = { ...s, reminder_hours: num(b.reminder_hours, s.reminder_hours), feedback_sla_hours: num(b.feedback_sla_hours, s.feedback_sla_hours), position_warning_days: num(b.position_warning_days, s.position_warning_days), tat_days: { ...s.tat_days } };
  for (const [k, v] of Object.entries(b.tat_days || {})) if (STAGES.includes(k)) next.tat_days[k] = num(v, s.tat_days[k]);
  saveSettings(next); res.json(next);
});

/* ---------- positions ---------- */
const POS_FIELDS = ['req_id', 'role', 'bu', 'location', 'hiring_manager', 'recruiter', 'priority', 'opening_date', 'target_date', 'status'];
function validatePosition(b, partial = false) {
  for (const f of ['req_id', 'role', 'bu', 'opening_date', 'target_date']) if (!partial || f in b) if (!String(b[f] ?? '').trim()) return `${f.replace('_', ' ')} is required`;
  if ('priority' in b && !['High', 'Medium', 'Low'].includes(b.priority)) return 'Priority must be High, Medium or Low';
  if ('status' in b && !['Open', 'On Hold', 'Closed'].includes(b.status)) return 'Status must be Open, On Hold or Closed';
  if (b.opening_date && b.target_date && b.target_date < b.opening_date) return 'Target closure date cannot be before opening date';
  return null;
}
app.get('/api/positions', (req, res) => res.json(loadEnriched().positions));
app.get('/api/positions/:id', (req, res) => {
  const d = loadEnriched(); const id = Number(req.params.id);
  const position = d.positions.find((p) => p.id === id);
  if (!position) return bad(res, 'Position not found', 404);
  res.json({ position, candidates: d.candidates.filter((c) => c.position_id === id) });
});
app.post('/api/positions', (req, res) => {
  const b = { priority: 'Medium', status: 'Open', ...req.body };
  const err = validatePosition(b); if (err) return bad(res, err);
  if (db.prepare('SELECT 1 FROM positions WHERE req_id=?').get(b.req_id.trim())) return bad(res, `Requisition ID ${b.req_id} already exists`, 409);
  const t = nowIso();
  const r = db.prepare(`INSERT INTO positions(${POS_FIELDS.join(',')},closed_at,created_at,updated_at) VALUES(${POS_FIELDS.map(() => '?').join(',')},?,?,?)`)
    .run(...POS_FIELDS.map((f) => String(b[f] ?? '').trim()), b.status === 'Closed' ? t : null, t, t);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/positions/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM positions WHERE id=?').get(id);
  if (!cur) return bad(res, 'Position not found', 404);
  const b = { ...cur, ...req.body };
  const err = validatePosition(b); if (err) return bad(res, err);
  if (b.req_id !== cur.req_id && db.prepare('SELECT 1 FROM positions WHERE req_id=? AND id<>?').get(b.req_id, id)) return bad(res, `Requisition ID ${b.req_id} already exists`, 409);
  const closed_at = b.status === 'Closed' ? (cur.closed_at || nowIso()) : null;
  db.prepare(`UPDATE positions SET ${POS_FIELDS.map((f) => `${f}=?`).join(',')}, closed_at=?, updated_at=? WHERE id=?`).run(...POS_FIELDS.map((f) => String(b[f] ?? '').trim()), closed_at, nowIso(), id);
  res.json({ ok: true });
});
app.delete('/api/positions/:id', (req, res) => {
  const id = Number(req.params.id);
  const n = db.prepare('SELECT COUNT(*) n FROM candidates WHERE position_id=?').get(id).n;
  if (n > 0) return bad(res, `This position has ${n} candidate(s). Close it instead of deleting.`, 409);
  db.prepare('DELETE FROM positions WHERE id=?').run(id); res.json({ ok: true });
});

/* ---------- resume parsing ---------- */
app.post('/api/resumes/parse', upload.single('file'), wrap(async (req, res) => {
  const f = req.file; if (!f) return bad(res, 'No file received');
  const original = Buffer.from(f.originalname, 'latin1').toString('utf8');
  const tempId = f.filename;
  try {
    const ext = path.extname(original).toLowerCase();
    if (!SUPPORTED.includes(ext)) throw new ExtractError(`Unsupported format "${ext || 'unknown'}". Only PDF, DOC and DOCX are supported.`, 'UNSUPPORTED');
    const position = req.body.position_id ? db.prepare('SELECT role FROM positions WHERE id=?').get(Number(req.body.position_id)) : null;
    const text = await readResumeText(f.path, original);
    const { profile, mode, notice } = await extractCandidate(text, { roleHint: position?.role });
    res.json({ ok: true, tempId, originalName: original, profile, mode, notice: notice || null, duplicates: findDuplicates(profile) });
  } catch (e) {
    fs.rm(f.path, () => {});
    res.status(422).json({ ok: false, originalName: original, code: e.code || 'FAILED', error: e.message || 'Processing failed' });
  }
}));

/* ---------- candidates ---------- */
const CAND_FIELDS = ['name', 'email', 'phone', 'current_company', 'previous_companies', 'total_experience', 'relevant_experience', 'education', 'location', 'linkedin'];
const clean = (v) => String(v ?? '').trim();

function insertCandidate(positionId, item, t = nowIso()) {
  const stage = STAGES.includes(item.stage) ? item.stage : 'Screening';
  let file = '', original = clean(item.originalName);
  if (item.tempId) {
    if (!/^[a-f0-9]{32}$/.test(item.tempId)) throw new Error('Invalid resume reference');
    const src = path.join(TMP_DIR, item.tempId);
    if (fs.existsSync(src)) {
      file = `${crypto.randomUUID()}${path.extname(original).toLowerCase()}`;
      fs.renameSync(src, path.join(UPLOAD_DIR, file));
    }
  }
  const r = db.prepare(`INSERT INTO candidates(position_id,${CAND_FIELDS.join(',')},resume_file,resume_name,extraction_mode,stage,prev_stage,stage_changed_at,created_at,updated_at) VALUES(?,${CAND_FIELDS.map(() => '?').join(',')},?,?,?,?,?,?,?,?)`)
    .run(positionId, ...CAND_FIELDS.map((f) => clean(item.profile?.[f] ?? item[f])), file, original, item.mode || 'manual', stage, '', t, t, t);
  const id = Number(r.lastInsertRowid);
  db.prepare('INSERT INTO stage_history(candidate_id,from_stage,to_stage,changed_at) VALUES(?,?,?,?)').run(id, null, stage, t);
  return id;
}

app.post('/api/candidates/bulk', (req, res) => {
  const { position_id, candidates } = req.body || {};
  const pos = db.prepare('SELECT * FROM positions WHERE id=?').get(Number(position_id));
  if (!pos) return bad(res, 'Select a position first');
  if (pos.status === 'Closed') return bad(res, 'This position is closed. Re-open it to add candidates.');
  if (!Array.isArray(candidates) || !candidates.length) return bad(res, 'No candidates to save');
  const ids = tx(() => candidates.map((c) => insertCandidate(pos.id, c)));
  db.prepare('UPDATE positions SET updated_at=? WHERE id=?').run(nowIso(), pos.id);
  res.status(201).json({ ids });
});

app.post('/api/candidates', (req, res) => { // manual add
  const pos = db.prepare('SELECT * FROM positions WHERE id=?').get(Number(req.body?.position_id));
  if (!pos) return bad(res, 'Select a position first');
  if (!clean(req.body.name)) return bad(res, 'Name is required');
  res.status(201).json({ id: tx(() => insertCandidate(pos.id, { ...req.body, mode: 'manual' })) });
});

app.get('/api/candidates', (req, res) => res.json(applyFilters(loadEnriched(), req.query).candidates));
app.get('/api/candidates/:id', (req, res) => {
  const id = Number(req.params.id);
  const c = loadEnriched().candidates.find((x) => x.id === id);
  if (!c) return bad(res, 'Candidate not found', 404);
  res.json({
    ...c,
    history: db.prepare('SELECT * FROM stage_history WHERE candidate_id=? ORDER BY changed_at, id').all(id),
    drafts: db.prepare('SELECT * FROM email_drafts WHERE candidate_id=? ORDER BY id DESC').all(id),
    duplicates: findDuplicates(c, id),
  });
});

app.put('/api/candidates/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM candidates WHERE id=?').get(id);
  if (!cur) return bad(res, 'Candidate not found', 404);
  const b = req.body || {};
  const vals = CAND_FIELDS.map((f) => (f in b ? clean(b[f]) : cur[f]));
  let positionId = cur.position_id;
  if (b.position_id && Number(b.position_id) !== cur.position_id) {
    if (!db.prepare('SELECT 1 FROM positions WHERE id=?').get(Number(b.position_id))) return bad(res, 'Position not found');
    positionId = Number(b.position_id);
  }
  db.prepare(`UPDATE candidates SET ${CAND_FIELDS.map((f) => `${f}=?`).join(',')}, position_id=?, updated_at=? WHERE id=?`).run(...vals, positionId, nowIso(), id);
  res.json({ ok: true });
});
app.delete('/api/candidates/:id', (req, res) => {
  const c = db.prepare('SELECT resume_file FROM candidates WHERE id=?').get(Number(req.params.id));
  db.prepare('DELETE FROM candidates WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true, note: c?.resume_file ? 'Original resume file retained on disk.' : undefined });
});

function changeStage(id, stage) {
  const cur = db.prepare('SELECT c.*, p.role, p.recruiter, p.id pid FROM candidates c JOIN positions p ON p.id=c.position_id WHERE c.id=?').get(id);
  if (!cur || cur.stage === stage) return null;
  const t = nowIso();
  db.prepare('UPDATE candidates SET prev_stage=?, stage=?, stage_changed_at=?, updated_at=? WHERE id=?').run(cur.stage, stage, t, t, id);
  db.prepare('INSERT INTO stage_history(candidate_id,from_stage,to_stage,changed_at) VALUES(?,?,?,?)').run(id, cur.stage, stage, t);
  db.prepare('UPDATE positions SET updated_at=? WHERE id=?').run(t, cur.pid);
  const d = templateDraft(cur, { role: cur.role, recruiter: cur.recruiter }, stage, cur.recruiter);
  const r = db.prepare('INSERT INTO email_drafts(candidate_id,stage,to_email,subject,body,generated_by,status,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id, stage, cur.email || '', d.subject, d.body, 'template', 'Draft', t);
  return Number(r.lastInsertRowid);
}
app.put('/api/candidates/:id/stage', (req, res) => {
  const { stage } = req.body || {};
  if (!STAGES.includes(stage)) return bad(res, 'Invalid stage');
  if (!db.prepare('SELECT 1 FROM candidates WHERE id=?').get(Number(req.params.id))) return bad(res, 'Candidate not found', 404);
  res.json({ ok: true, draft_id: tx(() => changeStage(Number(req.params.id), stage)) });
});
app.post('/api/candidates/bulk-stage', (req, res) => {
  const { ids, stage } = req.body || {};
  if (!STAGES.includes(stage) || !Array.isArray(ids)) return bad(res, 'Invalid request');
  const n = tx(() => ids.filter((id) => changeStage(Number(id), stage) !== null).length);
  res.json({ ok: true, updated: n });
});

app.get('/api/candidates/:id/resume', (req, res) => {
  const c = db.prepare('SELECT resume_file, resume_name FROM candidates WHERE id=?').get(Number(req.params.id));
  if (!c?.resume_file) return bad(res, 'No resume stored for this candidate', 404);
  const p = path.join(UPLOAD_DIR, path.basename(c.resume_file));
  if (!fs.existsSync(p)) return bad(res, 'Resume file missing on disk', 404);
  res.download(p, c.resume_name || c.resume_file);
});

/* ---------- interviews ---------- */
app.get('/api/interviews', (req, res) => {
  const d = loadEnriched();
  const byId = new Map(d.candidates.map((c) => [c.id, c]));
  res.json(d.interviews.map((i) => { const c = byId.get(i.candidate_id); return { ...i, candidate: c?.name, role: c?.role, req_id: c?.req_id, bu: c?.bu, recruiter: c?.recruiter, position_id: c?.position_id }; }));
});
app.post('/api/interviews', (req, res) => {
  const b = req.body || {};
  if (!db.prepare('SELECT 1 FROM candidates WHERE id=?').get(Number(b.candidate_id))) return bad(res, 'Candidate not found');
  if (!b.scheduled_at || Number.isNaN(new Date(b.scheduled_at).getTime())) return bad(res, 'Valid interview date and time required');
  if (!clean(b.interviewer)) return bad(res, 'Interviewer name required');
  const r = db.prepare('INSERT INTO interviews(candidate_id,round,scheduled_at,interviewer,interviewer_email,mode,status,feedback_status,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(Number(b.candidate_id), INTERVIEW_ROUNDS.includes(b.round) ? b.round : 'Other', new Date(b.scheduled_at).toISOString(), clean(b.interviewer), clean(b.interviewer_email), clean(b.mode) || 'Video', 'Scheduled', 'Pending', nowIso());
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});
app.put('/api/interviews/:id', (req, res) => {
  const cur = db.prepare('SELECT * FROM interviews WHERE id=?').get(Number(req.params.id));
  if (!cur) return bad(res, 'Interview not found', 404);
  const b = { ...cur, ...req.body };
  const when = new Date(b.scheduled_at); if (Number.isNaN(when.getTime())) return bad(res, 'Invalid date');
  db.prepare('UPDATE interviews SET round=?,scheduled_at=?,interviewer=?,interviewer_email=?,mode=?,status=?,feedback_status=?,feedback_text=? WHERE id=?')
    .run(b.round, when.toISOString(), clean(b.interviewer), clean(b.interviewer_email), clean(b.mode), b.status, b.feedback_status, clean(b.feedback_text), cur.id);
  res.json({ ok: true });
});
app.delete('/api/interviews/:id', (req, res) => { db.prepare('DELETE FROM interviews WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

/* ---------- email drafts (never sent by the system) ---------- */
app.get('/api/emails', (req, res) => {
  const rows = db.prepare(`SELECT e.*, c.name candidate, p.role, p.recruiter, p.req_id FROM email_drafts e JOIN candidates c ON c.id=e.candidate_id JOIN positions p ON p.id=c.position_id ORDER BY e.id DESC LIMIT 200`).all();
  res.json(rows);
});
app.put('/api/emails/:id', (req, res) => {
  const cur = db.prepare('SELECT * FROM email_drafts WHERE id=?').get(Number(req.params.id));
  if (!cur) return bad(res, 'Draft not found', 404);
  const b = { ...cur, ...req.body };
  if (!['Draft', 'Approved', 'Discarded'].includes(b.status)) return bad(res, 'Invalid status');
  db.prepare('UPDATE email_drafts SET to_email=?,subject=?,body=?,status=?,reviewed_at=? WHERE id=?').run(clean(b.to_email), clean(b.subject), b.body, b.status, b.status === cur.status ? cur.reviewed_at : nowIso(), cur.id);
  res.json({ ok: true });
});
app.post('/api/emails/:id/refine', wrap(async (req, res) => {
  if (!aiAvailable()) return bad(res, 'AI is not configured (set ANTHROPIC_API_KEY).', 503);
  const e = db.prepare('SELECT * FROM email_drafts WHERE id=?').get(Number(req.params.id));
  if (!e) return bad(res, 'Draft not found', 404);
  const body = await askText({ system: 'Polish this recruiting email draft: warm, professional, concise. Keep all facts unchanged, do not add new commitments, dates or numbers. Return only the email body.', user: e.body, maxTokens: 600 });
  db.prepare("UPDATE email_drafts SET body=?, generated_by='ai' WHERE id=?").run(body, e.id);
  res.json({ ok: true });
}));

/* ---------- dashboards, notifications, insights ---------- */
app.get('/api/notifications', (req, res) => {
  const all = buildNotifications();
  res.json(req.query.recruiter ? all.filter((n) => n.recruiter === req.query.recruiter) : all);
});
app.get('/api/insights', wrap(async (req, res) => res.json(await buildInsights(req.query))));

/* ---------- reports ---------- */
app.get('/api/reports', (req, res) => res.json(Object.entries(REPORTS).map(([key, v]) => ({ key, title: v.title }))));
app.get('/api/reports/:type', wrap(async (req, res) => {
  const r = buildReport(req.params.type, req.query);
  if (!r) return bad(res, 'Unknown report', 404);
  const fmt = req.query.format;
  if (fmt === 'csv') { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${r.type}-report.csv"`); return res.send('﻿' + toCsv(r)); }
  if (fmt === 'xlsx') { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${r.type}-report.xlsx"`); return res.send(Buffer.from(await toXlsx(r))); }
  res.json(r);
}));

app.post('/api/weekly/generate', wrap(async (req, res) => {
  const bus = req.body?.bu ? [req.body.bu] : db.prepare('SELECT DISTINCT bu FROM positions ORDER BY bu').all().map((r) => r.bu);
  if (!bus.length) return bad(res, 'No business units yet');
  const reports = [];
  for (const bu of bus) reports.push(await generateWeekly(bu, req.body?.week_end));
  res.json(reports);
}));
app.get('/api/weekly', (req, res) => {
  const rows = db.prepare('SELECT * FROM weekly_reports ORDER BY id DESC LIMIT 60').all();
  res.json(rows.map((r) => ({ ...r, metrics: JSON.parse(r.metrics) })));
});
app.get('/api/weekly/pdf', wrap(async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean);
  const reports = ids.map(getWeekly).filter(Boolean);
  if (!reports.length) return bad(res, 'No reports selected', 404);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="weekly-hiring-summary.pdf"`);
  res.send(await weeklyPdf(reports));
}));

/* ---------- static client ---------- */
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.path.startsWith('/api') ? next() : res.sendFile(path.join(dist, 'index.html'))));
}

app.use('/api', (req, res) => bad(res, 'Not found', 404));
app.use((err, req, res, next) => { // eslint-disable-line
  console.error(err);
  if (err instanceof multer.MulterError) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 15 MB' : err.message);
  bad(res, err.message || 'Server error', 500);
});

seedIfEmpty();
const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Pipeline Tracker API on http://localhost:${port}  (AI: ${aiAvailable() ? aiModel() : 'not configured — fallback mode'})`));
