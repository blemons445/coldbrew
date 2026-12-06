// AI review + rewrite. Three engines:
//   claude  - your Anthropic API key, called straight from the browser
//   ollama  - a local model (free, private, good for bulk work)
//   hybrid  - local model drafts, Claude refines the final version
import { CHANNELS, GOALS, SWAP_GUIDE } from './grader.js';

export const CLAUDE_MODELS = [
  ['claude-sonnet-5-5', 'Sonnet 5.5 (recommended)'],
  ['claude-opus-5-5', 'Opus 5.5 (best, pricier)'],
  ['claude-haiku-5-5', 'Haiku 5.5 (cheapest, fast)'],
];

export const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['score', 'summary', 'fixes', 'rewrite_subject', 'rewrite_body'],
  properties: {
    score: { type: 'integer', description: '0-100: how likely a busy professional is to reply' },
    summary: { type: 'string', description: 'One or two sentences: the verdict and the biggest problem' },
    fixes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['issue', 'fix'],
        properties: { issue: { type: 'string' }, fix: { type: 'string' } },
      },
    },
    rewrite_subject: { type: 'string', description: 'Empty string for LinkedIn' },
    rewrite_body: { type: 'string' },
  },
};

function systemPrompt({ channel, noteLimit, about, goal }) {
  const ch = CHANNELS[channel]?.label || 'Cold email';
  const lengthRule = channel === 'linkedin_note'
    ? `The rewrite must be ${noteLimit} characters or fewer including spaces (LinkedIn's hard limit). No subject.`
    : channel === 'linkedin_msg'
      ? 'Keep the rewrite under 100 words. No subject.'
      : 'Keep the rewrite between 50 and 125 words. Subject line: 2 to 4 words, lowercase, plain, looks like it came from a coworker.';
  return `You are a blunt, practical cold outreach coach who has read thousands of cold messages and knows which ones get replies from busy professionals. You are grading a ${ch}.
Goal of this message: ${(GOALS[goal] || GOALS.cold).label}. ${(GOALS[goal] || GOALS.cold).guide}

How to grade (score 0-100 = how likely a busy professional replies):
- Personalization that connects to the reason for reaching out beats generic flattery. Complimenting their LinkedIn post ("loved your post") is flattery, not personalization.
- One clear, low-friction ask (advice, one question, 15 minutes) beats a big ask (30+ minute call, referral, job) in a first touch.
- Short beats long. "You/your" should outweigh "I/me/my". Don't open with "My name is" or "I".
- Clichés and AI tells kill replies: "I hope this email finds you well", "I came across your profile", "passionate about", "leverage", em dashes, "it's not X, it's Y", "delve", gushing intensifiers.
- ${SWAP_GUIDE}

How to rewrite:
- Keep every true fact the sender gave. Never invent facts, names, numbers, or shared history. If a specific detail would help but you don't have it, leave a short placeholder in square brackets like [their recent post].
- Write like a sharp human peer: contractions, plain words, no em dashes, no exclamation-point stacking, no AI tells.
- One ask, at the end, easy to answer in a line.
- ${lengthRule}
- Give 2 to 4 fixes, most important first. Each fix says exactly what to change.
${about ? `\nAbout the sender (use for voice and credibility, don't pad with it): ${about}` : ''}

Return only the JSON object described by the schema.`;
}

function userPrompt({ channel, subject, body, ctx, report, findings, draft, previous }) {
  const parts = [];
  const c = ctx || {};
  const rec = [c.name && `Name: ${c.name}`, c.role && `Role: ${c.role}`, c.company && `Company: ${c.company}`, c.notes && `What the sender knows about them: ${c.notes}`].filter(Boolean);
  if (rec.length) parts.push('<recipient>\n' + rec.join('\n') + '\n</recipient>');
  if (previous) parts.push(`<previous_message_they_did_not_answer sent="${previous.sentAt || ''}">\n${previous.subject ? `Subject: ${previous.subject}\n\n` : ''}${previous.body}\n</previous_message_they_did_not_answer>`);
  parts.push(`<message channel="${channel}">\n${channel === 'email' ? `Subject: ${subject || '(none)'}\n\n` : ''}${body}\n</message>`);
  if (report) {
    parts.push(`<rule_check score="${report.total}">\n` + report.categories.map((k) => `${k.label}: ${k.score}/${k.max}` +
      (k.notes.filter((n) => n.type !== 'good').length ? ' - ' + k.notes.filter((n) => n.type !== 'good').map((n) => n.text).join(' ') : '')).join('\n') + '\n</rule_check>');
  }
  if (findings && findings.length) {
    parts.push('<what_worked_in_the_senders_own_sends>\nReal reply data from this sender. Weigh it heavily when it disagrees with general advice.\n- ' + findings.join('\n- ') + '\n</what_worked_in_the_senders_own_sends>');
  }
  if (draft) {
    parts.push(`<local_model_draft score="${draft.score}">\nA smaller local model already reviewed this and drafted a rewrite. Check its work: keep what's good, fix anything that invents facts, sounds robotic, breaks the length rule, or misses a better angle. Your output is the final version.\nSummary: ${draft.summary}\nFixes: ${(draft.fixes || []).map((f) => f.issue + ' -> ' + f.fix).join(' | ')}\nRewrite subject: ${draft.rewrite_subject}\nRewrite:\n${draft.rewrite_body}\n</local_model_draft>`);
  }
  parts.push(draft ? 'Grade the original message, then give your refined final rewrite.' : 'Grade this message and rewrite it.');
  return parts.join('\n\n');
}

