import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { query, one, tx, init, dbName, nowIso, STAGES, INTERVIEW_ROUNDS, getSettings, saveSettings } from './db.js';
import { readResumeText, extractCandidate, ExtractError, SUPPORTED } from './extract.js';
import { loadEnriched, buildNotifications, findDuplicates, templateDraft } from './logic.js';
import { buildReport, toCsv, toXlsx, REPORTS, generateWeekly, getWeekly, weeklyPdf, buildInsights, applyFilters } from './reports.js';
import { aiAvailable, aiModel, askText } from './ai.js';
import { seedIfEmpty } from './seed.js';
import * as storage from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const app = express();
app.use(express.json({ limit: '2mb' }));

// Vercel functions accept request bodies up to ~4.5 MB
const MAX_MB = process.env.VERCEL ? 4 : 15;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } });
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const num = (v) => Number(v);

/* ---------- boot: connect, create tables, seed sample data once ---------- */
let booted = null;
const boot = () => (booted ||= (async () => { await init(); if (process.env.SEED_SAMPLE_DATA !== 'false') await seedIfEmpty(); })().catch((e) => { booted = null; throw e; }));
app.use('/api', async (req, res, next) => { try { await boot(); next(); } catch (e) { next(e); } });

app.get('/api/health', (req, res) => res.json({ ok: true, db: dbName(), storage: storage.storageName(), ai: aiAvailable() }));

/* ---------- meta ---------- */
app.get('/api/meta', async (req, res) => {
  const ps = await query('SELECT bu, recruiter, role, hiring_manager FROM positions');
  const uniq = (k) => [...new Set(ps.map((p) => p[k]).filter(Boolean))].sort();
  res.json({
    stages: STAGES, rounds: INTERVIEW_ROUNDS, bus: uniq('bu'), recruiters: uniq('recruiter'), roles: uniq('role'), managers: uniq('hiring_manager'),
    ai: { available: aiAvailable(), model: aiAvailable() ? aiModel() : null },
    settings: await getSettings(), maxUploadMb: MAX_MB,
  });
});

app.get('/api/settings', async (req, res) => res.json(await getSettings()));
app.put('/api/settings', async (req, res) => {
  const s = await getSettings(); const b = req.body || {};
  const n = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  const next = { ...s, reminder_hours: n(b.reminder_hours, s.reminder_hours), feedback_sla_hours: n(b.feedback_sla_hours, s.feedback_sla_hours), position_warning_days: n(b.position_warning_days, s.position_warning_days), tat_days: { ...s.tat_days } };
  for (const [k, v] of Object.entries(b.tat_days || {})) if (STAGES.includes(k)) next.tat_days[k] = n(v, s.tat_days[k]);
  await saveSettings(next); res.json(next);
});

