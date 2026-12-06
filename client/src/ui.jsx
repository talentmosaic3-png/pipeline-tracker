import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

/* ---------- icons ---------- */
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };
export const Icon = ({ n }) => ({
  dash: <svg viewBox="0 0 24 24" {...P}><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></svg>,
  brief: <svg viewBox="0 0 24 24" {...P}><rect x="3" y="7" width="18" height="13" rx="3" /><path d="M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2M3 13h18" /></svg>,
  users: <svg viewBox="0 0 24 24" {...P}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.5 3-5.5 6.5-5.5s5.9 2 6.5 5.5M16 4.6a3.5 3.5 0 010 6.8M18 14.8c2 .6 3.2 2.2 3.5 5.2" /></svg>,
  upload: <svg viewBox="0 0 24 24" {...P}><path d="M12 16V4M7 9l5-5 5 5M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" /></svg>,
  cal: <svg viewBox="0 0 24 24" {...P}><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  mail: <svg viewBox="0 0 24 24" {...P}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3.5 7.5l8.5 6 8.5-6" /></svg>,
  eye: <svg viewBox="0 0 24 24" {...P}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>,
  chart: <svg viewBox="0 0 24 24" {...P}><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></svg>,
  gear: <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></svg>,
  bell: <svg viewBox="0 0 24 24" {...P}><path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0" /></svg>,
  plus: <svg viewBox="0 0 24 24" {...P}><path d="M12 5v14M5 12h14" /></svg>,
  menu: <svg viewBox="0 0 24 24" {...P}><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
  down: <svg viewBox="0 0 24 24" {...P}><path d="M12 4v12M7 11l5 5 5-5M4 20h16" /></svg>,
  pipe: <svg viewBox="0 0 24 24" {...P}><path d="M3 6h8M3 12h12M3 18h16" /></svg>,
}[n]);

/* ---------- toast ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, err = false) => {
    const id = Math.random();
    setItems((x) => [...x, { id, text, err }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), err ? 6000 : 3200);
  }, []);
  return <ToastCtx.Provider value={push}>{children}<div className="toasts">{items.map((t) => <div key={t.id} className={`toast ${t.err ? 'err' : ''}`}>{t.text}</div>)}</div></ToastCtx.Provider>;
}

/* ---------- badges ---------- */
const stageCls = { 'Screening': 'stage-Screening', 'L1 Interview': 'stage-L1', 'L2 Interview': 'stage-L2', 'HR Round': 'stage-HR', 'Offer': 'stage-Offer', 'Joined': 'stage-Joined', 'Rejected': 'stage-Rejected', 'Withdrawn': 'stage-Withdrawn', 'On Hold': 'stage-Hold' };
export const StageBadge = ({ stage }) => <span className={`badge ${stageCls[stage] || ''}`}>{stage}</span>;
export const StatusBadge = ({ status }) => <span className={`badge ${status === 'Open' ? 'green' : status === 'On Hold' ? 'amber' : ''}`}><span className="dot" style={{ background: 'currentColor', width: 6, height: 6 }} />{status}</span>;
export const PriorityBadge = ({ priority }) => <span className={`badge ${priority === 'High' ? 'red' : priority === 'Medium' ? 'amber' : ''}`}>{priority}</span>;
export const STAGE_COLORS = { 'Screening': '#b9b3a3', 'L1 Interview': '#5b82e0', 'L2 Interview': '#3b5fc4', 'HR Round': '#8a66d6', 'Offer': '#e0a13a', 'Joined': '#2f8a5b', 'Rejected': '#d9776a', 'On Hold': '#9a9a9a', 'Withdrawn': '#c9a29b' };

/* ---------- layout bits ---------- */
export const Topbar = ({ eyebrow, title, children }) => (
  <div className="topbar"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1></div><div className="actions">{children}</div></div>
);
export const Card = ({ title, count, children, className = '', action }) => (
  <div className={`card ${className}`}>{title && <h3><span>{title}</span>{action || (count != null && <span className="count">{count}</span>)}</h3>}{children}</div>
);
export const Kpi = ({ label, value, sub, to, tone }) => {
  const inner = <><div className="l">{label}</div><div className="v mono">{value}</div><div className="s">{sub || ' '}</div></>;
  return to ? <Link to={to} className={`kpi ${tone || ''}`}>{inner}</Link> : <div className={`kpi ${tone || ''}`}>{inner}</div>;
};
export const Empty = ({ children }) => <div className="empty">{children}</div>;
export const Skeleton = ({ n = 3 }) => <div className="grid">{Array.from({ length: n }, (_, i) => <div key={i} className="sk" />)}</div>;
export const ErrorBox = ({ error }) => error ? <div className="banner err">{error}</div> : null;

