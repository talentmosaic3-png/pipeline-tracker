import Anthropic from '@anthropic-ai/sdk';

let client = null;
export const aiModel = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
export const aiAvailable = () => Boolean(process.env.ANTHROPIC_API_KEY);

function getClient() {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return client;
}

async function complete({ system, user, maxTokens }) {
  const res = await getClient().messages.create({
    model: aiModel(),
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
  });
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export async function askText({ system, user, maxTokens = 800 }) {
  return (await complete({ system, user, maxTokens })).trim();
}

export async function askJson({ system, user, maxTokens = 1000 }) {
  const raw = await complete({ system, user, maxTokens });
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('model returned no JSON');
  return JSON.parse(raw.slice(start, end + 1));
}
