import path from 'node:path';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import { askJson, aiAvailable } from './ai.js';

export const SUPPORTED = ['.pdf', '.doc', '.docx'];

export class ExtractError extends Error {
  constructor(message, code = 'EXTRACT_FAILED') { super(message); this.code = code; }
}

/** Read raw text from a PDF / DOC / DOCX file. */
export async function readResumeText(buf, originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (!SUPPORTED.includes(ext)) throw new ExtractError(`Unsupported file type "${ext || 'unknown'}". Use PDF, DOC or DOCX.`, 'UNSUPPORTED');
  if (!buf?.length) throw new ExtractError('The file is empty.', 'EMPTY');
  let text = '';
  try {
    if (ext === '.pdf') {
      if (buf.slice(0, 5).toString() !== '%PDF-') throw new ExtractError('File is not a valid PDF.', 'CORRUPT');
      // unpdf: serverless build of pdf.js (no canvas / DOM dependencies)
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      text = (await extractText(pdf, { mergePages: true })).text;
    } else if (ext === '.docx') {
      text = (await mammoth.extractRawText({ buffer: buf })).value;
    } else {
      const doc = await new WordExtractor().extract(buf);
      text = doc.getBody();
    }
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError(`Could not read this ${ext.slice(1).toUpperCase()} file (it may be corrupt or password-protected).`, 'CORRUPT');
  }
  text = (text || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 40) throw new ExtractError('No readable text found. The file may be a scanned image — OCR is not supported in this MVP.', 'NO_TEXT');
  return text;
}

const FIELDS = ['name', 'email', 'phone', 'current_company', 'previous_companies', 'total_experience', 'relevant_experience', 'education', 'location', 'linkedin'];
export const emptyProfile = () => Object.fromEntries(FIELDS.map((f) => [f, '']));

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}/g;
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|pub)\/[A-Za-z0-9_%\-./]+/i;

/** Deterministic fallback — extracts only what is clearly present. Never guesses. */
export function heuristicExtract(text) {
  const p = emptyProfile();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  p.email = (text.match(EMAIL_RE) || [''])[0];
  const li = text.match(LINKEDIN_RE);
  if (li) p.linkedin = li[0].replace(/[.,;)]+$/, '');
  const phones = (text.match(PHONE_RE) || []).map((s) => s.trim()).filter((s) => s.replace(/\D/g, '').length >= 10 && s.replace(/\D/g, '').length <= 13);
  p.phone = phones[0] || '';
  // Name: first short line near the top that looks like a person's name.
  for (const l of lines.slice(0, 8)) {
    if (EMAIL_RE.test(l) || /\d/.test(l) || /resume|curriculum|vitae|profile|summary|objective/i.test(l)) continue;
    const words = l.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Za-z.'-]+$/.test(w))) { p.name = words.map((w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)).join(' '); break; }
  }
  const exp = text.match(/(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b[^.\n]{0,40}(?:experience|exp)/i) || text.match(/experience[^.\n]{0,20}?(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)/i);
  if (exp) p.total_experience = `${exp[1]} years`;
  const edu = lines.filter((l) => /\b(b\.?tech|b\.?e\.?|m\.?tech|mba|b\.?sc|m\.?sc|bca|mca|b\.?com|m\.?com|bachelor|master|ph\.?d|diploma|pgdm)\b/i.test(l)).slice(0, 3);
  p.education = edu.join('; ');
  const loc = text.match(/(?:location|address|based in|current location)\s*[:\-]\s*([^\n]{2,60})/i);
  if (loc) p.location = loc[1].trim();
  const cur = text.match(/(?:current(?:ly)? (?:company|employer|organi[sz]ation)|currently (?:working )?(?:at|with))\s*[:\-]?\s*([^\n,|]{2,60})/i);
  if (cur) p.current_company = cur[1].trim();
  return p;
}

const SYSTEM = `You extract structured candidate data from resume text for a recruiting tracker.
Rules:
- Use ONLY information explicitly present in the resume. Never infer, guess or invent.
- If a field is not present, return an empty string "".
- total_experience: as stated or clearly computable from dates (e.g. "6 years"); otherwise "".
- relevant_experience: only if the resume or the job role makes it identifiable; otherwise "".
- current_company: the employer of the most recent role marked present/current; otherwise "".
- previous_companies: comma-separated employers other than the current one.
- education: highest qualifications, semicolon-separated (degree, institution, year if given).
- location: the candidate's current city/region if stated.
Return ONLY a JSON object with exactly these keys: ${FIELDS.join(', ')}.`;

function norm(s) { return String(s ?? '').replace(/\s+/g, ' ').trim(); }

/** Keep AI output honest: contact details must literally appear in the source text. */
function validate(ai, text) {
  const out = emptyProfile();
  for (const f of FIELDS) out[f] = norm(Array.isArray(ai?.[f]) ? ai[f].join(', ') : ai?.[f]);
  const compact = text.replace(/\s+/g, '').toLowerCase();
  if (out.email && !compact.includes(out.email.toLowerCase())) out.email = '';
  if (out.linkedin && !compact.includes(out.linkedin.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, ''))) out.linkedin = '';
  if (out.phone) {
    const digits = out.phone.replace(/\D/g, '');
    if (digits.length < 8 || !text.replace(/\D/g, '').includes(digits.slice(-10))) out.phone = '';
  }
  if (out.name && !text.toLowerCase().includes(out.name.toLowerCase().split(' ')[0])) out.name = '';
  return out;
}

/**
 * Returns { profile, mode: 'ai' | 'heuristic', notice? }.
 * mode 'heuristic' means the AI was unavailable/failed; the UI labels it as demo/fallback.
 */
export async function extractCandidate(text, { roleHint = '' } = {}) {
  const fallback = heuristicExtract(text);
  if (!aiAvailable()) return { profile: fallback, mode: 'heuristic', notice: 'AI not configured (no OPENROUTER_API_KEY / ANTHROPIC_API_KEY). Basic rule-based fallback used — review carefully.' };
  try {
    const user = `${roleHint ? `Job role being hired for: ${roleHint}\n\n` : ''}RESUME TEXT:\n"""\n${text.slice(0, 24000)}\n"""`;
    const ai = await askJson({ system: SYSTEM, user, maxTokens: 1200 });
    const profile = validate(ai, text);
    // fill gaps the AI left with regex-verified values only
    for (const f of ['email', 'phone', 'linkedin']) if (!profile[f]) profile[f] = fallback[f];
    return { profile, mode: 'ai' };
  } catch (e) {
    return { profile: fallback, mode: 'heuristic', notice: `AI extraction failed (${e.message?.slice(0, 120)}). Rule-based fallback used — review carefully.` };
  }
}