function parseJSON(text) {
  const t = (text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{'), end = t.lastIndexOf('}');
  const obj = JSON.parse(start >= 0 ? t.slice(start, end + 1) : t);
  return {
    score: Math.max(0, Math.min(100, Math.round(Number(obj.score) || 0))),
    summary: String(obj.summary || ''),
    fixes: Array.isArray(obj.fixes) ? obj.fixes.map((f) => ({ issue: String(f.issue || ''), fix: String(f.fix || '') })) : [],
    rewrite_subject: String(obj.rewrite_subject || ''),
    rewrite_body: String(obj.rewrite_body || '').replace(/—/g, ', '),
  };
}

class AIError extends Error {}

// Price per million tokens (input, output), for the spending tracker.
export const PRICES = {
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
  'claude-haiku-5-5': [0.1, 0.5],
};
export function costOf(model, usage) {
  if (!usage) return 0;
  const key = Object.keys(PRICES).find((k) => (model || '').startsWith(k)) || 'claude-opus-5-5';
  const [pi, po] = PRICES[key];
  const inTok = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return (inTok * pi + (usage.output_tokens || 0) * po) / 1e6;
}

// The app installs these so every Claude call is checked against your budget and recorded.
let spendHooks = { check: async () => {}, record: async () => {} };
export function setSpendHooks(h) { spendHooks = { ...spendHooks, ...h }; }

async function claudeRequest(settings, body, withFallback = true) {
  const headers = {
    'content-type': 'application/json',
    'x-api-key': settings.claudeKey,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  const supportsFallback = /^claude-(opus|sonnet)-5-5$/.test(body.model);
  const payload = { ...body };
  if (withFallback && supportsFallback) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    payload.fallbacks = 'default';
  }
  const est = await spendHooks.check(body.model);
  let settled = false;
  try {
    let res;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(payload) });
    } catch (e) {
      throw new AIError('Could not reach the Claude API. Check your internet connection.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || res.statusText;
      if (res.status === 400 && withFallback && supportsFallback && /fallback|beta/i.test(msg)) {
        settled = true; await spendHooks.record(0, est);
        return claudeRequest(settings, body, false);
      }
      if (res.status === 401) throw new AIError('Claude rejected the API key. Check it in Settings.');
      if (res.status === 429) throw new AIError('Claude rate limit hit. Wait a minute and try again.');
      if (res.status === 529 || res.status >= 500) throw new AIError('Claude is overloaded right now. Try again in a moment.');
      throw new AIError(`Claude error (${res.status}): ${msg}`);
    }
    settled = true;
    await spendHooks.record(costOf(data.model || body.model, data.usage), est);
    if (data.stop_reason === 'refusal') throw new AIError('Claude declined this request.');
    return data;
  } finally {
    if (!settled) await spendHooks.record(0, est);
  }
}

export async function reviewWithClaude(settings, input, draft) {
  if (!settings.claudeKey) throw new AIError('Add your Claude API key in Settings first.');
  const data = await claudeRequest(settings, {
    model: settings.claudeModel || 'claude-sonnet-5-5',
    max_tokens: 4000,
    system: systemPrompt(input),
    messages: [{ role: 'user', content: userPrompt({ ...input, draft }) }],
    output_config: { effort: settings.claudeEffort || 'low', format: { type: 'json_schema', schema: RESULT_SCHEMA } },
  });
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (data.stop_reason === 'max_tokens') throw new AIError('Claude ran out of room. Try a shorter message.');
  try { return { ...parseJSON(text), engine: data.model || settings.claudeModel, usage: data.usage }; }
  catch { throw new AIError('Claude returned something that was not valid JSON. Try again.'); }
}

