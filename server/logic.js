import { query, getSettings, TERMINAL, STAGES } from './db.js';

const DAY = 86400000;
export const daysBetween = (a, b = new Date()) => Math.floor((new Date(b) - new Date(a)) / DAY);
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

export const STAGE_WEIGHT = { 'Screening': 15, 'L1 Interview': 35, 'L2 Interview': 55, 'HR Round': 75, 'Offer': 90, 'Joined': 100 };

export async function loadEnriched() {
  const settings = await getSettings();
  const now = new Date();
  const positions = await query('SELECT * FROM positions ORDER BY id');
  const cands = await query('SELECT * FROM candidates ORDER BY id');
  const interviews = await query('SELECT * FROM interviews ORDER BY scheduled_at');
  const posById = new Map(positions.map((p) => [p.id, p]));
  const intsByCand = new Map();
  for (const i of interviews) {
    const flag = interviewFlags(i, settings, now);
    const enriched = { ...i, ...flag };
    if (!intsByCand.has(i.candidate_id)) intsByCand.set(i.candidate_id, []);
    intsByCand.get(i.candidate_id).push(enriched);
  }

  const candidates = cands.map((c) => {
    const p = posById.get(c.position_id);
    const tat = settings.tat_days[c.stage] ?? null;
    const stageAge = daysBetween(c.stage_changed_at, now);
    const active = !TERMINAL.includes(c.stage);
    const stuck = active && tat != null && stageAge > tat;
    const ints = intsByCand.get(c.id) || [];
    const pending = pendingActions(c, p, ints, stuck, stageAge, tat);
    return {
      ...c,
      role: p?.role, req_id: p?.req_id, bu: p?.bu, recruiter: p?.recruiter, position_status: p?.status,
      stage_age_days: stageAge, tat_days: tat, stuck, active,
      total_age_days: daysBetween(c.created_at, now),
      interviews: ints, pending_actions: pending,
    };
  });

  const candsByPos = new Map();
  for (const c of candidates) { if (!candsByPos.has(c.position_id)) candsByPos.set(c.position_id, []); candsByPos.get(c.position_id).push(c); }

  const today = startOfDay(now);
  const enrichedPositions = positions.map((p) => {
    const list = candsByPos.get(p.id) || [];
    const counts = Object.fromEntries(STAGES.map((s) => [s, 0]));
    for (const c of list) counts[c.stage]++;
    const open = p.status === 'Open';
    const daysToTarget = Math.round((startOfDay(p.target_date) - today) / DAY);
    const overdue = p.status !== 'Closed' && daysToTarget < 0;
    const nearing = open && daysToTarget >= 0 && daysToTarget <= settings.position_warning_days;
    const activeCands = list.filter((c) => c.active);
    const stuckCount = list.filter((c) => c.stuck).length;
    const progress = list.reduce((m, c) => Math.max(m, STAGE_WEIGHT[c.stage] || 0), 0);
    const reasons = [];
    if (overdue) reasons.push(`${-daysToTarget}d past target closure`);
    else if (nearing) reasons.push(`Target closure in ${daysToTarget}d`);
    if (stuckCount) reasons.push(`${stuckCount} candidate${stuckCount > 1 ? 's' : ''} stuck beyond TAT`);
    if (open && list.length === 0) reasons.push('No candidates in pipeline');
    else if (open && activeCands.length === 0) reasons.push('No active candidates');
    const lastCand = list.reduce((m, c) => (c.updated_at > m ? c.updated_at : m), '');
    return {
      ...p,
      candidate_count: list.length, active_count: activeCands.length, stage_counts: counts,
      position_age_days: daysBetween(p.opening_date, p.closed_at || now),
      days_to_target: daysToTarget, overdue, nearing, stuck_count: stuckCount,
      progress, attention: p.status !== 'Closed' && reasons.length > 0, attention_reasons: reasons,
      last_activity: [p.updated_at, lastCand].sort().pop(),
    };
  });
  return { settings, positions: enrichedPositions, candidates, interviews: interviews.map((i) => ({ ...i, ...interviewFlags(i, settings, now) })) };
}

