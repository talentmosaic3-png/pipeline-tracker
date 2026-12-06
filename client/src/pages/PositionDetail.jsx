import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useApi, fmtDate } from '../api';
import { useMeta } from '../App';
import { Topbar, Card, DataTable, StageBadge, StatusBadge, PriorityBadge, Skeleton, ErrorBox, useToast, Icon, STAGE_COLORS } from '../ui';
import { PositionForm } from './Positions';
import CandidateDrawer from '../CandidateDrawer';

export default function PositionDetail() {
  const { id } = useParams(); const meta = useMeta(); const toast = useToast();
  const { data, error, reload } = useApi(`/api/positions/${id}`);
  const [form, setForm] = useState(false); const [open, setOpen] = useState(null); const [sel, setSel] = useState([]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Skeleton />;
  const { position: p, candidates } = data;
  const bulk = async (stage) => { if (!stage) return; await api.post('/api/candidates/bulk-stage', { ids: sel, stage }); toast(`${sel.length} candidate(s) moved to ${stage}`); setSel([]); reload(); };
  const setStage = async (c, stage) => { await api.put(`/api/candidates/${c.id}/stage`, { stage }); toast(`${c.name} → ${stage}. Email draft ready for review.`); reload(); };
  const toggle = (cid) => setSel((s) => (s.includes(cid) ? s.filter((x) => x !== cid) : [...s, cid]));
  const cols = [
    { key: 'sel', label: '', sortable: false, render: (c) => <input type="checkbox" style={{ width: 16 }} checked={sel.includes(c.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(c.id)} /> },
    { key: 'name', label: 'Candidate', className: 'name', render: (c) => <>{c.name || 'Unnamed'}<div className="small muted">{c.email || 'no email'}</div></> },
    { key: 'current_company', label: 'Current company' }, { key: 'total_experience', label: 'Experience' },
    { key: 'stage', label: 'Stage', render: (c) => <select value={c.stage} onClick={(e) => e.stopPropagation()} onChange={(e) => setStage(c, e.target.value)} style={{ minWidth: 130 }}>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select> },
    { key: 'stage_age_days', label: 'In stage', render: (c) => c.active ? <>{c.stage_age_days}d {c.stuck && <span className="badge red">TAT</span>}</> : '—' },
    { key: 'pending', label: 'Pending actions', sortable: false, render: (c) => c.pending_actions.slice(0, 2).map((a, i) => <div key={i} className="small" style={{ color: a.severity === 'high' ? 'var(--danger)' : 'var(--ink-2)' }}>{a.text}</div>) },
    { key: 'updated_at', label: 'Updated', render: (c) => fmtDate(c.updated_at) },
  ];
  return <>
    <Topbar eyebrow={<Link to="/positions">← Open positions</Link>} title={p.role}>
      <Link to={`/upload?position=${p.id}`} className="btn accent"><Icon n="upload" />Upload resumes</Link><button className="btn" onClick={() => setForm(true)}>Edit</button>
    </Topbar>
    <div className="grid cols-23" style={{ marginBottom: 18 }}>
      <Card><dl className="kv" style={{ gridTemplateColumns: '150px 1fr 150px 1fr' }}>
        <dt>Requisition</dt><dd>{p.req_id}</dd><dt>Business unit</dt><dd>{p.bu}</dd>
        <dt>Hiring manager</dt><dd>{p.hiring_manager || '—'}</dd><dt>Recruiter</dt><dd>{p.recruiter || '—'}</dd>
        <dt>Location</dt><dd>{p.location || '—'}</dd><dt>Priority</dt><dd><PriorityBadge priority={p.priority} /></dd>
        <dt>Opened</dt><dd>{fmtDate(p.opening_date)} · {p.position_age_days}d ago</dd><dt>Target closure</dt><dd>{fmtDate(p.target_date)} {p.status !== 'Closed' && (p.overdue ? <span className="badge red">{-p.days_to_target}d overdue</span> : p.nearing ? <span className="badge amber">{p.days_to_target}d left</span> : <span className="badge green">On track</span>)}</dd>
        <dt>Status</dt><dd><StatusBadge status={p.status} /></dd><dt>Progress</dt><dd><div className="progress"><i style={{ width: `${p.progress}%` }} /></div></dd>
      </dl>{p.attention && <div className="banner warn" style={{ marginTop: 14, marginBottom: 0 }}>⚠ {p.attention_reasons.join(' · ')}</div>}</Card>
      <Card title="Pipeline by stage"><div style={{ display: 'grid', gap: 6 }}>{meta.stages.map((s) => <div key={s} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span><span className="dot" style={{ background: STAGE_COLORS[s], marginRight: 8 }} />{s}</span><b className="mono">{p.stage_counts[s]}</b></div>)}</div></Card>
    </div>
    <Card title={`Candidates (${candidates.length})`}>
      <DataTable columns={cols} rows={candidates} onRowClick={(c) => setOpen(c.id)} rowClass={(c) => (c.stuck ? 'stuck' : '')} search={(c) => `${c.name} ${c.email} ${c.current_company} ${c.stage}`} empty="No candidates yet. Upload resumes to populate this tracker."
        toolbar={sel.length > 0 && <><span className="small muted">{sel.length} selected</span><select style={{ width: 'auto' }} value="" onChange={(e) => bulk(e.target.value)}><option value="">Bulk move to…</option>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select></>} />
    </Card>
    {form && <PositionForm position={p} onClose={() => setForm(false)} onSaved={reload} />}
    {open && <CandidateDrawer id={open} onClose={() => setOpen(null)} onChanged={reload} />}
  </>;
}
