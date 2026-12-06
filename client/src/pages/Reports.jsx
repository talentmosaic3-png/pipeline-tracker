import { useState } from 'react';
import { api, useApi, qs, fmtDateTime } from '../api';
import { useMeta } from '../App';
import { Topbar, Card, DataTable, Skeleton, useToast, Icon, Empty } from '../ui';

const TABS = [['bu', 'BU-wise'], ['recruiter', 'Recruiter-wise'], ['position', 'Position pipeline'], ['stage', 'Stage distribution'], ['position_ageing', 'Position ageing'], ['candidate_ageing', 'Candidate ageing'], ['progress', 'Hiring progress'], ['weekly', 'Weekly summary']];
const METRICS = [['open_positions', 'Open positions'], ['new_positions', 'New positions'], ['candidates_added', 'Candidates added'], ['stage_moves', 'Stage movements'], ['interviews_completed', 'Interviews completed'], ['offers_released', 'Offers released'], ['positions_closed', 'Positions closed'], ['positions_on_hold', 'On hold'], ['positions_past_target', 'Past target'], ['candidates_stuck', 'Stuck beyond TAT'], ['pending_actions', 'Pending actions']];

function Weekly() {
  const meta = useMeta(); const toast = useToast();
  const { data, reload } = useApi('/api/weekly');
  const [bu, setBu] = useState(''); const [busy, setBusy] = useState(false);
  const generate = async () => { setBusy(true); try { await api.post('/api/weekly/generate', { bu }); toast('Weekly summary generated'); reload(); } catch (e) { toast(e.message, true); } setBusy(false); };
  // latest report per BU
  const latest = []; const seen = new Set();
  for (const r of data || []) if (!seen.has(r.bu)) { seen.add(r.bu); latest.push(r); }
  const pdf = (ids) => window.open(`/api/weekly/pdf?ids=${ids.join(',')}`, '_blank');
  return <>
    <div className="actions" style={{ marginBottom: 16 }}>
      <select style={{ width: 'auto', borderRadius: 99 }} value={bu} onChange={(e) => setBu(e.target.value)}><option value="">All business units</option>{meta.bus.map((b) => <option key={b}>{b}</option>)}</select>
      <button className="btn primary" onClick={generate} disabled={busy}>{busy ? 'Generating…' : 'Generate weekly summary'}</button>
      {latest.length > 1 && <button className="btn" onClick={() => pdf(latest.map((r) => r.id))}><Icon n="down" />PDF (all latest)</button>}
    </div>
    <div className="banner info">Covers the last 7 days. Generated on demand — scheduled delivery is not configured. {meta.ai.available ? 'Narrative written by AI from the metrics.' : 'AI not configured: narrative is a rule-based fallback and labelled as such.'}</div>
    {!data ? <Skeleton /> : latest.length === 0 ? <Card><Empty>No weekly summaries yet. Click “Generate weekly summary”.</Empty></Card> :
      <div className="grid">{latest.map((r) => <Card key={r.id} title={`${r.bu} · ${r.metrics.week_start} → ${r.metrics.week_end}`} action={<span className="actions"><span className={`badge ${r.summary_mode === 'ai' ? 'lime' : 'amber'}`}>{r.summary_mode === 'ai' ? 'AI summary' : 'Rule-based summary'}</span><button className="btn sm" onClick={() => pdf([r.id])}><Icon n="down" />PDF</button></span>}>
        <div className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>{METRICS.map(([k, l]) => <div key={k} className="kpi" style={{ padding: 12, boxShadow: 'none' }}><div className="l">{l}</div><div className="v" style={{ fontSize: 30 }}>{r.metrics[k]}</div></div>)}</div>
        <div className="reporttext">{r.summary}</div>
        <div className="small muted" style={{ marginTop: 10 }}>Generated {fmtDateTime(r.generated_at)}</div></Card>)}</div>}
  </>;
}

export default function Reports() {
  const meta = useMeta();
  const [tab, setTab] = useState('bu'); const [f, setF] = useState({});
  const url = tab === 'weekly' ? null : `/api/reports/${tab}${qs(f)}`;
  const { data } = useApi(url || '/api/reports');
  const cols = data && data.columns ? data.columns.map((c) => ({ key: c, label: c, render: (r) => (r[c] === '' || r[c] == null ? <span className="muted">—</span> : String(r[c])) })) : [];
  return <>
    <Topbar eyebrow="Analytics" title="Reports">{tab !== 'weekly' && <><a className="btn" href={`/api/reports/${tab}${qs({ ...f, format: 'csv' })}`}><Icon n="down" />CSV</a><a className="btn primary" href={`/api/reports/${tab}${qs({ ...f, format: 'xlsx' })}`}><Icon n="down" />Excel</a></>}</Topbar>
    <div className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'weekly' ? <Weekly /> : <>
      <div className="filters">{[['bu', 'Business unit', meta.bus], ['recruiter', 'Recruiter', meta.recruiters], ['status', 'Position status', ['Open', 'On Hold', 'Closed']], ['priority', 'Priority', ['High', 'Medium', 'Low']], ['stage', 'Stage', meta.stages]].map(([k, l, o]) => <select key={k} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">{l}: All</option>{o.map((x) => <option key={x}>{x}</option>)}</select>)}{Object.values(f).some(Boolean) && <button className="btn sm" onClick={() => setF({})}>Clear</button>}</div>
      <Card title={data?.title} count={data?.rows ? `${data.rows.length} rows` : ''}>{!data || !data.rows ? <Skeleton /> : <DataTable key={tab} columns={cols} rows={data.rows.map((r, i) => ({ ...r, __id: i }))} rowKey="__id" search={(r) => Object.values(r).join(' ')} empty="No data for these filters." pageSize={25} />}</Card></>}
  </>;
}