/* ---------- positions ---------- */
const POS_FIELDS = ['req_id', 'role', 'bu', 'location', 'hiring_manager', 'recruiter', 'priority', 'opening_date', 'target_date', 'status'];
function validatePosition(b) {
  for (const f of ['req_id', 'role', 'bu', 'opening_date', 'target_date']) if (!String(b[f] ?? '').trim()) return `${f.replace('_', ' ')} is required`;
  if (!['High', 'Medium', 'Low'].includes(b.priority)) return 'Priority must be High, Medium or Low';
  if (!['Open', 'On Hold', 'Closed'].includes(b.status)) return 'Status must be Open, On Hold or Closed';
  if (b.target_date < b.opening_date) return 'Target closure date cannot be before opening date';
  return null;
}
app.get('/api/positions', async (req, res) => res.json((await loadEnriched()).positions));
app.get('/api/positions/:id', async (req, res) => {
  const d = await loadEnriched(); const id = num(req.params.id);
  const position = d.positions.find((p) => p.id === id);
  if (!position) return bad(res, 'Position not found', 404);
  res.json({ position, candidates: d.candidates.filter((c) => c.position_id === id) });
});
app.post('/api/positions', async (req, res) => {
  const b = { priority: 'Medium', status: 'Open', ...req.body };
  const err = validatePosition(b); if (err) return bad(res, err);
  if (await one('SELECT 1 x FROM positions WHERE req_id=?', [b.req_id.trim()])) return bad(res, `Requisition ID ${b.req_id} already exists`, 409);
  const t = nowIso();
  const r = await one(`INSERT INTO positions(${POS_FIELDS.join(',')},closed_at,created_at,updated_at) VALUES(${POS_FIELDS.map(() => '?').join(',')},?,?,?) RETURNING id`,
    [...POS_FIELDS.map((f) => String(b[f] ?? '').trim()), b.status === 'Closed' ? t : null, t, t]);
  res.status(201).json({ id: r.id });
});
app.put('/api/positions/:id', async (req, res) => {
  const id = num(req.params.id);
  const cur = await one('SELECT * FROM positions WHERE id=?', [id]);
  if (!cur) return bad(res, 'Position not found', 404);
  const b = { ...cur, ...req.body };
  const err = validatePosition(b); if (err) return bad(res, err);
  if (b.req_id !== cur.req_id && await one('SELECT 1 x FROM positions WHERE req_id=? AND id<>?', [b.req_id, id])) return bad(res, `Requisition ID ${b.req_id} already exists`, 409);
  const closed_at = b.status === 'Closed' ? (cur.closed_at || nowIso()) : null;
  await query(`UPDATE positions SET ${POS_FIELDS.map((f) => `${f}=?`).join(',')}, closed_at=?, updated_at=? WHERE id=?`, [...POS_FIELDS.map((f) => String(b[f] ?? '').trim()), closed_at, nowIso(), id]);
  res.json({ ok: true });
});
app.delete('/api/positions/:id', async (req, res) => {
  const id = num(req.params.id);
  const n = (await one('SELECT COUNT(*)::int n FROM candidates WHERE position_id=?', [id])).n;
  if (n > 0) return bad(res, `This position has ${n} candidate(s). Close it instead of deleting.`, 409);
  await query('DELETE FROM positions WHERE id=?', [id]); res.json({ ok: true });
});

/* ---------- resume parsing ---------- */
app.post('/api/resumes/parse', upload.single('file'), async (req, res) => {
  const f = req.file; if (!f) return bad(res, 'No file received');
  const original = Buffer.from(f.originalname, 'latin1').toString('utf8');
  try {
    const ext = path.extname(original).toLowerCase();
    if (!SUPPORTED.includes(ext)) throw new ExtractError(`Unsupported format "${ext || 'unknown'}". Only PDF, DOC and DOCX are supported.`, 'UNSUPPORTED');
    const position = req.body.position_id ? await one('SELECT role FROM positions WHERE id=?', [num(req.body.position_id)]) : null;
    const text = await readResumeText(f.buffer, original);
    const { profile, mode, notice } = await extractCandidate(text, { roleHint: position?.role });
    const tempId = crypto.randomBytes(16).toString('hex');
    await storage.put(`tmp/${tempId}${ext}`, f.buffer);
    res.json({ ok: true, tempId: `${tempId}${ext}`, originalName: original, profile, mode, notice: notice || null, duplicates: await findDuplicates(profile) });
  } catch (e) {
    res.status(422).json({ ok: false, originalName: original, code: e.code || 'FAILED', error: e.message || 'Processing failed' });
  }
});

/* ---------- candidates ---------- */
const CAND_FIELDS = ['name', 'email', 'phone', 'current_company', 'previous_companies', 'total_experience', 'relevant_experience', 'education', 'location', 'linkedin'];
const clean = (v) => String(v ?? '').trim();

async function insertCandidate(q, positionId, item, t = nowIso()) {
  const stage = STAGES.includes(item.stage) ? item.stage : 'Screening';
  let file = ''; const original = clean(item.originalName);
  if (item.tempId) {
    if (!/^[a-f0-9]{32}\.(pdf|doc|docx)$/.test(item.tempId)) throw new Error('Invalid resume reference');
    const key = `final/${crypto.randomUUID()}${path.extname(item.tempId)}`;
    if (await storage.move(`tmp/${item.tempId}`, key)) file = key;
  }
  const r = (await q(`INSERT INTO candidates(position_id,${CAND_FIELDS.join(',')},resume_file,resume_name,extraction_mode,stage,prev_stage,stage_changed_at,created_at,updated_at) VALUES(?,${CAND_FIELDS.map(() => '?').join(',')},?,?,?,?,?,?,?,?) RETURNING id`,
    [positionId, ...CAND_FIELDS.map((f) => clean(item.profile?.[f] ?? item[f])), file, original, item.mode || 'manual', stage, '', t, t, t]))[0];
  await q('INSERT INTO stage_history(candidate_id,from_stage,to_stage,changed_at) VALUES(?,?,?,?)', [r.id, null, stage, t]);
  return r.id;
}