export function Modal({ title, onClose, children, wide }) {
  return <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal" style={wide ? { width: 'min(860px,100%)' } : null}><h2>{title}</h2>{children}</div></div>;
}

export function Bars({ rows, max, to }) {
  const m = max || Math.max(1, ...rows.map((r) => r.value));
  return <div className="bars">{rows.length === 0 && <Empty>No data</Empty>}{rows.map((r) => {
    const body = <><span className="lab" title={r.label}>{r.label}</span><span className="track"><span className="fill" style={{ width: `${(r.value / m) * 100}%`, display: 'block', background: r.color }} /></span><span className="val mono">{r.value}</span></>;
    const href = to && to(r);
    return href ? <Link key={r.label} to={href} className="bar">{body}</Link> : <div key={r.label} className="bar">{body}</div>;
  })}</div>;
}

export function Stack({ counts, order }) {
  const total = order.reduce((s, k) => s + (counts[k] || 0), 0);
  return <div className="stack" title={order.filter((k) => counts[k]).map((k) => `${k}: ${counts[k]}`).join(' · ')}>{total === 0 ? null : order.filter((k) => counts[k]).map((k) => <span key={k} style={{ width: `${(counts[k] / total) * 100}%`, background: STAGE_COLORS[k] }} />)}</div>;
}

/* ---------- searchable, sortable table ---------- */
export function DataTable({ columns, rows, rowKey = 'id', onRowClick, rowClass, search, empty = 'Nothing to show', toolbar, pageSize = 50 }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(0);
  const data = useMemo(() => {
    let r = rows;
    if (q && search) { const s = q.toLowerCase(); r = r.filter((x) => search(x).toLowerCase().includes(s)); }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key); const val = col.sort || ((x) => x[col.key]);
      r = [...r].sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? '')); return sort.dir * c; });
    }
    return r;
  }, [rows, q, sort, columns, search]);
  const pages = Math.max(1, Math.ceil(data.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const view = data.slice(cur * pageSize, cur * pageSize + pageSize);
  return <div>
    {(search || toolbar) && <div className="filters" style={{ justifyContent: 'space-between' }}>{search ? <input placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} style={{ minWidth: 220 }} /> : <span />}<div className="actions">{toolbar}</div></div>}
    <div className="tablewrap"><table>
      <thead><tr>{columns.map((c) => <th key={c.key} className={c.sortable === false ? '' : 'sortable'} onClick={() => c.sortable !== false && setSort((s) => (s?.key === c.key ? { key: c.key, dir: -s.dir } : { key: c.key, dir: 1 }))}>{c.label}{sort?.key === c.key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>)}</tr></thead>
      <tbody>{view.map((r) => <tr key={r[rowKey]} className={`${onRowClick ? 'click' : ''} ${rowClass ? rowClass(r) : ''}`} onClick={() => onRowClick?.(r)}>{columns.map((c) => <td key={c.key} className={c.className || ''}>{c.render ? c.render(r) : r[c.key] || <span className="muted">—</span>}</td>)}</tr>)}</tbody>
    </table>{view.length === 0 && <Empty>{empty}</Empty>}</div>
    {pages > 1 && <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 12 }}><span className="small muted">Page {cur + 1} of {pages} · {data.length} rows</span><button className="btn sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Prev</button><button className="btn sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button></div>}
  </div>;
}

/* ---------- filters ---------- */
export function FilterBar({ meta, values, onChange, fields = ['bu', 'recruiter', 'role', 'status', 'priority', 'stage'] }) {
  const opts = { bu: ['Business Unit', meta.bus], recruiter: ['Recruiter', meta.recruiters], role: ['Job Role', meta.roles], status: ['Position Status', ['Open', 'On Hold', 'Closed']], priority: ['Priority', ['High', 'Medium', 'Low']], stage: ['Stage', meta.stages] };
  const active = Object.values(values).some(Boolean);
  return <div className="filters">{fields.map((f) => <select key={f} value={values[f] || ''} onChange={(e) => onChange({ ...values, [f]: e.target.value })}><option value="">{opts[f][0]}: All</option>{opts[f][1].map((o) => <option key={o}>{o}</option>)}</select>)}{active && <button className="btn sm" onClick={() => onChange({})}>Clear</button>}</div>;
}

export const Field = ({ label, children }) => <label className="f">{label}{children}</label>;
