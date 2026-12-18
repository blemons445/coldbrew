// One way to ask any AI for JSON. Four providers:
//   claude  - Anthropic API, your key
//   openai  - OpenAI API (ChatGPT's models), your key
//   gemini  - Google Gemini API, your key
//   local   - any OpenAI-compatible server on your computer: Ollama, LM Studio, Jan, llama.cpp
// Keys stay in this browser and go only to the provider you picked.

export class AIError extends Error {}

// Step-by-step key setup shown in Settings › AI. Plain steps, no screenshots, so they age well.
export const KEY_STEPS = {
  claude: [
    'Go to <a href="https://console.anthropic.com" target="_blank" rel="noopener">console.anthropic.com</a> and sign in or make an account. This is separate from claude.ai, and a Claude Pro plan doesn\'t cover it.',
    'Open Billing and add a little credit. A few dollars goes a long way, and Coldbrew shows what each grade cost. Set a monthly limit there too if you want a hard cap.',
    'Open API keys and click Create key. If it asks where your code runs, pick <b>Somewhere else</b> (Use an API key). Name it Coldbrew.',
    'Copy the key. It starts with sk-ant- and is only shown once.',
    'Paste it in the API key box above and click Test. It stays saved here when you close the browser. Keep a copy in a password manager too, in case you reinstall.',
  ],
  openai: [
    'Go to <a href="https://platform.openai.com" target="_blank" rel="noopener">platform.openai.com</a> and sign in. A ChatGPT Plus plan doesn\'t cover this; it\'s billed separately.',
    'Open Billing and add a little credit. You can set a monthly limit there.',
    'Open API keys and click Create new secret key. Name it Coldbrew.',
    'Copy the key. It starts with sk- and is only shown once.',
    'Paste it in the API key box above, click Load models, pick one, then Test.',
  ],
  gemini: [
    'Go to <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> and sign in with a Google account.',
    'Click Create API key and copy it. It starts with AIza.',
    'Paste it in the API key box above, click Load models, pick one, then Test.',
    'Google has a free tier with daily limits. On the free tier, Google may use what you send to improve its products, so turn on billing if that matters to you.',
  ],
};

export const PROVIDERS = {
  none: { label: 'Just the grader', short: 'No AI' },
  claude: { label: 'Claude', short: 'Claude', host: 'https://api.anthropic.com/*', keyHint: 'sk-ant-...', keyUrl: 'https://console.anthropic.com/settings/keys', priceUrl: 'https://www.anthropic.com/pricing#api' },
  openai: { label: 'OpenAI (ChatGPT)', short: 'OpenAI', host: 'https://api.openai.com/*', keyHint: 'sk-...', keyUrl: 'https://platform.openai.com/api-keys', priceUrl: 'https://openai.com/api/pricing/' },
  gemini: { label: 'Google Gemini', short: 'Gemini', host: 'https://generativelanguage.googleapis.com/*', keyHint: 'AIza...', keyUrl: 'https://aistudio.google.com/apikey', priceUrl: 'https://ai.google.dev/gemini-api/docs/pricing' },
  local: { label: 'On this computer', short: 'Local' },
};

export const LOCAL_APPS = [
  ['ollama', 'Ollama', 'http://localhost:11434/v1'],
  ['lmstudio', 'LM Studio', 'http://localhost:1234/v1'],
  ['jan', 'Jan', 'http://localhost:1337/v1'],
  ['llamacpp', 'llama.cpp server', 'http://localhost:8080/v1'],
];

export const CLAUDE_MODELS = [
  ['claude-sonnet-5-5', 'Sonnet 5.5 (recommended)'],
  ['claude-opus-5-5', 'Opus 5.5 (best, pricier)'],
  ['claude-haiku-5-5', 'Haiku 5.5 (cheapest, fast)'],
];

// Claude prices are built in (USD per million tokens: input, output).
// For OpenAI and Gemini, prices change often, so you type them in from the
// provider's pricing page. Without a price we show tokens, not dollars.
export const CLAUDE_PRICES = {
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
  'claude-haiku-5-5': [0.1, 0.5],
};

// Turn old settings (mode: rules|claude|ollama|hybrid) into the new provider setting.
export function migrateSettings(s) {
  const out = { ...s };
  if (!out.provider) {
    const m = out.mode || 'rules';
    out.provider = m === 'rules' ? 'none' : m === 'ollama' ? 'local' : 'claude';
    if (m === 'ollama' || m === 'hybrid') {
      if (!out.localUrl && out.ollamaUrl) out.localUrl = out.ollamaUrl.replace(/\/+$/, '') + '/v1';
      if (!out.localModel && out.ollamaModel) out.localModel = out.ollamaModel;
    }
  }
  return out;
}

export function modelOf(s, p = s.provider) {
  return p === 'claude' ? s.claudeModel || 'claude-sonnet-5-5'
    : p === 'openai' ? s.openaiModel || ''
      : p === 'gemini' ? s.geminiModel || ''
        : p === 'local' ? s.localModel || '' : '';
}
export const keyOf = (s, p = s.provider) => (p === 'claude' ? s.claudeKey : p === 'openai' ? s.openaiKey : p === 'gemini' ? s.geminiKey : '');

