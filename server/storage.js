import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';

/**
 * Resume file storage.
 *  - SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY set -> Supabase Storage (private bucket, default "resumes")
 *  - otherwise                                     -> local disk under ./data/resumes (dev only)
 * Keys: "tmp/<id>" while a resume is being reviewed, "final/<uuid>.<ext>" once saved.
 */
const BUCKET = process.env.SUPABASE_BUCKET || 'resumes';
const useSupabase = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
export const storageName = () => (useSupabase() ? 'supabase' : 'local-disk');

let sb = null; let bucketReady = null;
async function client() {
  if (!sb) { const { createClient } = await import('@supabase/supabase-js'); sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }); }
  if (!bucketReady) bucketReady = (async () => {
    const { data } = await sb.storage.listBuckets();
    if (!data?.some((b) => b.name === BUCKET)) { const { error } = await sb.storage.createBucket(BUCKET, { public: false }); if (error && !/exists/i.test(error.message)) throw error; }
  })();
  await bucketReady; return sb;
}
const local = (key) => { const p = path.join(DATA_DIR, 'resumes', key); fs.mkdirSync(path.dirname(p), { recursive: true }); return p; };
const safe = (key) => { if (!/^(tmp|final)\/[A-Za-z0-9._-]+$/.test(key)) throw new Error('Invalid storage key'); return key; };

export async function put(key, buffer, contentType = 'application/octet-stream') {
  safe(key);
  if (!useSupabase()) { fs.writeFileSync(local(key), buffer); return; }
  const { error } = await (await client()).storage.from(BUCKET).upload(key, buffer, { contentType, upsert: true });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);
}
export async function move(from, to) {
  safe(from); safe(to);
  if (!useSupabase()) { if (!fs.existsSync(local(from))) return false; fs.renameSync(local(from), local(to)); return true; }
  const { error } = await (await client()).storage.from(BUCKET).move(from, to);
  return !error;
}
export async function remove(key) {
  safe(key);
  if (!useSupabase()) { fs.rmSync(local(key), { force: true }); return; }
  await (await client()).storage.from(BUCKET).remove([key]);
}
/** Returns { buffer } for local or { url } (short-lived signed URL) for Supabase. */
export async function open(key, downloadName) {
  safe(key);
  if (!useSupabase()) { const p = local(key); return fs.existsSync(p) ? { path: p } : null; }
  const { data, error } = await (await client()).storage.from(BUCKET).createSignedUrl(key, 120, { download: downloadName || true });
  return error ? null : { url: data.signedUrl };
}
