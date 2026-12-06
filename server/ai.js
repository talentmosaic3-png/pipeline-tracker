/**
 * AI provider. Chosen by which key is configured:
 *  - OPENROUTER_API_KEY -> OpenRouter (default model google/gemini-3.8-flash, override with OPENROUTER_MODEL)
 *  - ANTHROPIC_API_KEY  -> Anthropic (default claude-sonnet-5-5, override with ANTHROPIC_MODEL)
 */
const provider = () => (process.env.OPENROUTER_API_KEY ? 'openrouter' : process.env.ANTHROPIC_API_KEY ? 'anthropic' : null);
export const aiAvailable = () => provider() !== null;
export const aiProvider = () => provider();
export const aiModel = () => (provider() === 'openrouter' ? process.env.OPENROUTER_MODEL || 'google/gemini-3.8-flash' : process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5');

let anthropic = null;
async function viaAnthropic({ system, user, maxTokens }) {
  if (!anthropic) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }); }
  const res = await anthropic.messages.create({ model: aiModel(), max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] });
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function viaOpenRouter({ system, user, maxTokens, json }) {
  // Gemini is a "thinking" model: reasoning tokens count against max_tokens and can
  // starve the actual answer (truncated output -> no JSON). Keep reasoning minimal and
  // give generous headroom.
  const body = {
    model: aiModel(),
    max_tokens: Math.max(maxTokens * 3, 3000),
    temperature: 0.1,
    reasoning: { effort: 'low', exclude: true },
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  };
  if (json) body.response_format = { type: 'json_object' };
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'X-Title': 'Pipeline Tracker' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(50000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `OpenRouter error ${res.status}`);
  const choice = data?.choices?.[0];
  const text = choice?.message?.content;
  if (!text) throw new Error(`OpenRouter returned an empty response (finish_reason: ${choice?.finish_reason || 'unknown'})`);
  if (choice?.finish_reason === 'length') throw new Error('model output was cut off (token limit)');
  return text;
}

const complete = (o) => (provider() === 'openrouter' ? viaOpenRouter(o) : viaAnthropic(o));

export async function askText({ system, user, maxTokens = 800 }) {
  return (await complete({ system, user, maxTokens })).trim();
}

export async function askJson({ system, user, maxTokens = 1000 }) {
  const attempt = async () => {
    const raw = await complete({ system, user, maxTokens, json: true });
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end < 0) throw new Error(`model returned no JSON: "${raw.slice(0, 80).replace(/\s+/g, ' ')}"`);
    return JSON.parse(raw.slice(start, end + 1));
  };
  try { return await attempt(); } catch (e) {
    if (/abort|timeout/i.test(e.message)) throw e;
    return await attempt(); // one retry: transient truncation / malformed output
  }
}
