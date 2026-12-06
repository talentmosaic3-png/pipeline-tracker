import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, useApi } from '../api';
import { useMeta } from '../App';
import { Topbar, Card, Icon, useToast, Field, StageBadge } from '../ui';
import { PositionForm } from './Positions';

const FIELDS = [['name', 'Name', 150], ['email', 'Email', 190], ['phone', 'Phone', 130], ['current_company', 'Current company', 150], ['previous_companies', 'Previous companies', 190], ['total_experience', 'Total exp.', 90], ['relevant_experience', 'Relevant exp.', 90], ['education', 'Education', 220], ['location', 'Location', 110], ['linkedin', 'LinkedIn', 170]];
const OK_EXT = ['.pdf', '.doc', '.docx'];

function sendFile(file, positionId, onProgress) {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/resumes/parse');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.upload.onload = () => onProgress(100);
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* ignore */ } resolve(x.status === 200 ? d : { ok: false, error: d.error || `Server error (${x.status})` }); };
    x.onerror = () => resolve({ ok: false, error: 'Network error while uploading' });
    const fd = new FormData(); fd.append('file', file); fd.append('position_id', positionId);
    x.send(fd);
  });
}

export default function Upload() {
  const meta = useMeta(); const toast = useToast(); const nav = useNavigate();
  const [sp] = useSearchParams();
  const { data: positions, reload } = useApi('/api/positions');
  const [positionId, setPositionId] = useState(sp.get('position') || '');
  const [rows, setRows] = useState([]);
  const [over, setOver] = useState(false); const [saving, setSaving] = useState(false); const [newPos, setNewPos] = useState(false);
  const input = useRef(); const queue = useRef([]); const running = useRef(0);
  const usable = (positions || []).filter((p) => p.status !== 'Closed');
  const position = usable.find((p) => String(p.id) === String(positionId));
  const patch = (key, o) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...o } : x)));

  const pump = () => {
    while (running.current < 3 && queue.current.length) {
      const job = queue.current.shift(); running.current++;
      patch(job.key, { status: 'uploading' });
      sendFile(job.file, job.positionId, (pct) => patch(job.key, { pct, status: pct >= 100 ? 'extracting' : 'uploading' })).then((res) => {
        if (res.ok) patch(job.key, { status: 'done', pct: 100, tempId: res.tempId, profile: res.profile, mode: res.mode, notice: res.notice, duplicates: res.duplicates, dupAction: res.duplicates.length ? 'skip' : 'add' });
        else patch(job.key, { status: 'error', error: res.error });
      }).finally(() => { running.current--; pump(); });
    }
  };

  const addFiles = (list) => {
    if (!position) { toast('Select a position first', true); return; }
    const files = [...list]; const fresh = [];
    for (const file of files) {
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      const key = `${Date.now()}-${Math.random()}`;
      if (!OK_EXT.includes(ext)) { fresh.push({ key, name: file.name, status: 'error', error: `Unsupported format ${ext || ''}. Use PDF, DOC or DOCX.`, pct: 0 }); continue; }
      const dup = rows.find((r) => r.name === file.name && r.size === file.size && r.status !== 'error');
      if (dup) { toast(`${file.name} is already in this batch`, true); continue; }
      fresh.push({ key, name: file.name, size: file.size, status: 'queued', pct: 0, stage: 'Screening' });
      queue.current.push({ key, file, positionId: position.id });
    }
    setRows((r) => [...r, ...fresh]); pump();
  };

  // duplicates *within this batch* (same email / phone as an earlier row)
  const d10 = (s) => String(s || '').replace(/\D/g, '').slice(-10);
  const batchDup = (r, i, arr) => arr.slice(0, i).find((o) => o.status === 'done' && ((r.profile.email && r.profile.email.toLowerCase() === o.profile.email.toLowerCase()) || (d10(r.profile.phone).length >= 10 && d10(r.profile.phone) === d10(o.profile.phone))));
  const done = rows.filter((r) => r.status === 'done').map((r, i, arr) => { const o = batchDup(r, i, arr); return o ? { ...r, dupAction: r.dupTouched ? r.dupAction : 'skip', duplicates: r.duplicates.some((d) => d.id === 'batch') ? r.duplicates : [...r.duplicates, { id: 'batch', name: o.profile.name || o.name, req_id: 'this batch', stage: 'not yet saved', reasons: ['same email/phone as another file in this upload'] }] } : r; });
  const busy = rows.some((r) => ['queued', 'uploading', 'extracting'].includes(r.status));
  const toSave = done.filter((r) => r.dupAction !== 'skip');
  const edit = (key, k, v) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, profile: { ...r.profile, [k]: v } } : r)));
  const setAllStage = (stage) => stage && setRows((rs) => rs.map((r) => (r.status === 'done' ? { ...r, stage } : r)));

  const save = async () => {
    setSaving(true);
    try {
      await api.post('/api/candidates/bulk', { position_id: position.id, candidates: toSave.map((r) => ({ tempId: r.tempId, originalName: r.name, profile: r.profile, mode: r.mode, stage: r.stage })) });
      toast(`${toSave.length} candidate(s) added to ${position.req_id} — tracker updated`);
      nav(`/positions/${position.id}`);
    } catch (e) { toast(e.message, true); setSaving(false); }
  };

  const step = rows.length === 0 ? 1 : done.length && !busy ? 3 : 2;
  const statusCell = (r) => r.status === 'error' ? <span className="badge red" title={r.error}>Failed</span> : r.status === 'done' ? <span className="badge green">Processed</span> : r.status === 'extracting' ? <span className="badge blue">AI extracting…</span> : r.status === 'uploading' ? <span className="badge">Uploading {r.pct}%</span> : <span className="badge">Queued</span>;

  return <>
    <Topbar eyebrow="Core workflow" title="Upload resumes"><Link to="/positions" className="btn">Manage positions</Link></Topbar>
    <div className="steps">{['Select position', 'Upload & AI extraction', 'Review & set status'].map((s, i) => <div key={s} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}><b>{step > i + 1 ? '✓' : i + 1}</b>{s}</div>)}</div>
    {!meta.ai.available && <div className="banner warn">⚠ <span><b>Demo / fallback mode:</b> no AI key (<code>OPENROUTER_API_KEY</code>) configured, so a basic rule-based extractor is used instead of AI. It only fills fields it can verify in the text (email, phone, LinkedIn, name, education…). Please review every row.</span></div>}

    <Card title="1 · Position" className="" action={<button className="btn sm" onClick={() => setNewPos(true)}>+ New position</button>}>
      <div className="grid2"><Field label="All candidates in this batch will be mapped to">
        <select value={positionId} onChange={(e) => setPositionId(e.target.value)} disabled={rows.length > 0}><option value="">Select an open position…</option>{usable.map((p) => <option key={p.id} value={p.id}>{p.req_id} · {p.role} · {p.bu}{p.status === 'On Hold' ? ' (On hold)' : ''}</option>)}</select></Field>
        {position && <div className="muted" style={{ alignSelf: 'end' }}>Recruiter: <b style={{ color: 'var(--ink)' }}>{position.recruiter || '—'}</b> · {position.candidate_count} candidates already mapped</div>}</div>
      {rows.length > 0 && <div className="small muted" style={{ marginTop: 10 }}>Batch is locked to this position. For candidates of a different position, finish this batch and start another upload.</div>}
    </Card>

    <div style={{ height: 18 }} />
    <div className={`drop ${over ? 'over' : ''}`} style={!position ? { opacity: .55 } : null} onClick={() => position ? input.current.click() : toast('Select a position first', true)}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}>
      <span className="ico"><Icon n="upload" /></span><h3>Drop resumes here</h3><div className="muted">or click to browse · PDF, DOC, DOCX · multiple files · up to {meta.maxUploadMb} MB each</div>
      <input ref={input} type="file" multiple hidden accept=".pdf,.doc,.docx" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
    </div>

    {rows.length > 0 && <div style={{ marginTop: 18 }}><Card title="2 · Processing" count={`${done.length} of ${rows.length} done`}>
      {rows.map((r) => <div key={r.key} className="fileRow"><div><b>{r.name}</b>{r.status === 'error' && <div className="small" style={{ color: 'var(--danger)' }}>{r.error}</div>}{r.notice && <div className="small" style={{ color: 'var(--warn)' }}>{r.notice}</div>}</div>
        <div className="progress"><i style={{ width: `${r.status === 'error' ? 100 : r.status === 'extracting' ? 100 : r.pct}%`, background: r.status === 'error' ? 'var(--danger)' : r.status === 'done' ? 'var(--ok)' : undefined, opacity: r.status === 'extracting' ? .5 : 1 }} /></div>
        <div className="actions">{statusCell(r)}{(r.status === 'error' || r.status === 'done') && <button className="btn sm" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>Remove</button>}</div></div>)}
    </Card></div>}

    {done.length > 0 && <div style={{ marginTop: 18 }}><Card title="3 · Review extracted profiles & set status" count="Edit any cell. Blank = not found in the resume.">
      <div className="actions" style={{ marginBottom: 12 }}><span className="small muted">Set all to:</span><select style={{ width: 'auto' }} value="" onChange={(e) => setAllStage(e.target.value)}><option value="">Choose stage…</option>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select></div>
      <div className="tablewrap"><table><thead><tr><th>Stage *</th><th>Source file</th>{FIELDS.map(([k, l]) => <th key={k}>{l}</th>)}<th>Check</th></tr></thead>
        <tbody>{done.map((r) => <tr key={r.key} className={r.duplicates.length ? 'dup' : ''}>
          <td><select value={r.stage} onChange={(e) => patch(r.key, { stage: e.target.value })} style={{ minWidth: 130 }}>{meta.stages.map((s) => <option key={s}>{s}</option>)}</select></td>
          <td className="small" style={{ maxWidth: 150, wordBreak: 'break-all' }}>{r.name}<div><span className={`badge ${r.mode === 'ai' ? 'lime' : 'amber'}`}>{r.mode === 'ai' ? 'AI' : 'Fallback'}</span></div></td>
          {FIELDS.map(([k, , w]) => <td key={k}><input style={{ minWidth: w }} value={r.profile[k]} placeholder="Unavailable" onChange={(e) => edit(r.key, k, e.target.value)} /></td>)}
          <td style={{ minWidth: 230 }}>{r.duplicates.length > 0 ? <div><span className="badge amber">Possible duplicate</span>{r.duplicates.map((d) => <div key={d.id} className="small" style={{ marginTop: 4 }}>{d.id === 'batch' ? <span>{d.name} · {d.req_id}</span> : <Link to={`/pipeline?candidate=${d.id}`} target="_blank" style={{ textDecoration: 'underline' }}>{d.name} · {d.req_id} ({d.stage})</Link>}<div className="muted">{d.reasons.join(', ')}</div></div>)}
            <select style={{ marginTop: 6 }} value={r.dupAction} onChange={(e) => patch(r.key, { dupAction: e.target.value, dupTouched: true })}><option value="skip">Don't create — review existing</option><option value="add">Create anyway (new application)</option></select></div> : <span className="badge green">No duplicate</span>}</td>
        </tr>)}</tbody></table></div>
      <div className="actions" style={{ marginTop: 18, justifyContent: 'space-between' }}>
        <span className="muted">{toSave.length} to add · {done.length - toSave.length} skipped as duplicates · original resumes are preserved</span>
        <button className="btn primary" disabled={busy || saving || toSave.length === 0} onClick={save}>{saving ? 'Saving…' : `Add ${toSave.length} to tracker`}</button></div>
    </Card></div>}
    {newPos && <PositionForm onClose={() => setNewPos(false)} onSaved={reload} />}
  </>;
}
