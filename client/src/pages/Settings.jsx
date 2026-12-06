import { useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { useMeta } from '../App';
import { Topbar, Card, Field, useToast, Skeleton } from '../ui';

export default function Settings() {
  const meta = useMeta(); const toast = useToast();
  const { data } = useApi('/api/settings');
  const [s, setS] = useState(null);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <Skeleton />;
  const save = async () => { await api.put('/api/settings', s); await meta.reloadMeta(); toast('Settings saved — alerts recalculated'); };
  const tat = Object.keys(s.tat_days);
  return <>
    <Topbar eyebrow="Configuration" title="Settings"><button className="btn primary" onClick={save}>Save settings</button></Topbar>
    <div className="grid cols-2">
      <Card title="Stage TAT thresholds (days)"><p className="muted" style={{ marginTop: 0 }}>A candidate is "stuck" when they stay in a stage longer than its TAT. Joined, Rejected and Withdrawn are never flagged.</p>
        <div className="grid2">{tat.map((k) => <Field key={k} label={k}><input type="number" min="0" value={s.tat_days[k]} onChange={(e) => setS({ ...s, tat_days: { ...s.tat_days, [k]: e.target.value } })} /></Field>)}</div></Card>
      <Card title="Reminders & alerts"><div className="grid">
        <Field label="Interview reminder lead time (hours)"><input type="number" min="0" value={s.reminder_hours} onChange={(e) => setS({ ...s, reminder_hours: e.target.value })} /></Field>
        <Field label="Feedback overdue after interview (hours)"><input type="number" min="0" value={s.feedback_sla_hours} onChange={(e) => setS({ ...s, feedback_sla_hours: e.target.value })} /></Field>
        <Field label="Position 'nearing target' warning (days)"><input type="number" min="0" value={s.position_warning_days} onChange={(e) => setS({ ...s, position_warning_days: e.target.value })} /></Field></div></Card>
      <Card title="Integrations status"><dl className="kv" style={{ gridTemplateColumns: '170px 1fr' }}>
        <dt>AI provider</dt><dd>{meta.ai.available ? <span className="badge green">Connected · {meta.ai.model}</span> : <span className="badge amber">Not configured — fallback mode</span>}</dd>
        <dt>Email sending</dt><dd><span className="badge">Not connected — drafts only</span></dd><dt>Scheduled reports</dt><dd><span className="badge">Not configured — generate on demand</span></dd></dl>
        <p className="small muted">Set <code>OPENROUTER_API_KEY</code> (or <code>ANTHROPIC_API_KEY</code>) in the environment and restart/redeploy to enable AI.</p></Card>
    </div>
  </>;
}