export function interviewFlags(i, settings, now = new Date()) {
  const at = new Date(i.scheduled_at);
  const cancelled = i.status === 'Cancelled';
  const past = at < now;
  const hoursUntil = (at - now) / 3600000;
  const feedbackPending = !cancelled && past && i.feedback_status === 'Pending';
  const feedbackOverdue = feedbackPending && (now - at) / 3600000 > settings.feedback_sla_hours;
  const reminderDue = !cancelled && !past && hoursUntil <= settings.reminder_hours;
  return { upcoming: !cancelled && !past, reminder_due: reminderDue, completed: !cancelled && past, feedback_pending: feedbackPending, feedback_overdue: feedbackOverdue };
}

function pendingActions(c, p, ints, stuck, stageAge, tat) {
  if (TERMINAL.includes(c.stage)) return [];
  const out = [];
  const owner = p?.recruiter || 'Unassigned';
  const round = ['L1 Interview', 'L2 Interview', 'HR Round'].includes(c.stage) ? c.stage : null;
  for (const i of ints) {
    if (i.feedback_overdue) out.push({ text: `${i.round} feedback overdue`, owner, severity: 'high' });
    else if (i.feedback_pending) out.push({ text: `Awaiting ${i.round} feedback`, owner, severity: 'medium' });
  }
  if (round && !ints.some((i) => i.round === round && i.status !== 'Cancelled' && (i.upcoming || i.completed))) out.push({ text: `Schedule ${round}`, owner, severity: 'medium' });
  if (c.stage === 'Screening') out.push({ text: 'Complete screening decision', owner, severity: 'low' });
  if (c.stage === 'Offer') out.push({ text: 'Follow up on offer acceptance', owner, severity: 'medium' });
  if (c.stage === 'On Hold') out.push({ text: 'Revisit on-hold candidate', owner, severity: 'low' });
  if (stuck) out.push({ text: `Stuck ${stageAge}d in ${c.stage} (TAT ${tat}d)`, owner, severity: 'high' });
  return out;
}

