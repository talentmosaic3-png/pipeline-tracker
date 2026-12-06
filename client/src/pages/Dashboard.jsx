import { useMemo } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useApi, qs, fmtDate, fmtDateTime } from '../api';
import { useMeta } from '../App';
import { Topbar, Kpi, Card, Bars, FilterBar, Icon, StatusBadge, PriorityBadge, Skeleton, Empty, STAGE_COLORS } from '../ui';

export default function Dashboard() {
  const meta = useMeta();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const f = Object.fromEntries(sp);
  const query = qs(f);
  const pos = useApi('/api/positions');
  const cands = useApi(`/api/candidates${query}`);
  const ints = useApi('/api/interviews');
  const notes = useApi('/api/notifications');
  const insights = useApi(`/api/insights${query}`);

  const v = useMemo(() => {
    if (!pos.data || !cands.data || !ints.data) return null;
    const P = pos.data.filter((p) => (!f.bu || p.bu === f.bu) && (!f.recruiter || p.recruiter === f.recruiter) && (!f.role || p.role === f.role) && (!f.status || p.status === f.status) && (!f.priority || p.priority === f.priority));
    const ids = new Set(P.map((p) => p.id));
    const C = cands.data.filter((c) => ids.has(c.position_id));
    const active = C.filter((c) => c.active);
    const byCount = (arr, key) => Object.entries(arr.reduce((m, x) => ((m[x[key] || '—'] = (m[x[key] || '—'] || 0) + 1), m), {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const cid = new Set(C.map((c) => c.id));
    const I = ints.data.filter((i) => cid.has(i.candidate_id));
    return {
      P, C, active,
      open: P.filter((p) => p.status === 'Open'), hold: P.filter((p) => p.status === 'On Hold'), attention: P.filter((p) => p.attention),
      interviewing: C.filter((c) => ['L1 Interview', 'L2 Interview', 'HR Round'].includes(c.stage)), offers: C.filter((c) => c.stage === 'Offer'),
      stuck: C.filter((c) => c.stuck), overdue: P.filter((p) => p.overdue),
      byPos: byCount(active, 'role').slice(0, 8), byBu: byCount(active, 'bu'),
      stages: meta.stages.map((s) => ({ label: s, value: C.filter((c) => c.stage === s).length, color: STAGE_COLORS[s] })),
      recOpen: byCount(P.filter((p) => p.status === 'Open'), 'recruiter'), recPipe: byCount(active, 'recruiter'),
      upcoming: I.filter((i) => i.upcoming).slice(0, 6), feedback: I.filter((i) => i.feedback_pending).slice(0, 6),
      recent: [...P].sort((a, b) => b.last_activity.localeCompare(a.last_activity)).slice(0, 6),
    };
  }, [pos.data, cands.data, ints.data, f.bu, f.recruiter, f.role, f.status, f.priority, meta.stages]); // eslint-disable-line

  const maxStage = v ? Math.max(1, ...v.stages.map((s) => s.value)) : 1;
  const L = (o) => `/pipeline${qs({ ...f, ...o })}`;
  const toPos = (o) => `/positions${qs({ ...f, ...o })}`;

  return <>
    <Topbar eyebrow="HR / TA dashboard" title="Hiring, at a glance.">
      <Link to="/upload" className="btn accent"><Icon n="upload" />Upload resumes</Link>
      <Link to="/positions?new=1" className="btn primary"><Icon n="plus" />New position</Link>
    </Topbar>
    <FilterBar meta={meta} values={f} onChange={(x) => setSp(Object.fromEntries(Object.entries(x).filter(([, val]) => val)))} />
    {!v ? <Skeleton /> : <>
      <div className="kpis">
        <Kpi label="Open positions" value={v.open.length} sub={`${v.P.length} total`} to={toPos({ status: 'Open' })} tone="dark" />
        <Kpi label="Candidates in pipeline" value={v.active.length} sub={`${v.C.length} all-time`} to={L({ active: '1' })} />
        <Kpi label="Interviews in progress" value={v.interviewing.length} sub="L1 · L2 · HR" to={L({ group: 'interview' })} />
        <Kpi label="Offers released" value={v.offers.length} sub="awaiting acceptance" to={L({ stage: 'Offer' })} />
        <Kpi label="Positions on hold" value={v.hold.length} to={toPos({ status: 'On Hold' })} />
        <Kpi label="Need attention" value={v.attention.length} sub={`${v.overdue.length} past target`} to={toPos({ attention: '1' })} tone={v.attention.length ? 'alert' : ''} />
      </div>

      <div className="grid cols-23" style={{ marginBottom: 18 }}>
        <Card title="Stage-wise distribution" count="click a stage to filter">
          <div className="funnel">{v.stages.map((s) => <Link key={s.label} to={L({ stage: s.label })} className="col"><b>{s.value}</b><i style={{ height: `${(s.value / maxStage) * 100}%`, background: s.color }} />{s.label}</Link>)}</div>
        </Card>
        <Card title="AI hiring insights" action={<span className={`badge ${insights.data?.mode === 'ai' ? 'lime' : 'amber'}`}>{insights.data?.mode === 'ai' ? 'AI' : 'Rule-based'}</span>}>
          {!insights.data ? <div className="sk" /> : <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8, color: 'var(--ink-2)' }}>{insights.data.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
        </Card>
      </div>

      <div className="grid cols-3" style={{ marginBottom: 18 }}>
        <Card title="Position-wise candidates" count="active"><Bars rows={v.byPos} to={(r) => L({ role: r.label })} /></Card>
        <Card title="BU-wise candidates" count="active"><Bars rows={v.byBu} to={(r) => L({ bu: r.label })} /></Card>
        <Card title="Recruiter-wise pipeline" count="active candidates"><Bars rows={v.recPipe} to={(r) => L({ recruiter: r.label })} /></Card>
      </div>

      <div className="grid cols-2" style={{ marginBottom: 18 }}>
        <Card title="Candidates stuck beyond TAT" count={v.stuck.length} action={<Link className="small muted" to={L({ stuck: '1' })}>View all →</Link>}>
          <div className="list">{v.stuck.length === 0 && <Empty>No candidates beyond TAT 🎉</Empty>}{v.stuck.sort((a, b) => b.stage_age_days - a.stage_age_days).slice(0, 6).map((c) => <Link key={c.id} to={`/pipeline?candidate=${c.id}`} className="item"><span className="ic high" /><div className="body"><div className="t">{c.name} <span className="muted">· {c.role}</span></div><div className="d">{c.stage} for {c.stage_age_days}d (TAT {c.tat_days}d) · owner <b>{c.recruiter}</b></div></div></Link>)}</div>
        </Card>
        <Card title="Positions beyond target closure" count={v.overdue.length} action={<Link className="small muted" to={toPos({ attention: '1' })}>View all →</Link>}>
          <div className="list">{v.overdue.length === 0 && <Empty>All positions within target</Empty>}{v.overdue.sort((a, b) => a.days_to_target - b.days_to_target).map((p) => <Link key={p.id} to={`/positions/${p.id}`} className="item"><span className="ic high" /><div className="body"><div className="t">{p.role} <span className="muted">· {p.req_id}</span></div><div className="d">{-p.days_to_target}d past target ({fmtDate(p.target_date)}) · {p.bu} · owner <b>{p.recruiter}</b></div></div></Link>)}</div>
        </Card>
        <Card title="Upcoming interviews" count={v.upcoming.length}>
          <div className="list">{v.upcoming.length === 0 && <Empty>No upcoming interviews</Empty>}{v.upcoming.map((i) => <Link key={i.id} to={`/pipeline?candidate=${i.candidate_id}`} className="item"><span className={`ic ${i.reminder_due ? 'info' : ''}`} /><div className="body"><div className="t">{i.candidate} · {i.round}</div><div className="d">{fmtDateTime(i.scheduled_at)} with {i.interviewer} · {i.role} {i.reminder_due && <span className="badge blue">Reminder</span>}</div></div></Link>)}</div>
        </Card>
        <Card title="Pending interview feedback" count={v.feedback.length} action={<Link className="small muted" to="/interviews">All interviews →</Link>}>
          <div className="list">{v.feedback.length === 0 && <Empty>No feedback pending</Empty>}{v.feedback.map((i) => <Link key={i.id} to={`/pipeline?candidate=${i.candidate_id}`} className="item"><span className={`ic ${i.feedback_overdue ? 'high' : 'medium'}`} /><div className="body"><div className="t">{i.candidate} · {i.round} {i.feedback_overdue && <span className="badge red">Overdue</span>}</div><div className="d">{fmtDateTime(i.scheduled_at)} · {i.interviewer} · chase: <b>{i.recruiter}</b></div></div></Link>)}</div>
        </Card>
        <Card title="Recruiter-wise open positions"><Bars rows={v.recOpen} to={(r) => toPos({ recruiter: r.label, status: 'Open' })} /></Card>
        <Card title="Positions on hold" count={v.hold.length}>
          <div className="list">{v.hold.length === 0 && <Empty>No positions on hold</Empty>}{v.hold.map((p) => <Link key={p.id} to={`/positions/${p.id}`} className="item"><span className="ic medium" /><div className="body"><div className="t">{p.role} <span className="muted">· {p.req_id}</span></div><div className="d">{p.bu} · {p.candidate_count} candidates · owner {p.recruiter}</div></div></Link>)}</div>
        </Card>
      </div>

      <Card title="Recently updated positions">
        <div className="tablewrap"><table><thead><tr><th>Position</th><th>BU</th><th>Recruiter</th><th>Status</th><th>Priority</th><th>Active</th><th>Last activity</th></tr></thead>
          <tbody>{v.recent.map((p) => <tr key={p.id} className="click" onClick={() => nav(`/positions/${p.id}`)}><td className="name">{p.role}<div className="small muted">{p.req_id}</div></td><td>{p.bu}</td><td>{p.recruiter}</td><td><StatusBadge status={p.status} /></td><td><PriorityBadge priority={p.priority} /></td><td className="mono">{p.active_count}</td><td className="muted">{fmtDateTime(p.last_activity)}</td></tr>)}</tbody></table></div>
      </Card>
    </>}
  </>;
}
