import { useState } from 'react';
import { api, useApi, fmtDateTime } from '../api';
import { useMeta } from '../App';
import { Topbar, Card, Skeleton, Empty, StageBadge, useToast, Field } from '../ui';

export default function Emails() {
  const meta = useMeta(); const toast = useToast();
  const { data, reload } = useApi('/api/emails');
  const [filter, setFilter] = useState('Draft'); const [sel, setSel] = useState(null); const [busy, setBusy] = useState(false);
  const list = (data || []).filter((e) => !filter || e.status === filter);
  const cur = (data || []).find((e) => e.id === sel) || null;
  const [edit, setEdit] = useState({});
  const pick = (e) => { setSel(e.id); setEdit({ to_email: e.to_email, subject: e.subject, body: e.body }); };
  const save = async (status) => { await api.put(`/api/emails/${cur.id}`, { ...edit, status: status || cur.status }); toast(status === 'Approved' ? 'Marked approved. Copy it into your email client to send — the app does not send email.' : 'Saved'); reload(); };
  const refine = async () => { setBusy(true); try { await api.post(`/api/emails/${cur.id}/refine`); toast('Polished with AI'); await reload(); setSel(null); } catch (e) { toast(e.message, true); } setBusy(false); };
  const copy = async () => { await navigator.clipboard.writeText(`To: ${edit.to_email}\nSubject: ${edit.subject}\n\n${edit.body}`); toast('Copied to clipboard'); };
  const mailto = cur ? `mailto:${encodeURIComponent(edit.to_email || '')}?subject=${encodeURIComponent(edit.subject || '')}&body=${encodeURIComponent(edit.body || '')}` : '#';
  return <>
    <Topbar eyebrow="Candidate communication" title="Email drafts" />
    <div className="banner info">Drafts are generated when a candidate changes stage. <b>Nothing is sent automatically</b> — no email integration is connected. Review, edit, approve, then send from your own mail client.</div>
    <div className="tabs">{['Draft', 'Approved', 'Discarded', ''].map((s) => <button key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>{s || 'All'}</button>)}</div>
    {!data ? <Skeleton /> : <div className="grid" style={{ gridTemplateColumns: 'minmax(260px,1fr) 2fr' }}>
      <Card title="Drafts" count={list.length}><div className="list">{list.length === 0 && <Empty>No drafts</Empty>}{list.map((e) => <div key={e.id} className="item" style={{ cursor: 'pointer', background: sel === e.id ? '#f3f1ea' : undefined, margin: '0 -10px', padding: '11px 10px', borderRadius: 10 }} onClick={() => pick(e)}><div className="body"><div className="t">{e.candidate}</div><div className="d">{e.subject}</div><div className="small muted">{fmtDateTime(e.created_at)} · {e.recruiter}</div></div><StageBadge stage={e.stage} /></div>)}</div></Card>
      <Card title={cur ? 'Review draft' : 'Select a draft'} action={cur && <span className="badge">{cur.status} · {cur.generated_by === 'ai' ? 'AI-polished' : 'Template'}</span>}>
        {!cur ? <Empty>Pick a draft on the left to review it.</Empty> : <div className="grid">
          <Field label="To"><input value={edit.to_email || ''} onChange={(e) => setEdit({ ...edit, to_email: e.target.value })} placeholder="Candidate email not available" /></Field>
          <Field label="Subject"><input value={edit.subject || ''} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></Field>
          <Field label="Body"><textarea rows={13} value={edit.body || ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
          <div className="actions"><button className="btn" onClick={() => save()}>Save edits</button><button className="btn" onClick={copy}>Copy</button><a className="btn" href={mailto}>Open in mail app</a>
            <button className="btn" disabled={busy || !meta.ai.available} title={meta.ai.available ? '' : 'AI not configured'} onClick={refine}>{busy ? 'Polishing…' : 'Polish with AI'}</button>
            <span style={{ flex: 1 }} /><button className="btn danger" onClick={() => save('Discarded')}>Discard</button><button className="btn primary" onClick={() => save('Approved')}>Approve</button></div>
        </div>}
      </Card></div>}
  </>;
}