app.post('/api/candidates/bulk', async (req, res) => {
  const { position_id, candidates } = req.body || {};
  const pos = await one('SELECT * FROM positions WHERE id=?', [num(position_id)]);
  if (!pos) return bad(res, 'Select a position first');
  if (pos.status === 'Closed') return bad(res, 'This position is closed. Re-open it to add candidates.');
  if (!Array.isArray(candidates) || !candidates.length) return bad(res, 'No candidates to save');
  const ids = await tx(async (q) => { const out = []; for (const c of candidates) out.push(await insertCandidate(q, pos.id, c)); return out; });
  await query('UPDATE positions SET updated_at=? WHERE id=?', [nowIso(), pos.id]);
  res.status(201).json({ ids });
});

app.post('/api/candidates', async (req, res) => { // manual add
  const pos = await one('SELECT * FROM positions WHERE id=?', [num(req.body?.position_id)]);
  if (!pos) return bad(res, 'Select a position first');
  if (!clean(req.body.name)) return bad(res, 'Name is required');
  res.status(201).json({ id: await tx((q) => insertCandidate(q, pos.id, { ...req.body, mode: 'manual' })) });
});

app.get('/api/candidates', async (req, res) => res.json(applyFilters(await loadEnriched(), req.query).candidates));
app.get('/api/candidates/:id', async (req, res) => {
  const id = num(req.params.id);
  const c = (await loadEnriched()).candidates.find((x) => x.id === id);
  if (!c) return bad(res, 'Candidate not found', 404);
  res.json({
    ...c,
    history: await query('SELECT * FROM stage_history WHERE candidate_id=? ORDER BY changed_at, id', [id]),
    drafts: await query('SELECT * FROM email_drafts WHERE candidate_id=? ORDER BY id DESC', [id]),
    duplicates: await findDuplicates(c, id),
  });
});

app.put('/api/candidates/:id', async (req, res) => {
  const id = num(req.params.id);
  const cur = await one('SELECT * FROM candidates WHERE id=?', [id]);
  if (!cur) return bad(res, 'Candidate not found', 404);
  const b = req.body || {};
  const vals = CAND_FIELDS.map((f) => (f in b ? clean(b[f]) : cur[f]));
  let positionId = cur.position_id;
  if (b.position_id && num(b.position_id) !== cur.position_id) {
    if (!await one('SELECT 1 x FROM positions WHERE id=?', [num(b.position_id)])) return bad(res, 'Position not found');
    positionId = num(b.position_id);
  }
  await query(`UPDATE candidates SET ${CAND_FIELDS.map((f) => `${f}=?`).join(',')}, position_id=?, updated_at=? WHERE id=?`, [...vals, positionId, nowIso(), id]);
  res.json({ ok: true });
});
app.delete('/api/candidates/:id', async (req, res) => {
  const c = await one('SELECT resume_file FROM candidates WHERE id=?', [num(req.params.id)]);
  await query('DELETE FROM candidates WHERE id=?', [num(req.params.id)]);
  if (c?.resume_file) await storage.remove(c.resume_file).catch(() => {});
  res.json({ ok: true });
});

