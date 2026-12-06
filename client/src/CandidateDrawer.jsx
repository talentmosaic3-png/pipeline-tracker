import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, fmtDate, fmtDateTime, toLocalInput } from './api';
import { useMeta } from './App';
import { StageBadge, Field, useToast, Modal } from './ui';

const FIELDS = [['name', 'Name'], ['email', 'Email'], ['phone', 'Phone'], ['current_company', 'Current company'], ['previous_companies', 'Previous companies'], ['total_experience', 'Total experience'], ['relevant_experience', 'Relevant experience'], ['education', 'Education'], ['location', 'Location'], ['linkedin', 'LinkedIn']];

export function InterviewModal({ candidate, existing, onClose, onSaved }) {
  const meta = useMeta(); const toast = useToast();
  const [f, setF] = useState(existing ? { ...existing, scheduled_at: toLocalInput(existing.scheduled_at) } : { round: ['L1 Interview', 'L2 Interview', 'HR Round'].includes(candidate?.stage) ? candidate.stage : 'L1 Interview', scheduled_at: toLocalInput(Date.now() + 86400000), interviewer: '', interviewer_email: '', mode: 'Video' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      if (existing) await api.put(`/api/interviews/${existing.id}`, { ...f, scheduled_at: new Date(f.scheduled_at).toISOString() });
      else await api.post('/api/interviews', { ...f, candidate_id: candidate.id, scheduled_at: new Date(f.scheduled_at).toISOString() });
      toast('Interview saved — reminder will appear in-app before the interview'); onSaved(); onClose();
    } catch (e) { toast(e.message, true); }
  };
  return <Modal title={existing ? 'Update interview' : 'Schedule interview'} onClose={onClose}>
    <div className="grid2">
      <Field label="Round"><select value={f.round} onChange={set('round')}>{meta.rounds.map((r) => <option key={r}>{r}</option>)}</select></Field>
      <Field label="Date & time"><input type="datetime-local" value={f.scheduled_at} onChange={set('scheduled_at')} /></Field>
      <Field label="Interviewer"><input value={f.interviewer} onChange={set('interviewer')} placeholder="Name" /></Field>
      <Field label="Interviewer email (optional)"><input value={f.interviewer_email} onChange={set('interviewer_email')} /></Field>
      <Field label="Mode"><select value={f.mode} onChange={set('mode')}><option>Video</option><option>On-site</option><option>Phone</option></select></Field>
      {existing && <Field label="Status"><select value={f.status} onChange={set('status')}><option>Scheduled</option><option>Cancelled</option></select></Field>}
      {existing && <Field label="Feedback"><select value={f.feedback_status} onChange={set('feedback_status')}><option>Pending</option><option>Received</option></select></Field>}
    </div>
    {existing && <div style={{ marginTop: 14 }}><Field label="Feedback notes"><textarea rows={3} value={f.feedback_text || ''} onChange={set('feedback_text')} /></Field></div>}
    <div className="actions" style={{ marginTop: 20, justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
  </Modal>;
}

export default function CandidateDrawer({ id, onClose, onChanged }) {
  const meta = useMeta(); const toast = useToast();
  const { data: c, reload } = useApi(`/api/candidates/${id}`);
  const positions = useApi('/api/positions');
  const [edit, setEdit] = useState(null);
  const [iv, setIv] = useState(null);
  const changed = () => { reload(); onChanged?.(); };
  if (!c) return <div className="drawerWrap"><div className="drawer"><div className="sk" /></div></div>;

  const setStage = async (stage) => { try { const r = await api.put(`/api/candidates/${id}/stage`, { stage }); toast(r.draft_id ? `Moved to ${stage} — email draft created for your review` : `Already in ${stage}`); changed(); } catch (e) { toast(e.message, true); } };
  const saveEdit = async () => { try { await api.put(`/api/candidates/${id}`, edit); toast('Profile updated'); setEdit(null); changed(); } catch (e) { toast(e.message, true); } };
  const remove = async () => { if (!confirm(`Delete ${c.name || 'this candidate'} and all history?`)) return; await api.del(`/api/candidates/${id}`); toast('Candidate deleted'); onChanged?.(); onClose(); };

  return <div className="drawerWrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="drawer">
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
      <div><h2>{c.name || 'Unnamed candidate'}</h2><div className="muted">{c.role} · <Link to={`/positions/${c.position_id}`} style={{ textDecoration: 'underline' }}>{c.req_id}</Link> · {c.bu}</div></div>
      <button className="btn sm" onClick={onClose}>Close</button>
    </div>
    {c.duplicates.length > 0 && <div className="banner warn">⚠ Possible duplicate of {c.duplicates.map((d) => `${d.name} (${d.req_id}; ${d.reasons.join(', ')})`).join('; ')}</div>}
    <div className="card">
      <h3>Stage <StageBadge stage={c.stage} /></h3>
      <select value={c.stage} onChange={(e) => setStage(e.target.value)}>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select>
      <dl className="kv" style={{ marginTop: 14 }}>
        <dt>Previous stage</dt><dd>{c.prev_stage || '—'}</dd><dt>Last stage change</dt><dd>{fmtDateTime(c.stage_changed_at)}</dd>
        <dt>Time in stage</dt><dd>{c.stage_age_days}d {c.stuck && <span className="badge red">Beyond TAT ({c.tat_days}d)</span>}</dd><dt>Last updated</dt><dd>{fmtDateTime(c.updated_at)}</dd><dt>Recruiter</dt><dd>{c.recruiter}</dd>
      </dl>
      {c.pending_actions.length > 0 && <div style={{ marginTop: 12, display: 'flex', gap: 6, flexWrap: 'wrap' }}>{c.pending_actions.map((a, i) => <span key={i} className={`badge ${a.severity === 'high' ? 'red' : a.severity === 'medium' ? 'amber' : ''}`}>{a.text}</span>)}</div>}
    </div>
    <div className="card">
      <h3>Profile {!edit ? <button className="btn sm" onClick={() => setEdit({ ...c })}>Edit</button> : <span className="actions"><button className="btn sm" onClick={() => setEdit(null)}>Cancel</button><button className="btn sm primary" onClick={saveEdit}>Save</button></span>}</h3>
      {!edit ? <dl className="kv">{FIELDS.map(([k, l]) => <><dt key={k + 'l'}>{l}</dt><dd key={k}>{c[k] || <span className="muted">Not available</span>}</dd></>)}
        <dt>Resume</dt><dd>{c.resume_file ? <a href={`/api/candidates/${id}/resume`} style={{ textDecoration: 'underline' }}>{c.resume_name || 'Download'}</a> : <span className="muted">None stored</span>}</dd>
        <dt>Source</dt><dd>{c.extraction_mode === 'ai' ? 'AI-extracted' : c.extraction_mode === 'heuristic' ? 'Rule-based fallback extraction' : c.extraction_mode === 'sample' ? 'Sample data' : 'Manual'}</dd><dt>Added</dt><dd>{fmtDate(c.created_at)}</dd></dl>
        : <div className="grid">{FIELDS.map(([k, l]) => <Field key={k} label={l}><input value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}
          <Field label="Move to position"><select value={edit.position_id} onChange={(e) => setEdit({ ...edit, position_id: Number(e.target.value) })}>{(positions.data || []).filter((p) => p.status !== 'Closed' || p.id === c.position_id).map((p) => <option key={p.id} value={p.id}>{p.req_id} · {p.role}</option>)}</select></Field></div>}
    </div>
    <div className="card">
      <h3>Interviews <button className="btn sm" onClick={() => setIv({})}>+ Schedule</button></h3>
      {c.interviews.length === 0 && <div className="muted">None scheduled.</div>}
      {c.interviews.map((i) => <div key={i.id} className="item"><span className={`ic ${i.feedback_overdue ? 'high' : i.feedback_pending ? 'medium' : 'info'}`} /><div className="body">
        <div className="t">{i.round} · {fmtDateTime(i.scheduled_at)}</div><div className="d">{i.interviewer || 'Interviewer TBD'} · {i.mode} {i.status === 'Cancelled' && <span className="badge">Cancelled</span>}</div>
        <div className="d">{i.feedback_overdue ? <span className="badge red">Feedback overdue</span> : i.feedback_pending ? <span className="badge amber">Awaiting feedback</span> : i.feedback_status === 'Received' ? <span className="badge green">Feedback received</span> : i.reminder_due ? <span className="badge blue">Reminder: coming up</span> : <span className="badge">Upcoming</span>} {i.feedback_text}</div>
      </div><button className="btn sm" onClick={() => setIv(i)}>Update</button></div>)}
    </div>
    <div className="card"><h3>Stage history</h3><div className="timeline">{c.history.map((h) => <div key={h.id}>{h.from_stage ? <>{h.from_stage} → <b>{h.to_stage}</b></> : <>Added at <b>{h.to_stage}</b></>}<div className="small muted">{fmtDateTime(h.changed_at)}</div></div>)}</div></div>
    <div className="card"><h3>Email drafts <Link to="/emails" className="small muted">Open all</Link></h3>{c.drafts.length === 0 ? <div className="muted">Drafts are created automatically when the stage changes.</div> : c.drafts.slice(0, 3).map((d) => <div key={d.id} className="item"><div className="body"><div className="t">{d.subject}</div><div className="d">{d.stage} · {d.status} · {fmtDateTime(d.created_at)}</div></div></div>)}</div>
    <button className="btn danger sm" onClick={remove}>Delete candidate</button>
    {iv && <InterviewModal candidate={c} existing={iv.id ? iv : null} onClose={() => setIv(null)} onSaved={changed} />}
  </div></div>;
}