export async function buildNotifications(data) {
  data = data || await loadEnriched();
  const out = [];
  for (const i of data.interviews) {
    const c = data.candidates.find((x) => x.id === i.candidate_id);
    if (!c) continue;
    const base = { recruiter: c.recruiter, candidate_id: c.id, position_id: c.position_id, link: `/pipeline?candidate=${c.id}` };
    if (i.feedback_overdue) out.push({ ...base, type: 'feedback_overdue', severity: 'high', title: 'Interview feedback overdue', text: `${c.name || 'Candidate'} · ${i.round} with ${i.interviewer || 'interviewer'} (${c.role}) — feedback not received.`, at: i.scheduled_at });
    else if (i.feedback_pending) out.push({ ...base, type: 'feedback_pending', severity: 'medium', title: 'Awaiting interview feedback', text: `${c.name || 'Candidate'} · ${i.round} with ${i.interviewer || 'interviewer'} (${c.role}).`, at: i.scheduled_at });
    if (i.reminder_due) out.push({ ...base, type: 'interview_reminder', severity: 'info', title: 'Upcoming interview', text: `${c.name || 'Candidate'} · ${i.round} with ${i.interviewer || 'interviewer'} (${c.role}).`, at: i.scheduled_at });
  }
  for (const c of data.candidates.filter((x) => x.stuck)) {
    out.push({ type: 'stuck', severity: 'high', title: 'Candidate stuck beyond TAT', text: `${c.name || 'Candidate'} has been in ${c.stage} for ${c.stage_age_days}d (TAT ${c.tat_days}d) — ${c.role}.`, recruiter: c.recruiter, candidate_id: c.id, position_id: c.position_id, link: `/pipeline?candidate=${c.id}`, at: c.stage_changed_at });
  }
  for (const p of data.positions.filter((x) => x.overdue || x.nearing)) {
    out.push({ type: p.overdue ? 'position_overdue' : 'position_nearing', severity: p.overdue ? 'high' : 'medium', title: p.overdue ? 'Position past target closure' : 'Position nearing target closure', text: `${p.req_id} ${p.role} (${p.bu}) — ${p.overdue ? `${-p.days_to_target}d overdue` : `due in ${p.days_to_target}d`}.`, recruiter: p.recruiter, position_id: p.id, link: `/positions/${p.id}`, at: p.target_date });
  }
  const rank = { high: 0, medium: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/* ---------- Duplicate detection ---------- */
const digits = (s) => String(s || '').replace(/\D/g, '');
const last10 = (s) => digits(s).slice(-10);
const li = (s) => String(s || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

export async function findDuplicates(profile, excludeId = null) {
  const rows = await query('SELECT c.*, p.req_id, p.role FROM candidates c JOIN positions p ON p.id=c.position_id');
  const hits = [];
  for (const r of rows) {
    if (excludeId && r.id === excludeId) continue;
    const reasons = [];
    if (profile.email && r.email && profile.email.toLowerCase() === r.email.toLowerCase()) reasons.push('same email');
    if (last10(profile.phone).length >= 10 && last10(profile.phone) === last10(r.phone)) reasons.push('same phone');
    if (profile.linkedin && r.linkedin && li(profile.linkedin) === li(r.linkedin)) reasons.push('same LinkedIn');
    if (!reasons.length && profile.name && r.name && nameKey(profile.name) === nameKey(r.name) && profile.current_company && r.current_company && nameKey(profile.current_company) === nameKey(r.current_company)) reasons.push('same name and current company');
    if (reasons.length) hits.push({ id: r.id, name: r.name, email: r.email, role: r.role, req_id: r.req_id, position_id: r.position_id, stage: r.stage, reasons });
  }
  return hits;
}

/* ---------- Email drafts (template-based; never auto-sent) ---------- */
const TEMPLATES = {
  'Screening': ['Application received – {role}', 'Thank you for applying for the {role} position. We have received your profile and our team is currently reviewing it. We will get back to you shortly with next steps.'],
  'L1 Interview': ['Interview invitation (Round 1) – {role}', 'We are pleased to inform you that your profile has been shortlisted for the {role} position. We would like to invite you for the first interview round. Please share your availability for the coming days and we will confirm the schedule and joining link.'],
  'L2 Interview': ['Interview invitation (Round 2) – {role}', 'Thank you for taking the time to speak with us. We are happy to move you forward to the second interview round for the {role} position. Please share your availability and we will confirm the details.'],
  'HR Round': ['HR discussion – {role}', 'Congratulations on progressing to the HR discussion for the {role} position. Please share a convenient time over the next few days so we can discuss expectations, compensation and logistics.'],
  'Offer': ['Offer discussion – {role}', 'We are delighted to let you know that we would like to extend an offer for the {role} position. Our team will share the formal offer details shortly. Please let us know a good time to walk you through it.'],
  'Joined': ['Welcome aboard – {role}', 'Welcome to the team! We are excited to have you join us as {role}. Please reach out to us if you need anything ahead of or during your onboarding.'],
  'Rejected': ['Update on your application – {role}', 'Thank you for your interest in the {role} position and for the time you invested in our process. After careful consideration we have decided not to move forward with your application at this time. We will keep your profile on record for future opportunities.'],
  'On Hold': ['Your application is on hold – {role}', 'Thank you for your patience. Your application for the {role} position is currently on hold while we finalise some internal decisions. We will update you as soon as there is progress.'],
  'Withdrawn': ['Application withdrawal confirmed – {role}', 'We have noted that you have withdrawn your application for the {role} position. Thank you for your time, and we wish you all the best. You are welcome to apply again in the future.'],
};

export function templateDraft(candidate, position, stage, recruiterName) {
  const [subj, body] = TEMPLATES[stage] || TEMPLATES['Screening'];
  const fill = (s) => s.replaceAll('{role}', position.role);
  return {
    subject: fill(subj),
    body: `Dear ${candidate.name || 'Candidate'},\n\n${fill(body)}\n\nBest regards,\n${recruiterName || position.recruiter || 'Talent Acquisition Team'}\nTalent Acquisition`,
  };
}
