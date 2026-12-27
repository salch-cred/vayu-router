import crypto from 'node:crypto';

const USD_TO_INR = 84.5;

const PRICING = {
  'groq/llama-3.3-70b': { in: 0, out: 0, url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', env: 'GROQ_API_KEY' },
  'google/gemini-2.5-flash': { in: 0.15, out: 0.6, url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.0-flash', env: 'GEMINI_API_KEY' },
  'openai/gpt-4.1': { in: 2.0, out: 8.0, url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4.1', env: 'OPENAI_API_KEY' },
  'deepseek/deepseek-r1': { in: 0.55, out: 2.19, url: 'https://openrouter.ai/api/v1/chat/completions', model: 'deepseek/deepseek-r1', env: 'OPENROUTER_API_KEY' },
  'anthropic/claude-3.7-sonnet': { in: 3.0, out: 15.0, url: 'https://openrouter.ai/api/v1/chat/completions', model: 'anthropic/claude-3.7-sonnet', env: 'OPENROUTER_API_KEY' },
  'sarvam/sarvam-2b-indic': { in: 0.05, out: 0.1, url: 'https://openrouter.ai/api/v1/chat/completions', model: 'sarvam/sarvam-2b-indic', env: 'OPENROUTER_API_KEY' },
};

function classifyPrompt(text) {
  const lower = text.toLowerCase();
  const isIndic = ['hindi', 'tamil', 'telugu', 'bengali', 'marathi', 'upi', 'gst', 'india', 'indian'].some((k) => lower.includes(k));
  const isHard = ['rust', 'code', 'debug', 'algorithm', 'sql', 'typescript', 'architecture', 'security'].some((k) => lower.includes(k));
  if (isIndic) return { id: 'sarvam/sarvam-2b-indic', reason: 'Indic / India context → low-cost Indic model' };
  if (isHard) return { id: 'deepseek/deepseek-r1', reason: 'High reasoning / code complexity → DeepSeek R1' };
  return { id: 'groq/llama-3.3-70b', reason: 'General / fast prompt → Groq Llama 3.3 70B (free tier)' };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-provider-key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const start = Date.now();
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const requested = body.model || 'auto/smart';
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || 'Hello';

  const routed = requested === 'auto/smart' ? classifyPrompt(lastUser) : { id: requested, reason: `Direct model selection: ${requested}` };
  const target = PRICING[routed.id] || PRICING['groq/llama-3.3-70b'];

  const byok = req.headers['x-provider-key']?.toString().trim();
  const apiKey = byok || process.env[target.env] || process.env.OPENROUTER_API_KEY || process.env.GROQ_API_KEY;

  if (!apiKey) {
    return res.status(502).json({
      error: {
        message: `No live API key configured for ${routed.id}. Set ${target.env} in Vercel Environment Variables or pass x-provider-key (BYOK).`,
        type: 'upstream_configuration_error',
      },
    });
  }

  try {
    const upstream = await fetch(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: target.model, messages }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: { message: errText } });
    }

    const data = await upstream.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const promptTokens = data?.usage?.prompt_tokens ?? Math.round(lastUser.split(/\s+/).length * 1.35) + 8;
    const completionTokens = data?.usage?.completion_tokens ?? Math.round(content.split(/\s+/).length * 1.4) + 12;

    const baselineUsd = (promptTokens * 3.0 + completionTokens * 15.0) / 1_000_000;
    const actualUsd = (promptTokens * target.in + completionTokens * target.out) / 1_000_000;
    const savedInr = Math.max(0, baselineUsd - actualUsd) * USD_TO_INR;
    const receiptId = `rcpt_${crypto.randomBytes(6).toString('hex')}`;
    const ts = Math.floor(Date.now() / 1000);
    const signature = crypto
      .createHash('sha256')
      .update(`${receiptId}|${ts}|${routed.id}|${promptTokens}|${completionTokens}|${actualUsd.toFixed(6)}`)
      .digest('hex');

    return res.status(200).json({
      id: `chatcmpl-${receiptId}`,
      object: 'chat.completion',
      created: ts,
      model: routed.id,
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
      vayu_receipt: {
        id: receiptId,
        timestamp: ts,
        requested_model: requested,
        routed_model: routed.id,
        cache_hit: false,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        cost_usd: actualUsd,
        cost_inr: actualUsd * USD_TO_INR,
        baseline_usd: baselineUsd,
        saved_inr: savedInr,
        latency_ms: Date.now() - start,
        signature,
        reason: routed.reason,
      },
    });
  } catch (err) {
    return res.status(502).json({ error: { message: err instanceof Error ? err.message : 'Upstream error' } });
  }
}
