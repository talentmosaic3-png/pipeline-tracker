import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, useApi, qs, fmtDate, fmtDateTime } from '../api';
import { useMeta } from '../App';
import { Topbar, DataTable, FilterBar, Skeleton, useToast, Icon, Card } from '../ui';
import CandidateDrawer from '../CandidateDrawer';

export default function Pipeline() {
  const meta = useMeta(); const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const f = Object.fromEntries(sp);
  const server = qs({ bu: f.bu, recruiter: f.recruiter, role: f.role, status: f.status, priority: f.priority, stage: f.stage });
  const { data, reload } = useApi(`/api/candidates${server}`);
  const [sel, setSel] = useState([]);
  const open = f.candidate ? Number(f.candidate) : null;
  const setOpen = (id) => { const n = new URLSearchParams(sp); id ? n.set('candidate', id) : n.delete('candidate'); setSp(n); };

  const rows = useMemo(() => (data || []).filter((c) => (!f.active || c.active) && (!f.stuck || c.stuck) && (!f.group || (f.group === 'interview' && ['L1 Interview', 'L2 Interview', 'HR Round'].includes(c.stage)))), [data, f.active, f.stuck, f.group]);
  const extra = [f.active && 'active candidates only', f.stuck && 'stuck beyond TAT', f.group === 'interview' && 'in interview rounds'].filter(Boolean);
  const clearExtra = () => { const n = new URLSearchParams(sp); ['active', 'stuck', 'group'].forEach((k) => n.delete(k)); setSp(n); };

  const setStage = async (c, stage) => { try { await api.put(`/api/candidates/${c.id}/stage`, { stage }); toast(`${c.name} → ${stage}. Email draft created for review.`); reload(); } catch (e) { toast(e.message, true); } };
  const bulk = async (stage) => { if (!stage) return; await api.post('/api/candidates/bulk-stage', { ids: sel, stage }); toast(`${sel.length} candidate(s) moved to ${stage}`); setSel([]); reload(); };
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allSel = rows.length > 0 && rows.every((r) => sel.includes(r.id));

  const cols = [
    { key: 'sel', label: <input type="checkbox" style={{ width: 16 }} checked={allSel} onChange={() => setSel(allSel ? [] : rows.map((r) => r.id))} onClick={(e) => e.stopPropagation()} />, sortable: false, render: (c) => <input type="checkbox" style={{ width: 16 }} checked={sel.includes(c.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(c.id)} /> },
    { key: 'name', label: 'Candidate', className: 'name', render: (c) => c.name || 'Unnamed' },
    { key: 'role', label: 'Job role', render: (c) => <Link to={`/positions/${c.position_id}`} onClick={(e) => e.stopPropagation()} style={{ textDecoration: 'underline', textDecorationColor: 'var(--line)' }}>{c.role}</Link> },
    { key: 'bu', label: 'BU' }, { key: 'recruiter', label: 'Recruiter' }, { key: 'current_company', label: 'Current company' }, { key: 'total_experience', label: 'Experience' },
    { key: 'stage', label: 'Stage', render: (c) => <select value={c.stage} onClick={(e) => e.stopPropagation()} onChange={(e) => setStage(c, e.target.value)} style={{ minWidth: 128 }}>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select> },
    { key: 'created_at', label: 'Added', render: (c) => fmtDate(c.created_at) },
    { key: 'updated_at', label: 'Last updated', render: (c) => fmtDateTime(c.updated_at) },
    { key: 'stage_age_days', label: 'Stage ageing', render: (c) => c.active ? <span style={{ color: c.stuck ? 'var(--danger)' : undefined, fontWeight: c.stuck ? 600 : 400 }}>{c.stage_age_days}d{c.tat_days != null && <span className="muted"> / {c.tat_days}d</span>}</span> : <span className="muted">—</span> },
    { key: 'pending', label: 'Pending actions', sortable: false, render: (c) => <div style={{ minWidth: 170 }}>{c.pending_actions.slice(0, 2).map((a, i) => <div key={i} className="small" style={{ color: a.severity === 'high' ? 'var(--danger)' : 'var(--ink-2)' }}>• {a.text}</div>)}{c.pending_actions.length > 0 && <div className="small muted">Owner: {c.recruiter}</div>}</div> },
  ];
  const exportUrl = (fmt) => `/api/reports/candidate_ageing${qs({ bu: f.bu, recruiter: f.recruiter, role: f.role, status: f.status, priority: f.priority, stage: f.stage, format: fmt })}`;
  return <>
    <Topbar eyebrow="Tracker" title="Candidate pipeline"><a className="btn" href={exportUrl('csv')}><Icon n="down" />CSV</a><Link to="/upload" className="btn accent"><Icon n="upload" />Upload resumes</Link></Topbar>
    <FilterBar meta={meta} values={f} onChange={(x) => setSp(Object.fromEntries(Object.entries({ ...x, active: f.active, stuck: f.stuck, group: f.group }).filter(([, v]) => v)))} />
    {extra.length > 0 && <div className="banner info">Filtered: {extra.join(', ')}. <button className="btn sm" onClick={clearExtra}>Clear</button></div>}
    <Card>{!data ? <Skeleton /> : <DataTable columns={cols} rows={rows} rowClass={(c) => (c.stuck ? 'stuck' : '')} onRowClick={(c) => setOpen(c.id)} pageSize={40}
      search={(c) => `${c.name} ${c.role} ${c.bu} ${c.recruiter} ${c.current_company} ${c.stage} ${c.email}`} empty="No candidates match. Upload resumes against an open position to populate the tracker."
      toolbar={<>{sel.length > 0 && <><span className="small muted">{sel.length} selected</span><select style={{ width: 'auto' }} value="" onChange={(e) => bulk(e.target.value)}><option value="">Bulk move to…</option>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select></>}<span className="small muted">{rows.length} candidates · highlighted rows are beyond stage TAT</span></>} />}</Card>
    {open && <CandidateDrawer id={open} onClose={() => setOpen(null)} onChanged={reload} />}
  </>;
}
