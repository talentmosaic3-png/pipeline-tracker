import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { query, one, STAGES, TERMINAL, nowIso } from './db.js';
import { loadEnriched } from './logic.js';
import { askText, aiAvailable } from './ai.js';

const fmtDate = (d) => (d ? String(d).slice(0, 10) : '');
const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : 0);

export function applyFilters(data, q = {}) {
  let positions = data.positions;
  if (q.bu) positions = positions.filter((p) => p.bu === q.bu);
  if (q.recruiter) positions = positions.filter((p) => p.recruiter === q.recruiter);
  if (q.role) positions = positions.filter((p) => p.role === q.role);
  if (q.status) positions = positions.filter((p) => p.status === q.status);
  if (q.priority) positions = positions.filter((p) => p.priority === q.priority);
  const ids = new Set(positions.map((p) => p.id));
  let candidates = data.candidates.filter((c) => ids.has(c.position_id));
  if (q.stage) candidates = candidates.filter((c) => c.stage === q.stage);
  return { ...data, positions, candidates };
}

const group = (arr, key) => { const m = new Map(); for (const x of arr) { const k = x[key] || '—'; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

export const REPORTS = {
  bu: { title: 'BU-wise Hiring Report', build: (d) => {
    const rows = [...group(d.positions, 'bu')].map(([bu, ps]) => {
      const ids = new Set(ps.map((p) => p.id)); const cs = d.candidates.filter((c) => ids.has(c.position_id));
      return { 'Business Unit': bu, 'Open Positions': ps.filter((p) => p.status === 'Open').length, 'On Hold': ps.filter((p) => p.status === 'On Hold').length, 'Closed': ps.filter((p) => p.status === 'Closed').length, 'Candidates': cs.length, 'Active Candidates': cs.filter((c) => c.active).length, 'Offers': cs.filter((c) => c.stage === 'Offer').length, 'Joined': cs.filter((c) => c.stage === 'Joined').length, 'Stuck Candidates': cs.filter((c) => c.stuck).length, 'Positions Past Target': ps.filter((p) => p.overdue).length };
    }); return rows; } },
  recruiter: { title: 'Recruiter-wise Hiring Report', build: (d) => [...group(d.positions, 'recruiter')].map(([r, ps]) => {
    const ids = new Set(ps.map((p) => p.id)); const cs = d.candidates.filter((c) => ids.has(c.position_id));
    return { 'Recruiter': r, 'Open Positions': ps.filter((p) => p.status === 'Open').length, 'Total Positions': ps.length, 'Active Candidates': cs.filter((c) => c.active).length, 'Interviewing': cs.filter((c) => ['L1 Interview', 'L2 Interview', 'HR Round'].includes(c.stage)).length, 'Offers': cs.filter((c) => c.stage === 'Offer').length, 'Joined': cs.filter((c) => c.stage === 'Joined').length, 'Stuck Candidates': cs.filter((c) => c.stuck).length, 'Positions Past Target': ps.filter((p) => p.overdue).length };
  }) },
  position: { title: 'Position-wise Pipeline Report', build: (d) => d.positions.map((p) => ({ 'Req ID': p.req_id, 'Role': p.role, 'BU': p.bu, 'Recruiter': p.recruiter, 'Status': p.status, ...Object.fromEntries(STAGES.map((s) => [s, p.stage_counts[s]])), 'Total': p.candidate_count })) },
  stage: { title: 'Stage-wise Candidate Distribution', build: (d) => { const total = d.candidates.length || 1; return STAGES.map((s) => { const cs = d.candidates.filter((c) => c.stage === s); return { 'Stage': s, 'Candidates': cs.length, '% of Total': Math.round((cs.length / total) * 100), 'Avg Days in Stage': avg(cs.map((c) => c.stage_age_days)), 'Stuck Beyond TAT': cs.filter((c) => c.stuck).length }; }); } },
  position_ageing: { title: 'Position Ageing Report', build: (d) => d.positions.map((p) => ({ 'Req ID': p.req_id, 'Role': p.role, 'BU': p.bu, 'Recruiter': p.recruiter, 'Priority': p.priority, 'Status': p.status, 'Opened': fmtDate(p.opening_date), 'Target Closure': fmtDate(p.target_date), 'Position Age (days)': p.position_age_days, 'Days to Target': p.status === 'Closed' ? '' : p.days_to_target, 'Flag': p.status === 'Closed' ? 'Closed' : p.overdue ? 'Past target' : p.nearing ? 'Nearing target' : 'On track' })).sort((a, b) => b['Position Age (days)'] - a['Position Age (days)']) },
  candidate_ageing: { title: 'Candidate Stage Ageing Report', build: (d) => d.candidates.filter((c) => c.active).map((c) => ({ 'Candidate': c.name, 'Role': c.role, 'Req ID': c.req_id, 'BU': c.bu, 'Recruiter': c.recruiter, 'Stage': c.stage, 'Previous Stage': c.prev_stage, 'Stage Changed': fmtDate(c.stage_changed_at), 'Days in Stage': c.stage_age_days, 'TAT (days)': c.tat_days ?? '', 'Stuck': c.stuck ? 'Yes' : 'No', 'Days in Pipeline': c.total_age_days })).sort((a, b) => b['Days in Stage'] - a['Days in Stage']) },
  progress: { title: 'Hiring Progress Report', build: (d) => d.positions.map((p) => ({ 'Req ID': p.req_id, 'Role': p.role, 'BU': p.bu, 'Recruiter': p.recruiter, 'Status': p.status, 'Candidates': p.candidate_count, 'Active': p.active_count, 'Furthest Stage': furthest(d.candidates.filter((c) => c.position_id === p.id)), 'Progress %': p.progress, 'Target Closure': fmtDate(p.target_date) })) },
};

function furthest(cs) {
  const order = ['Joined', 'Offer', 'HR Round', 'L2 Interview', 'L1 Interview', 'Screening'];
  for (const s of order) if (cs.some((c) => c.stage === s)) return s;
  return cs.length ? 'On Hold / Closed out' : '—';
}

export async function buildReport(type, q) {
  const def = REPORTS[type]; if (!def) return null;
  const rows = def.build(applyFilters(await loadEnriched(), q));
  return { type, title: def.title, columns: rows.length ? Object.keys(rows[0]) : [], rows };
}

export function toCsv(report) {
  const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  return [report.columns.map(esc).join(','), ...report.rows.map((r) => report.columns.map((c) => esc(r[c])).join(','))].join('\r\n');
}

export async function toXlsx(report) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(report.title.slice(0, 31));
  ws.columns = report.columns.map((c) => ({ header: c, key: c, width: Math.max(12, c.length + 4) }));
  ws.addRows(report.rows);
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE9E0' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return wb.xlsx.writeBuffer();
}

/* ---------------- Weekly BU summary ---------------- */
export function weekWindow(endStr) {
  const end = endStr ? new Date(endStr + 'T23:59:59.999') : new Date();
  const start = new Date(end.getTime() - 7 * 86400000 + 1);
  return { start, end };
}

export async function weeklyMetrics(bu, { start, end }) {
  const data = await loadEnriched();
  const ps = data.positions.filter((p) => p.bu === bu);
  const ids = new Set(ps.map((p) => p.id));
  const cs = data.candidates.filter((c) => ids.has(c.position_id));
  const cids = new Set(cs.map((c) => c.id));
  const s = start.toISOString(); const e = end.toISOString();
  const hist = (await query('SELECT * FROM stage_history WHERE changed_at BETWEEN ? AND ?', [s, e])).filter((h) => cids.has(h.candidate_id));
  const inWeek = (d) => d && d >= s && d <= e;
  const ints = data.interviews.filter((i) => cids.has(i.candidate_id) && inWeek(i.scheduled_at) && i.completed);
  const pending = cs.flatMap((c) => c.pending_actions.map((a) => ({ ...a, candidate: c.name, role: c.role })));
  return {
    bu, week_start: s.slice(0, 10), week_end: e.slice(0, 10),
    open_positions: ps.filter((p) => p.status === 'Open').length,
    new_positions: ps.filter((p) => inWeek(p.opening_date + 'T12:00:00.000Z') || inWeek(p.created_at)).length,
    candidates_added: cs.filter((c) => inWeek(c.created_at)).length,
    stage_moves: hist.filter((h) => h.from_stage).length,
    interviews_completed: ints.length,
    offers_released: hist.filter((h) => h.to_stage === 'Offer').length,
    joined: hist.filter((h) => h.to_stage === 'Joined').length,
    positions_closed: ps.filter((p) => inWeek(p.closed_at)).length,
    positions_on_hold: ps.filter((p) => p.status === 'On Hold').length,
    positions_past_target: ps.filter((p) => p.overdue).length,
    candidates_stuck: cs.filter((c) => c.stuck).length,
    pending_actions: pending.length,
    attention_positions: ps.filter((p) => p.attention).map((p) => ({ req_id: p.req_id, role: p.role, reasons: p.attention_reasons })),
    top_pending: pending.filter((a) => a.severity === 'high').slice(0, 8).map((a) => `${a.candidate} (${a.role}): ${a.text} — ${a.owner}`),
    stage_counts: Object.fromEntries(STAGES.map((st) => [st, cs.filter((c) => c.stage === st).length])),
  };
}

function ruleSummary(m) {
  const bits = [];
  bits.push(`${m.bu} has ${m.open_positions} open position${m.open_positions === 1 ? '' : 's'} with ${m.stage_counts['Screening'] + m.stage_counts['L1 Interview'] + m.stage_counts['L2 Interview'] + m.stage_counts['HR Round'] + m.stage_counts['Offer']} candidates in active stages.`);
  bits.push(`This week: ${m.candidates_added} candidate(s) added, ${m.stage_moves} stage movement(s), ${m.interviews_completed} interview(s) completed, ${m.offers_released} offer(s) released, ${m.joined} joining(s), ${m.positions_closed} position(s) closed.`);
  const risks = [];
  if (m.candidates_stuck) risks.push(`${m.candidates_stuck} candidate(s) are stuck beyond TAT`);
  if (m.positions_past_target) risks.push(`${m.positions_past_target} position(s) are past target closure`);
  if (m.positions_on_hold) risks.push(`${m.positions_on_hold} position(s) are on hold`);
  bits.push(risks.length ? `Bottlenecks: ${risks.join('; ')}.` : 'No major bottlenecks flagged.');
  if (m.attention_positions.length) bits.push(`Needs immediate attention: ${m.attention_positions.slice(0, 3).map((p) => `${p.req_id} ${p.role} (${p.reasons.join(', ')})`).join('; ')}.`);
  bits.push(`Suggested next steps: clear ${m.pending_actions} pending action(s), prioritise overdue interview feedback and follow up on stuck candidates.`);
  return bits.join('\n\n');
}

export async function generateWeekly(bu, endStr) {
  const win = weekWindow(endStr);
  const m = await weeklyMetrics(bu, win);
  let summary; let mode;
  if (aiAvailable()) {
    try {
      summary = await askText({
        system: 'You are a talent-acquisition analyst writing a short, professional weekly hiring summary for a Business Unit head. Use ONLY the metrics provided; do not invent numbers or names. Write 4 short sections with bold-free plain headings: Overall progress, Key achievements, Bottlenecks, Next actions (3 bullets starting with "- "). Max 220 words.',
        user: JSON.stringify(m), maxTokens: 700,
      });
      mode = 'ai';
    } catch { summary = ruleSummary(m); mode = 'rule-based'; }
  } else { summary = ruleSummary(m); mode = 'rule-based'; }
  const r = await one('INSERT INTO weekly_reports(bu,week_start,week_end,generated_at,metrics,summary,summary_mode) VALUES(?,?,?,?,?,?,?) RETURNING id', [bu, m.week_start, m.week_end, nowIso(), JSON.stringify(m), summary, mode]);
  return getWeekly(r.id);
}

export async function getWeekly(id) {
  const r = await one('SELECT * FROM weekly_reports WHERE id=?', [id]);
  return r ? { ...r, metrics: JSON.parse(r.metrics) } : null;
}

export function weeklyPdf(reports) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  reports.forEach((r, idx) => {
    if (idx) doc.addPage();
    const m = r.metrics;
    doc.font('Helvetica-Bold').fontSize(22).text('Weekly Hiring Summary');
    doc.font('Helvetica').fontSize(12).fillColor('#555').text(`${r.bu}  ·  ${m.week_start} to ${m.week_end}`).moveDown(1).fillColor('#000');
    const rows = [['Total Open Positions', m.open_positions], ['New Positions Added', m.new_positions], ['Candidates Added', m.candidates_added], ['Candidates Moved Between Stages', m.stage_moves], ['Interviews Completed', m.interviews_completed], ['Offers Released', m.offers_released], ['Positions Closed', m.positions_closed], ['Positions on Hold', m.positions_on_hold], ['Positions Beyond Target Closure', m.positions_past_target], ['Candidates Stuck Beyond TAT', m.candidates_stuck], ['Pending Actions', m.pending_actions]];
    rows.forEach(([k, v]) => { const y = doc.y; doc.fontSize(11).text(k, 50, y, { width: 350 }); doc.font('Helvetica-Bold').text(String(v), 400, y, { width: 100, align: 'right' }); doc.font('Helvetica'); doc.moveTo(50, doc.y + 2).lineTo(500, doc.y + 2).strokeColor('#ddd').stroke(); doc.moveDown(0.4); });
    doc.moveDown(1).font('Helvetica-Bold').fontSize(14).text('Summary').font('Helvetica').fontSize(11).moveDown(0.3);
    doc.text(r.summary, { lineGap: 3 });
    doc.moveDown(1).fontSize(9).fillColor('#777').text(`Summary generated by: ${r.summary_mode === 'ai' ? 'AI' : 'rule-based fallback (AI not configured)'}  ·  ${r.generated_at.slice(0, 16).replace('T', ' ')} UTC`).fillColor('#000');
  });
  doc.end();
  return done;
}