// USD per million tokens for the current provider and model, or null if unknown.
export function priceOf(s, p = s.provider, model = modelOf(s, p)) {
  if (p === 'local' || p === 'none') return [0, 0];
  if (p === 'claude') {
    const k = Object.keys(CLAUDE_PRICES).find((x) => (model || '').startsWith(x));
    return k ? CLAUDE_PRICES[k] : null;
  }
  const pin = Number(s[p + 'PriceIn']), pout = Number(s[p + 'PriceOut']);
  return pin > 0 || pout > 0 ? [pin || 0, pout || 0] : null;
}
export function usdOf(price, inTok, outTok) {
  if (!price) return null;
  return ((inTok || 0) * price[0] + (outTok || 0) * price[1]) / 1e6;
}
// Rough token count: about 4 characters per token in English.
export const tokensOf = (text) => Math.ceil(String(text || '').length / 4);

// What's missing before this provider can run, in plain words, or '' if ready.
export function setupGap(s, p = s.provider) {
  if (p === 'none' || !p) return 'AI is off.';
  if (p !== 'local' && !keyOf(s, p)) return `Add your ${PROVIDERS[p].short} API key in Settings.`;
  if (!modelOf(s, p)) return `Pick a ${PROVIDERS[p].short} model in Settings.`;
  return '';
}

// Every paid call is checked against your spending cap and recorded.
let spendHooks = { check: async () => 0, record: async () => {} };
export function setSpendHooks(h) { spendHooks = { ...spendHooks, ...h }; }