async function changeStage(q, id, stage) {
  const cur = (await q('SELECT c.*, p.role, p.recruiter, p.id pid FROM candidates c JOIN positions p ON p.id=c.position_id WHERE c.id=?', [id]))[0];
  if (!cur || cur.stage === stage) return null;
  const t = nowIso();
  await q('UPDATE candidates SET prev_stage=?, stage=?, stage_changed_at=?, updated_at=? WHERE id=?', [cur.stage, stage, t, t, id]);
  await q('INSERT INTO stage_history(candidate_id,from_stage,to_stage,changed_at) VALUES(?,?,?,?)', [id, cur.stage, stage, t]);
  await q('UPDATE positions SET updated_at=? WHERE id=?', [t, cur.pid]);
  const d = templateDraft(cur, { role: cur.role, recruiter: cur.recruiter }, stage, cur.recruiter);
  return (await q('INSERT INTO email_drafts(candidate_id,stage,to_email,subject,body,generated_by,status,created_at) VALUES(?,?,?,?,?,?,?,?) RETURNING id', [id, stage, cur.email || '', d.subject, d.body, 'template', 'Draft', t]))[0].id;
}
app.put('/api/candidates/:id/stage', async (req, res) => {
  const { stage } = req.body || {};
  if (!STAGES.includes(stage)) return bad(res, 'Invalid stage');
  if (!await one('SELECT 1 x FROM candidates WHERE id=?', [num(req.params.id)])) return bad(res, 'Candidate not found', 404);
  res.json({ ok: true, draft_id: await tx((q) => changeStage(q, num(req.params.id), stage)) });
});
app.post('/api/candidates/bulk-stage', async (req, res) => {
  const { ids, stage } = req.body || {};
  if (!STAGES.includes(stage) || !Array.isArray(ids)) return bad(res, 'Invalid request');
  const n = await tx(async (q) => { let c = 0; for (const id of ids) if (await changeStage(q, num(id), stage) !== null) c++; return c; });
  res.json({ ok: true, updated: n });
});

app.get('/api/candidates/:id/resume', async (req, res) => {
  const c = await one('SELECT resume_file, resume_name FROM candidates WHERE id=?', [num(req.params.id)]);
  if (!c?.resume_file) return bad(res, 'No resume stored for this candidate', 404);
  const f = await storage.open(c.resume_file, c.resume_name);
  if (!f) return bad(res, 'Resume file not found in storage', 404);
  if (f.url) return res.redirect(f.url);
  res.download(f.path, c.resume_name || path.basename(c.resume_file));
});

/* ---------- interviews ---------- */
app.get('/api/interviews', async (req, res) => {
  const d = await loadEnriched();
  const byId = new Map(d.candidates.map((c) => [c.id, c]));
  res.json(d.interviews.map((i) => { const c = byId.get(i.candidate_id); return { ...i, candidate: c?.name, role: c?.role, req_id: c?.req_id, bu: c?.bu, recruiter: c?.recruiter, position_id: c?.position_id }; }));
});
app.post('/api/interviews', async (req, res) => {
  const b = req.body || {};
  if (!await one('SELECT 1 x FROM candidates WHERE id=?', [num(b.candidate_id)])) return bad(res, 'Candidate not found');
  if (!b.scheduled_at || Number.isNaN(new Date(b.scheduled_at).getTime())) return bad(res, 'Valid interview date and time required');
  if (!clean(b.interviewer)) return bad(res, 'Interviewer name required');
  const r = await one('INSERT INTO interviews(candidate_id,round,scheduled_at,interviewer,interviewer_email,mode,status,feedback_status,created_at) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id',
    [num(b.candidate_id), INTERVIEW_ROUNDS.includes(b.round) ? b.round : 'Other', new Date(b.scheduled_at).toISOString(), clean(b.interviewer), clean(b.interviewer_email), clean(b.mode) || 'Video', 'Scheduled', 'Pending', nowIso()]);
  res.status(201).json({ id: r.id });
});
app.put('/api/interviews/:id', async (req, res) => {
  const cur = await one('SELECT * FROM interviews WHERE id=?', [num(req.params.id)]);
  if (!cur) return bad(res, 'Interview not found', 404);
  const b = { ...cur, ...req.body };
  const when = new Date(b.scheduled_at); if (Number.isNaN(when.getTime())) return bad(res, 'Invalid date');
  await query('UPDATE interviews SET round=?,scheduled_at=?,interviewer=?,interviewer_email=?,mode=?,status=?,feedback_status=?,feedback_text=? WHERE id=?',
    [b.round, when.toISOString(), clean(b.interviewer), clean(b.interviewer_email), clean(b.mode), b.status, b.feedback_status, clean(b.feedback_text), cur.id]);
  res.json({ ok: true });
});
app.delete('/api/interviews/:id', async (req, res) => { await query('DELETE FROM interviews WHERE id=?', [num(req.params.id)]); res.json({ ok: true }); });