/* ---------------- AI hiring insights ---------------- */
export async function buildInsights(q) {
  const d = applyFilters(await loadEnriched(), q);
  const facts = {
    open_positions: d.positions.filter((p) => p.status === 'Open').length,
    active_candidates: d.candidates.filter((c) => c.active).length,
    stuck: d.candidates.filter((c) => c.stuck).map((c) => ({ role: c.role, stage: c.stage, days: c.stage_age_days, recruiter: c.recruiter })).slice(0, 15),
    past_target: d.positions.filter((p) => p.overdue).map((p) => ({ req: p.req_id, role: p.role, days_over: -p.days_to_target })),
    empty_pipelines: d.positions.filter((p) => p.status === 'Open' && p.active_count === 0).map((p) => p.role),
    stage_counts: Object.fromEntries(STAGES.map((s) => [s, d.candidates.filter((c) => c.stage === s).length])),
  };
  if (aiAvailable()) {
    try {
      const text = await askText({ system: 'You are a recruiting analytics assistant. From the facts given, write 3-5 concise insight bullets (each starting with "- ") on bottlenecks, risks and recommended actions. Use only the provided facts.', user: JSON.stringify(facts), maxTokens: 500 });
      return { mode: 'ai', bullets: text.split('\n').map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean) };
    } catch { /* fall through */ }
  }
  const b = [];
  if (facts.stuck.length) b.push(`${facts.stuck.length} candidate(s) have exceeded stage TAT; the longest wait is ${Math.max(...facts.stuck.map((s) => s.days))} days.`);
  if (facts.past_target.length) b.push(`${facts.past_target.length} position(s) are past target closure: ${facts.past_target.slice(0, 3).map((p) => p.req).join(', ')}.`);
  if (facts.empty_pipelines.length) b.push(`${facts.empty_pipelines.length} open position(s) have no active candidates: ${facts.empty_pipelines.slice(0, 3).join(', ')}.`);
  const top = Object.entries(facts.stage_counts).filter(([s]) => !TERMINAL.includes(s)).sort((a, b2) => b2[1] - a[1])[0];
  if (top && top[1]) b.push(`The largest active stage is ${top[0]} with ${top[1]} candidate(s).`);
  if (!b.length) b.push('No notable risks detected in the current view.');
  return { mode: 'rule-based', bullets: b };
}
