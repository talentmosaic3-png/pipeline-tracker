import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, Link, useLocation } from 'react-router-dom';
import { api, useApi, fmtDateTime } from './api';
import { Icon, ToastProvider, Skeleton, ErrorBox } from './ui';
import Dashboard from './pages/Dashboard';
import Positions from './pages/Positions';
import PositionDetail from './pages/PositionDetail';
import Pipeline from './pages/Pipeline';
import Upload from './pages/Upload';
import Interviews from './pages/Interviews';
import Emails from './pages/Emails';
import BUHead from './pages/BUHead';
import Reports from './pages/Reports';
import Settings from './pages/Settings';

const MetaCtx = createContext(null);
export const useMeta = () => useContext(MetaCtx);

const NAV = [
  ['/', 'Dashboard', 'dash'], ['/positions', 'Open Positions', 'brief'], ['/pipeline', 'Candidate Pipeline', 'users'], ['/upload', 'Upload Resumes', 'upload'],
  ['/interviews', 'Interviews', 'cal'], ['/emails', 'Email Drafts', 'mail'], ['/bu-head', 'BU Head View', 'eye'], ['/reports', 'Reports', 'chart'], ['/settings', 'Settings', 'gear'],
];

function Bell() {
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi('/api/notifications');
  const ref = useRef();
  const loc = useLocation();
  useEffect(() => { setOpen(false); reload(); }, [loc.pathname, loc.search]); // eslint-disable-line
  useEffect(() => { const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false); document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  const n = data || [];
  const hi = n.filter((x) => x.severity === 'high').length;
  return <div className="bell" ref={ref}>
    <button className="btn" style={{ padding: 10 }} onClick={() => setOpen(!open)} aria-label="Notifications"><Icon n="bell" />{n.length > 0 && <span className="n" style={{ background: hi ? undefined : 'var(--warn)' }}>{n.length}</span>}</button>
    {open && <div className="pop">
      <h3 style={{ marginBottom: 6 }}>In-app notifications</h3>
      <div className="small muted" style={{ marginBottom: 8 }}>Internal alerts only — no emails are sent automatically.</div>
      <div className="list">{n.length === 0 && <div className="empty">All clear 🎉</div>}{n.slice(0, 40).map((x, i) => <Link key={i} to={x.link} className="item"><span className={`ic ${x.severity}`} /><div className="body"><div className="t">{x.title}</div><div className="d">{x.text}</div><div className="small muted">Owner: {x.recruiter || 'Unassigned'}</div></div></Link>)}</div>
    </div>}
  </div>;
}

export default function App() {
  const { data: meta, error, reload } = useApi('/api/meta');
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenu(false), [loc.pathname]);
  if (error) return <div className="main"><ErrorBox error={`Cannot reach the server: ${error}. Start it with "npm start".`} /></div>;
  if (!meta) return <div className="main"><Skeleton /></div>;
  return <ToastProvider><MetaCtx.Provider value={{ ...meta, reloadMeta: reload }}>
    <div className="app">
      <aside className={`side ${menu ? 'open' : ''}`}>
        <div className="brand"><i />Pipeline</div>
        <nav className="nav">{NAV.map(([to, label, ic]) => <NavLink key={to} to={to} end={to === '/'}><Icon n={ic} />{label}</NavLink>)}</nav>
        <div className="spacer" />
        <div className="aipill"><b><span className={`dot ${meta.ai.available ? 'ok' : 'warn'}`} />{meta.ai.available ? 'AI enabled' : 'Demo / fallback mode'}</b>{meta.ai.available ? `Model: ${meta.ai.model}` : 'No ANTHROPIC_API_KEY set. Resume parsing uses a basic rule-based fallback and summaries are rule-based.'}</div>
      </aside>
      <div>
        <div className="mobilebar"><button className="btn" style={{ padding: 8 }} onClick={() => setMenu(!menu)}><Icon n="menu" /></button><span className="brand" style={{ padding: 0 }}><i />Pipeline</span><Bell /></div>
        <main className="main">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: -8 }} className="desktop-bell"><div className="hide-m"><Bell /></div></div>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/positions" element={<Positions />} />
            <Route path="/positions/:id" element={<PositionDetail />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/upload" element={<Upload />} />
            <Route path="/interviews" element={<Interviews />} />
            <Route path="/emails" element={<Emails />} />
            <Route path="/bu-head" element={<BUHead />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<div className="empty">Page not found. <Link to="/" style={{ textDecoration: 'underline' }}>Back to dashboard</Link></div>} />
          </Routes>
        </main>
      </div>
    </div>
  </MetaCtx.Provider></ToastProvider>;
}
