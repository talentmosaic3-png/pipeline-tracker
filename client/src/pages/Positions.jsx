import { useMemo, useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, useApi, fmtDate } from '../api';
import { useMeta } from '../App';
import { Topbar, DataTable, FilterBar, StatusBadge, PriorityBadge, Stack, Modal, Field, useToast, Icon, Skeleton } from '../ui';

export function PositionForm({ position, onClose, onSaved }) {
  const meta = useMeta(); const toast = useToast();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState(position || { req_id: '', role: '', bu: '', location: '', hiring_manager: '', recruiter: '', priority: 'Medium', opening_date: today, target_date: new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10), status: 'Open' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      if (position) await api.put(`/api/positions/${position.id}`, f); else await api.post('/api/positions', f);
      toast(position ? 'Position updated' : 'Position created'); meta.reloadMeta(); onSaved?.(); onClose();
    } catch (e) { toast(e.message, true); }
  };
  const dl = (id, arr) => <datalist id={id}>{arr.map((x) => <option key={x} value={x} />)}</datalist>;
  return <Modal title={position ? `Edit ${position.req_id}` : 'New position'} onClose={onClose} wide>
    <div className="grid2">
      <Field label="Job role / designation *"><input value={f.role} onChange={set('role')} /></Field>
      <Field label="Requisition ID *"><input value={f.req_id} onChange={set('req_id')} placeholder="REQ-2001" /></Field>
      <Field label="Business unit *"><input value={f.bu} onChange={set('bu')} list="dl-bu" />{dl('dl-bu', meta.bus)}</Field>
      <Field label="Job location"><input value={f.location} onChange={set('location')} /></Field>
      <Field label="Hiring manager / BU head"><input value={f.hiring_manager} onChange={set('hiring_manager')} list="dl-hm" />{dl('dl-hm', meta.managers)}</Field>
      <Field label="Assigned recruiter"><input value={f.recruiter} onChange={set('recruiter')} list="dl-rec" />{dl('dl-rec', meta.recruiters)}</Field>
      <Field label="Hiring priority"><select value={f.priority} onChange={set('priority')}><option>High</option><option>Medium</option><option>Low</option></select></Field>
      <Field label="Status"><select value={f.status} onChange={set('status')}><option>Open</option><option>On Hold</option><option>Closed</option></select></Field>
      <Field label="Position opening date *"><input type="date" value={f.opening_date} onChange={set('opening_date')} /></Field>
      <Field label="Target closure date *"><input type="date" value={f.target_date} onChange={set('target_date')} /></Field>
    </div>
    <div className="actions" style={{ marginTop: 22, justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>{position ? 'Save changes' : 'Create position'}</button></div>
  </Modal>;
}

export default function Positions() {
  const meta = useMeta(); const nav = useNavigate(); const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const { data, reload } = useApi('/api/positions');
  const [form, setForm] = useState(null);
  useEffect(() => { if (sp.get('new')) { setForm({}); const n = new URLSearchParams(sp); n.delete('new'); setSp(n, { replace: true }); } }, []); // eslint-disable-line
  const f = Object.fromEntries(sp);
  const rows = useMemo(() => (data || []).filter((p) => (!f.bu || p.bu === f.bu) && (!f.recruiter || p.recruiter === f.recruiter) && (!f.role || p.role === f.role) && (!f.status || p.status === f.status) && (!f.priority || p.priority === f.priority) && (!f.attention || p.attention)), [data, sp]); // eslint-disable-line

  const quick = async (p, status) => { try { await api.put(`/api/positions/${p.id}`, { status }); toast(`${p.req_id} marked ${status}`); reload(); } catch (e) { toast(e.message, true); } };
  const cols = [
    { key: 'role', label: 'Position', className: 'name', render: (p) => <>{p.role}<div className="small muted">{p.req_id} · {p.location || 'No location'}</div></> },
    { key: 'bu', label: 'BU' }, { key: 'recruiter', label: 'Recruiter' }, { key: 'hiring_manager', label: 'Hiring manager' },
    { key: 'priority', label: 'Priority', render: (p) => <PriorityBadge priority={p.priority} />, sort: (p) => ({ High: 0, Medium: 1, Low: 2 })[p.priority] },
    { key: 'status', label: 'Status', render: (p) => <StatusBadge status={p.status} /> },
    { key: 'candidate_count', label: 'Pipeline', render: (p) => <div style={{ minWidth: 130 }}><Stack counts={p.stage_counts} order={meta.stages} /><div className="small muted" style={{ marginTop: 4 }}>{p.active_count} active / {p.candidate_count}</div></div> },
    { key: 'progress', label: 'Progress', render: (p) => <div className="progress"><i style={{ width: `${p.progress}%` }} /></div> },
    { key: 'target_date', label: 'Target', render: (p) => <>{fmtDate(p.target_date)}{p.status !== 'Closed' && (p.overdue ? <div><span className="badge red">{-p.days_to_target}d overdue</span></div> : p.nearing ? <div><span className="badge amber">{p.days_to_target}d left</span></div> : null)}</> },
    { key: 'position_age_days', label: 'Age', render: (p) => `${p.position_age_days}d` },
    { key: 'act', label: '', sortable: false, render: (p) => <div className="actions" onClick={(e) => e.stopPropagation()}><button className="btn sm" onClick={() => setForm(p)}>Edit</button>{p.status !== 'Closed' ? <button className="btn sm" onClick={() => quick(p, 'Closed')}>Close</button> : <button className="btn sm" onClick={() => quick(p, 'Open')}>Re-open</button>}</div> },
  ];
  return <>
    <Topbar eyebrow="Requisitions" title="Open positions"><Link to="/upload" className="btn accent"><Icon n="upload" />Upload resumes</Link><button className="btn primary" onClick={() => setForm({})}><Icon n="plus" />New position</button></Topbar>
    <FilterBar meta={meta} values={f} fields={['bu', 'recruiter', 'role', 'status', 'priority']} onChange={(x) => setSp(Object.fromEntries(Object.entries({ ...x, attention: f.attention }).filter(([, v]) => v)))} />
    {f.attention && <div className="banner warn">Showing positions that require attention. <button className="btn sm" onClick={() => { const n = new URLSearchParams(sp); n.delete('attention'); setSp(n); }}>Show all</button></div>}
    <div className="card">{!data ? <Skeleton /> : <DataTable columns={cols} rows={rows} onRowClick={(p) => nav(`/positions/${p.id}`)} search={(p) => `${p.role} ${p.req_id} ${p.bu} ${p.recruiter} ${p.hiring_manager} ${p.location}`} empty="No positions match these filters." rowClass={(p) => (p.attention ? '' : '')} />}</div>
    {f.attention && rows.length > 0 && <div className="card" style={{ marginTop: 18 }}><h3>Why they need attention</h3><div className="list">{rows.map((p) => <Link key={p.id} to={`/positions/${p.id}`} className="item"><span className="ic high" /><div className="body"><div className="t">{p.role} <span className="muted">· {p.req_id}</span></div><div className="d">{p.attention_reasons.join(' · ')} · owner {p.recruiter}</div></div></Link>)}</div></div>}
    {form && <PositionForm position={form.id ? form : null} onClose={() => setForm(null)} onSaved={reload} />}
  </>;
}