const ollamaBase = (u) => (u || 'http://localhost:11434').replace(/\/+$/, '');

function ollamaNetworkError(base) {
  return new AIError(`Couldn't reach Ollama at ${base}. Make sure Ollama is running, and that it allows browser extensions: set OLLAMA_ORIGINS to "chrome-extension://*,moz-extension://*" and restart it (see the README).`);
}

export async function reviewWithOllama(settings, input) {
  const base = ollamaBase(settings.ollamaUrl);
  if (!settings.ollamaModel) throw new AIError('Pick an Ollama model in Settings first.');
  let res;
  try {
    res = await fetch(base + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: settings.ollamaModel,
        stream: false,
        format: RESULT_SCHEMA,
        options: { temperature: 0.4, num_ctx: 8192 },
        messages: [
          { role: 'system', content: systemPrompt(input) },
          { role: 'user', content: userPrompt(input) },
        ],
      }),
    });
  } catch { throw ollamaNetworkError(base); }
  if (res.status === 403) throw new AIError('Ollama blocked the request (403). Set OLLAMA_ORIGINS to "chrome-extension://*,moz-extension://*" and restart Ollama.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIError(`Ollama error (${res.status}): ${data.error || res.statusText}`);
  try { return { ...parseJSON(data.message?.content), engine: 'ollama:' + settings.ollamaModel }; }
  catch { throw new AIError(`${settings.ollamaModel} didn't return valid JSON. Try a bigger model (e.g. qwen3:14b or llama3.1:8b).`); }
}

export async function review(settings, input, mode = settings.mode, onStage = () => {}) {
  if (mode === 'claude') { onStage('Claude is reviewing...'); return reviewWithClaude(settings, input); }
  if (mode === 'ollama') { onStage(`${settings.ollamaModel || 'Local model'} is reviewing...`); return reviewWithOllama(settings, input); }
  if (mode === 'hybrid') {
    onStage(`${settings.ollamaModel || 'Local model'} is drafting...`);
    const draft = await reviewWithOllama(settings, input);
    onStage('Claude is refining the draft...');
    const final = await reviewWithClaude(settings, input, draft);
    return { ...final, engine: `${draft.engine} -> ${final.engine}`, draft };
  }
  throw new AIError('AI is off. Pick Claude, Ollama, or Hybrid in Settings.');
}

export async function listOllamaModels(url) {
  const base = ollamaBase(url);
  let res;
  try { res = await fetch(base + '/api/tags'); } catch { throw ollamaNetworkError(base); }
  if (res.status === 403) throw new AIError('Ollama blocked the request (403). Set OLLAMA_ORIGINS and restart Ollama (see the README).');
  if (!res.ok) throw new AIError(`Ollama error (${res.status}).`);
  const data = await res.json();
  return (data.models || []).map((m) => m.name);
}

export async function testClaude(settings) {
  if (!settings.claudeKey) throw new AIError('Paste your API key first.');
  const data = await claudeRequest(settings, {
    model: settings.claudeModel || 'claude-sonnet-5-5', max_tokens: 64,
    messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
  }, false);
  return data.model || settings.claudeModel;
}

export { AIError };

/* ======================= Research: facts you can trust ======================= */

const FACTS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['facts'],
  properties: {
    facts: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['fact', 'quote', 'source', 'hook'],
        properties: {
          fact: { type: 'string', description: 'One specific, usable fact about the person or their company, in plain words' },
          quote: { type: 'string', description: 'The exact words copied from the source that prove it. Verbatim, 5 to 30 words.' },
          source: { type: 'integer', description: 'Number of the source it came from' },
          hook: { type: 'string', enum: ['strong', 'ok', 'weak'], description: 'How good an opener it would make' },
        },
      },
    },
  },
};

const VERSIONS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['versions'],
  properties: {
    versions: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['style', 'subject', 'body', 'facts_used'],
        properties: {
          style: { type: 'string' },
          subject: { type: 'string' },
          body: { type: 'string' },
          facts_used: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  },
};