const clean = (t) => (t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
function parseObj(text) {
  const t = clean(text);
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  return JSON.parse(a >= 0 ? t.slice(a, b + 1) : t);
}

async function post(url, headers, body, who) {
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); }
  catch { throw new AIError(who === 'local' ? 'LOCAL_UNREACHABLE' : `Could not reach ${who}. Check your internet connection.`); }
  const data = await res.json().catch(() => ({}));
  return { res, data };
}
function httpError(who, res, data) {
  const msg = data?.error?.message || data?.error || res.statusText;
  if (res.status === 401 || res.status === 403) return new AIError(`${who} rejected the API key. Check it in Settings.`);
  if (res.status === 429) return new AIError(`${who} says too many requests, or your account is out of credit. Wait a minute or check your billing page.`);
  if (res.status >= 500) return new AIError(`${who} is having trouble right now. Try again in a moment.`);
  return new AIError(`${who} error (${res.status}): ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
}

async function claudeCall(s, { system, user, schema, maxTokens }, withFallback = true) {
  const model = modelOf(s, 'claude');
  const headers = { 'x-api-key': s.claudeKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  const body = { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }],
    output_config: { effort: s.claudeEffort || 'low', format: { type: 'json_schema', schema } } };
  const canFallback = /^claude-(opus|sonnet)-5-5$/.test(model);
  if (withFallback && canFallback) { headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; body.fallbacks = 'default'; }
  const { res, data } = await post('https://api.anthropic.com/v1/messages', headers, body, 'Claude');
  if (!res.ok) {
    if (res.status === 400 && withFallback && canFallback && /fallback|beta/i.test(data?.error?.message || '')) return claudeCall(s, { system, user, schema, maxTokens }, false);
    throw httpError('Claude', res, data);
  }
  if (data.stop_reason === 'refusal') throw new AIError('Claude declined this request.');
  if (data.stop_reason === 'max_tokens') throw new AIError('The AI ran out of room. Try a shorter message or less source text.');
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const u = data.usage || {};
  return { text, model: data.model || model, inTok: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1, outTok: u.output_tokens || 0 };
}

// OpenAI and every local server speak the same chat completions format.
async function chatCompletions(base, key, model, { system, user, schema, maxTokens }, who) {
  const headers = key ? { authorization: `Bearer ${key}` } : {};
  const msgs = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const tries = [
    { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } },
    { type: 'json_object' },
    null, // some local servers don't support response_format at all
  ];
  let last;
  for (const rf of tries) {
    const body = { model, messages: rf ? msgs : [...msgs.slice(0, 1), { role: 'user', content: user + '\n\nReply with only the JSON object.' }] };
    if (who === 'OpenAI') body.max_completion_tokens = maxTokens; else { body.max_tokens = maxTokens; body.temperature = 0.3; }
    if (rf) body.response_format = rf;
    const { res, data } = await post(base.replace(/\/+$/, '') + '/chat/completions', headers, body, who === 'OpenAI' ? 'OpenAI' : 'local');
    if (res.ok) {
      const c = data.choices?.[0];
      if (c?.finish_reason === 'length') throw new AIError('The AI ran out of room. Try a shorter message or less source text.');
      if (c?.message?.refusal) throw new AIError(`${who} declined this request.`);
      return { text: c?.message?.content || '', model: data.model || model, inTok: data.usage?.prompt_tokens || 0, outTok: data.usage?.completion_tokens || 0 };
    }
    last = { res, data };
    if (res.status !== 400 && res.status !== 422) break; // only format problems are worth retrying
  }
  if (who !== 'OpenAI' && last.res.status === 403) throw new AIError('LOCAL_FORBIDDEN');
  throw httpError(who, last.res, last.data);
}

// Gemini accepts a JSON schema directly; older models only take a MIME type.
async function geminiCall(s, { system, user, schema, maxTokens }) {
  const model = modelOf(s, 'gemini').replace(/^models\//, '');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const headers = { 'x-goog-api-key': s.geminiKey };
  const base = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }] };
  let { res, data } = await post(url, headers, { ...base, generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, maxOutputTokens: maxTokens } }, 'Gemini');
  if (res.status === 400) ({ res, data } = await post(url, headers, { ...base, generationConfig: { responseMimeType: 'application/json', maxOutputTokens: maxTokens } }, 'Gemini'));
  if (!res.ok) throw httpError('Gemini', res, data);
  const c = data.candidates?.[0];
  if (!c) throw new AIError('Gemini declined this request.');
  if (c.finishReason === 'MAX_TOKENS') throw new AIError('The AI ran out of room. Try a shorter message or less source text.');
  const u = data.usageMetadata || {};
  return { text: (c.content?.parts || []).map((p) => p.text || '').join(''), model, inTok: u.promptTokenCount || 0, outTok: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}

function localError(e, s) {
  const base = s.localUrl || LOCAL_APPS[0][2];
  if (e.message === 'LOCAL_UNREACHABLE') return new AIError(`Couldn't reach the AI on this computer at ${base}. Make sure the app is running and its server is on. Ollama also needs OLLAMA_ORIGINS set so extensions can talk to it (see Settings › AI).`);
  if (e.message === 'LOCAL_FORBIDDEN') return new AIError('The AI on this computer blocked Coldbrew. In Ollama, set OLLAMA_ORIGINS to "chrome-extension://*,moz-extension://*" and restart it. In LM Studio, turn on CORS in the server settings.');
  return e;
}

// Ask the current provider for JSON matching `schema`.
// Returns { json, engine, provider, inTok, outTok, usd } where usd is null when the price is unknown.
export async function callJSON(s, req, provider = s.provider) {
  const gap = setupGap(s, provider);
  if (gap) throw new AIError(gap);
  const r = { maxTokens: 4000, ...req };
  const model = modelOf(s, provider);
  const price = priceOf(s, provider, model);
  const est = provider === 'local' ? 0 : await spendHooks.check(provider, usdOf(price, tokensOf(r.system + r.user), r.maxTokens / 4));
  let out, used = 0;
  try {
    if (provider === 'claude') out = await claudeCall(s, r);
    else if (provider === 'openai') out = await chatCompletions('https://api.openai.com/v1', s.openaiKey, model, r, 'OpenAI');
    else if (provider === 'gemini') out = await geminiCall(s, r);
    else if (provider === 'local') { try { out = await chatCompletions(s.localUrl || LOCAL_APPS[0][2], '', model, r, model); } catch (e) { throw localError(e, s); } }
    else throw new AIError('AI is off.');
    used = usdOf(price, out.inTok, out.outTok);
  } finally {
    if (provider !== 'local') await spendHooks.record(used || 0, est);
  }
  let json;
  try { json = parseObj(out.text); }
  catch { throw new AIError(provider === 'local' ? `${model} didn't return valid JSON. Try again, or try a bigger model.` : 'The AI returned something that was not valid JSON. Try again.'); }
  const engine = provider === 'local' ? `${model} (local)` : out.model;
  return { json, engine, provider, inTok: out.inTok, outTok: out.outTok, usd: used };
}

// List the models a provider offers for this key, for the model picker.
export async function listModels(s, p = s.provider) {
  let res, data;
  try {
    if (p === 'openai') res = await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${s.openaiKey}` } });
    else if (p === 'gemini') res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': s.geminiKey } });
    else if (p === 'local') res = await fetch((s.localUrl || LOCAL_APPS[0][2]).replace(/\/+$/, '') + '/models');
    else return CLAUDE_MODELS.map(([v]) => v);
  } catch { throw p === 'local' ? localError(new AIError('LOCAL_UNREACHABLE'), s) : new AIError(`Could not reach ${PROVIDERS[p].short}.`); }
  data = await res.json().catch(() => ({}));
  if (!res.ok) throw p === 'local' && res.status === 403 ? localError(new AIError('LOCAL_FORBIDDEN'), s) : httpError(PROVIDERS[p].short, res, data);
  if (p === 'gemini') return (data.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  const ids = (data.data || []).map((m) => m.id);
  return p === 'openai' ? ids.filter((id) => /^(gpt|o\d|chatgpt)/i.test(id) && !/(audio|realtime|tts|transcribe|image|embedding|search|instruct)/i.test(id)).sort() : ids;
}

// A tiny request to check the key and model work.
export async function testProvider(s, p = s.provider) {
  const r = await callJSON(s, {
    system: 'Reply with JSON only.',
    user: 'Return {"ok": true}.',
    schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } },
    maxTokens: 200,
  }, p);
  return r.engine;
}
