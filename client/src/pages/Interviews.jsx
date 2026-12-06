import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useApi, fmtDateTime } from '../api';
import { Topbar, Card, DataTable, Skeleton, useToast, Field, Modal } from '../ui';
import { InterviewModal } from '../CandidateDrawer';

function Schedule({ onClose, onSaved }) {
  const { data } = useApi('/api/candidates');
  const [cid, setCid] = useState('');
  const c = (data || []).find((x) => String(x.id) === cid);
  if (c) return <InterviewModal candidate={c} onClose={onClose} onSaved={onSaved} />;
  return <Modal title="Schedule interview" onClose={onClose}>
    <Field label="Candidate"><select value={cid} onChange={(e) => setCid(e.target.value)}><option value="">Select candidate…</option>{(data || []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name} — {x.role} ({x.stage})</option>)}</select></Field>
    <div className="small muted" style={{ marginTop: 10 }}>Pick a candidate to continue to date, time and interviewer details.</div>
  </Modal>;
}

export default function Interviews() {
  const { data, reload } = useApi('/api/interviews');
  const nav = useNavigate(); const toast = useToast();
  const [tab, setTab] = useState('upcoming'); const [add, setAdd] = useState(false); const [edit, setEdit] = useState(null);
  const sets = useMemo(() => {
    const d = (data || []).filter((i) => i.status !== 'Cancelled');
    return { upcoming: d.filter((i) => i.upcoming).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)), feedback: d.filter((i) => i.feedback_pending).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)), done: d.filter((i) => i.completed && !i.feedback_pending).reverse(), all: data || [] };
  }, [data]);
  const markFb = async (i) => { await api.put(`/api/interviews/${i.id}`, { feedback_status: 'Received' }); toast('Feedback marked as received'); reload(); };
  const cols = [
    { key: 'scheduled_at', label: 'When', render: (i) => fmtDateTime(i.scheduled_at) },
    { key: 'candidate', label: 'Candidate', className: 'name' }, { key: 'role', label: 'Position', render: (i) => <>{i.role}<div className="small muted">{i.req_id}</div></> },
    { key: 'round', label: 'Round' }, { key: 'interviewer', label: 'Interviewer' }, { key: 'mode', label: 'Mode' },
    { key: 'recruiter', label: 'Recruiter' },
    { key: 'state', label: 'Status', render: (i) => i.status === 'Cancelled' ? <span className="badge">Cancelled</span> : i.feedback_overdue ? <span className="badge red">Feedback overdue</span> : i.feedback_pending ? <span className="badge amber">Awaiting feedback</span> : i.upcoming ? (i.reminder_due ? <span className="badge blue">Reminder: coming up</span> : <span className="badge">Scheduled</span>) : <span className="badge green">Feedback received</span> },
    { key: 'act', label: '', sortable: false, render: (i) => <div className="actions" onClick={(e) => e.stopPropagation()}>{i.feedback_pending && <button className="btn sm" onClick={() => markFb(i)}>Feedback received</button>}<button className="btn sm" onClick={() => setEdit(i)}>Edit</button></div> },
  ];
  const tabs = [['upcoming', `Upcoming (${sets.upcoming.length})`], ['feedback', `Awaiting feedback (${sets.feedback.length})`], ['done', 'Completed'], ['all', 'All']];
  return <>
    <Topbar eyebrow="Coordination" title="Interviews"><button className="btn primary" onClick={() => setAdd(true)}>+ Schedule interview</button></Topbar>
    <div className="banner info">Reminders are internal and in-app only (see the bell icon). Nothing is emailed to interviewers or candidates by the system.</div>
    <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    <Card>{!data ? <Skeleton /> : <DataTable columns={cols} rows={sets[tab]} onRowClick={(i) => nav(`/pipeline?candidate=${i.candidate_id}`)} rowClass={(i) => (i.feedback_overdue ? 'stuck' : '')} search={(i) => `${i.candidate} ${i.role} ${i.interviewer} ${i.recruiter}`} empty="Nothing here." />}</Card>
    {add && <Schedule onClose={() => setAdd(false)} onSaved={reload} />}
    {edit && <InterviewModal candidate={{ id: edit.candidate_id }} existing={edit} onClose={() => setEdit(null)} onSaved={reload} />}
  </>;
}