export const STYLES = {
  straight: {
    label: 'Straight',
    guide: 'Sharp, specific, warm. Open with the strongest verified fact (never a compliment on their post), connect it to why the sender is reaching out, end with one small ask.',
  },
  funny: {
    label: 'Funny / absurd',
    guide: 'Make them smile in the first two lines. Self-aware, playful, a little absurd, and tied to a verified fact about them, their company, or the sender\'s own situation (a student cold-emailing strangers is inherently a bit funny). One joke, not a stand-up set. Never mock them or their company. No jokes about appearance, politics, religion, or anything edgy. Still ends with one small, clear ask.',
  },
  work: {
    label: 'Do the job',
    guide: 'Show, don\'t tell: put a small piece of real, useful work for their team right in the message, then a one-line ask. Use ONLY the sender\'s work sample for that work. If there is no work sample, write the placeholder [your 3 prospects + why each fits] instead. Never invent companies, prospects, names, numbers, or results.',
  },
};

async function claudeJSON(settings, system, user, schema, maxTokens = 4000) {
  if (!settings.claudeKey) throw new AIError('Add your Claude API key in Settings first.');
  const data = await claudeRequest(settings, {
    model: settings.claudeModel || 'claude-sonnet-5-5',
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort: settings.claudeEffort || 'low', format: { type: 'json_schema', schema } },
  });
  if (data.stop_reason === 'max_tokens') throw new AIError('Claude ran out of room. Try less source text.');
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return { json: JSON.parse(text), engine: data.model || settings.claudeModel }; }
  catch { throw new AIError('Claude returned something that was not valid JSON. Try again.'); }
}

async function ollamaJSON(settings, system, user, schema, ctxTokens = 16384) {
  const base = ollamaBase(settings.ollamaUrl);
  if (!settings.ollamaModel) throw new AIError('Pick an Ollama model in Settings first.');
  let res;
  try {
    res = await fetch(base + '/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: settings.ollamaModel, stream: false, format: schema, options: { temperature: 0.2, num_ctx: ctxTokens },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
  } catch { throw ollamaNetworkError(base); }
  if (res.status === 403) throw new AIError('Ollama blocked the request (403). Set OLLAMA_ORIGINS and restart Ollama (see the README).');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIError(`Ollama error (${res.status}): ${data.error || res.statusText}`);
  const t = (data.message?.content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return { json: JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)), engine: 'ollama:' + settings.ollamaModel }; }
  catch { throw new AIError(`${settings.ollamaModel} didn't return valid JSON. Try again or use a bigger model.`); }
}

// Reading long pages is input-heavy, so the local model does it when one is set up.
const readerEngine = (s) => (s.mode === 'ollama' || s.mode === 'hybrid' ? 'ollama' : 'claude');
// Writing is where quality shows, so Claude writes in Claude and Hybrid modes.
const writerEngine = (s) => (s.mode === 'ollama' ? 'ollama' : 'claude');

const normQ = (s) => (s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9'&%$ ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Keep only facts whose quote really appears in the source text.
export function verifyFacts(facts, sources) {
  const hay = sources.map((s) => normQ(s.text));
  const all = hay.join(' ');
  return facts.map((f) => {
    const q = normQ(f.quote);
    if (q.length < 8) return { ...f, verified: false };
    const src = hay[(f.source | 0) - 1];
    if ((src && src.includes(q)) || all.includes(q)) return { ...f, verified: true };
    const qw = q.split(' ').filter((w) => w.length >= 4);
    const found = qw.filter((w) => all.includes(w)).length;
    return { ...f, verified: qw.length >= 3 && found / qw.length >= 0.85, approx: true };
  });
}

export async function extractFacts(settings, { sources, name, company, role }) {
  if (!sources.length) throw new AIError('Grab or paste at least one source first (their profile, a post, a company news page).');
  const system = `You pull usable facts out of source text for a cold outreach message. You are a careful researcher, not a writer.
Rules:
- Only use what the sources literally say. Never add anything from your own knowledge, never guess, never infer.
- Every fact needs a quote copied word for word from the source that proves it. If you can't quote it, leave it out.
- Prefer facts that make great openers: something they posted or said, a recent change (new role, promotion, launch, funding, hiring, expansion), a specific opinion, an unusual detail, shared ground with the sender.
- Skip boilerplate (follower counts, generic job descriptions, "passionate about X" taglines) unless nothing else exists.
- Return up to 8 facts, best first. Returning fewer, or none, is fine.`;
  const user = `Recipient: ${[name, role, company].filter(Boolean).join(', ') || 'unknown'}

${sources.map((s, i) => `<source n="${i + 1}" label="${(s.label || '').replace(/"/g, "'")}">\n${s.text.slice(0, 12000)}\n</source>`).join('\n\n')}`;
  const engine = readerEngine(settings);
  const { json, engine: used } = engine === 'ollama' ? await ollamaJSON(settings, system, user, FACTS_SCHEMA) : await claudeJSON(settings, system, user, FACTS_SCHEMA, 3000);
  const facts = Array.isArray(json.facts) ? json.facts.map((f) => ({ fact: String(f.fact || ''), quote: String(f.quote || ''), source: f.source | 0, hook: f.hook || 'ok' })) : [];
  return { facts: verifyFacts(facts, sources), engine: used };
}