/* ---------- email drafts (never sent by the system) ---------- */
app.get('/api/emails', async (req, res) => {
  res.json(await query('SELECT e.*, c.name candidate, p.role, p.recruiter, p.req_id FROM email_drafts e JOIN candidates c ON c.id=e.candidate_id JOIN positions p ON p.id=c.position_id ORDER BY e.id DESC LIMIT 200'));
});
app.put('/api/emails/:id', async (req, res) => {
  const cur = await one('SELECT * FROM email_drafts WHERE id=?', [num(req.params.id)]);
  if (!cur) return bad(res, 'Draft not found', 404);
  const b = { ...cur, ...req.body };
  if (!['Draft', 'Approved', 'Discarded'].includes(b.status)) return bad(res, 'Invalid status');
  await query('UPDATE email_drafts SET to_email=?,subject=?,body=?,status=?,reviewed_at=? WHERE id=?', [clean(b.to_email), clean(b.subject), b.body, b.status, b.status === cur.status ? cur.reviewed_at : nowIso(), cur.id]);
  res.json({ ok: true });
});
app.post('/api/emails/:id/refine', async (req, res) => {
  if (!aiAvailable()) return bad(res, 'AI is not configured (set OPENROUTER_API_KEY).', 503);
  const e = await one('SELECT * FROM email_drafts WHERE id=?', [num(req.params.id)]);
  if (!e) return bad(res, 'Draft not found', 404);
  const body = await askText({ system: 'Polish this recruiting email draft: warm, professional, concise. Keep all facts unchanged, do not add new commitments, dates or numbers. Return only the email body.', user: e.body, maxTokens: 600 });
  await query("UPDATE email_drafts SET body=?, generated_by='ai' WHERE id=?", [body, e.id]);
  res.json({ ok: true });
});

/* ---------- dashboards, notifications, insights ---------- */
app.get('/api/notifications', async (req, res) => {
  const all = await buildNotifications();
  res.json(req.query.recruiter ? all.filter((n) => n.recruiter === req.query.recruiter) : all);
});
app.get('/api/insights', async (req, res) => res.json(await buildInsights(req.query)));

/* ---------- reports ---------- */
app.get('/api/reports', (req, res) => res.json(Object.entries(REPORTS).map(([key, v]) => ({ key, title: v.title }))));
app.get('/api/reports/:type', async (req, res) => {
  const r = await buildReport(req.params.type, req.query);
  if (!r) return bad(res, 'Unknown report', 404);
  const fmt = req.query.format;
  if (fmt === 'csv') { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${r.type}-report.csv"`); return res.send('﻿' + toCsv(r)); }
  if (fmt === 'xlsx') { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${r.type}-report.xlsx"`); return res.send(Buffer.from(await toXlsx(r))); }
  res.json(r);
});

app.post('/api/weekly/generate', async (req, res) => {
  const bus = req.body?.bu ? [req.body.bu] : (await query('SELECT DISTINCT bu FROM positions ORDER BY bu')).map((r) => r.bu);
  if (!bus.length) return bad(res, 'No business units yet');
  const reports = [];
  for (const bu of bus) reports.push(await generateWeekly(bu, req.body?.week_end));
  res.json(reports);
});
app.get('/api/weekly', async (req, res) => {
  const rows = await query('SELECT * FROM weekly_reports ORDER BY id DESC LIMIT 60');
  res.json(rows.map((r) => ({ ...r, metrics: JSON.parse(r.metrics) })));
});
app.get('/api/weekly/pdf', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean);
  const reports = (await Promise.all(ids.map(getWeekly))).filter(Boolean);
  if (!reports.length) return bad(res, 'No reports selected', 404);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="weekly-hiring-summary.pdf"');
  res.send(await weeklyPdf(reports));
});

/* ---------- static client (local / self-hosted; Vercel serves it from the CDN) ---------- */
const dist = path.join(__dirname, '..', 'client', 'dist');
if (!process.env.VERCEL && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.path.startsWith('/api') ? next() : res.sendFile(path.join(dist, 'index.html'))));
}

app.use('/api', (req, res) => bad(res, 'Not found', 404));
app.use((err, req, res, next) => { // eslint-disable-line
  console.error(err);
  if (err instanceof multer.MulterError) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? `File is larger than ${MAX_MB} MB` : err.message);
  bad(res, err.message || 'Server error', 500);
});

export default app;
