import { useEffect, useMemo, useState } from 'react';
import { useApi, fmtDate, fmtDateTime } from '../api';
import { useMeta } from '../App';
import { Topbar, Card, Kpi, StatusBadge, PriorityBadge, StageBadge, Stack, Skeleton, Empty, STAGE_COLORS } from '../ui';

export default function BUHead() {
  const meta = useMeta();
  const [bu, setBu] = useState(localStorage.getItem('bu') || '');
  useEffect(() => { if (!bu && meta.bus[0]) setBu(meta.bus[0]); }, [meta.bus, bu]);
  const pos = useApi('/api/positions'); const cands = useApi('/api/candidates'); const ints = useApi('/api/interviews');
  const [req, setReq] = useState('');
  const v = useMemo(() => {
    if (!pos.data || !cands.data || !ints.data || !bu) return null;
    const P = pos.data.filter((p) => p.bu === bu); const ids = new Set(P.map((p) => p.id));
    const C = cands.data.filter((c) => ids.has(c.position_id)); const cid = new Set(C.map((c) => c.id));
    return { P, C, open: P.filter((p) => p.status === 'Open'), I: ints.data.filter((i) => cid.has(i.candidate_id) && i.upcoming), attention: P.filter((p) => p.attention),
      ageing: [...P.filter((p) => p.status !== 'Closed')].sort((a, b) => b.position_age_days - a.position_age_days).slice(0, 5),
      pending: C.flatMap((c) => c.pending_actions.map((a) => ({ ...a, candidate: c.name, role: c.role, id: `${c.id}-${a.text}` }))).filter((a) => a.severity !== 'low') };
  }, [pos.data, cands.data, ints.data, bu]);
  const sel = v && v.P.find((p) => String(p.id) === req);
  const stageTotals = v ? meta.stages.map((s) => ({ s, n: v.C.filter((c) => c.stage === s).length })) : [];
  const max = Math.max(1, ...stageTotals.map((x) => x.n));

  return <>
    <Topbar eyebrow="Business unit head view" title={bu || 'Business unit'}>
      <select value={bu} onChange={(e) => { setBu(e.target.value); localStorage.setItem('bu', e.target.value); setReq(''); }} style={{ width: 'auto', borderRadius: 99 }}>{meta.bus.map((b) => <option key={b}>{b}</option>)}</select>
    </Topbar>
    <div className="small muted" style={{ marginTop: -14, marginBottom: 16 }}>Recruitment progress and accountability only — candidate contact details are not shown in this view.</div>
    {!v ? <Skeleton /> : <>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
        <Kpi label="Open positions" value={v.open.length} sub={`${v.P.filter((p) => p.status === 'On Hold').length} on hold`} tone="dark" />
        <Kpi label="Active candidates" value={v.C.filter((c) => c.active).length} sub="across all requisitions" />
        <Kpi label="Upcoming interviews" value={v.I.length} />
        <Kpi label="Need attention" value={v.attention.length} sub={`${v.P.filter((p) => p.overdue).length} past target closure`} tone={v.attention.length ? 'alert' : ''} />
      </div>
      <div className="grid cols-23" style={{ marginBottom: 18 }}>
        <Card title="Position-wise hiring progress" count="click a row to see its pipeline">
          <div className="tablewrap"><table><thead><tr><th>Position</th><th>Priority</th><th>Pipeline</th><th>Progress</th><th>Target closure</th><th>Status</th></tr></thead>
            <tbody>{v.P.map((p) => <tr key={p.id} className="click" style={{ background: String(p.id) === req ? '#f3f1ea' : undefined }} onClick={() => setReq(String(p.id))}>
              <td className="name">{p.role}<div className="small muted">{p.req_id} · {p.location}</div></td><td><PriorityBadge priority={p.priority} /></td>
              <td style={{ minWidth: 120 }}><Stack counts={p.stage_counts} order={meta.stages} /><div className="small muted">{p.active_count} active</div></td>
              <td style={{ minWidth: 90 }}><div className="progress"><i style={{ width: `${p.progress}%` }} /></div><div className="small muted">{p.progress}%</div></td>
              <td>{fmtDate(p.target_date)}{p.status !== 'Closed' && (p.overdue ? <div><span className="badge red">{-p.days_to_target}d overdue</span></div> : p.nearing ? <div><span className="badge amber">{p.days_to_target}d left</span></div> : null)}</td><td><StatusBadge status={p.status} /></td></tr>)}</tbody></table>{v.P.length === 0 && <Empty>No positions in this BU.</Empty>}</div>
        </Card>
        <Card title="Candidates at each stage">
          <div className="funnel">{stageTotals.map(({ s, n }) => <div key={s} className="col"><b>{n}</b><i style={{ height: `${(n / max) * 100}%`, background: STAGE_COLORS[s] }} />{s.replace(' Interview', '').replace(' Round', '')}</div>)}</div>
        </Card>
      </div>
      {sel && <div style={{ marginBottom: 18 }}><Card title={`Pipeline — ${sel.role} (${sel.req_id})`} action={<button className="btn sm" onClick={() => setReq('')}>Close</button>}>
        <div className="tablewrap"><table><thead><tr><th>Candidate</th><th>Current company</th><th>Experience</th><th>Stage</th><th>In stage</th><th>Pending action</th></tr></thead>
          <tbody>{v.C.filter((c) => c.position_id === sel.id).map((c) => <tr key={c.id} className={c.stuck ? 'stuck' : ''}><td className="name">{c.name}</td><td>{c.current_company || '—'}</td><td>{c.total_experience || '—'}</td><td><StageBadge stage={c.stage} /></td><td>{c.active ? `${c.stage_age_days}d` : '—'}{c.stuck && <> <span className="badge red">TAT</span></>}</td><td className="small">{c.pending_actions[0]?.text || '—'}{c.pending_actions[0] && <div className="muted">Owner: {c.recruiter}</div>}</td></tr>)}</tbody></table>
          {v.C.filter((c) => c.position_id === sel.id).length === 0 && <Empty>No candidates mapped yet.</Empty>}</div></Card></div>}
      <div className="grid cols-2">
        <Card title="Positions requiring attention" count={v.attention.length}><div className="list">{v.attention.length === 0 && <Empty>Nothing needs attention 🎉</Empty>}{v.attention.map((p) => <div key={p.id} className="item" onClick={() => setReq(String(p.id))} style={{ cursor: 'pointer' }}><span className="ic high" /><div className="body"><div className="t">{p.role} <span className="muted">· {p.req_id}</span></div><div className="d">{p.attention_reasons.join(' · ')} · owner {p.recruiter}</div></div></div>)}</div></Card>
        <Card title="Ageing positions"><div className="list">{v.ageing.length === 0 && <Empty>No open positions</Empty>}{v.ageing.map((p) => <div key={p.id} className="item"><span className={`ic ${p.overdue ? 'high' : ''}`} /><div className="body"><div className="t">{p.role} <span className="muted">· {p.req_id}</span></div><div className="d">Open {p.position_age_days} days · target {fmtDate(p.target_date)}</div></div></div>)}</div></Card>
        <Card title="Upcoming interviews" count={v.I.length}><div className="list">{v.I.length === 0 && <Empty>No upcoming interviews</Empty>}{v.I.slice(0, 8).map((i) => <div key={i.id} className="item"><span className="ic info" /><div className="body"><div className="t">{i.role} · {i.round}</div><div className="d">{fmtDateTime(i.scheduled_at)} · {i.interviewer}</div></div></div>)}</div></Card>
        <Card title="Pending hiring actions" count={v.pending.length}><div className="list">{v.pending.length === 0 && <Empty>No pending actions</Empty>}{v.pending.slice(0, 8).map((a) => <div key={a.id} className="item"><span className={`ic ${a.severity}`} /><div className="body"><div className="t">{a.text}</div><div className="d">{a.role} · owner {a.owner}</div></div></div>)}</div></Card>
      </div>
    </>}
  </>;
}