export async function writeVersions(settings, { channel, ctx, facts, work, styles, about, noteLimit, findings, current, goal, previous }) {
  const ch = CHANNELS[channel]?.label || 'Cold email';
  const lengthRule = channel === 'linkedin_note'
    ? `Each version must be ${noteLimit} characters or fewer including spaces (LinkedIn's hard limit). subject must be "".`
    : channel === 'linkedin_msg' ? 'Each version under 110 words. subject must be "".'
      : 'Each version 50 to 140 words. Subject: 2 to 5 words, plain, no clickbait, no fake "Re:".';
  const G = GOALS[goal] || GOALS.cold;
  const system = `You write outreach (${ch}) for a student trying to stand out to busy professionals. Most of their inbox is AI-written sludge, so a message that sounds like a real, specific person wins.

Goal of this message: ${G.label}. ${G.guide}

Hard rules:
- Any claim about the recipient, their company, or their content must come from VERIFIED FACTS below. Do not add details from your own knowledge. Do not embellish a fact (no new numbers, names, places, dates, or event names).
- If there are no verified facts, keep it honest and general ("your team", "your role") rather than inventing specifics.
- The sender's own credentials come only from ABOUT THE SENDER. Don't invent achievements.
- Sound like a sharp human: contractions, plain words, no em dashes, no "I hope this finds you well", no "I came across your profile", no "passionate", no "leverage", no "It's not X, it's Y", no exclamation-point stacking.
- One ask, at the end, easy to answer in a line.
- ${SWAP_GUIDE}
- ${lengthRule}
- In facts_used, list the numbers of the verified facts each version relies on.

Write one version per requested style:
${styles.map((k) => `- style "${k}": ${STYLES[k].guide}`).join('\n')}`;
  const c = ctx || {};
  const user = [
    `<recipient>\n${[c.name && `Name: ${c.name}`, c.role && `Role: ${c.role}`, c.company && `Company: ${c.company}`].filter(Boolean).join('\n') || 'unknown'}\n</recipient>`,
    `<verified_facts>\n${facts.length ? facts.map((f, i) => `${i + 1}. ${f.fact}${f.quote ? ` (source: "${f.quote}")` : ''}`).join('\n') : 'none'}\n</verified_facts>`,
    `<about_the_sender>\n${about || 'A college student looking for a sales (SDR) internship.'}\n</about_the_sender>`,
    work ? `<work_sample>\n${work}\n</work_sample>` : '<work_sample>none</work_sample>',
    findings && findings.length ? `<what_worked_in_the_senders_own_sends>\n- ${findings.join('\n- ')}\n</what_worked_in_the_senders_own_sends>` : '',
    previous ? `<previous_message_they_did_not_answer>\n${previous.body}\n</previous_message_they_did_not_answer>` : '',
    current && current.trim() ? `<senders_current_draft>\nKeep anything good from it, but don't keep claims that aren't in verified_facts.\n${current}\n</senders_current_draft>` : '',
    `Write these styles, in this order: ${styles.join(', ')}.`,
  ].filter(Boolean).join('\n\n');
  const engine = writerEngine(settings);
  const { json, engine: used } = engine === 'ollama' ? await ollamaJSON(settings, system, user, VERSIONS_SCHEMA, 8192) : await claudeJSON(settings, system, user, VERSIONS_SCHEMA, 5000);
  const versions = (json.versions || []).map((v, i) => ({
    style: STYLES[v.style] ? v.style : styles[i] || 'straight',
    subject: channel === 'email' ? String(v.subject || '') : '',
    body: String(v.body || '').replace(/—/g, ', ').trim(),
    facts_used: Array.isArray(v.facts_used) ? v.facts_used : [],
  })).filter((v) => v.body);
  if (!versions.length) throw new AIError('No versions came back. Try again.');
  return { versions, engine: used };
}
