import { BUILD } from './build.js';
import { factAge } from './when.js';
import { analyze, CHANNELS, GOALS, SWAPS, setCustomGoal } from './grader.js';
import { computeInsights, predictReply, topFindings, STATUSES, isReply, followUpDue, FOLLOW_DAYS } from './stats.js';
import { review, council, copyPrompt, summarizeNotes, READY_AT, CLAUDE_MODELS, setSpendHooks, AIError, extractFacts, writeVersions, stylesFor, ageNote, TONE_QS, STYLES, systemPrompt, userPrompt } from './ai.js';
import { PROVIDERS, KEY_STEPS, LOCAL_APPS, migrateSettings, modelOf, keyOf, priceOf, usdOf, tokensOf, setupGap, listModels, testProvider } from './providers.js';
import { BANNED, findBanned } from './banned.js';
import { startTour } from './tour.js';
import { initFindIt } from './findit.js';
import { parseCSVObjects, toCSV, pick } from './csv.js';
import { grabFromPage, insertIntoPage, grabResearch, pageContext, readChat, grabPost } from './page.js';
import { ext, isExtension, get, set, getSettings, saveSettings, getLog, saveLog } from './storage.js';
import { makeDemoLog, makeSamples } from './demo.js';
import { readZip, parseLinkedInExport, dedupeAgainst, updatesFor } from './linkedin.js';
import { buildNetwork, networkHealth, personKey, CADENCES, MONTHS, CHECKIN_IDEAS } from './network.js';
import { suggestions, learnKey } from './suggest.js';
import { absorb, invitesFromExport, weekSummary, emptyWatch, SENT_PAGE_URL, DEFAULT_WEEKLY_LIMIT, sameSendPerson, fuller, normUrl } from './watch.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x == null ? '-' : Math.round(x * 100) + '%');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const params = new URLSearchParams(location.search);
const isPanel = isExtension && params.has('panel');      // slide-out drawer inside LinkedIn / Gmail
const isFull = !isExtension || (params.has('full') && !isPanel);
const isPopup = !isFull && !isPanel;
const canTouchPage = isExtension && !isFull;
document.body.classList.add(isFull ? 'full' : isPanel ? 'panel' : 'popup');
if (!canTouchPage) $$('.ext-only').forEach((el) => el.classList.add('hidden'));

/* ---- Talking to the page: executeScript from the popup, a private channel from the drawer ---- */
let port = null;
const portWaiters = [];
const pendingCalls = new Map();
let callSeq = 0;
const pageEvents = [];
if (isPanel) {
  window.addEventListener('message', (e) => {
    if (port || e.source !== window.parent || !e.data || e.data.og !== 'init' || !e.ports[0]) return;
    port = e.ports[0];
    port.onmessage = (m) => {
      const d = m.data || {};
      if (d.id && pendingCalls.has(d.id)) {
        const { res, rej } = pendingCalls.get(d.id); pendingCalls.delete(d.id);
        d.error ? rej(new Error(d.error)) : res(d.result);
      } else if (d.event) pageEvents.forEach((fn) => fn(d));
    };
    portWaiters.splice(0).forEach((fn) => fn());
  });
}
const portReady = () => (port ? Promise.resolve() : new Promise((r) => portWaiters.push(r)));
async function runOnPage(func, args = []) {
  if (isPanel) {
    await portReady();
    return new Promise((res, rej) => {
      const id = ++callSeq;
      pendingCalls.set(id, { res, rej });
      port.postMessage({ id, call: func.name, args });
      setTimeout(() => { if (pendingCalls.has(id)) { pendingCalls.delete(id); rej(new Error('The page did not answer.')); } }, 10000);
    });
  }
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  const [res] = await ext.scripting.executeScript({ target: { tabId: tab.id }, func, args });
  return res && res.result;
}

let settings, log, insights;
let channel = 'email';
let lastReport = null;
let lastAI = null;

// A note under the LinkedIn buttons clears itself, so an old error doesn't sit there.
if (typeof MutationObserver !== 'undefined') new MutationObserver(() => { clearTimeout(window.__gi); if ($('#grabInfo').textContent) window.__gi = setTimeout(() => ($('#grabInfo').textContent = ''), 12000); }).observe(document.getElementById('grabInfo'), { childList: true, characterData: true, subtree: true });
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove(); toast('Copied');
  }
}

function download(name, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function openFull(tab = 'today') {
  if (isExtension) {
    ext.tabs.create({ url: ext.runtime.getURL('app.html?full=1#' + tab) });
    window.close();
  }
}

// Ask for host access inside the click handler (Firefox requires a user gesture).
function requestOrigins(origins) {
  if (!isExtension || !ext.permissions) return Promise.resolve(true);
  try { return ext.permissions.request({ origins }).catch(() => false); } catch { return Promise.resolve(false); }
}
const localOrigin = (u) => { try { const x = new URL(u || LOCAL_APPS[0][2]); return `${x.protocol}//${x.hostname}/*`; } catch { return 'http://localhost/*'; } };
function originsFor(p = settings.provider) {
  if (p === 'local') return [localOrigin(settings.localUrl)];
  return PROVIDERS[p] && PROVIDERS[p].host ? [PROVIDERS[p].host] : [];
}

/* ---------------- Faces: profile photos + company logos ---------------- */
// Saved as small data URLs so they keep working after LinkedIn's image links expire.
let faces = { people: {}, logos: {} };
let watch = emptyWatch();
const faceKey = (name) => (name || '').toLowerCase().split(',')[0].normalize('NFKD').replace(/[^\p{L}\s'-]/gu, '').replace(/\s+/g, ' ').trim();
const logoKey = (co) => (co || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(inc|llc|ltd|corp|corporation|co|company)\b/g, '').trim();
const initials = (name) => faceKey(name).split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
const hue = (s) => [...(s || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function avatar(name, company, cls = '') {
  const f = faces.people[faceKey(name)], l = faces.logos[logoKey(company)];
  return `<span class="av ${cls}" aria-hidden="true">${f ? `<img src="${f.photo}" alt="">` : `<span class="ini" style="--h:${hue(faceKey(name))}">${esc(initials(name))}</span>`}${l ? `<img class="logo" src="${l.logo}" alt="">` : ''}</span>`;
}
async function shrinkImage(url, size, bg) {
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error('image ' + r.status);
  const bmp = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, size, size); }
  const s = Math.min(bmp.width, bmp.height);
  x.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  return c.toDataURL('image/jpeg', 0.85);
}
async function captureFaces(pc) {
  if (settings.savePhotos === false || !pc || !pc.name) return;
  let changed = false;
  const month = 30 * 864e5, now = Date.now();
  const k = faceKey(pc.name), cur = faces.people[k];
  if (pc.photo && k && (!cur || now - Date.parse(cur.at) > month || cur.slug !== pc.personKey)) {
    try { faces.people[k] = { photo: await shrinkImage(pc.photo, 96, '#ffffff'), slug: pc.personKey || '', at: new Date().toISOString() }; changed = true; } catch {}
  }
  const co = pc.company || pc.logoCompany, lk = logoKey(co);
  if (pc.logo && lk && (!faces.logos[lk] || now - Date.parse(faces.logos[lk].at) > month)) {
    try { faces.logos[lk] = { logo: await shrinkImage(pc.logo, 48, '#ffffff'), name: co, at: new Date().toISOString() }; changed = true; } catch {}
  }
  if (!changed) return;
  await set('faces', faces);
  renderRecFace();
  if ($('#tab-network').classList.contains('on')) renderNetwork();
  if ($('#tab-log').classList.contains('on')) renderLog();
}
function renderRecFace() {
  const n = $('#rName').value.trim();
  $('#recFace').innerHTML = n ? avatar(n, $('#rCompany').value.trim(), 'av-xs') : '';
}

/* ---------------- Tabs ---------------- */
function showTab(name) {
  if (name === 'insights') { name = 'settings'; setTimeout(() => openSettingsPane && openSettingsPane('data'), 0); }
  $$('header.top [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'today') renderToday();
  $$('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + name));
  if (name === 'log') renderLog();
  if (name === 'insights') renderInsights();
  if (name === 'network') renderNetwork();
  if (isFull) history.replaceState(null, '', '#' + name);
  set('lastTab', name); // reopen where you left off, in the popup, the side drawer and full screen
}
$$('header.top [data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
if (isPanel) {
  $('#openFull').classList.remove('wide');
  $('#openFull').textContent = '×';
  $('#openFull').title = 'Close panel';
  $('#openFull').setAttribute('aria-label', 'Close panel');
  // Swap the drawer to the other side of LinkedIn, so the chat or profile you're on stays in view.
  const dock = document.createElement('button');
  dock.id = 'dockBtn'; dock.type = 'button'; dock.className = 'iconbtn';
  dock.title = 'Move Coldbrew to the other side'; dock.setAttribute('aria-label', 'Move Coldbrew to the other side');
  dock.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h13M7 7l3-3M7 7l3 3M17 17H4m13 0l-3-3m3 3l-3 3"/></svg>';
  $('#openFull').before(dock);
  dock.addEventListener('click', async () => {
    settings.drawerSide = settings.drawerSide === 'left' ? 'right' : 'left';
    await saveSettings(settings);
    toast(settings.drawerSide === 'left' ? 'Coldbrew moved to the left. LinkedIn chats stay in view on the right.' : 'Coldbrew moved back to the right.');
  });
}
$('#openFull').addEventListener('click', () => {
  if (isPanel) { portReady().then(() => port.postMessage({ event: 'close' })); return; }
  const on = $('header.top [data-tab].on');
  openFull(on ? on.dataset.tab : 'today');
});
// File pickers close extension popups, so send imports to the full view.
$$('.filebtn').forEach((l) => l.addEventListener('click', (e) => {
  if (isPopup) { e.preventDefault(); set('importHint', true); openFull(l.closest('.tab').id.replace('tab-', '')); }
}));

/* ---------------- Grade ---------------- */
const fields = ['subject', 'body', 'rName', 'rCompany', 'rRole', 'rNotes', 'rVariant', 'learn', 'customGoal'];
let research = { sources: [], facts: [], work: '' };
const checkedFacts = () => research.facts.filter((f) => f.checked && (f.verified || f.manual));
const ctxNow = () => ({
  name: $('#rName').value.trim(), company: $('#rCompany').value.trim(), role: $('#rRole').value.trim(), notes: $('#rNotes').value.trim(),
  facts: checkedFacts().map((f) => `${f.fact} ${f.quote || ''}${ageNote(f)}`.trim()), work: $('#workSample').value.trim(), about: settings?.about || '', learn: $('#learn').value.trim(),
});

let goal = 'cold';
let followParent = null; // id of the log entry we're following up on
let checkinKey = null;   // person we're checking in with (Network tab)
let people = {};         // what you've saved about each person: notes, cadence, touches
let threads = {};        // every 1:1 LinkedIn conversation from your export: whose turn it is, what they last said
let dismissed = {};      // "Not worth it" on Today, by person, until something new happens
let verdicts = {};       // "Does X need a reply?" answers on Today, per message
$('#goal').innerHTML = Object.entries(GOALS).map(([k, g]) => `<option value="${k}">${g.label}</option>`).join('');
// Goal chips: picked for you from context (a follow-up, a check-in), never locked.
$('#goalChips').innerHTML = Object.entries(GOALS).map(([k, g]) => `<button type="button" role="radio" data-goal="${k}">${esc(g.label)}</button>`).join('');
$('#goalChips').addEventListener('click', (e) => { const b = e.target.closest('[data-goal]'); if (b) { setGoal(b.dataset.goal); saveDraft(); } });
function setGoal(g) {
  goal = GOALS[g] ? g : 'cold';
  $('#goal').value = goal;
  $$('#goalChips button').forEach((b) => { b.classList.toggle('on', b.dataset.goal === goal); b.setAttribute('aria-checked', String(b.dataset.goal === goal)); });
  $('#customGoalWrap').hidden = goal !== 'custom'; setCustomGoal($('#customGoal').value);
  if (goal === 'custom' && !$('#customGoal').value) setTimeout(() => $('#customGoal').focus(), 0);
  if (goal !== 'follow_up' && followParent) { followParent = null; renderFollowBanner(); }
  if (goal !== 'checkin' && goal !== 'referral' && checkinKey) { checkinKey = null; renderFollowBanner(); }
  regrade();
}
$('#goal').addEventListener('change', () => { setGoal($('#goal').value); saveDraft(); });
$('#customGoal').addEventListener('input', () => { setCustomGoal($('#customGoal').value); saveDraft(); });

function setChannel(ch) {
  channel = CHANNELS[ch] ? ch : 'email';
  $$('#channelSeg button').forEach((b) => b.classList.toggle('on', b.dataset.ch === channel));
  $('#subjectWrap').classList.toggle('hidden', channel === 'linkedin_note');
  renderLimitSeg();
  $('#subject').placeholder = channel === 'email' ? 'sdr ramp question' : 'Optional (InMail subject)';
  regrade();
}
$$('#channelSeg button').forEach((b) => b.addEventListener('click', () => { setChannel(b.dataset.ch); saveDraft(); }));

const saveDraft = debounce(() => {
  const d = { channel, goal, followParent, checkinKey }; fields.forEach((f) => (d[f] = $('#' + f).value));
  research.work = $('#workSample').value;
  d.research = research;
  d.savedAt = new Date().toISOString();
  set('draft', d);
}, 250);

/* Start fresh: after you send to the person in the Write tab, or when you come back to an old draft.
   The old draft is kept so one click brings it back. */
const FRESH_AFTER_H = 12;
// Bruce's Buy Me a Coffee page. Empty hides the Settings item. Only opens when clicked; Coldbrew sends nothing.
const COFFEE_URL = 'https://buymeacoffee.com/brucehinson';
if (COFFEE_URL) { $('#coffeeBtn').href = COFFEE_URL; $('#supportTab').classList.remove('hidden'); }
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const sameName = (a, b) => { a = normName(a); b = normName(b); if (!a || !b) return false; if (a === b) return true; const [af, ...ar] = a.split(' '), [bf, ...br] = b.split(' '); return af === bf && ar.length && br.length && ar[ar.length - 1] === br[br.length - 1]; };
function draftSnapshot() {
  const d = { channel, goal, followParent, checkinKey }; fields.forEach((f) => (d[f] = $('#' + f).value));
  research.work = $('#workSample').value; d.research = JSON.parse(JSON.stringify(research));
  return d;
}
const draftEmpty = () => !fields.some((f) => $('#' + f).value.trim()) && !research.sources.length && !research.facts.length;
function clearWrite() {
  fields.forEach((f) => ($('#' + f).value = ''));
  $('#workSample').value = '';
  research = { sources: [], facts: [], work: '' };
  followParent = null; checkinKey = null; setGoal('cold');
  lastAI = null; $('#aiOut').classList.add('hidden'); $('#aiOut').innerHTML = '';
  $('#grabInfo').textContent = '';
  renderResearch(); renderFollowBanner(); regrade(); saveDraft();
}
async function startFresh(why, snap = draftSnapshot()) {
  if (draftEmpty() && !snap.body && !snap.rName) return;
  await set('prevDraft', snap);
  clearWrite();
  const who = snap.rName ? ` to ${esc(snap.rName)}` : '';
  const bar = $('#freshBar');
  bar.innerHTML = `${esc(why)} <a href="#" id="bringBack">Bring back your draft${who}</a>`;
  bar.classList.remove('hidden');
}
function restoreDraft(d) {
  fields.forEach((f) => ($('#' + f).value = d[f] || ''));
  goal = GOALS[d.goal] ? d.goal : 'cold';
  research = { sources: [], facts: [], work: '', ...(d.research || {}) }; $('#workSample').value = research.work || '';
  const fp = d.followParent || null, ck = d.checkinKey || null; setGoal(goal); followParent = fp; checkinKey = ck;
  setChannel(d.channel || 'email');
  renderResearch(); renderFollowBanner(); regrade(); saveDraft();
}
$('#freshBar').addEventListener('click', async (e) => {
  if (!e.target.closest('#bringBack')) return;
  e.preventDefault();
  const d = await get('prevDraft', null);
  if (d) restoreDraft(d);
  $('#freshBar').classList.add('hidden');
});
$('#newMsg').addEventListener('click', () => startFresh('Cleared for a new message.'));
// Did you already send to the person in this draft (seen on LinkedIn, or logged) since you last touched it?
const sentSince = (d) => !!(d && d.rName && log.some((e) => sameName(e.name, d.rName) && Date.parse(e.sentAt || e.lastTouchAt || 0) >= Date.parse(d.savedAt || 0) - 60000));

function gradeColor(g) { return 'g' + (g === '-' ? 'F' : g); }
function gradeVar(g) { return `var(--g-${(g === '-' ? 'f' : g).toLowerCase()})`; }

// The AI grade only counts for the exact text it graded.
const aiFor = (body) => (lastAI && lastAI.graded === body ? lastAI : null);
let rewrites = 0;                // rewrites used on this message
let draftStarted = Date.now();   // for the gentle "send it" nudge

function regrade() {
  const body = $('#body').value;
  const r = analyze(body, { subject: $('#subject').value, channel, goal, ctx: ctxNow(), noteLimit: settings.noteLimit });
  r.banned = findBanned(`${$('#subject').value}\n${body}`, settings.ownBanned);
  r.flags = [
    ...r.banned.map((b) => `Banned phrase: "${b.found}". ${b.instead}`),
    ...r.categories.flatMap((k) => k.notes.filter((n) => n.type === 'bad').map((n) => n.text)),
  ];
  lastReport = r;
  const c = r.stats;
  if (channel === 'linkedin_note') {
    const over = c.chars > settings.noteLimit;
    $('#counter').innerHTML = `<span class="${over ? 'warn' : ''}">${c.chars || 0}/${settings.noteLimit} chars</span>`;
  } else $('#counter').textContent = `${c.words || 0} words`;
  const ctx = ctxNow();
  $('#recSummary').textContent = [ctx.name, ctx.company, ctx.role].filter(Boolean).join(' · ') || '(optional, improves the grade)';
  $('#learnWrap').classList.toggle('hidden', ['follow_up', 'checkin', 'thanks'].includes(goal));
  renderRecFace();
  renderResult(r);
  renderCosts();
}

function ring(score, grade) {
  const R = 32, C = 2 * Math.PI * R, off = C * (1 - score / 100);
  return `<div class="ring"><svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
    <circle cx="38" cy="38" r="${R}" fill="none" stroke="var(--surface-2)" stroke-width="7"/>
    <circle cx="38" cy="38" r="${R}" fill="none" stroke="${gradeVar(grade)}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}"/></svg>
    <div class="num">${score}<small class="${gradeColor(grade)}">${grade}</small></div></div>`;
}
const letter = (n) => (n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F');

// Instant checks run on every keystroke. With an AI picked, they're warnings
// only and the AI gives the grade. With no AI, the quick score shows too.
function renderResult(r) {
  const el = $('#result');
  if (r.empty) {
    el.innerHTML = `<div class="empty">${esc(r.verdict)}<br><span class="small">${settings.provider === 'none' ? 'Quick checks run as you type.' : 'Quick checks run as you type. Grade my message for the full grade.'}</span></div>`;
    return;
  }
  const ai = aiFor(r.body ?? $('#body').value);
  const banned = r.banned.length ? `<div class="mustfail"><b>Fails: banned phrase${r.banned.length > 1 ? 's' : ''}</b><ul>${r.banned.map((b) => `<li><q>${esc(b.found)}</q> ${esc(b.instead)}</li>`).join('')}</ul></div>` : '';
  const warns = r.categories.flatMap((k) => k.notes.filter((n) => n.type === 'bad'))
    .filter((n) => !r.banned.some((b) => n.text.toLowerCase().includes(b.found.toLowerCase()))).slice(0, 4); // banned ones are already listed above
  const warnHtml = warns.length ? `<ul class="qwarn">${warns.map((n) => `<li>${esc(n.text)}</li>`).join('')}</ul>` : '';
  if (ai) {
    const mf = r.banned.length ? ai.must_fails.filter((m) => !/banned/i.test(m.rule)) : ai.must_fails;
    const fails = mf.length ? `<div class="mustfail"><b>Fails a Must rule</b><ul>${mf.map((m) => `<li><b>${esc(m.rule)}</b>${m.quote ? ` <q>${esc(m.quote)}</q>` : ''} ${esc(m.fix)}</li>`).join('')}</ul></div>` : '';
    const shown = r.banned.length ? Math.min(ai.score, 59) : ai.score; // a banned phrase is a fail, whatever the AI said
    const ready = shown >= READY_AT && !ai.must_fails.length;
    el.innerHTML = `
      <div class="head">${ring(shown, letter(shown))}<div><div class="verdict">${ready ? 'Ready to send. ' : ''}${r.banned.length && ai.score > shown ? `Fails on a banned phrase. Take it out and this scores about ${ai.score}.` : esc(ai.verdict)}</div>${ai.what_is_good ? `<div class="good small">✓ ${esc(ai.what_is_good)}</div>` : ''}</div></div>
      ${banned}${fails}
      ${ready ? `<div class="row gap" style="margin-top:10px"><button class="primary sm" type="button" id="copyReady">Copy and send it</button></div>` : ''}
      ${ai.fixes.length ? `<ol class="fixes">${ai.fixes.map((f, i) => `<li><b>${esc(f.issue)}</b>${esc(f.fix)}${f.better_line ? `<span class="better">${esc(f.better_line)}</span>` : ''}</li>`).join('')}</ol>` : ''}
      ${ai.opinions ? `<details class="council"><summary>What each reviewer said</summary>${ai.opinions.map((o) => `<div class="op"><b>${esc(o.label)}</b> <span class="muted">${o.score}</span><p>${esc(o.take)}</p>${o.problems.length ? `<ul>${o.problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</details>` : ''}`;
    const cr = $('#copyReady'); if (cr) cr.onclick = () => copy((channel === 'email' && $('#subject').value ? `Subject: ${$('#subject').value}\n\n` : '') + $('#body').value);
    return;
  }
  if (settings.provider !== 'none') {
    el.innerHTML = `<div class="qhead"><b>Quick check</b><span class="muted small">Grade my message for your score and fixes.</span></div>${banned}${warnHtml || (banned ? '' : '<p class="good small">✓ Nothing obvious to fix. Grade it for the full read.</p>')}`;
    return;
  }
  const pred = predictReply(r.features, insights);
  const predHtml = pred ? `<div class="predict muted">Based on your ${insights.n} logged sends: <b>~${pct(pred.p)} reply chance</b> (your average is ${pct(insights.rate)}).</div>` : '';
  const total = r.banned.length ? Math.min(r.total, 59) : r.total;
  el.innerHTML = `
    <div class="head">${ring(total, letter(total))}<div><div class="verdict">${esc(r.verdict)}</div><div class="muted small">Quick score, no AI. Pick an AI in Settings, or use Copy prompt, for the full grade.</div>${predHtml}</div></div>
    ${banned}
    ${r.fixes.length ? `<ul class="fixes">${r.fixes.slice(0, 3).map((f) => `<li><b>${esc(f.category)} · +${Math.round(f.lost)} pts</b>${esc(f.text)}</li>`).join('')}</ul>` : ''}
    <div class="cats">${r.categories.map((k) => `
      <details class="cat"><summary><span>${esc(k.label)}</span><span class="muted">${k.score}/${k.max}</span>
        <span class="bar"><i style="width:${(k.score / k.max) * 100}%;background:${k.score / k.max >= 0.8 ? 'var(--good)' : k.score / k.max >= 0.5 ? 'var(--tip)' : 'var(--bad)'}"></i></span></summary>
        <ul class="notes">${k.notes.map((n) => `<li class="${n.type}">${esc(n.text)}</li>`).join('')}</ul></details>`).join('')}</div>`;
}

const onInput = debounce(() => { regrade(); }, 120);
fields.forEach((f) => $('#' + f).addEventListener('input', () => { onInput(); saveDraft(); }));

// LinkedIn can put its chat inside a frame of its own, so read every frame of the tab and keep the one that has
// the conversation. Still only reading the page you have open.
async function readChatAllFrames() {
  if (isPanel || !ext.scripting || !ext.tabs) return null; // the drawer asks the page, which checks every frame
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https:\/\/www\.linkedin\.com\//.test(tab.url || '')) return null;
  const res = await ext.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: readChat });
  const all = (res || []).map((r) => r && r.result).filter(Boolean);
  return all.filter((r) => r.ok).sort((a, b) => b.convo.length - a.convo.length)[0] || all[0] || null;
}
// Quick reply: you're in a LinkedIn chat and they just wrote back. Read the open conversation, set up a
// reply to exactly what they said, and write versions if an AI is set up. You copy, paste and send yourself.
$('#replyChat').addEventListener('click', async () => {
  $('#grabInfo').textContent = '';
  let c;
  try { c = await readChatAllFrames(); } catch { c = null; }
  if (!c || !c.ok) { try { c = await runOnPage(readChat, []); } catch { /* keep the first answer */ } }
  if (!c || !c.ok) { $('#grabInfo').textContent = (c && c.reason) || 'Open the LinkedIn conversation, then try again.'; return; }
  followParent = null; checkinKey = null;
  setChannel('linkedin_msg'); setGoal('reply');
  if (c.name) $('#rName').value = c.name;
  $('#rNotes').value = `The conversation so far (most recent at the bottom):\n${c.convo}`;
  $('#rVariant').value = 'reply';
  $('#subject').value = ''; $('#body').value = '';
  research = { sources: [], facts: [], work: '' }; renderResearch();
  renderFollowBanner(); regrade(); saveDraft();
  $('#grabInfo').textContent = `Read your chat${c.name ? ` with ${c.name}` : ''}.`;
  const wv = $('#writeVersionsBtn');
  if (settings.provider !== 'none' && wv && !wv.disabled) wv.click();
  else toast('Write your reply below. Answer what they asked first, then one easy next step.');
});

$('#grab').addEventListener('click', async () => {
  $('#grabInfo').textContent = '';
  try {
    const res = { result: await runOnPage(grabFromPage, []) };
    const g = res && res.result;
    if (!g || !g.ok) { $('#grabInfo').textContent = 'No draft found. Click into the message box, or select the text, then try again.'; return; }
    if (g.channel) setChannel(g.channel);
    $('#body').value = g.body;
    if (g.subject) $('#subject').value = g.subject;
    if (g.name) $('#rName').value = g.name;
    if (g.company) $('#rCompany').value = g.company;
    if (g.role) $('#rRole').value = g.role;
    $('#grabInfo').textContent = 'Grabbed from ' + g.source + '.';
    regrade(); saveDraft();
  } catch (e) {
    $('#grabInfo').textContent = "Can't read this page. Open Gmail or LinkedIn, or paste the text.";
  }
});

/* Costs: an estimate on the buttons, the real number after each run. */
const OUT_TOKENS = 1100;
function fmtUsd(u) {
  if (u == null) return '';
  if (u < 0.005) return '<1¢';
  if (u < 0.995) return `~${Math.round(u * 100)}¢`;
  return `~$${u.toFixed(2)}`;
}
function estimate(calls = 1) {
  const p = settings.provider;
  if (p === 'none') return '';
  if (p === 'local') return 'free';
  const input = aiInput();
  const inTok = tokensOf(systemPrompt(input) + userPrompt(input));
  const price = priceOf(settings);
  if (!price) return `~${Math.round(((inTok + OUT_TOKENS) * calls) / 100) / 10}k tokens`;
  return fmtUsd(usdOf(price, inTok * calls, OUT_TOKENS * calls));
}
function renderCosts() {
  if (!settings) return;
  const on = settings.provider !== 'none' && !setupGap(settings);
  $('#aiCost').textContent = on ? estimate(1) : '';
  $('#councilCost').textContent = on ? estimate(5.5) : '';
  $('#councilBtn').classList.toggle('hidden', !on);
}
const spentLine = (r) => (r.usd != null ? (r.usd ? `This cost about ${fmtUsd(r.usd).replace('~', '')}.` : 'Free, on this computer.') : `Used about ${Math.round(((r.inTok || 0) + (r.outTok || 0)) / 100) / 10}k tokens.`);

function aiHint() {
  const p = settings.provider;
  const gap = setupGap(settings);
  $('#aiBtnLabel').textContent = p === 'none' ? 'Pick an AI to grade' : rewrites >= 2 && aiFor($('#body').value)?.score >= READY_AT ? 'Grade again' : 'Grade my message';
  $('#copyPromptBtn').classList.toggle('primary', p === 'none');
  $('#copyPromptBtn').classList.toggle('secondary', p !== 'none');
  $('#aiHint').innerHTML = p === 'none'
    ? 'No AI picked. Copy prompt gives you the full grading rules to paste into ChatGPT, Claude, or Gemini. Or pick an AI in <a href="#" data-goto="settings" data-pane="ai">Settings</a>.'
    : gap ? `${esc(gap.replace(' in Settings.', ''))} in <a href="#" data-goto="settings" data-pane="ai">Settings</a>.` : '';
  const chip = $('#aiChip');
  if (chip) chip.textContent = p === 'none' ? 'No AI' : `${PROVIDERS[p].short}${modelOf(settings) && p !== 'claude' ? ' · ' + modelOf(settings).slice(0, 18) : p === 'claude' ? ' · ' + (CLAUDE_MODELS.find(([v]) => v === modelOf(settings))?.[1].split(' (')[0] || 'Claude') : ''}`;
  renderCosts();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-goto]');
  if (a) { e.preventDefault(); showTab(a.dataset.goto); if (a.dataset.pane) openSettingsPane(a.dataset.pane); }
});

// Claims you marked wrong for this person never come back.
let wrongClaims = {};
const personNow = () => { const c = ctxNow(); return c.name ? personKey(c.name, c.company) : ''; };
function aiInput() {
  const c = ctxNow();
  return {
    channel, subject: $('#subject').value, body: $('#body').value,
    ctx: { name: c.name, company: c.company, role: c.role, notes: c.notes, facts: checkedFacts() }, report: lastReport,
    noteLimit: settings.noteLimit, about: settings.about, goal, previous: parentEntry(), learn: $('#learn').value.trim(),
    banned: settings.ownBanned || [], offLimits: settings.offLimits || [], voice: settings.voice || '', tone: settings.tone || {},
    wrong: wrongClaims[personNow()] || [],
    findings: settings.useInsights ? topFindings(insights) : [],
  };
}
const parentEntry = () => (followParent ? log.find((e) => e.id === followParent) || null : null);

async function runGrade(kind) {
  if (settings.provider === 'none') { showTab('settings'); openSettingsPane('ai'); toast('Pick an AI first, or use Copy prompt'); return; }
  const perm = requestOrigins(originsFor());
  if (!$('#body').value.trim()) { toast('Write or paste a message first'); return; }
  regrade();
  await perm;
  const out = $('#aiOut');
  out.classList.remove('hidden'); out.className = 'card ai';
  out.innerHTML = `<div class="row gap"><span class="spinner"></span><span id="aiStage">Starting...</span></div>`;
  $('#aiBtn').disabled = true; $('#councilBtn').disabled = true;
  const body = $('#body').value;
  try {
    const stage = (t) => { const st = $('#aiStage'); if (st) st.textContent = t; };
    const r = kind === 'council' ? await council(settings, aiInput(), stage) : await review(settings, aiInput(), stage);
    r.graded = body;
    lastAI = r;
    set('lastAI', { r, body });
    regrade(); renderAI(r);
  } catch (e) {
    out.innerHTML = `<div class="warn">${esc(e.message)}</div>`;
  } finally { $('#aiBtn').disabled = false; $('#councilBtn').disabled = false; aiHint(); }
}
$('#aiBtn').addEventListener('click', () => runGrade('one'));
$('#councilBtn').addEventListener('click', () => runGrade('council'));
$('#copyPromptBtn').addEventListener('click', () => {
  if (!$('#body').value.trim()) { toast('Write or paste a message first'); return; }
  regrade();
  copy(copyPrompt(aiInput()));
  toast('Copied. Paste it into ChatGPT, Claude, or Gemini.', 3500);
});

// Wrap each claim in the rewrite so you can tap it and see where it came from.
function markClaims(text, claims) {
  const spans = [];
  claims.forEach((c, i) => {
    const at = text.indexOf(c.text);
    if (at >= 0 && !spans.some((s) => at < s.end && at + c.text.length > s.start)) spans.push({ start: at, end: at + c.text.length, i });
  });
  spans.sort((a, b) => a.start - b.start);
  let html = '', pos = 0;
  for (const s of spans) {
    html += esc(text.slice(pos, s.start)) + `<button type="button" class="claim${claims[s.i].source ? '' : ' nosrc'}" data-claim="${s.i}">${esc(text.slice(s.start, s.end))}</button>`;
    pos = s.end;
  }
  return html + esc(text.slice(pos));
}

function renderAI(r) {
  const out = $('#aiOut');
  out.classList.remove('hidden');
  out.className = 'card ai';
  const over = channel === 'linkedin_note' && r.rewrite_body.length > settings.noteLimit;
  const leaks = findBanned(r.rewrite_body, settings.ownBanned);
  const same = r.rewrite_body.trim() === (r.graded || '').trim();
  const ready = r.score >= READY_AT && !r.must_fails.length;
  out.innerHTML = `
    ${r.question ? `<div class="askq"><b>One question first</b><p>${esc(r.question)}</p><div class="row gap"><input id="qAnswer" class="grow" autocomplete="off" placeholder="Your answer, in your own words"><button id="qSend" class="secondary sm" type="button">Add and regrade</button></div></div>` : ''}
    ${ready && rewrites >= 2 ? '<div class="sendit"><b>This is ready. Send it.</b> More rewrites won\'t change much now.</div>' : ''}
    ${Date.now() - draftStarted > 10 * 60e3 && ready ? '<p class="muted small">You\'ve spent a while on this one. It\'s good. Send it and move on to the next.</p>' : ''}
    ${same || !r.rewrite_body ? '' : `
    <h4>Rewrite <span class="muted small">${channel === 'linkedin_note' ? `${r.rewrite_body.length}/${settings.noteLimit} chars` : `${r.rewrite_body.split(/\s+/).filter(Boolean).length} words`}</span></h4>
    ${over ? `<p class="warn">Over LinkedIn's ${settings.noteLimit} character limit. Trim before sending.</p>` : ''}
    ${leaks.length ? `<p class="warn">The rewrite still has a banned phrase (${esc(leaks[0].found)}). Edit it out before sending.</p>` : ''}
    <div class="rewrite">${r.rewrite_subject && channel === 'email' ? `<div class="subj">Subject: ${esc(r.rewrite_subject)}</div>` : ''}${markClaims(r.rewrite_body, r.claims || [])}</div>
    ${r.claims && r.claims.length && rewrites === 0 ? '<p class="muted small hintline">Underlined parts are facts. Tap one to see where it came from.</p>' : ''}
    <div id="claimPop" class="claimpop hidden" role="dialog" aria-label="Where this came from"></div>
    <div class="row gap wrap" style="margin-top:8px">
      <button class="primary sm" id="useRw" type="button">Replace my draft</button>
      <button class="secondary sm" id="copyRw" type="button">Copy</button>
      ${canTouchPage ? '<button class="secondary sm" id="insertRw" type="button">Insert into page</button>' : ''}
    </div>`}
    <p class="muted small costline">${esc(spentLine(r))} <span class="eng">${esc(r.engine || '')}</span></p>`;
  const use = $('#useRw');
  if (use) use.onclick = () => {
    if (channel === 'email' && r.rewrite_subject) $('#subject').value = r.rewrite_subject;
    $('#body').value = r.rewrite_body;
    rewrites++;
    lastAI = null; // a rewrite hasn't been graded yet, so no score until you grade it
    regrade(); saveDraft(); aiHint();
    toast(rewrites >= 2 ? 'Swapped in. This is your second rewrite, so it\'s probably ready. Send it.' : 'Swapped in. Grade it again if you edit it.');
  };
  const cp = $('#copyRw'); if (cp) cp.onclick = () => copy((channel === 'email' && r.rewrite_subject ? `Subject: ${r.rewrite_subject}\n\n` : '') + r.rewrite_body);
  const ins = $('#insertRw');
  if (ins) ins.onclick = async () => {
    try {
      const res = { result: await runOnPage(insertIntoPage, [channel === 'email' ? r.rewrite_subject : '', r.rewrite_body]) };
      const x = res && res.result;
      if (x && x.linkedin) await copy(r.rewrite_body);
      toast(x && x.ok ? 'Inserted into ' + x.where : (x && x.reason) || 'Could not insert. Copy it instead.');
    } catch { toast("Can't edit this page. Copy it instead."); }
  };
  const qs = $('#qSend');
  if (qs) qs.onclick = () => {
    const a = $('#qAnswer').value.trim(); if (!a) return;
    $('#rNotes').value = [$('#rNotes').value.trim(), a].filter(Boolean).join('\n');
    saveDraft(); runGrade('one');
  };
  out.querySelectorAll('[data-claim]').forEach((b) => b.addEventListener('click', () => {
    const c = r.claims[+b.dataset.claim];
    const pop = $('#claimPop');
    pop.classList.remove('hidden');
    pop.innerHTML = `<b>From ${esc(c.source || 'nowhere')}</b>${c.quote ? `<q>${esc(c.quote)}</q>` : '<p class="warn small">No source found. Check this before sending.</p>'}
      <div class="row gap"><button class="secondary sm" type="button" id="claimWrong">That's wrong</button><button class="ghost sm" type="button" id="claimClose">Close</button></div>`;
    $('#claimClose').onclick = () => pop.classList.add('hidden');
    $('#claimWrong').onclick = async () => {
      const k = personNow() || '_';
      wrongClaims[k] = [...new Set([...(wrongClaims[k] || []), c.text])].slice(-50);
      await set('wrongClaims', wrongClaims);
      b.classList.add('wrong'); pop.classList.add('hidden');
      toast('Got it. Coldbrew won\'t use that again for this person. Edit it out of the rewrite.');
    };
  }));
}

$('#logBtn').addEventListener('click', async () => {
  const body = $('#body').value.trim();
  if (!body) { toast('Nothing to log yet'); return; }
  const ctx = ctxNow();
  regrade();
  const r = lastReport || analyze(body, { subject: $('#subject').value, channel, goal, ctx, noteLimit: settings.noteLimit });
  if (checkinKey) {
    const now = new Date().toISOString();
    const p = people[checkinKey] || (people[checkinKey] = { name: ctx.name, company: ctx.company });
    const kind = goal === 'referral' ? 'recruit' : goal === 'thanks' ? 'thanks' : 'checkin';
    if (kind === 'thanks' && p.chat) p.chat.thankedAt = now;
    p.touches = [...(p.touches || []), { at: now, kind, channel, subject: $('#subject').value.trim(), body, score: r.total }];
    await set('people', people);
    const who = p.name || ctx.name || 'them';
    endCheckIn(true);
    toast(kind === 'recruit' ? `Logged. Good luck with ${who}'s team.` : kind === 'thanks' ? `Thank-you to ${who} logged. Tell them how it turns out later.` : `Check-in with ${who} logged. Next one is on the calendar.`);
    return;
  }
  const parent = parentEntry();
  if (parent) {
    // A follow-up belongs to the original send, so stats count the person once.
    const now = new Date().toISOString();
    parent.touches = [...(parent.touches || []), { at: now, kind: 'follow_up', subject: $('#subject').value.trim(), body, score: r.total }];
    parent.followUps = parent.touches.filter((t) => t.kind === 'follow_up').length;
    parent.lastTouchAt = now;
    if (parent.status === 'no_reply') parent.status = 'sent';
    await saveLog(log); refreshInsights();
    followParent = null; renderFollowBanner(); setGoal('cold');
    $('#body').value = '';
    ['rName', 'rCompany', 'rRole', 'rNotes', 'workSample'].forEach((f) => ($('#' + f).value = ''));
    research = { sources: [], facts: [], work: '' }; renderResearch();
    regrade(); saveDraft(); renderDue();
    toast(`Follow-up #${parent.followUps} logged for ${parent.name || 'them'}.`);
    return;
  }
  const ai = aiFor(body);
  rewrites = 0; draftStarted = Date.now(); $('#learn').value = '';
  const dup = ctx.name && log.find((e) => e.name && e.name.toLowerCase() === ctx.name.toLowerCase() && (e.company || '').toLowerCase() === ctx.company.toLowerCase());
  const now = new Date().toISOString();
  // The profile link from the page you grabbed, so this matches what Coldbrew saw on LinkedIn.
  const liSrc = research.sources.find((x) => /linkedin\.com\/in\//i.test(x.url || ''));
  const profileUrl = liSrc ? normUrl(liSrc.url) : '';
  // Already seen on LinkedIn a moment ago (often under just a first name)? Fill that entry in instead of adding a second one.
  const seen = ctx.name && log.find((e) => e.source === 'browser' && (e.channel === channel || (channel === 'linkedin_note' && e.channel === 'linkedin_note'))
    && ((profileUrl && normUrl(e.profileUrl) === profileUrl && Math.abs(Date.parse(e.sentAt) - Date.parse(now)) < 30 * 60 * 1000) || sameSendPerson(e.name, ctx.name, e.sentAt, now)));
  if (seen) {
    Object.assign(seen, {
      name: fuller(seen.name, ctx.name), company: seen.company || ctx.company, role: seen.role || ctx.role, body: seen.body || body,
      profileUrl: seen.profileUrl || profileUrl, notes: [ctx.notes, ...ctx.facts].filter(Boolean).join(' | '), factsUsed: ctx.facts.length,
      score: ai ? ai.score : r.total, grade: ai ? letter(ai.score) : r.grade, ruleScore: r.total, features: r.features, featuresVersion: 1, goal,
      aiScore: ai ? ai.score : null, learn: ctx.learn || undefined,
    });
    delete seen.noNote;
    await saveLog(log); refreshInsights();
    ['rName', 'rCompany', 'rRole', 'rNotes', 'workSample'].forEach((f) => ($('#' + f).value = ''));
    research = { sources: [], facts: [], work: '' }; renderResearch();
    regrade(); saveDraft(); renderDue();
    toast(`Coldbrew already saw this send on LinkedIn, so it filled in that entry for ${seen.name}.`);
    return;
  }
  log.unshift({
    profileUrl,
    id: uid(), createdAt: now, sentAt: now, channel, subject: channel === 'linkedin_note' ? '' : $('#subject').value.trim(), body,
    name: ctx.name, company: ctx.company, role: ctx.role, notes: [ctx.notes, ...ctx.facts].filter(Boolean).join(' | '), variant: $('#rVariant').value.trim(), factsUsed: ctx.facts.length,
    score: ai ? ai.score : r.total, grade: ai ? letter(ai.score) : r.grade, ruleScore: r.total, features: r.features, featuresVersion: 1, status: 'sent', goal,
    aiScore: ai ? ai.score : null, learn: ctx.learn || undefined,
  });
  await saveLog(log);
  refreshInsights();
  ['rName', 'rCompany', 'rRole', 'rNotes', 'workSample'].forEach((f) => ($('#' + f).value = ''));
  research = { sources: [], facts: [], work: '' }; renderResearch();
  regrade(); saveDraft();
  toast(dup ? `Logged. Heads up: you already logged ${ctx.name} before.` : 'Logged. Mark replies in the Log tab.');
  renderDue();
});

/* ---------------- Today ---------------- */
let prevVisit = null; // when you last opened Coldbrew, for "New since your last visit"
const wks = (d) => (d < 14 ? `${d} days` : d < 60 ? `${Math.round(d / 7)} weeks` : `${Math.round(d / 30)} months`);
function todoItems() {
  return suggestions({ threads, people, net: buildNetwork(log, people), log, prefs: settings.suggestPrefs || {}, dismissed, verdicts, chatStage: (p) => hasChat(p) ? chatStage(p) : '' });
}
async function noteAct(kind) {
  const pr = settings.suggestPrefs ||= { skips: {}, acts: {} };
  (pr.acts ||= {})[kind] = (pr.acts[kind] || 0) + 1; persist();
}
const liThreadUrl = (t) => t.conv ? `https://www.linkedin.com/messaging/thread/${encodeURIComponent(t.conv)}/` : t.url ? `https://${t.url.replace(/^https?:\/\//, '')}` : '';
let todoAll = false;
// "Does X need a reply?" Your answer holds for that message, and Coldbrew learns the line for next time.
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-verdict]'); if (!b) return;
  e.preventDefault();
  const key = b.dataset.vkey, needs = b.dataset.verdict === 'yes';
  const t = threads[key]; if (!t) return;
  verdicts[key] = { at: t.lastTheirsAt, needs }; await set('verdicts', verdicts);
  const pr = settings.suggestPrefs ||= { skips: {}, acts: {} };
  const lk = learnKey(t.lastTheirsBody);
  if (lk) { const L = pr.learned ||= { open: [], reply: [] }; const into = needs ? 'reply' : 'open', other = needs ? 'open' : 'reply';
    L[other] = (L[other] || []).filter((x) => x !== lk); L[into] = [lk, ...(L[into] || []).filter((x) => x !== lk)].slice(0, 200); persist(); }
  renderToday(); toast(needs ? `${t.name.split(' ')[0]} moved to Waiting on you.` : 'Got it. Lines like that won\'t show up as a to-do again.');
});
document.addEventListener('click', async (e) => {
  const sk = e.target.closest('[data-skip]');
  if (sk) {
    e.preventDefault();
    dismissed[sk.dataset.skip] = { kind: sk.dataset.skipKind, at: new Date().toISOString() }; await set('dismissed', dismissed);
    // Hides this one person only. Coldbrew learns nothing from it.
    renderToday(); toast('Hidden. They come back if something new happens.');
    return;
  }
  const ac = e.target.closest('#todoList [data-act-kind]');
  if (ac) noteAct(ac.dataset.actKind);
}, true);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-openperson]'); if (!b) return;
  e.preventDefault(); showTab('network');
  const el = $(`.person[data-key="${CSS.escape(b.dataset.openperson)}"]`);
  if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); }
});
function renderToday() {
  const el = $('#todoList'); if (!el || !settings) return;
  const items = todoItems();
  const waiting = items.filter((t) => t.strong);
  const ideas = items.filter((t) => !t.strong);
  $('#todayCount').textContent = waiting.length ? String(waiting.length) : '';
  setBadge(waiting.length);
  const d = new Date();
  $('#todayDate').textContent = `${d.toLocaleDateString(undefined, { weekday: 'long' })} · ${waiting.length ? `${waiting.length} waiting on you` : 'nobody waiting on you'}${ideas.length ? ` · ${ideas.length} worth a look` : ''}`;
  const IDEAS = 5;
  const shownIdeas = todoAll ? ideas : ideas.slice(0, IDEAS);
  const bar = $('#demoBar');
  if (bar) { bar.classList.toggle('hidden', !hasDemo()); bar.innerHTML = 'You\'re looking at sample data. <a href="#" id="demoBarClear">Clear it</a> when you\'re ready to start.'; const c = $('#demoBarClear'); if (c) c.onclick = async (e) => { e.preventDefault(); await dropDemo(); toast('Sample data cleared'); }; }
  const card = (t) => {
    const btn = t.action === 'ask' ? `<button class="primary sm" type="button" data-verdict="yes" data-vkey="${esc(t.key)}">Needs a reply</button><button class="secondary sm" type="button" data-verdict="no" data-vkey="${esc(t.key)}">No, just a sign-off</button><span class="muted small tlearn">Coldbrew remembers this exact line</span><a href="#" class="muted small" data-skip="${esc(t.key)}" data-skip-kind="${t.kind}">Skip</a>`
      : t.action === 'open' ? `<button class="primary sm" type="button" data-openperson="${esc(t.key)}" data-act-kind="chat">Open</button>`
      : t.action === 'reply' ? (liThreadUrl(t) ? `<a class="btn primary sm" href="${esc(liThreadUrl(t))}" target="_blank" rel="noopener" data-act-kind="${t.kind}">${t.kind === 'connect' ? 'Ask for a chat' : 'Reply'}</a>` : `<button class="primary sm" type="button" data-reply="${esc(t.key)}" data-act-kind="${t.kind}">${t.kind === 'connect' ? 'Ask for a chat' : 'Reply'}</button>`)
      : t.action === 'follow' ? `<button class="primary sm" type="button" data-follow="${esc(t.id)}" data-act-kind="follow">Write</button>`
      : `<button class="primary sm" type="button" data-checkin="${esc(t.key)}"${t.kind === 'recruit' ? ' data-recruit="1"' : ''} data-act-kind="${t.kind}">Write</button>`;
    return `<div class="todo">${avatar(t.name, t.company)}
      <div class="tw"><b>${esc(t.name)}${t.company ? ` <span class="muted">· ${esc(t.company)}</span>` : ''}</b><span class="small">${esc(t.reason)}</span>${t.quote ? `<span class="muted small tquote">${esc(t.quote)}</span>` : ''}</div>
      <div class="tact">${btn}${t.kind === 'chat' || t.kind === 'ask' ? '' : `<a href="#" class="muted small" data-skip="${esc(t.key)}" data-skip-kind="${t.kind}">Not worth it</a>`}</div>
    </div>`;
  };
  el.innerHTML = items.length ? (waiting.length ? `<h3 class="tgroup">Waiting on you</h3>${waiting.map(card).join('')}` : '')
      + (ideas.length ? `<h3 class="tgroup">Worth a look</h3>${shownIdeas.map(card).join('')}` : '')
      + (ideas.length > shownIdeas.length ? `<button class="ghost sm" type="button" id="todoMore">Show ${ideas.length - shownIdeas.length} more ideas</button>` : '')
    : log.length ? `<div class="empty">Nobody's waiting on you right now. Write someone new on the <a href="#" data-goto="grade">Write</a> tab, or let it steep.</div>`
      : `<div class="empty">Nothing here yet. Write your first message on the <a href="#" data-goto="grade">Write</a> tab, drop your LinkedIn export on the Log tab, or <a href="#" id="tryDemo">look around with sample data</a>.</div>`;
  const m = $('#todoMore'); if (m) m.onclick = () => { todoAll = true; renderToday(); };
  const td = $('#tryDemo'); if (td) td.onclick = (e) => { e.preventDefault(); $('#loadDemo').click(); };
  $('#nudgeBox').innerHTML = backupNudge();
  renderNew();
}
function renderNew() {
  const box = $('#newBox'); if (!box) return;
  if (!prevVisit) { box.classList.add('hidden'); return; }
  const after = (t) => t && t > prevVisit;
  const sends = log.filter((e) => after(e.sentAt));
  const replies = log.filter((e) => after(e.repliedAt));
  const accepted = Object.values(watch.invites || {}).filter((i) => after(i.acceptedAt));
  const lines = [];
  if (replies.length) lines.push(`<li><b>${replies.length} repl${replies.length === 1 ? 'y' : 'ies'}</b>: ${replies.slice(0, 4).map((e) => esc(e.name || 'someone')).join(', ')}${replies.length > 4 ? '...' : ''}</li>`);
  if (accepted.length) lines.push(`<li><b>${accepted.length} accepted</b> your connection request: ${accepted.slice(0, 4).map((i) => esc(i.name || 'someone')).join(', ')}${accepted.length > 4 ? '...' : ''}</li>`);
  if (sends.length) lines.push(`<li><b>${sends.length} send${sends.length === 1 ? '' : 's'}</b> logged${sends.some((e) => e.source === 'browser') ? ' (some noticed on LinkedIn)' : ''}</li>`);
  box.classList.toggle('hidden', !lines.length);
  $('#newList').innerHTML = `<ul class="newlist">${lines.join('')}</ul><p class="muted small">Since ${new Date(prevVisit).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</p>`;
}
// The toolbar icon shows the same count as the To do list. A tiny background
// script keeps it after this window closes; here we just store the number.
function setBadge(n) {
  set('badge', n);
  // The background script draws it (a dot on the bean, count on hover) when the stored number changes.
}

/* ---------------- Follow-ups ---------------- */
const daysAgo = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
function renderDue() {
  const due = log.filter((e) => followUpDue(e));
  $('#logCount').textContent = due.length ? `${due.length} due` : '';
  const b = $('#dueBanner');
  const net = buildNetwork(log, people);
  const h = networkHealth(net);
  const toSee = net.filter((p) => p.due || p.recruitDue).length;
  $('#netCount').textContent = toSee ? String(toSee) : '';
  const warmLine = toSee ? `<div class="small" style="margin-top:4px"><b>${toSee} ${toSee === 1 ? 'person' : 'people'} to check in with.</b> <a href="#" data-goto="network">Open Network</a></div>` : '';
  renderToday();
  if (true || followParent || checkinKey || (!due.length && !warmLine)) { b.classList.add('hidden'); return; }
  b.classList.remove('hidden');
  if (!due.length) { b.innerHTML = warmLine; return; }
  b.innerHTML = warmLine + `<b>${due.length} follow-up${due.length === 1 ? '' : 's'} due.</b> Most replies come from the second or third message.
    <ul class="duelist">${due.slice(0, 3).map((e) => `<li><span>${esc(e.name || 'Unknown')}${e.company ? ' · ' + esc(e.company) : ''} <span class="muted">(${daysAgo(e.lastTouchAt || e.sentAt)}d ago${e.followUps ? ', follow-up #' + (e.followUps + 1) : ''})</span></span><a href="#" data-follow="${e.id}">Write it</a></li>`).join('')}</ul>
    ${due.length > 3 ? `<a href="#" data-goto="log" data-due="1">See all ${due.length}</a>` : ''}`;
}
function renderFollowBanner() {
  const b = $('#followBanner');
  if (checkinKey) {
    const p = buildNetwork(log, people).find((x) => x.key === checkinKey);
    if (!p) { checkinKey = null; b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.innerHTML = `${goal === 'referral' ? 'Recruiting-season note to' : 'Checking in with'} <b>${esc(p.name)}</b>${p.company ? ' · ' + esc(p.company) : ''}. Last talked ${p.since >= 999 ? 'a while ago' : p.since + ' days ago'}.
      ${p.notes || p.remember ? `<details><summary class="small">Your notes on them</summary><div class="rewrite">${esc([p.notes, p.remember].filter(Boolean).join('\n\n'))}</div></details>` : '<div class="small muted">Add notes about them in the Network tab so drafts can use them.</div>'}
      <div class="row gap"><a href="#" id="cancelCheckin">Cancel</a></div>`;
    $('#cancelCheckin').onclick = (e) => { e.preventDefault(); endCheckIn(false); };
    return;
  }
  const p = parentEntry();
  if (!p) { b.classList.add('hidden'); return; }
  b.classList.remove('hidden');
  b.innerHTML = `Following up with <b>${esc(p.name || 'them')}</b>, first message sent ${daysAgo(p.sentAt)} days ago${p.followUps ? `, ${p.followUps} follow-up${p.followUps > 1 ? 's' : ''} since` : ''}.
    <details><summary class="small">Their unanswered message</summary><div class="rewrite">${esc(p.body)}</div></details>
    <div class="row gap"><a href="#" id="cancelFollow">Cancel follow-up</a></div>`;
  $('#cancelFollow').onclick = (e) => { e.preventDefault(); followParent = null; setGoal('cold'); renderFollowBanner(); renderDue(); saveDraft(); };
}
function startFollowUp(id) {
  const p = log.find((e) => e.id === id); if (!p) return;
  followParent = id;
  setChannel(p.channel); setGoal('follow_up'); followParent = id;
  $('#rName').value = p.name || ''; $('#rCompany').value = p.company || ''; $('#rRole').value = p.role || ''; $('#rNotes').value = p.notes || '';
  $('#subject').value = p.subject ? (/^re:/i.test(p.subject) ? p.subject : 'Re: ' + p.subject) : '';
  $('#body').value = '';
  $('#rVariant').value = p.variant || '';
  research = { sources: [], facts: [], work: '' }; renderResearch();
  showTab('grade'); renderFollowBanner(); renderDue(); regrade(); saveDraft();
  toast('Write something new, or hit the AI button for a draft');
  $('#body').focus();
}
document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-follow]');
  if (f) { e.preventDefault(); startFollowUp(f.dataset.follow); }
  const d = e.target.closest('[data-due]');
  if (d) { logGroup = 'due'; renderLog(); }
});

/* ---------------- Network: keep warm ---------------- */
$('#ideaList').innerHTML = CHECKIN_IDEAS.map((t) => `<li>${esc(t)}</li>`).join('');
const STAGE_LABEL = Object.fromEntries(STATUSES);
const savePeople = debounce(() => set('people', people), 300);
const personRec = (p) => (people[p.key] ||= { name: p.name, company: p.company, role: p.role, channel: p.channel, status: p.status });
let netOpen = null;

/* Coffee chats: prep before, debrief right after, then the thank-you. */
const Speech = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const hasChat = (p) => ['meeting', 'coffee'].includes(p.status) || (p.chat && !p.chat.closed);
function chatStage(p) {
  const c = p.chat || {};
  if (c.closed) return null;
  if (c.thankedAt) return null;
  if (c.mood) return 'thanks';
  const at = Date.parse(c.at || '');
  if (Number.isFinite(at) && at > Date.now()) return 'prep';
  return p.status === 'meeting' && !Number.isFinite(at) ? 'prep' : 'debrief';
}
function chatPanel(p) {
  if (!hasChat(p)) return '';
  const st = chatStage(p); if (!st) return '';
  const c = p.chat || {};
  const k = esc(p.key);
  if (st === 'prep') return `<div class="chat">
    <b>Coffee chat</b>
    <label>When is it?<input type="datetime-local" data-chat="at" value="${esc(c.at || '')}"></label>
    <ul class="tips"><li>Keep a pen and paper handy. Typing is loud on calls.</li><li>Have your notes on them open, and 3 questions ready.</li></ul>
    <label>3 questions to ask<textarea data-chat="questions" rows="3" placeholder="How did you decide between audit and advisory?">${esc(c.questions || '')}</textarea></label>
    <div class="row gap"><button class="secondary sm" type="button" data-chatgo="debrief" data-k="${k}">The chat happened</button></div></div>`;
  if (st === 'debrief') return `<div class="chat">
    <b>How did it go?</b>
    <div class="row gap">${[['great', 'Great'], ['fine', 'Fine'], ['meh', 'Not great']].map(([v, l]) => `<button type="button" class="secondary sm" data-mood="${v}" data-k="${k}">${l}</button>`).join('')}</div></div>`;
  return `<div class="chat">
    <b>Chat: ${c.mood === 'great' ? 'went great' : c.mood === 'fine' ? 'went fine' : 'not great'}</b>
    <label>Read your notes out loud, everything you wrote down<textarea data-chat="notes" rows="4" placeholder="She said to shadow 20 calls before my first dial...">${esc(c.notes || '')}</textarea></label>
    <div class="row gap wrap">
      ${Speech ? `<button type="button" class="secondary sm" data-dictate="${k}">${dictating === p.key ? 'Stop' : 'Dictate'}</button>` : ''}
      <button type="button" class="secondary sm" data-sumup="${k}">Sum it up</button>
      <span class="muted small" data-chatstatus></span>
    </div>
    ${(c.points || []).length ? `<p class="small muted" style="margin:4px 0 0">Star the 1 or 2 to mention in your thank-you.</p><ul class="points">${c.points.map((x, i) => `<li><button type="button" class="star ${x.star ? 'on' : ''}" data-star="${i}" data-k="${k}" aria-pressed="${!!x.star}" aria-label="Star this point">★</button><span>${esc(x.text)}</span></li>`).join('')}</ul>` : ''}
    ${c.mood === 'great' ? `<label>Is there a role you want a referral for? Paste the link<input data-chat="link" value="${esc(c.link || '')}" placeholder="https://careers.example.com/..."></label>` : ''}
    <div class="row gap wrap"><button type="button" class="primary sm" data-thank="${k}">Write the thank-you</button><a href="#" class="muted small" data-chatdone="${k}">Skip</a></div>
    <p class="muted small" style="margin:0">Same day is the norm. Within 3 hours is even better.</p></div>`;
}
let dictating = null, recog = null;
function chatRec(key) { const p = buildNetwork(log, people).find((x) => x.key === key); if (!p) return {}; const r = personRec(p); r.chat = r.chat || {}; return r.chat; }
$('#netList').addEventListener('input', (e) => {
  const f = e.target.dataset.chat; if (!f) return;
  chatRec(e.target.closest('.person').dataset.key)[f] = e.target.value;
  savePeople();
});
$('#netList').addEventListener('change', (e) => { if (e.target.dataset.chat === 'at') { renderNetwork(); renderToday(); } });
$('#netList').addEventListener('click', async (e) => {
  const t = e.target.closest('[data-chatgo],[data-mood],[data-star],[data-thank],[data-chatdone],[data-sumup],[data-dictate]'); if (!t) return;
  e.preventDefault();
  const key = t.closest('.person').dataset.key;
  const c = chatRec(key);
  if (t.dataset.chatgo) { c.at = c.at && Date.parse(c.at) > Date.now() ? new Date(Date.now() - 6e4).toISOString().slice(0, 16) : c.at || new Date(Date.now() - 6e4).toISOString().slice(0, 16); }
  if (t.dataset.mood) { c.mood = t.dataset.mood; c.doneAt = new Date().toISOString(); const p = buildNetwork(log, people).find((x) => x.key === key); if (p) { const r = personRec(p); r.touches = [...(r.touches || []), { at: c.doneAt, kind: 'talked' }]; if (p.status === 'meeting') { r.status = 'coffee'; log.filter((x) => p.entryIds.includes(x.id)).forEach((x) => { if (x.status === 'meeting') x.status = 'coffee'; }); saveLog(log); } } }
  if (t.dataset.star != null) { const pt = c.points[+t.dataset.star]; const on = c.points.filter((x) => x.star).length; if (!pt.star && on >= 2) { toast('Two is plenty. Unstar one first.'); return; } pt.star = !pt.star; }
  if (t.dataset.chatdone) { c.closed = true; }
  if (t.dataset.sumup) {
    const st = $('[data-chatstatus]', t.closest('.chat'));
    const notes = (c.notes || '').trim();
    if (!notes) { toast('Add your notes first'); return; }
    if (setupGap(settings)) { c.points = notes.split(/\n+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 3).slice(0, 7).map((text) => ({ text })); }
    else {
      await requestOrigins(originsFor());
      st.innerHTML = '<span class="spinner"></span>';
      try { const r = await summarizeNotes(settings, { notes, name: c.name }); c.points = r.points.map((text) => ({ text })); }
      catch (err) { st.innerHTML = `<span class="warn">${esc(err.message)}</span>`; return; }
    }
  }
  if (t.dataset.dictate) {
    if (dictating) { recog && recog.stop(); dictating = null; renderNetwork(); return; }
    try {
      recog = new Speech(); recog.continuous = true; recog.interimResults = false; recog.lang = 'en-US';
      recog.onresult = (ev) => { const said = [...ev.results].slice(ev.resultIndex).map((r) => r[0].transcript).join(' '); c.notes = [(c.notes || '').trim(), said.trim()].filter(Boolean).join(' '); savePeople(); const ta = $(`.person[data-key="${CSS.escape(key)}"] textarea[data-chat="notes"]`); if (ta) ta.value = c.notes; };
      recog.onend = () => { dictating = null; renderNetwork(); };
      recog.onerror = () => toast("Dictation isn't available here. Type your notes instead.");
      recog.start(); dictating = key;
    } catch { toast("Dictation isn't available here. Type your notes instead."); }
  }
  if (t.dataset.thank) {
    const p = buildNetwork(log, people).find((x) => x.key === key); if (!p) return;
    startThankYou(p, c);
    return;
  }
  await set('people', people); renderNetwork(); renderToday();
});
function startThankYou(p, c) {
  followParent = null; checkinKey = p.key;
  setChannel(p.channel === 'linkedin_note' ? 'linkedin_msg' : p.channel || 'email'); setGoal('thanks'); checkinKey = p.key;
  const starred = (c.points || []).filter((x) => x.star).map((x) => x.text);
  const rest = (c.points || []).filter((x) => !x.star).map((x) => x.text);
  $('#rName').value = p.name || ''; $('#rCompany').value = p.company || ''; $('#rRole').value = p.role || '';
  $('#rNotes').value = [
    `Coffee chat ${c.mood === 'great' ? 'went great' : c.mood === 'fine' ? 'went fine' : 'was just okay'}.`,
    starred.length ? 'Mention these: ' + starred.join(' | ') : '',
    rest.length ? 'Other notes: ' + rest.join(' | ') : !starred.length && c.notes ? 'Notes: ' + c.notes : '',
    c.mood === 'great' && c.link ? `Role I'd like a referral for: ${c.link}` : '',
  ].filter(Boolean).join('\n');
  $('#rVariant').value = 'thanks'; $('#subject').value = channel === 'email' ? 'thank you' : ''; $('#body').value = '';
  $('#recipientBox').open = true;
  research = { sources: [], facts: [], work: '' }; renderResearch();
  showTab('grade'); renderFollowBanner(); regrade(); saveDraft();
  toast(setupGap(settings) ? 'Your chat notes are in. Write it in your words, or use Copy prompt.' : 'Your chat notes are in. Write it, or hit Grade my message on a rough draft.', 4000);
  $('#body').focus();
}

function renderNetwork() {
  const net = buildNetwork(log, people);
  const h = networkHealth(net);
  $$('#tab-network .netctl').forEach((x) => x.classList.toggle('hidden', !net.length));
  $('#netHealth').innerHTML = `<span><b>${h.warm}</b> warm</span><span><b>${h.due}</b> check-in${h.due === 1 ? '' : 's'} due</span>${h.recruit ? `<span><b>${h.recruit}</b> recruiting season</span>` : ''}<span><b>${h.quiet}</b> gone quiet</span>`;
  const q = $('#netSearch').value.trim().toLowerCase();
  const f = $('#netFilter').value;
  const rows = net.filter((p) => (!q || `${p.name} ${p.company} ${p.notes} ${p.remember}`.toLowerCase().includes(q))
    && (!f || (f === 'due' && p.due) || (f === 'recruit' && p.recruitDue) || (f === 'quiet' && p.quiet)));
  $('#netList').innerHTML = rows.length ? rows.map((p) => `
    <div class="person" data-key="${esc(p.key)}">
      <div class="top">${avatar(p.name, p.company)}<span class="who">${esc(p.name)}${p.company ? ` <span class="muted">· ${esc(p.company)}</span>` : ''}</span><span class="stagechip">${esc(STAGE_LABEL[p.status] || 'Contact')}</span></div>
      <div class="when">${p.since >= 999 ? 'No contact logged yet' : `Last talked ${p.since}d ago`} · ${p.due ? '<span class="due">Check-in due</span>' : `next check-in in ${p.nextIn}d`}${p.quiet ? ' · gone quiet' : ''}</div>
      ${p.recruitDue ? `<div class="recruit">Full-time applications at ${esc(p.company || 'their company')} usually open in ${MONTHS[p.recruitMonth - 1]}. Good time to ask how new-grad hiring looks this year. <a href="#" data-checkin="${esc(p.key)}" data-recruit="1">Write it</a></div>` : ''}
      ${p.remember ? `<div class="small muted">Remember: ${esc(p.remember.length > 110 ? p.remember.slice(0, 107) + '...' : p.remember)}</div>` : ''}
      <div class="acts">
        <button class="${p.due ? 'primary' : 'secondary'} sm" type="button" data-checkin="${esc(p.key)}">Check in</button>
        <a href="#" data-pact="talked">We talked</a>
        <a href="#" data-pact="edit">${netOpen === p.key ? 'Done' : 'Notes + schedule'}</a>
      </div>
      ${chatPanel(p)}
      ${netOpen === p.key ? `
        <label>What you've talked about, their advice, what you said you'd do<textarea data-pf="notes" placeholder="Coffee chat 11/12: told me to shadow 20 calls before my first dial. I said I'd send her my prospect list.">${esc(p.notes)}</textarea></label>
        <label>Things to remember about them<textarea data-pf="remember" placeholder="Runs marathons (Austin in Feb). Two kids. Went to your school, class of '15. Big baseball fan.">${esc(p.remember)}</textarea></label>
        <div class="grid2">
          <label>Check in<select data-pf="cadence">${[...CADENCES, ...(CADENCES.some(([d]) => d === p.cadence) ? [] : [[p.cadence, `Every ${p.cadence} days`]])].map(([d, l]) => `<option value="${d}" ${p.cadence === d ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Full-time apps open<select data-pf="recruitMonth"><option value="0">Don't remind me</option>${MONTHS.map((m, i) => `<option value="${i + 1}" ${p.recruitMonth === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        </div>
        ${p.touches.length ? `<ul class="touches">${p.touches.slice(-5).reverse().map((t) => `<li>${new Date(t.at).toLocaleDateString()} · ${t.kind === 'recruit' ? 'recruiting note' : t.kind === 'talked' ? 'talked' : 'check-in'}${t.body ? ': ' + esc(t.body.slice(0, 70)) + (t.body.length > 70 ? '...' : '') : ''}</li>`).join('')}</ul>` : ''}
        <div class="row gap" style="margin-top:6px"><a href="#" data-pact="remove" class="muted small">Remove from network</a></div>` : ''}
    </div>`).join('')
    : `<div class="empty">${net.length ? 'Nobody matches.' : 'No one here yet. When someone replies, mark it in the Log tab and they show up here. You can also add people you met in person.'}</div>`;
}
$('#netSearch').addEventListener('input', debounce(renderNetwork, 150));
$('#netFilter').addEventListener('change', renderNetwork);
$('#netList').addEventListener('input', (e) => {
  const fld = e.target.dataset.pf; if (!fld) return;
  const key = e.target.closest('.person').dataset.key;
  const p = buildNetwork(log, people).find((x) => x.key === key); if (!p) return;
  const rec = personRec(p);
  rec[fld] = fld === 'cadence' || fld === 'recruitMonth' ? Number(e.target.value) : e.target.value;
  savePeople();
  if (e.target.tagName === 'SELECT') { renderNetwork(); renderDue(); }
});
$('#netList').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-pact]'); if (!a) return;
  e.preventDefault();
  const key = a.closest('.person').dataset.key;
  const p = buildNetwork(log, people).find((x) => x.key === key); if (!p) return;
  if (a.dataset.pact === 'edit') netOpen = netOpen === key ? null : key;
  if (a.dataset.pact === 'talked') {
    const rec = personRec(p);
    rec.touches = [...(rec.touches || []), { at: new Date().toISOString(), kind: 'talked' }];
    await set('people', people); toast(`Logged. Next check-in with ${p.name} is on the calendar.`);
  }
  if (a.dataset.pact === 'remove') { personRec(p).removed = true; await set('people', people); netOpen = null; toast(`Removed ${p.name}`); }
  renderNetwork(); renderDue();
});
$('#npAdd').addEventListener('click', async () => {
  const name = $('#npName').value.trim(); if (!name) { toast('Add a name first'); return; }
  const company = $('#npCompany').value.trim();
  const key = personKey(name, company);
  people[key] = { ...(people[key] || {}), name, company, role: $('#npRole').value.trim(), manual: true, removed: false, status: 'replied', addedAt: new Date().toISOString() };
  await set('people', people);
  ['npName', 'npCompany', 'npRole'].forEach((f) => ($('#' + f).value = ''));
  $('#addPersonBox').open = false; netOpen = key; renderNetwork(); renderDue();
  toast(`Added ${name}. Add a note about how you met.`);
});
function startCheckIn(key, recruit) {
  const p = buildNetwork(log, people).find((x) => x.key === key); if (!p) return;
  followParent = null;
  setChannel(p.channel || 'email'); setGoal(recruit ? 'referral' : 'checkin');
  checkinKey = key;
  $('#rName').value = p.name || ''; $('#rCompany').value = p.company || ''; $('#rRole').value = p.role || '';
  $('#rNotes').value = [p.notes, p.remember].filter(Boolean).join('\n');
  $('#rVariant').value = recruit ? 'recruit' : 'checkin';
  $('#subject').value = ''; $('#body').value = '';
  research = { sources: [], facts: [], work: '' }; renderResearch();
  showTab('grade'); renderFollowBanner(); renderDue(); regrade(); saveDraft();
  toast(recruit ? 'Mention what you talked about, then ask how new-grad hiring looks' : 'Lead with something real. No ask needed.');
  $('#body').focus();
}
// Answer someone who wrote last. Their message goes in the notes so the reply can build on it.
function startReply(key) {
  const t = threads[key];
  if (!t) return startCheckIn(key);
  followParent = null; checkinKey = null;
  setChannel('linkedin_msg'); setGoal('reply');
  $('#rName').value = t.name || ''; $('#rCompany').value = t.company || ''; $('#rRole').value = t.role || '';
  $('#rNotes').value = t.lastTheirsBody ? `They wrote: ${t.lastTheirsBody}` : '';
  $('#rVariant').value = 'reply';
  $('#subject').value = ''; $('#body').value = '';
  research = { sources: [], facts: [], work: '' }; renderResearch();
  showTab('grade'); renderFollowBanner(); renderDue(); regrade(); saveDraft();
  toast('Answer what they asked first. Then one clear next step.');
  $('#body').focus();
}
function endCheckIn(clear) {
  checkinKey = null;
  if (clear) {
    $('#body').value = ''; $('#subject').value = '';
    ['rName', 'rCompany', 'rRole', 'rNotes', 'rVariant', 'workSample'].forEach((f) => ($('#' + f).value = ''));
  }
  setGoal('cold'); renderFollowBanner(); renderDue(); regrade(); saveDraft();
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-checkin]');
  if (c) { e.preventDefault(); startCheckIn(c.dataset.checkin, !!c.dataset.recruit); }
  const r = e.target.closest('[data-reply]');
  if (r) { e.preventDefault(); startReply(r.dataset.reply); }
});

/* ---------------- Log ---------------- */
// One-click filters, each with a count. Empty ones hide, except All.
const LOG_GROUPS = [
  ['all', 'All', () => true],
  ['due', 'Follow up due', (e) => followUpDue(e)],
  ['waiting', 'Waiting', (e) => e.status === 'sent'],
  ['no_reply', 'No reply', (e) => e.status === 'no_reply'],
  ['accepted', 'Accepted', (e) => e.status === 'accepted'],
  ['replied', 'Replied', (e) => isReply(e)],
  ['chat', 'Chat booked or done', (e) => e.status === 'meeting' || e.status === 'coffee'],
  ['further', 'Referral, interview or offer', (e) => ['referral', 'interview', 'offer'].includes(e.status)],
  ['bounced', 'Bounced', (e) => e.status === 'bounced'],
];
const LOG_SORTS = {
  newest: (a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''),
  oldest: (a, b) => (a.sentAt || '').localeCompare(b.sentAt || ''),
  due: (a, b) => (followUpDue(b) - followUpDue(a)) || (a.lastTouchAt || a.sentAt || '').localeCompare(b.lastTouchAt || b.sentAt || ''),
  score_hi: (a, b) => (b.score ?? -1) - (a.score ?? -1),
  score_lo: (a, b) => (a.score ?? 101) - (b.score ?? 101),
  name: (a, b) => (a.name || '~').localeCompare(b.name || '~'),
};
let logGroup = 'all';
function renderLogChips() {
  $('#logChips').innerHTML = LOG_GROUPS.map(([k, label, fn]) => {
    const n = log.filter(fn).length;
    if (k !== 'all' && !n && logGroup !== k) return '';
    return `<button type="button" data-group="${k}" class="${logGroup === k ? 'on' : ''}" aria-pressed="${logGroup === k}">${label}<b>${n}</b></button>`;
  }).join('');
}
$('#logChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-group]'); if (!b) return;
  logGroup = logGroup === b.dataset.group ? 'all' : b.dataset.group; logLimit = 100; renderLog();
});
$('#logSort').addEventListener('change', () => { set('logSort', $('#logSort').value); renderLog(); });
get('logSort', 'newest').then((v) => { if (LOG_SORTS[v]) $('#logSort').value = v; });
let logLimit = 100;
let pendingDelete = null;

function renderLog() {
  const q = $('#logSearch').value.trim().toLowerCase();
  renderLogChips();
  const inGroup = (LOG_GROUPS.find(([k]) => k === logGroup) || LOG_GROUPS[0])[2];
  const rows = log.filter((e) => inGroup(e) && (!q || [e.name, e.company, e.role, e.body, e.subject, e.variant].join(' ').toLowerCase().includes(q)))
    .sort(LOG_SORTS[$('#logSort').value] || LOG_SORTS.newest);
  const replies = log.filter(isReply).length;
  $('#logSummary').textContent = log.length ? `${log.length} sends logged · ${replies} replies${rows.length !== log.length ? ` · showing ${rows.length}` : ''}` : '';
  if (!log.length) {
    $('#logList').innerHTML = `<div class="empty">No sends logged yet.<br><span class="small">Grade a message, send it, then hit "Log as sent". Or bring in your history with Import LinkedIn export below.</span></div>`;
    return;
  }
  $('#logList').innerHTML = rows.slice(0, logLimit).map((e) => `
    <div class="entry" data-id="${e.id}">
      <div class="l1">
        ${avatar(e.name || '', e.company, 'av-sm')}<span class="who">${esc(e.name || 'Unknown')}${e.company ? ` <small>· ${esc(e.company)}</small>` : ''}${e.demo ? ' <small>(demo)</small>' : ''}</span>
        <span class="chip ${gradeColor(e.grade || '-')}">${e.score ?? '-'}</span>
        <select data-act="status" aria-label="Outcome">${STATUSES.map(([v, l]) => `<option value="${v}" ${e.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>
      <div class="l2"><span>${e.noNote && !e.body ? 'Request, no note' : esc(CHANNELS[e.channel]?.short || e.channel)}</span><span>${e.sentAt ? new Date(e.sentAt).toLocaleDateString() : ''}</span>${e.variant ? `<span>${esc(e.variant)}</span>` : ''}${e.role ? `<span>${esc(e.role)}</span>` : ''}
        <span style="flex:1"></span><a href="#" data-act="toggle">${e.channel === 'linkedin_note' ? (e.body ? 'See note' : 'Details') : 'See message'}</a>${e.followUps ? `<span>↻ ${e.followUps} follow-up${e.followUps > 1 ? 's' : ''}</span>` : ''}${followUpDue(e) ? `<a href="#" data-follow="${e.id}" class="warn">Follow up</a>` : !isReply(e) && e.status !== 'bounced' && !(e.channel === 'linkedin_note' && (e.status === 'sent' || e.status === 'no_reply')) && (e.followUps || 0) < FOLLOW_DAYS.length ? `<a href="#" data-follow="${e.id}">Follow up</a>` : ''}<a href="#" data-act="reuse">Reuse</a><a href="#" data-act="del" class="${pendingDelete === e.id ? 'warn' : ''}">${pendingDelete === e.id ? 'Confirm delete' : 'Delete'}</a></div>
      <div class="stbtns" role="group" aria-label="What happened">${QUICK_STATUS.map(([v, l]) => `<button type="button" data-st="${v}" class="${e.status === v ? 'on' : ''}" aria-pressed="${e.status === v}">${l}</button>`).join('')}</div>
      <div class="txt hidden">${e.subject ? `<b>${esc(e.subject)}</b>\n\n` : ''}${e.body ? esc(e.body) : '<span class="muted">Connection request sent without a note.</span>'}</div>
    </div>`).join('') + (rows.length > logLimit ? `<button class="ghost sm" id="moreLog" type="button">Show more (${rows.length - logLimit})</button>` : '');
  const more = $('#moreLog');
  if (more) more.onclick = () => { logLimit += 200; renderLog(); };
}
$('#logSearch').addEventListener('input', debounce(renderLog, 150));
// One tap for the four things that happen most. The menu has the rest (coffee chat done, referral, interview, offer).
const QUICK_STATUS = [['replied', 'Replied'], ['accepted', 'Accepted'], ['meeting', 'Chat booked'], ['no_reply', 'No reply']];
$('#logList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-st]'); if (!b) return;
  const sel = $('select[data-act="status"]', b.closest('.entry'));
  const cur = log.find((x) => x.id === b.closest('.entry').dataset.id);
  sel.value = cur && cur.status === b.dataset.st ? 'sent' : b.dataset.st; // tap again to undo
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
$('#logList').addEventListener('change', async (e) => {
  if (e.target.dataset.act !== 'status') return;
  const id = e.target.closest('.entry').dataset.id;
  const entry = log.find((x) => x.id === id);
  entry.status = e.target.value;
  if (entry.status === 'accepted') entry.acceptedAt = entry.acceptedAt || new Date().toISOString();
  entry.repliedAt = isReply(entry) ? entry.repliedAt || new Date().toISOString() : null;
  await saveLog(log); refreshInsights(); renderLog(); renderDue();
  if ((isReply(entry) || entry.status === 'accepted') && entry.name && !people[personKey(entry.name, entry.company)]) toast(entry.status === 'meeting' ? `Chat booked with ${entry.name}. Prep notes are waiting in Network.` : `${entry.name} is in your Network now. Add a note about them there.`);
});
$('#logList').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (!a || a.tagName === 'SELECT' || a.dataset.follow) return;
  e.preventDefault();
  const card = a.closest('.entry');
  const id = card.dataset.id;
  if (a.dataset.act === 'toggle') $('.txt', card).classList.toggle('hidden');
  if (a.dataset.act === 'reuse') {
    const x = log.find((l) => l.id === id);
    setChannel(x.channel); $('#subject').value = x.subject || ''; $('#body').value = x.body; $('#rVariant').value = x.variant || '';
    regrade(); saveDraft(); showTab('grade'); toast('Loaded into the grader');
  }
  if (a.dataset.act === 'del') {
    if (pendingDelete !== id) { pendingDelete = id; renderLog(); setTimeout(() => { if (pendingDelete === id) { pendingDelete = null; renderLog(); } }, 4000); return; }
    log = log.filter((l) => l.id !== id); pendingDelete = null;
    await saveLog(log); refreshInsights(); renderLog();
  }
});

const LOG_HEADERS = ['sent_at', 'channel', 'name', 'company', 'role', 'variant', 'subject', 'body', 'score', 'grade', 'status', 'replied', 'replied_at', 'notes'];
$('#exportLogTop').addEventListener('click', () => $('#exportLog').click());
$('#exportLog').addEventListener('click', () => {
  if (!log.length) { toast('Nothing to export yet'); return; }
  const rows = log.map((e) => ({
    sent_at: e.sentAt, channel: e.channel, name: e.name, company: e.company, role: e.role, variant: e.variant, subject: e.subject, body: e.body,
    score: e.score, grade: e.grade, status: e.status, replied: isReply(e) ? 'yes' : e.status === 'sent' ? '' : 'no', replied_at: e.repliedAt || '', notes: e.notes,
  }));
  download(`outreach-log-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows, LOG_HEADERS));
});

function normChannel(v, fallback) {
  const s = (v || '').toLowerCase();
  if (/note|connect/.test(s)) return 'linkedin_note';
  if (/linkedin|inmail|li\b|dm/.test(s)) return 'linkedin_msg';
  if (/mail/.test(s)) return 'email';
  return fallback;
}
function normStatus(o) {
  const st = (pick(o, ['status', 'outcome', 'result']) || '').toLowerCase().replace(/\s+/g, '_');
  for (const [v, l] of STATUSES) if (st === v || st === l.toLowerCase().replace(/\s+/g, '_')) return v;
  if (/offer/.test(st)) return 'offer';
  if (/interview/.test(st)) return 'interview';
  if (/referr/.test(st)) return 'referral';
  if (/coffee/.test(st)) return 'coffee';
  if (/meeting|call|booked/.test(st)) return 'meeting';
  if (/positive|interested/.test(st)) return 'positive';
  if (/bounce/.test(st)) return 'bounced';
  const rep = (pick(o, ['replied', 'reply', 'responded', 'response', 'got_reply']) || st).toLowerCase();
  if (/^(y|yes|true|1|replied|reply)$/.test(rep)) return 'replied';
  if (/^(n|no|false|0|no_reply|none|ignored)$/.test(rep)) return 'no_reply';
  return 'sent';
}
function rowToEntry(o, defaultChannel) {
  const body = pick(o, ['body', 'message', 'email', 'text', 'content', 'note']);
  if (!body) return null;
  const ch = normChannel(pick(o, ['channel', 'type']), defaultChannel);
  const subject = pick(o, ['subject', 'subject line']);
  const name = pick(o, ['name', 'full name', 'full_name', 'first name', 'first_name', 'recipient', 'contact']);
  const company = pick(o, ['company', 'organization', 'company name', 'account']);
  const r = analyze(body, { subject, channel: ch, ctx: { name, company }, noteLimit: settings.noteLimit });
  const sent = Date.parse(pick(o, ['sent_at', 'sent', 'date', 'sent date', 'timestamp']));
  const status = normStatus(o);
  return {
    id: uid(), createdAt: new Date().toISOString(), sentAt: Number.isFinite(sent) ? new Date(sent).toISOString() : new Date().toISOString(),
    channel: ch, subject, body, name, company, role: pick(o, ['role', 'title', 'job title', 'position']), notes: pick(o, ['notes']),
    variant: pick(o, ['variant', 'version', 'tag', 'template']), score: r.total, grade: r.grade, features: r.features, featuresVersion: 1,
    status, repliedAt: isReply({ status }) ? pick(o, ['replied_at']) || null : null, imported: true,
  };
}
$('#importLog').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  e.target.value = '';
  await importLogFile(file);
});
async function importLogFile(file) {
  // Picked a LinkedIn export with this button? Send it to the LinkedIn importer instead.
  const isZip = /\.zip$/i.test(file.name) || /zip/.test(file.type);
  const text = isZip ? '' : await file.text();
  if (isZip || /^\W*conversation id,|,direction,|^\W*first name,last name,url|^\W*from,to,sent at|invitationtype/im.test(text.slice(0, 2000))) {
    await loadLinkedInFiles([file]);
    return;
  }
  const objs = parseCSVObjects(text);
  const entries = objs.map((o) => rowToEntry(o, 'email')).filter(Boolean);
  if (!entries.length) { toast('No rows with a body/message column found'); return; }
  const fresh = dedupeAgainst(log, entries);
  if (!fresh.length) { toast(`All ${entries.length} rows are already in your log`); return; }
  await snapshotBeforeImport(`CSV (${file.name})`);
  log = [...fresh, ...log].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  await saveLog(log); refreshInsights(); renderLog();
  toast(`Imported ${fresh.length} sends${fresh.length < entries.length ? ` (skipped ${entries.length - fresh.length} already in your log)` : ''}`);
}

/* ---------------- Undo the last import ---------------- */
// Every import saves what the log and Network looked like right before it, so one click puts it back.
async function snapshotBeforeImport(label) {
  await set('undoImport', { label, at: new Date().toISOString(), log: JSON.parse(JSON.stringify(log)), people: JSON.parse(JSON.stringify(people)), watch: JSON.parse(JSON.stringify(watch)), threads: JSON.parse(JSON.stringify(threads)) });
  renderUndo();
}
async function renderUndo() {
  const u = await get('undoImport', null);
  $('#undoBox').classList.toggle('hidden', !u);
  if (u) $('#undoText').textContent = `Last import: ${u.label}, ${new Date(u.at).toLocaleString()}.`;
}
// Undo asks first, in its own box with the safe choice as the main button, so a double-click can't
// remove anything. It only takes out what the import added; sends Coldbrew saw since then stay.
function importAdded(u) {
  const before = new Set((u.log || []).map((e) => e.id));
  const sends = log.filter((e) => !before.has(e.id) && e.imported);
  const contacts = Object.keys(people).filter((k) => !(k in (u.people || {})) && !people[k].demo);
  return { sends, contacts };
}
$('#undoImport').addEventListener('click', async () => {
  const u = await get('undoImport', null); if (!u) return;
  const { sends, contacts } = importAdded(u);
  $('#undoWhat').textContent = `This removes ${sends.length} send${sends.length === 1 ? '' : 's'} and ${contacts.length} contact${contacts.length === 1 ? '' : 's'} that the ${u.label} added. Anything Coldbrew tracked on its own since then stays. To get them back later, import the same file again.`;
  $('#undoConfirm').classList.remove('hidden'); $('#undoImport').disabled = true;
  setTimeout(() => $('#undoNo').focus(), 0);
});
$('#undoNo').addEventListener('click', () => { $('#undoConfirm').classList.add('hidden'); $('#undoImport').disabled = false; });
$('#undoYes').addEventListener('click', async () => {
  $('#undoConfirm').classList.add('hidden'); $('#undoImport').disabled = false;
  const u = await get('undoImport', null); if (!u) return;
  const { sends, contacts } = importAdded(u);
  const drop = new Set(sends.map((e) => e.id));
  log = log.filter((e) => !drop.has(e.id));
  for (const k of contacts) delete people[k];
  if (u.watch) {
    const keep = new Set(Object.keys(u.watch.invites || {}));
    watch.invites = Object.fromEntries(Object.entries(watch.invites || {}).filter(([k, v]) => keep.has(k) || v.src !== 'export'));
    if (u.watch.meta) watch.meta.lastImportAt = u.watch.meta.lastImportAt;
    await set('watch', watch);
  }
  if (u.threads) { threads = Object.fromEntries(Object.entries(threads).filter(([k]) => k in u.threads)); await set('threads', threads); }
  await saveLog(log); await set('people', people); await set('undoImport', null);
  refreshInsights(); renderLog(); renderDue(); renderUndo(); renderWeek(); renderToday();
  toast(`Import undone: removed ${sends.length} sends and ${contacts.length} contacts.`);
});

/* ---------------- LinkedIn data export ---------------- */
let liFiles = null, liParsed = null;
$('#importLinkedIn').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  await loadLinkedInFiles(files);
});
async function loadLinkedInFiles(files) {
  if (!files.length) return;
  try {
    liFiles = {};
    for (const f of files) {
      if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) Object.assign(liFiles, await readZip(await f.arrayBuffer(), /(messages|connections|invitations|profile)\.csv$/i));
      else liFiles[f.name] = await f.text();
    }
    if (!Object.keys(liFiles).some((k) => /messages|invitations/i.test(k))) { toast('No messages.csv or Invitations.csv in there. Use the full LinkedIn export.'); liFiles = null; return; }
    renderLinkedInPreview();
  } catch (err) { toast(err.message || "Couldn't read that file"); liFiles = null; }
}
function renderLinkedInPreview(me) {
  liParsed = parseLinkedInExport(liFiles, { me, waitDays: settings.waitDays });
  const fresh = dedupeAgainst(log, liParsed.entries);
  const upd = updatesFor(log, liParsed.entries);
  const nowReplied = upd.filter((u) => u.patch.status === 'replied').length;
  const s = liParsed.stats;
  const newPeople = liParsed.contacts.filter((c) => !people[c.key]).length;
  const el = $('#liPreview');
  el.classList.remove('hidden');
  el.innerHTML = `<b>LinkedIn export</b>
    <p class="small" style="margin:6px 0">Found ${s.messages} messages in ${s.conversations} conversations${s.connections ? ` and ${s.connections} connections` : ''}.</p>
    <ul class="small" style="margin:0 0 6px;padding-left:18px">
      <li><b>${s.started}</b> conversations you started (${s.replied} got a reply)</li>
      <li><b>${s.notes}</b> connection request${s.notes === 1 ? '' : 's'} with a note (${s.notesReplied} led to a reply)</li>
      <li><b>${s.contacts}</b> people you've had a back-and-forth with, for your Network${newPeople < s.contacts ? ` (${newPeople} new)` : ''}</li>
      ${s.groupSkipped ? `<li class="muted">${s.groupSkipped} group chat${s.groupSkipped === 1 ? '' : 's'} skipped</li>` : ''}
      ${s.inboundSkipped ? `<li class="muted">${s.inboundSkipped} conversation${s.inboundSkipped === 1 ? '' : 's'} someone else started that you never answered, skipped</li>` : ''}
      ${s.junk ? `<li class="muted">${s.junk} ads, company pages and spam messages, skipped</li>` : ''}
    </ul>
    <label class="small">This is you <select id="liMe">${liParsed.meCandidates.map((n) => `<option ${n === liParsed.me ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
    <p class="small muted" style="margin:6px 0">${fresh.length} new log entr${fresh.length === 1 ? 'y' : 'ies'} after skipping ones you already have${upd.length ? `, and ${upd.length} you already have will be updated${nowReplied ? ` (${nowReplied} got a reply since)` : ''}` : ''}. New ones get graded so Insights can compare what got replies.</p>
    <div class="row gap"><button id="liGo" class="primary sm" type="button">Import</button><button id="liCancel" class="secondary sm" type="button">Cancel</button></div>`;
  $('#liMe').onchange = () => renderLinkedInPreview($('#liMe').value);
  $('#liCancel').onclick = () => { el.classList.add('hidden'); liFiles = liParsed = null; };
  $('#liGo').onclick = () => importLinkedIn();
}
async function importLinkedIn() {
  await snapshotBeforeImport('LinkedIn export');
  const fresh = dedupeAgainst(log, liParsed.entries);
  const upd = updatesFor(log, liParsed.entries);
  for (const u of upd) Object.assign(u.entry, u.patch);
  const now = new Date().toISOString();
  const added = fresh.map((e) => {
    const r = analyze(e.body, { subject: e.subject, channel: e.channel, ctx: { name: e.name, company: e.company }, noteLimit: settings.noteLimit });
    return { id: uid(), createdAt: now, notes: '', variant: e.channel === 'linkedin_note' ? 'li-note-import' : 'li-msg-import', goal: 'cold',
      score: r.total, grade: r.grade, features: r.features, featuresVersion: 1, imported: true, ...e };
  });
  let newPeople = 0;
  for (const c of liParsed.contacts) {
    const cur = people[c.key];
    const touch = { at: c.lastAt, kind: 'message' };
    if (cur) { if (!(cur.touches || []).some((t) => t.at === c.lastAt)) cur.touches = [...(cur.touches || []), touch]; continue; }
    newPeople++;
    people[c.key] = { name: c.name, company: c.company, role: c.role, channel: 'linkedin_msg', status: 'replied', manual: true, addedAt: c.firstAt,
      touches: [touch], notes: `From LinkedIn: ${c.messages} messages since ${new Date(c.firstAt).toLocaleDateString()}. Last message: "${c.lastBody}"` };
  }
  log = [...added, ...log].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  for (const t of liParsed.threads || []) { const cur = threads[t.key]; if (!cur || (t.lastAt || '') >= (cur.lastAt || '')) threads[t.key] = t; }
  await set('threads', threads);
  watch = invitesFromExport(watch, liParsed.invites).watch;
  await saveLog(log); await set('people', people); await set('watch', watch); renderWeek();
  $('#liPreview').classList.add('hidden'); liFiles = liParsed = null;
  refreshInsights(); renderLog(); renderDue();
  toast(`Imported ${added.length} sends and ${newPeople} Network contacts${upd.length ? `, updated ${upd.length}` : ''}`);
}

/* ---------------- Keeping counts up to date from LinkedIn ---------------- */
// The LinkedIn helper (linkedin-watch.js) saves what it notices as "seen" events.
// Here they become log entries and connection-request counts. See src/watch.js.
let absorbing = false;
async function absorbSeen() {
  if (absorbing || !settings || !watch) return; absorbing = true;
  try {
    const events = await get('liSeen', []);
    const fresh = events.filter((e) => !watch.done.includes(e.id));
    if (!fresh.length) return;
    const r = absorb(watch, log, fresh, { uid });
    log = r.log.map((e) => {
      if (!e.needsGrade) return e;
      const g = analyze(e.body, { subject: '', channel: e.channel, ctx: { name: e.name, company: e.company }, noteLimit: settings.noteLimit });
      const { needsGrade, ...rest } = e;
      return { ...rest, score: g.total, grade: g.grade, features: g.features, featuresVersion: 1 };
    });
    watch = r.watch;
    await set('watch', watch);
    const to = $('#rName').value.trim();
    if (to && fresh.some((ev) => ['invite', 'message'].includes(ev.type) && sameName(ev.name, to))) setTimeout(() => startFresh(`Sent to ${to}, so the Write tab is clear for the next one.`), 4000);
    const c = r.changed;
    if (c.added || c.updated || c.replied) { await saveLog(log); refreshInsights(); if ($('#tab-log').classList.contains('on')) renderLog(); }
    renderWeek();
  } finally { absorbing = false; }
}
if (ext && ext.storage && ext.storage.onChanged) ext.storage.onChanged.addListener((ch) => { if (ch.liSeen) absorbSeen(); });

function renderWeek() {
  const el = $('#weekBox'); if (!el) return;
  const on = settings.watchSends !== false;
  const w = weekSummary(watch, { limit: settings.weeklyLimit || DEFAULT_WEEKLY_LIMIT, enabled: on });
  const report = 'https://github.com/blemons445/coldbrew/issues/new?title=' + encodeURIComponent("Coldbrew couldn't read a LinkedIn page") + '&body=' + encodeURIComponent(`Page: ${w.unreadable?.page || ''}\nVersion: ${$('#appVersion')?.textContent || ''}`);
  el.innerHTML = `
    <b>${w.line}</b>
    <p class="muted small" style="margin:2px 0">LinkedIn doesn't publish a weekly limit, so this is a count, not a target.</p>
    <p class="muted small" style="margin:4px 0">${esc(w.sources)}</p>
    ${w.unreadable ? `<p class="small warn" style="margin:4px 0">Coldbrew couldn't read LinkedIn's ${w.unreadable.page === 'sent-page' ? 'Sent invitations' : w.unreadable.page === 'connections-page' ? 'Connections' : 'Messaging'} page. LinkedIn may have changed it. <a href="${report}" target="_blank" rel="noopener">Report it</a></p>` : ''}
    ${w.needsCatchup ? `<p class="small" style="margin:4px 0">Sent some from your phone? <a href="${SENT_PAGE_URL}" target="_blank" rel="noopener">Open Sent invitations</a> to catch up.</p>` : ''}
    <details class="small"><summary>How this works</summary>
      <p class="muted" style="margin:6px 0">When you click Send on LinkedIn in this browser, Coldbrew notes who it went to, when, and whether you added a note. It works even when this window is closed.</p>
      <p class="muted" style="margin:6px 0">It can't see what you send from your phone or another computer. When you open LinkedIn's Sent invitations, Connections, or Messaging pages yourself, it reads what's on screen and catches up.</p>
      <p class="muted" style="margin:6px 0">It never clicks, scrolls, or opens pages on its own, and everything stays on this computer. LinkedIn doesn't publish a weekly limit. If it ever stops you, it tells you on LinkedIn.</p>
      <p class="muted" style="margin:6px 0">${on ? 'Watching sends is on.' : 'Watching sends is off.'} <a href="#" data-goto="settings">Change in Settings</a></p>
    </details>`;
  if (on && isExtension) Promise.all([liAccess(), get('liPing', null)]).then(([access, p]) => {
    if (access && p) return;
    el.insertAdjacentHTML('afterbegin', `<p class="small warn" style="margin:0 0 6px">${access ? "Coldbrew hasn't run on LinkedIn yet, so this count can't move. Reload your LinkedIn tab." : "Coldbrew isn't allowed on LinkedIn in this browser, so this count can't move."} <a href="#" data-goto="settings">Fix it in Settings</a></p>`);
  });
}

/* ---------------- Insights ---------------- */
async function dropDemo() {
  log = log.filter((x) => !x.demo && !x.sample);
  people = Object.fromEntries(Object.entries(people).filter(([, p]) => !p.demo));
  threads = Object.fromEntries(Object.entries(threads).filter(([, t]) => !t.demo)); await set('threads', threads);
  await saveLog(log); await set('people', people); refreshInsights(); renderToday(); demoButton();
}
function refreshInsights() {
  insights = computeInsights(log, { waitDays: settings.waitDays, noteLimit: settings.noteLimit, channel: 'all' });
  renderDue();
}

function renderInsights() {
  const ch = $('#insChannel').value;
  const ins = computeInsights(log, { waitDays: settings.waitDays, noteLimit: settings.noteLimit, channel: ch });
  const el = $('#insights');
  const demo = log.some((e) => e.demo);
  if (!ins.total) {
    el.innerHTML = `<div class="empty">No data yet.<br><span class="small">Log your sends and mark replies. After about 30 sends with outcomes, this tab shows which traits actually get you replies, and the grader starts predicting reply odds from your own results.</span></div>`;
    return;
  }
  const maxRate = Math.max(0.0001, ...ins.buckets.map((b) => b.rate));
  const progress = Math.min(1, ins.n / 30);
  el.innerHTML = `
    ${demo || log.some((x) => x.sample) ? `<div class="banner">This includes demo data. <a href="#" id="dropDemo">Remove demo data</a> before you log real sends.</div>` : ''}
    <div class="kpis">
      <div class="kpi"><b>${ins.n}</b><span>Sends with outcome</span></div>
      <div class="kpi"><b>${ins.replies}</b><span>Replies</span></div>
      <div class="kpi"><b>${pct(ins.rate)}</b><span>Reply rate</span></div>
      <div class="kpi"><b>${ins.avgReplied != null ? Math.round(ins.avgReplied) : '-'} / ${ins.avgIgnored != null ? Math.round(ins.avgIgnored) : '-'}</b><span>Avg score: replied / not</span></div>
    </div>
    ${ins.pending ? `<p class="muted small">${ins.pending} recent sends are still inside the ${settings.waitDays}-day wait and aren't counted yet.${ins.bounced ? ` ${ins.bounced} bounced.` : ''}</p>` : ''}
    ${!ins.ready ? `<div class="card"><b>Learning unlocks at 30 sends with outcomes and 3 replies.</b> You're at ${ins.n} sends and ${ins.replies} replies.<div class="progress" style="margin-top:8px"><i style="width:${progress * 100}%"></i></div></div>` : ''}
    <div class="card"><h3>Reply rate by grader score</h3>
      <table><tr><th>Score</th><th class="num">Sends</th><th class="num">Replies</th><th>Reply rate</th></tr>
      ${ins.buckets.map((b) => `<tr><td>${b.label}</td><td class="num">${b.n}</td><td class="num">${b.r}</td><td><div class="hbar"><i style="width:${b.n ? (b.rate / maxRate) * 120 : 0}px"></i>${b.n ? pct(b.rate) : '-'}</div></td></tr>`).join('')}
      </table><p class="muted small">If higher scores don't reply more, the grader is wrong for your audience, and the trait table below shows where.</p></div>
    <div class="card"><h3>What's landing</h3>
      ${ins.features.length ? `<table><tr><th>Trait</th><th class="num">With</th><th class="num">Without</th><th>Evidence</th></tr>
      ${ins.features.map((f) => `<tr><td>${esc(f.label)}</td><td class="num">${pct(f.rate1)} <span class="muted">(${f.n1})</span></td><td class="num">${pct(f.rate0)} <span class="muted">(${f.n0})</span></td><td class="ev-${f.evidence.split(' ')[0]}">${f.evidence}</td></tr>`).join('')}
      </table><p class="muted small">Reply rate when a message has the trait vs. when it doesn't (number of sends in brackets). "Strong" means the gap is unlikely to be luck.</p>` : '<p class="muted">Needs sends with the message text logged.</p>'}
    </div>
    <div class="card"><h3>Job-hunt pipeline</h3><div class="funnel">${ins.funnel.map((s, i) => `<div class="fr"><span>${s.label}</span><i style="width:${ins.funnel[0].n ? Math.max(1, (s.n / ins.funnel[0].n) * 100) : 0}%"></i><span class="num">${s.n}${i ? ` <span class="muted">${ins.funnel[0].n ? Math.round((s.n / ins.funnel[0].n) * 100) : 0}%</span>` : ''}</span></div>`).join('')}</div>
      <p class="muted small">Update a contact's status in the Log as things move forward (coffee chat, referral, interview, offer).</p></div>
    ${ins.byGoal.length > 1 || (ins.byGoal[0] && ins.byGoal[0].goal !== 'cold') ? `<div class="card"><h3>By goal</h3><table><tr><th>Goal</th><th class="num">Sends</th><th class="num">Reply rate</th><th class="num">Got to a call</th></tr>
      ${ins.byGoal.map((g) => `<tr><td>${esc(GOALS[g.goal]?.label || g.goal)}</td><td class="num">${g.n}</td><td class="num">${pct(g.r / g.n)}</td><td class="num">${pct(g.adv / g.n)}</td></tr>`).join('')}</table></div>` : ''}
    ${ins.variants.length ? `<div class="card"><h3>By version tag</h3><table><tr><th>Version</th><th class="num">Sends</th><th class="num">Replies</th><th class="num">Rate</th></tr>
      ${ins.variants.map((v) => `<tr><td>${esc(v.variant)}</td><td class="num">${v.n}</td><td class="num">${v.r}</td><td class="num">${pct(v.r / v.n)}</td></tr>`).join('')}</table></div>` : ''}`;
  const dd = $('#dropDemo');
  if (dd) dd.onclick = async (e) => { e.preventDefault(); await dropDemo(); renderInsights(); toast('Demo data removed'); };
}
$('#insChannel').addEventListener('change', renderInsights);
$('#copySummary').addEventListener('click', () => {
  const ins = computeInsights(log, { waitDays: settings.waitDays, noteLimit: settings.noteLimit, channel: $('#insChannel').value });
  if (!ins.n) { toast('No results to summarize yet'); return; }
  const hi = ins.buckets[3], lo = ins.buckets[0];
  const best = ins.features.filter((f) => f.evidence === 'strong' || f.evidence === 'some').slice(0, 3);
  const lines = [
    `I sent ${ins.n} cold messages and tracked every reply with a grader I built.`,
    `Overall reply rate: ${pct(ins.rate)} (${ins.replies} replies).`,
    hi.n && lo.n ? `Messages my grader scored 90+ got a ${pct(hi.rate)} reply rate vs ${pct(lo.rate)} for those under 60.` : '',
    ...best.map((f) => `${f.label}: ${pct(f.rate1)} reply rate with it vs ${pct(f.rate0)} without.`),
  ].filter(Boolean);
  copy(lines.join('\n'));
});

/* ---------------- Batch ---------------- */
let batch = [];
let stopBatch = false;

function parseBatchText(text, defCh) {
  const first = text.split('\n')[0].toLowerCase();
  if (/(^|,)\s*"?(body|message|email|text)"?\s*(,|$)/.test(first)) return parseCSVObjects(text).map((o) => normBatchRow(o, defCh)).filter(Boolean);
  return text.split(/^\s*-{3,}\s*$/m).map((b) => b.trim()).filter(Boolean).map((b) => {
    const m = b.match(/^subject:\s*(.+)\n+/i);
    const body = m ? b.slice(m[0].length).trim() : b;
    const g = /^\s*(?:hi|hey|hello|dear)\s+([A-Z][a-z]+)/i.exec(body);
    const name = g && !/^(there|all|team|everyone|sir|madam)$/i.test(g[1]) ? g[1] : '';
    return { body, subject: m ? m[1].trim() : '', channel: defCh, name, company: '', role: '', raw: {} };
  });
}
function normBatchRow(o, defCh) {
  const body = pick(o, ['body', 'message', 'email', 'text', 'content', 'note']);
  if (!body) return null;
  return {
    body, subject: pick(o, ['subject', 'subject line']), channel: normChannel(pick(o, ['channel', 'type']), defCh),
    name: pick(o, ['name', 'full name', 'full_name', 'first name', 'first_name', 'recipient', 'contact']),
    company: pick(o, ['company', 'organization', 'company name', 'account']), role: pick(o, ['role', 'title', 'job title', 'position']), notes: pick(o, ['notes', 'context', 'research']), raw: o,
  };
}

function gradeBatch(rows) {
  batch = rows.map((r, i) => ({ ...r, i, report: analyze(r.body, { subject: r.subject, channel: r.channel, ctx: { name: r.name, company: r.company, notes: r.notes }, noteLimit: settings.noteLimit }), local: null, claude: null, checked: false, added: false }));
  updateBatchButtons();
  renderBatch();
}

function updateBatchButtons() {
  const has = batch.length > 0;
  const gap = setupGap(settings);
  $('#batchAI').disabled = !has || !!gap;
  $('#batchExport').disabled = !has;
  $('#batchToLog').disabled = !has;
  $('#batchAI').title = gap ? gap : 'Grades the checked rows, or all of them if none are checked';
}

function renderBatch() {
  if (!batch.length) { $('#batchTable').innerHTML = ''; $('#batchStatus').textContent = ''; return; }
  const avg = Math.round(batch.reduce((a, b) => a + b.report.total, 0) / batch.length);
  const dist = ['A', 'B', 'C', 'D', 'F'].map((g) => `${g}: ${batch.filter((b) => b.report.grade === g).length}`).join(' · ');
  if (!$('#batchStatus').dataset.busy) $('#batchStatus').textContent = `${batch.length} messages · average score ${avg} · ${dist}`;
  $('#batchTable').innerHTML = `<div class="batch-wrap"><table>
    <tr><th><input type="checkbox" id="chkAll" aria-label="Check all" ${batch.every((b) => b.checked) ? "checked" : ""}></th><th>#</th><th class="num">Quick</th><th class="num">AI</th><th>Message</th><th>Top fix</th></tr>
    ${batch.map((b) => `<tr data-i="${b.i}">
      <td><input type="checkbox" data-chk ${b.checked ? 'checked' : ''} aria-label="Select row ${b.i + 1}"></td>
      <td class="muted">${b.i + 1}</td>
      <td class="num"><b class="${gradeColor(b.report.grade)}">${b.report.total}</b></td>
      <td class="num">${b.claude ? (b.claude.error ? '<span class="warn" title="' + esc(b.claude.error) + '">!</span>' : b.claude.score) : '<span class="muted">-</span>'}</td>
      <td class="msg">${b.name ? `<b>${esc(b.name)}</b>${b.company ? ' · ' + esc(b.company) : ''}<br>` : ''}<span class="clip">${esc(b.body)}</span>
        ${b.claude?.rewrite_body ? `<a href="#" data-view>View rewrite</a>` : ''}</td>
      <td class="small">${esc(b.report.fixes[0]?.text || 'Looks good')}</td></tr>
      <tr class="hidden" data-detail="${b.i}"><td colspan="6">${b.claude?.rewrite_body ? `<div class="rewrite">${esc(b.claude.rewrite_body)}</div>` : ''}</td></tr>`).join('')}
  </table></div>`;
  $('#chkAll').onchange = (e) => { batch.forEach((b) => (b.checked = e.target.checked)); renderBatch(); };
}
$('#batchTable').addEventListener('change', (e) => {
  if (!e.target.matches('[data-chk]')) return;
  const i = +e.target.closest('tr').dataset.i; batch[i].checked = e.target.checked;
});
$('#batchTable').addEventListener('click', (e) => {
  const v = e.target.closest('[data-view]'); if (!v) return;
  e.preventDefault();
  const i = v.closest('tr').dataset.i;
  $(`[data-detail="${i}"]`).classList.toggle('hidden');
});

$('#batchGrade').addEventListener('click', () => {
  const rows = parseBatchText($('#batchText').value, $('#batchChannel').value);
  if (!rows.length) { toast('Paste messages or import a CSV first'); return; }
  gradeBatch(rows);
});
$('#batchFile').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const rows = parseCSVObjects(await file.text()).map((o) => normBatchRow(o, $('#batchChannel').value)).filter(Boolean);
  e.target.value = '';
  if (!rows.length) { toast('No rows with a body/message column found'); return; }
  $('#batchText').value = '';
  gradeBatch(rows);
  toast(`Loaded ${rows.length} messages`);
});

async function runBatch(rows, worker, concurrency, label) {
  stopBatch = false;
  const st = $('#batchStatus');
  st.dataset.busy = '1';
  $('#batchStop').classList.remove('hidden');
  let done = 0;
  const queue = [...rows];
  const tick = () => { st.innerHTML = `<span class="spinner"></span> ${label}: ${done}/${rows.length}`; };
  tick();
  const runOne = async () => {
    while (queue.length && !stopBatch) {
      const b = queue.shift();
      await worker(b);
      done++; tick();
      if (done % 3 === 0 || !queue.length) renderBatch();
    }
  };
  await Promise.all(Array.from({ length: concurrency }, runOne));
  delete st.dataset.busy;
  $('#batchStop').classList.add('hidden');
  renderBatch();
  st.textContent = `${label}: ${done}/${rows.length} done${stopBatch ? ' (stopped)' : ''}.`;
}
const batchInput = (b) => ({ channel: b.channel, subject: b.subject, body: b.body, ctx: { name: b.name, company: b.company, role: b.role, notes: b.notes }, report: b.report, noteLimit: settings.noteLimit, about: settings.about, findings: settings.useInsights ? topFindings(insights) : [] });

$('#batchAI').addEventListener('click', async () => {
  const perm = requestOrigins(originsFor());
  const picked = batch.filter((b) => b.checked);
  const rows = picked.length ? picked : batch;
  await perm;
  await runBatch(rows, async (b) => {
    try { b.claude = await review(settings, { ...batchInput(b), banned: settings.ownBanned || [], offLimits: settings.offLimits || [] }); }
    catch (e) { b.claude = { error: e.message }; if (/key|reach|blocked|too many|spending cap/i.test(e.message)) { stopBatch = true; toast(e.message, 6000); } }
  }, settings.provider === 'local' ? 1 : 2, 'AI grading');
});
$('#batchStop').addEventListener('click', () => { stopBatch = true; });

$('#batchExport').addEventListener('click', () => {
  const rows = batch.map((b) => ({
    ...b.raw, channel: b.channel, name: b.name, company: b.company, subject: b.subject, body: b.body,
    rule_score: b.report.total, grade: b.report.grade, top_fix: b.report.fixes[0]?.text || '',
    ai_score: b.claude?.score ?? '', ai_rewrite_subject: b.claude?.rewrite_subject ?? '', ai_rewrite: b.claude?.rewrite_body ?? '',
  }));
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  download(`batch-grades-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows, headers));
});
$('#batchToLog').addEventListener('click', async () => {
  const fresh = batch.filter((b) => !b.added);
  if (!fresh.length) { toast('Already added'); return; }
  const entries = fresh.map((b) => rowToEntry({ ...b.raw, body: b.body, subject: b.subject, name: b.name, company: b.company, role: b.role, channel: b.channel }, b.channel)).filter(Boolean);
  fresh.forEach((b) => (b.added = true));
  log = [...entries, ...log].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  await saveLog(log); refreshInsights();
  toast(`Added ${entries.length} to the log${entries.some((e) => e.status !== 'sent') ? ' with their outcomes' : ''}`);
});

/* ---------------- Spending cap ---------------- */
let spend = { usd: 0, calls: 0 };
function renderSpend() {
  const cap = Number(settings.claudeBudget) || 0;
  $('#spendInfo').textContent = `$${spend.usd.toFixed(2)}${cap ? ` of $${cap.toFixed(2)}` : ''} · ${spend.calls} calls`;
  $('#spendBar').style.width = cap ? Math.min(100, (spend.usd / cap) * 100) + '%' : '0%';
  $('#spendBar').style.background = cap && spend.usd >= cap * 0.9 ? 'var(--bad)' : 'var(--accent)';
}
// Each call reserves its estimated cost before it starts, so parallel calls
// can't sail past the cap. The reservation is swapped for the real cost after.
let reserved = 0;
setSpendHooks({
  check: async (provider, estUsd) => {
    if (!reserved) spend = await get('spend', spend); // pick up spend from other open windows
    const cap = Number(settings.claudeBudget) || 0;
    const est = estUsd ?? 0.02;
    if (cap && spend.usd + reserved + est > cap) {
      throw new AIError(`You've hit your $${cap} spending cap ($${spend.usd.toFixed(2)} spent). Raise it in Settings › AI, or switch to an AI on this computer.`);
    }
    reserved += est;
    return est;
  },
  record: async (usd, est = 0) => {
    reserved = Math.max(0, reserved - est);
    spend = { usd: spend.usd + (usd || 0), calls: spend.calls + 1 };
    renderSpend();
    await set('spend', spend);
  },
});
$('#claudeBudget').addEventListener('input', debounce(() => { settings.claudeBudget = Math.max(0, +$('#claudeBudget').value || 0); persist(); renderSpend(); }, 300));
let resetArmed = false;
$('#resetSpend').addEventListener('click', async () => {
  if (!resetArmed) { resetArmed = true; $('#resetSpend').textContent = 'Click again to reset'; setTimeout(() => { resetArmed = false; $('#resetSpend').textContent = 'Reset counter'; }, 4000); return; }
  spend = { usd: 0, calls: 0 }; await set('spend', spend); resetArmed = false; $('#resetSpend').textContent = 'Reset counter'; renderSpend(); toast('Spending counter reset');
});

/* ---------------- Settings ---------------- */
// Six panes and a search box that filters every setting by keyword.
function openSettingsPane(name) {
  $('#setSearch').value = ''; filterSettings();
  $$('.stabs button').forEach((b) => b.classList.toggle('on', b.dataset.pane === name));
  $$('#tab-settings .pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === name));
  if (name === 'data') { renderInsights(); renderBackupLine(); }
  set('setPane', name);
}
$$('.stabs button').forEach((b) => b.addEventListener('click', () => openSettingsPane(b.dataset.pane)));
function filterSettings() {
  const q = $('#setSearch').value.trim().toLowerCase();
  $('#tab-settings').classList.toggle('searching', !!q);
  let hits = 0;
  $$('#tab-settings .sitem').forEach((it) => {
    const hay = (it.dataset.k + ' ' + it.textContent).toLowerCase();
    const hit = !q || q.split(/\s+/).every((w) => hay.includes(w));
    it.classList.toggle('miss', !hit);
    if (q && hit) hits++;
  });
  $$('#tab-settings .pane').forEach((p) => p.classList.toggle('hit', !!q && !!p.querySelector('.sitem:not(.miss)')));
  $('#setNoHits').classList.toggle('hidden', !q || !!hits);
}
$('#setSearch').addEventListener('input', debounce(filterSettings, 80));

const lines = (v) => String(v || '').split('\n').map((x) => x.trim()).filter(Boolean);
$('#localApp').innerHTML = LOCAL_APPS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') + '<option value="other">Something else</option>';
$('#bannedTable').innerHTML = '<tr><th>Never write</th><th></th><th>Instead</th></tr>' + BANNED.map((b) => `<tr><td class="from">${esc(b.label)}</td><td>→</td><td class="to">${esc(b.instead)}</td></tr>`).join('');

function fillProvider() {
  const p = settings.provider;
  $$('input[name="provider"]').forEach((r) => (r.checked = r.value === p));
  $('#provSet').classList.toggle('hidden', p === 'none');
  $('#spendSet').classList.toggle('hidden', p === 'none' || p === 'local');
  if (p === 'none') return;
  const P = PROVIDERS[p];
  $('#provLegend').textContent = P.label;
  $('#keyRow').classList.toggle('hidden', p === 'local');
  $('#localRow').classList.toggle('hidden', p !== 'local');
  $('#effortWrap').classList.toggle('hidden', p !== 'claude');
  $('#priceRow').classList.toggle('hidden', p !== 'openai' && p !== 'gemini');
  if (p !== 'local') {
    $('#provKey').value = keyOf(settings) || '';
    $('#provKey').placeholder = P.keyHint;
    $('#keyLink').href = P.keyUrl;
    $('#keySteps').innerHTML = (KEY_STEPS[p] || []).map((s) => `<li>${s}</li>`).join('');
    $('#keyGuide').open = !keyOf(settings);
  } else {
    $('#localUrl').value = settings.localUrl || LOCAL_APPS[0][2];
    const app = LOCAL_APPS.find(([, , u]) => u === $('#localUrl').value);
    $('#localApp').value = app ? app[0] : 'other';
  }
  if (p === 'openai' || p === 'gemini') {
    $('#priceIn').value = settings[p + 'PriceIn'] ?? '';
    $('#priceOut').value = settings[p + 'PriceOut'] ?? '';
    $('#priceLink').href = P.priceUrl;
  }
  $('#provModel').value = modelOf(settings);
  $('#provModel').placeholder = p === 'claude' ? 'claude-sonnet-5-5' : 'Click Load models';
  if (p === 'claude') $('#provModels').innerHTML = CLAUDE_MODELS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  else $('#provModels').innerHTML = '';
  $('#provStatus').textContent = '';
}
function fillSettings() {
  fillProvider();
  ['claudeEffort', 'about'].forEach((k) => ($('#' + k).value = settings[k] ?? ''));
  // Older versions kept one big box; its text goes into Sample 1.
  const vs = Array.isArray(settings.voiceSamples) ? settings.voiceSamples : [settings.voice || ''];
  $$('.voiceS').forEach((t) => (t.value = vs[+t.dataset.i] || ''));
  renderTone();
  $('#stage').value = settings.stage || 'student';
  $('#ownBanned').value = (settings.ownBanned || []).join('\n');
  $('#offLimits').value = (settings.offLimits || []).join('\n');
  $('#noteLimit').value = String(settings.noteLimit); renderLimitSeg();
  $('#waitDays').value = String(settings.waitDays);
  $('#useInsights').checked = !!settings.useInsights;
  applyTheme(); applySize();
  $('#autoFacts').checked = !!settings.autoFacts;
  $('#savePhotos').checked = settings.savePhotos !== false;
  $('#showTab').checked = settings.showTab !== false;
  $('#watchSends').checked = settings.watchSends !== false;
  $('#liDebug').checked = !!settings.liDebug; renderLiDebug();
  $('#backupNudge').checked = settings.backupNudge !== false;
  $$('#styleChecks input').forEach((i) => (i.checked = (settings.styles || ['funny', 'work']).includes(i.value)));
  $('#claudeBudget').value = String(settings.claudeBudget ?? 5);
}
async function persist() {
  await saveSettings(settings);
  aiHint(); updateBatchButtons(); regrade();
}
$$('input[name="provider"]').forEach((r) => r.addEventListener('change', () => {
  settings.provider = r.value;
  if (r.value !== 'none') requestOrigins(originsFor(r.value));
  fillProvider(); persist();
}));
$('#provKey').addEventListener('input', debounce(() => { settings[settings.provider + 'Key'] = $('#provKey').value.trim(); persist(); }, 300));
$('#provModel').addEventListener('input', debounce(() => { settings[settings.provider + 'Model'] = $('#provModel').value.trim(); persist(); }, 300));
$('#priceIn').addEventListener('input', debounce(() => { settings[settings.provider + 'PriceIn'] = $('#priceIn').value === '' ? null : Math.max(0, +$('#priceIn').value); persist(); }, 300));
$('#priceOut').addEventListener('input', debounce(() => { settings[settings.provider + 'PriceOut'] = $('#priceOut').value === '' ? null : Math.max(0, +$('#priceOut').value); persist(); }, 300));
$('#localApp').addEventListener('change', () => {
  const app = LOCAL_APPS.find(([v]) => v === $('#localApp').value);
  if (app) { $('#localUrl').value = app[2]; settings.localUrl = app[2]; persist(); }
});
$('#localUrl').addEventListener('input', debounce(() => { settings.localUrl = $('#localUrl').value.trim(); persist(); }, 300));
['claudeEffort', 'about'].forEach((k) =>
  $('#' + k).addEventListener('input', debounce(() => { settings[k] = $('#' + k).value.trim(); persist(); }, 300)));
$('#voiceInfoBtn').addEventListener('click', () => {
  const box = $('#voiceInfo'); box.hidden = !box.hidden;
  $('#voiceInfoBtn').setAttribute('aria-expanded', String(!box.hidden));
});
// Three separate samples. settings.voice stays the joined text, so grading, backups and older code keep working.
$$('.voiceS').forEach((t) => t.addEventListener('input', debounce(() => {
  settings.voiceSamples = $$('.voiceS').map((x) => x.value.trim());
  settings.voice = settings.voiceSamples.filter(Boolean).map((s, i) => `Sample ${i + 1}:\n${s}`).join('\n\n');
  persist();
}, 300)));
$('#stage').addEventListener('change', () => { settings.stage = $('#stage').value; persist(); });
// Your tone: set once, used by every grade, rewrite and version.
function renderTone() {
  const t = settings.tone || {};
  $('#toneQs').innerHTML = TONE_QS.map((q) => `<div class="toneq"><span class="small">${esc(q.q)}</span><div class="fchips" role="radiogroup" aria-label="${esc(q.q)}">${q.opts.map(([v, l]) =>
    `<button type="button" role="radio" class="${t[q.k] === v ? 'on' : ''}" aria-checked="${t[q.k] === v}" data-tq="${q.k}" data-tv="${v}">${esc(l)}</button>`).join('')}</div></div>`).join('');
}
$('#toneQs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tq]'); if (!b) return;
  const t = { ...(settings.tone || {}) };
  if (t[b.dataset.tq] === b.dataset.tv) delete t[b.dataset.tq]; else t[b.dataset.tq] = b.dataset.tv;
  settings.tone = t; persist(); renderTone();
});
$('#ownBanned').addEventListener('input', debounce(() => { settings.ownBanned = lines($('#ownBanned').value); persist(); }, 300));
$('#offLimits').addEventListener('input', debounce(() => { settings.offLimits = lines($('#offLimits').value); persist(); }, 300));
$('#noteLimit').addEventListener('change', () => { settings.noteLimit = +$('#noteLimit').value; persist(); renderLimitSeg(); regrade(); });
// Free or Premium, right next to the character count, for LinkedIn notes.
function renderLimitSeg() {
  const seg = $('#limitSeg'); if (!seg || !settings) return;
  seg.classList.toggle('hidden', channel !== 'linkedin_note');
  $$('#limitSeg button').forEach((b) => { const on = +b.dataset.lim === +settings.noteLimit; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.setAttribute('role', 'radio'); });
}
$('#limitSeg').addEventListener('click', (e) => {
  e.preventDefault();
  const b = e.target.closest('[data-lim]'); if (!b) return;
  settings.noteLimit = +b.dataset.lim; $('#noteLimit').value = String(settings.noteLimit); persist(); renderLimitSeg(); regrade();
});
$('#waitDays').addEventListener('change', () => { settings.waitDays = +$('#waitDays').value; refreshInsights(); persist(); });
$('#backupNudge').addEventListener('change', () => { settings.backupNudge = $('#backupNudge').checked; persist(); renderBackupLine(); });

async function withProvider(btn, fn) {
  const perm = requestOrigins(originsFor());
  if (settings.provider !== 'local') settings[settings.provider + 'Key'] = $('#provKey').value.trim();
  await persist(); await perm;
  $('#provStatus').innerHTML = '<span class="spinner"></span>';
  btn.disabled = true;
  try { await fn(); } catch (e) { $('#provStatus').innerHTML = `<span class="warn">${esc(e.message)}</span>`; }
  finally { btn.disabled = false; }
}
$('#loadModels').addEventListener('click', () => withProvider($('#loadModels'), async () => {
  const models = await listModels(settings);
  $('#provModels').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
  if (!modelOf(settings) && models.length) {
    const pick = settings.provider === 'local' ? models.find((m) => /qwen|llama|gemma|mistral/i.test(m) && !/embed/i.test(m)) || models[0] : '';
    if (pick) { settings[settings.provider + 'Model'] = pick; $('#provModel').value = pick; await persist(); }
  }
  $('#provStatus').innerHTML = `<span style="color:var(--good)">${models.length} models. Click the Model box to pick one.</span>`;
}));
$('#testProv').addEventListener('click', () => withProvider($('#testProv'), async () => {
  const m = await testProvider(settings);
  $('#provStatus').innerHTML = `<span style="color:var(--good)">Works (${esc(m)})</span>`;
}));

const isDark = () => settings.theme === 'espresso' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
function applyTheme() {
  const t = settings.theme || 'espresso';
  // "auto" still pins a data-theme so the cup button always knows what to show.
  document.documentElement.dataset.theme = t === 'auto' ? (isDark() ? 'espresso' : 'cream') : t;
  $$('#themeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.theme === t));
  const tb = $('#themeBtn');
  if (tb) { const lbl = isDark() ? 'Switch to light theme' : 'Switch to dark theme'; tb.setAttribute('aria-label', lbl); tb.title = lbl; }
}
$('#themeBtn').addEventListener('click', () => {
  const b = $('#themeBtn');
  settings.theme = isDark() ? 'cream' : 'espresso';
  applyTheme(); persist();
  b.classList.remove('pour'); void b.offsetWidth; b.classList.add('pour');
  setTimeout(() => b.classList.remove('pour'), 750);
});
$$('#themeSeg button').forEach((b) => b.addEventListener('click', () => { settings.theme = b.dataset.theme; applyTheme(); persist(); }));
// Text size scales the whole app, so every label, button and list grows together.
const TEXT_ZOOM = { normal: 1, large: 1.15, larger: 1.3 };
function applySize() {
  const s = TEXT_ZOOM[settings.textSize] ? settings.textSize : 'large';
  document.documentElement.style.zoom = String(TEXT_ZOOM[s]);
  $$('#sizeSeg button').forEach((b) => { b.classList.toggle('on', b.dataset.size === s); b.setAttribute('aria-checked', String(b.dataset.size === s)); });
}
$$('#sizeSeg button').forEach((b) => b.addEventListener('click', () => { settings.textSize = b.dataset.size; applySize(); persist(); }));
$('#useInsights').addEventListener('change', () => { settings.useInsights = $('#useInsights').checked; persist(); });
$('#autoFacts').addEventListener('change', () => { settings.autoFacts = $('#autoFacts').checked; persist(); });
$('#savePhotos').addEventListener('change', () => { settings.savePhotos = $('#savePhotos').checked; persist(); });
$('#showTab').addEventListener('change', () => { settings.showTab = $('#showTab').checked; persist(); });
$('#watchSends').addEventListener('change', () => { settings.watchSends = $('#watchSends').checked; persist(); renderWeek(); });
async function liAccess() {
  if (!isExtension || !ext.permissions?.contains) return true;
  try { return await ext.permissions.contains({ origins: ['https://www.linkedin.com/*'] }); } catch { return true; }
}
async function renderLiDebug() {
  const list = await get('liDebug', []) || [];
  $('#liDebugCount').textContent = list.length ? `${list.length} thing${list.length === 1 ? '' : 's'} recorded` : settings.liDebug ? 'Recording. Go send one on LinkedIn.' : '';
  const box = $('#liStatus'); if (!box || !isExtension) return;
  const access = await liAccess();
  const p = await get('liPing', null);
  const mins = p ? Math.round((Date.now() - new Date(p.at)) / 60000) : null;
  if (!access) box.innerHTML = '<span class="warn">Coldbrew isn\'t allowed on LinkedIn in this browser, so it can\'t see your sends.</span> <button id="liGrant" class="secondary sm" type="button">Allow on LinkedIn</button>';
  else if (!p) box.innerHTML = '<span class="warn">Coldbrew hasn\'t run on LinkedIn yet.</span> Reload any LinkedIn tab you have open, then check back here.';
  else box.textContent = `Running on LinkedIn. Last seen ${mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 2880 ? `${Math.round(mins / 60)} hours ago` : `${Math.round(mins / 1440)} days ago`}.`;
  $('#liGrant')?.addEventListener('click', async () => { if (await requestOrigins(['https://www.linkedin.com/*'])) toast('Allowed. Reload your LinkedIn tab.'); renderLiDebug(); });
}
$('#liDebug').addEventListener('change', () => { settings.liDebug = $('#liDebug').checked; persist(); renderLiDebug(); });
$('#liDebugClear').addEventListener('click', async () => { await set('liDebug', []); renderLiDebug(); });
$('#liDebugCopy').addEventListener('click', async () => {
  const list = await get('liDebug', []) || [];
  const seen = (await get('liSeen', []) || []).slice(-20).map((e) => ({ at: e.at, type: e.type, hasName: !!e.name, hasUrl: !!e.url, hasNote: !!e.note, items: e.items ? e.items.length : undefined }));
  let version = 'web'; try { version = ext.runtime.getManifest().version; } catch {}
  const week = (() => { try { return weekSummary(watch, { limit: settings.weeklyLimit || DEFAULT_WEEKLY_LIMIT }); } catch { return null; } })();
  const report = { coldbrewLinkedInCheck: 1, version, build: BUILD, browser: (navigator.userAgent.match(/(Firefox|Edg|Brave|Chrome)\/[\d.]+/) || [''])[0], watchSends: settings.watchSends !== false, linkedInAccess: await liAccess(), lastSeenOnLinkedIn: await get('liPing', null),
    week: week ? { count: week.count, limit: week.limit, sources: week.sources, unreadable: week.unreadable } : null, invitesTracked: Object.keys(watch.invites || {}).length, weekBySource: Object.values(watch.invites || {}).filter((v) => Date.now() - Date.parse(v.sentAt) < 7 * 864e5).reduce((m, v) => ((m[v.src || '?'] = (m[v.src || '?'] || 0) + 1), m), {}), recentEvents: seen, recorded: list };
  await navigator.clipboard.writeText(JSON.stringify(report, null, 1));
  toast('Copied. Paste it to whoever is helping you fix it.');
});
ext?.storage?.onChanged?.addListener((ch) => { if (ch.liDebug || ch.liPing) renderLiDebug(); });
$('#enableSites').addEventListener('click', async () => {
  const ok = await requestOrigins(['https://www.linkedin.com/*', 'https://media.licdn.com/*', 'https://mail.google.com/*']);
  $('#sitesStatus').textContent = ok ? 'On. Reload LinkedIn or Gmail and look for the tab on the right edge.' : 'Not allowed. Try again and click Allow.';
});
$$('#styleChecks input').forEach((i) => i.addEventListener('change', () => {
  settings.styles = $$('#styleChecks input').filter((x) => x.checked).map((x) => x.value);
  if (!settings.styles.length) { i.checked = true; settings.styles = [i.value]; toast('Keep at least one style'); }
  persist();
}));

/* ---------------- Backups ---------------- */
const KEY_FIELDS = ['claudeKey', 'openaiKey', 'geminiKey'];
const stripKeys = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !KEY_FIELDS.includes(k)));
const keysOnly = (o) => Object.fromEntries(KEY_FIELDS.map((k) => [k, o[k] || '']));
// AI keys never go in a backup or export.
const backupData = () => ({ version: 3, app: 'coldbrew', at: new Date().toISOString(), settings: stripKeys(settings), log, people, faces, watch, wrongClaims, threads: Object.fromEntries(Object.entries(threads).filter(([, t]) => !t.demo)), dismissed });
async function markBackedUp() { settings.lastBackupAt = new Date().toISOString(); await saveSettings(settings); renderBackupLine(); renderToday(); }
function renderBackupLine() {
  const el = $('#lastBackup'); if (!el) return;
  const t = settings.lastBackupAt;
  el.innerHTML = t ? `Last backup: ${new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} (${daysAgo(t)} days ago)` : '<b>No backup yet.</b> Everything lives in this browser, so a backup is your only copy.';
}
// A quiet nudge on Today: at most once a month, only once you have 10+ people, and you can turn it off.
function backupNudge() {
  if (settings.backupNudge === false) return '';
  const n = buildNetwork(log, people).length;
  if (n < 10) return '';
  const last = Math.max(Date.parse(settings.lastBackupAt || 0) || 0, Date.parse(settings.nudgedAt || 0) || 0);
  if (Date.now() - last < 30 * 864e5) return '';
  return `<div class="nudge">You have ${n} people in Coldbrew and ${settings.lastBackupAt ? `no backup since ${new Date(settings.lastBackupAt).toLocaleDateString()}` : 'no backup yet'}. <a href="#" id="nudgeBackup">Download one</a> · <a href="#" id="nudgeLater" class="muted">Not now</a></div>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.id === 'nudgeBackup') { e.preventDefault(); $('#backup').click(); }
  if (e.target.id === 'nudgeLater') { e.preventDefault(); settings.nudgedAt = new Date().toISOString(); await saveSettings(settings); renderToday(); }
});
$('#backup').addEventListener('click', () => {
  download(`coldbrew-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backupData(), null, 2), 'application/json');
  markBackedUp();
});

// Password-protected backup: AES-GCM with a key made from your password (PBKDF2, 310,000 rounds).
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function passKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function lock(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await passKey(pass, salt), new TextEncoder().encode(JSON.stringify(obj))));
  return { coldbrewLocked: 1, salt: b64(salt), iv: b64(iv), data: b64(ct) };
}
async function unlock(box, pass) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await passKey(pass, unb64(box.salt)), unb64(box.data));
  return JSON.parse(new TextDecoder().decode(pt));
}
$('#moveOut').addEventListener('click', async () => {
  const pass = $('#movePass').value;
  if (pass.length < 8) { toast('Use a password of at least 8 characters'); return; }
  const box = await lock(backupData(), pass);
  download(`coldbrew-locked-${new Date().toISOString().slice(0, 10)}.coldbrew`, JSON.stringify(box), 'application/json');
  $('#movePass').value = '';
  markBackedUp(); toast('Locked backup downloaded. Open Restore backup on the other computer.');
});

async function restoreText(text) {
  let data = JSON.parse(text);
  if (data.coldbrewLocked) {
    const pass = $('#movePass').value;
    if (!pass) {
      showTab('settings'); openSettingsPane('data'); $('#movePass').closest('details').open = true; $('#movePass').focus();
      toast('This backup is locked. Type its password in the box, then restore it again.', 5000); return;
    }
    try { data = await unlock(data, pass); $('#movePass').value = ''; } catch { toast('Wrong password, or the file is damaged'); return; }
  }
  if (!Array.isArray(data.log)) throw new Error();
  const ids = new Set(log.map((x) => x.id));
  log = [...data.log.filter((x) => !ids.has(x.id)), ...log].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  if (data.settings) settings = { ...settings, ...stripKeys(data.settings), ...keysOnly(settings) };
  if (data.people) { people = { ...data.people, ...people }; await set('people', people); }
  if (data.watch && data.watch.invites) { watch = { ...watch, invites: { ...data.watch.invites, ...watch.invites }, meta: { ...data.watch.meta, ...watch.meta } }; await set('watch', watch); renderWeek(); }
  if (data.faces) { faces = { people: { ...data.faces.people, ...faces.people }, logos: { ...data.faces.logos, ...faces.logos } }; await set('faces', faces); }
  if (data.wrongClaims) { wrongClaims = { ...data.wrongClaims, ...wrongClaims }; await set('wrongClaims', wrongClaims); }
  if (data.threads) { for (const [k, t] of Object.entries(data.threads)) if (!threads[k] || (t.lastAt || '') > (threads[k].lastAt || '')) threads[k] = t; await set('threads', threads); }
  if (data.dismissed) { dismissed = { ...data.dismissed, ...dismissed }; await set('dismissed', dismissed); }
  await saveLog(log); await persist(); fillSettings(); refreshInsights(); renderToday();
  toast(`Restored ${data.log.length} sends`);
}
$('#restore').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  e.target.value = '';
  try { await restoreText(await file.text()); } catch { toast("That file isn't a valid backup"); }
});

// Drop a backup, a CSV, or a LinkedIn export anywhere on the page.
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; document.body.classList.add('dropping'); });
document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dropping'); });
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dropping');
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  try {
    const f = files[0];
    if (/\.(json|coldbrew)$/i.test(f.name)) { await restoreText(await f.text()); return; }
    if (files.some((x) => /\.zip$/i.test(x.name)) || files.length > 1) { showTab('log'); await loadLinkedInFiles(files); return; }
    if (/\.csv$/i.test(f.name)) { showTab('log'); await importLogFile(f); return; }
    toast('Drop a Coldbrew backup, a CSV, or your LinkedIn export (.zip)');
  } catch { toast("Couldn't read that file"); }
});
function hasDemo() { return log.some((e) => e.demo || e.sample) || Object.values(people).some((p) => p.demo) || Object.values(threads).some((t) => t.demo); }
function demoButton() { const b = $('#loadDemo'); if (b) b.textContent = hasDemo() ? 'Remove demo data' : 'Load demo data'; }
async function loadDemo() {
  if (hasDemo()) return;
  const smp = makeSamples();
  log = [...smp.log, ...makeDemoLog(), ...log].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  people = { ...smp.people, ...people }; await set('people', people);
  threads = { ...smp.threads, ...threads }; await set('threads', threads);
  await saveLog(log); refreshInsights(); demoButton();
}
$('#loadDemo').addEventListener('click', async () => {
  if (hasDemo()) { await dropDemo(); demoButton(); toast('Demo data removed'); return; }
  const smp = makeSamples();
  log = [...smp.log, ...makeDemoLog(), ...log].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
  people = { ...smp.people, ...people }; await set('people', people);
  threads = { ...smp.threads, ...threads }; await set('threads', threads);
  await saveLog(log); refreshInsights(); demoButton(); showTab('today'); toast('Loaded sample people and 200 demo sends. Remove them in Settings › Your data.', 4500);
});
let wipeArmed = false;
$('#wipe').addEventListener('click', async () => {
  if (!wipeArmed) { wipeArmed = true; $('#wipe').textContent = 'Click again to delete everything'; setTimeout(() => { wipeArmed = false; $('#wipe').textContent = 'Delete all data'; }, 4000); return; }
  log = []; people = {}; faces = { people: {}, logos: {} }; await set('undoImport', null); renderUndo(); await saveLog(log); await set('people', {}); await set('faces', faces); await set('draft', null); await set('lastAI', null);
  watch = emptyWatch(); await set('watch', watch); await set('liSeen', []); renderWeek();
  threads = {}; dismissed = {}; verdicts = {}; await set('threads', {}); await set('dismissed', {}); await set('verdicts', {});
  wipeArmed = false; $('#wipe').textContent = 'Delete all data';
  refreshInsights(); toast('Everything deleted: sends, Network, photos, LinkedIn counts. Settings kept.');
});

/* ---------------- Research: facts you can trust ---------------- */
function renderResearch() {
  const n = checkedFacts().length;
  $('#resSummary').textContent = research.sources.length || research.facts.length
    ? `${research.sources.length} source${research.sources.length === 1 ? '' : 's'} · ${n} fact${n === 1 ? '' : 's'} checked`
    : '(pull real facts from their profile)';
  $('#sourceList').innerHTML = research.sources.map((s, i) => `<li title="${esc(s.url || '')}"><span>${i + 1}. ${esc(s.label || 'Pasted text')} · ${Math.round(s.text.length / 100) / 10}k chars</span><button data-rm-src="${i}" aria-label="Remove source">×</button></li>`).join('');
  $('#factList').innerHTML = research.facts.map((f, i) => {
    const usable = f.verified || f.manual;
    const tag = f.manual ? '<span class="tag">you added</span>' : !f.verified ? '<span class="tag warnt">quote not found, skipped</span>'
      : f.hook === 'strong' ? '<span class="tag strong">strong hook</span>' : '';
    const age = f.manual ? null : factAge(f.when, f.readAt);
    const when = f.manual ? '' : age ? `<span class="tag when ${age.freshness}" title="The page said: ${esc(f.when)}">${esc(age.ongoing || age.freshness === 'ongoing' ? age.label : `${age.date} · ${age.label}`)}</span>` : '<span class="tag when none">no date on the page</span>';
    return `<li class="${usable ? (f.checked ? 'on' : '') : 'bad'}" data-fact-row="${i}"><input type="checkbox" data-fact="${i}" ${f.checked && usable ? 'checked' : ''} ${usable ? '' : 'disabled'} aria-label="Use this fact">
      <div><span class="t">${esc(f.fact)}</span>${when}${tag}${f.quote ? `<q>${esc(f.quote)}</q>` : ''}</div><button class="x" data-rm-fact="${i}" aria-label="Remove fact">×</button></li>`;
  }).join('');
  $('#writeVersionsBtn').textContent = `Write ${stylesFor(settings.styles, ctxNow().work, settings.tone || {}).length} versions from ${n ? n + ' checked fact' + (n === 1 ? '' : 's') : 'your notes'}`;
}
const saveResearch = () => { renderResearch(); regrade(); saveDraft(); };
function addSource(src) {
  research.sources.push({ at: new Date().toISOString(), ...src });
  if (research.sources.length > 5) research.sources.shift();
  saveResearch();
}
$('#researchBox').addEventListener('click', (e) => {
  const s = e.target.closest('[data-rm-src]'); const f = e.target.closest('[data-rm-fact]');
  if (s) { research.sources.splice(+s.dataset.rmSrc, 1); saveResearch(); }
  if (f) { research.facts.splice(+f.dataset.rmFact, 1); saveResearch(); }
});
// Tap anywhere on a fact to use it or not, not just the small box.
$('#factList').addEventListener('click', (e) => {
  if (e.target.closest('input, button, a')) return;
  const li = e.target.closest('[data-fact-row]'); const box = li && li.querySelector('input[data-fact]');
  if (!box || box.disabled) return;
  box.checked = !box.checked; box.dispatchEvent(new Event('change', { bubbles: true }));
});
$('#factList').addEventListener('change', (e) => {
  const i = e.target.dataset.fact; if (i == null) return;
  e.target.closest('li')?.classList.toggle('on', e.target.checked);
  research.facts[+i].checked = e.target.checked; saveResearch();
});
$('#pasteSourceBtn').addEventListener('click', () => { $('#pasteSourceWrap').classList.toggle('hidden'); $('#pasteSource').focus(); });
$('#addSource').addEventListener('click', () => {
  const t = $('#pasteSource').value.trim();
  if (t.length < 20) { toast('Paste a bit more text first'); return; }
  addSource({ label: 'Pasted: ' + t.slice(0, 40).replace(/\s+/g, ' ') + '...', url: '', text: t.slice(0, 15000) });
  $('#pasteSource').value = ''; $('#pasteSourceWrap').classList.add('hidden');
});
$('#grabSource').addEventListener('click', async () => {
  try {
    const res = { result: await runOnPage(grabResearch, []) };
    const g = res && res.result;
    if (!g || !g.ok) { $('#resStatus').textContent = 'Nothing readable on this page. Select the text you want, then grab again.'; return; }
    addSource({ label: g.label, url: g.url, text: g.text });
    if ($('#rName').value.trim()) $('#recipientBox').open = false;
    $('#resStatus').textContent = `Grabbed ${Math.round(g.text.length / 100) / 10}k characters. Grab more pages (posts, activity, news), then Find facts.`;
  } catch { $('#resStatus').textContent = "Can't read this page. Select the text and use Paste text instead."; }
});
$('#addFact').addEventListener('click', () => {
  const t = $('#manualFact').value.trim(); if (!t) return;
  research.facts.push({ fact: t, quote: '', source: 0, hook: 'ok', manual: true, checked: true });
  $('#manualFact').value = ''; saveResearch();
});
$('#manualFact').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#addFact').click(); } });
$('#workSample').addEventListener('input', debounce(() => { regrade(); saveDraft(); }, 250));

function needsAI() {
  const gap = setupGap(settings);
  if (gap) { showTab('settings'); openSettingsPane('ai'); toast(settings.provider === 'none' ? 'Pick an AI in Settings first' : gap); return true; }
  return false;
}
$('#findFacts').addEventListener('click', async () => {
  if (needsAI()) return;
  const perm = requestOrigins(originsFor());
  if (!research.sources.length) { toast('Grab or paste a source first'); return; }
  await perm;
  $('#findFacts').disabled = true;
  $('#resStatus').innerHTML = '<span class="spinner"></span> Reading sources...';
  try {
    const c = ctxNow();
    const { facts, engine } = await extractFacts(settings, { sources: research.sources, name: c.name, company: c.company, role: c.role });
    const keep = research.facts.filter((f) => f.manual);
    research.facts = [...facts.map((f) => ({ ...f, checked: f.verified && f.hook !== 'weak' })), ...keep];
    const bad = facts.filter((f) => !f.verified).length;
    $('#resStatus').textContent = `${facts.length - bad} verified fact${facts.length - bad === 1 ? '' : 's'}${bad ? `, ${bad} skipped because the quote wasn't on the page` : ''} · ${engine}`;
    saveResearch();
  } catch (e) { $('#resStatus').innerHTML = `<span class="warn">${esc(e.message)}</span>`; }
  finally { $('#findFacts').disabled = false; }
});

let lastVersions = null;
$('#writeVersionsBtn').addEventListener('click', async () => {
  if (needsAI()) return;
  const perm = requestOrigins(originsFor());
  await perm;
  const out = $('#aiOut');
  out.classList.remove('hidden'); out.className = 'card ai';
  out.innerHTML = `<div class="row gap"><span class="spinner"></span><span>Writing ${(settings.styles || ['funny', 'work']).length} versions...</span></div>`;
  // The versions show up under the message box, which is usually off screen from here. Take you there.
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const btn = $('#writeVersionsBtn'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Writing... they show up below the message box';
  try {
    const c = ctxNow();
    const facts = checkedFacts();
    const noteFacts = c.notes ? [{ fact: c.notes, quote: '' }] : [];
    const r = await writeVersions(settings, {
      channel, ctx: c, facts: [...facts, ...noteFacts], work: c.work, styles: stylesFor(settings.styles, c.work, settings.tone || {}),
      about: settings.about, voice: settings.voice || '', tone: settings.tone || {}, noteLimit: settings.noteLimit, findings: settings.useInsights ? topFindings(insights) : [], current: $('#body').value,
      goal, previous: parentEntry(), banned: settings.ownBanned || [], offLimits: settings.offLimits || [],
    });
    lastVersions = r;
    set('lastVersions', { r, channel });
    renderVersions(r);
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { out.innerHTML = `<div class="warn">${esc(e.message)}</div>`; out.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  finally { btn.disabled = false; btn.textContent = label; }
});

function renderVersions(r) {
  const out = $('#aiOut');
  out.classList.remove('hidden'); out.className = 'card ai';
  const c = ctxNow();
  out.innerHTML = `<div class="meta"><b>${r.versions.length} versions</b><span class="muted small">${esc(r.engine || '')}</span></div>` +
    r.versions.map((v, i) => {
      const g = analyze(v.body, { subject: v.subject, channel, goal, ctx: c, noteLimit: settings.noteLimit });
      const fc = g.factCheck;
      const over = channel === 'linkedin_note' && v.body.length > settings.noteLimit;
      const fcHtml = fc.unsupported.length
        ? `<div class="fc no">Unverified: ${esc(fc.unsupported[0].reasons[0])} in "${esc(fc.unsupported[0].sentence.slice(0, 80))}". Fix before sending.</div>`
        : fc.active && fc.claims.length ? '<div class="fc ok">✓ Every detail about them matches your facts.</div>' : '';
      return `<div class="version">
        <div class="vh"><b>${esc(STYLES[v.style]?.label || v.style)}</b><span class="chip ${gradeColor(g.grade)}">${g.total}</span></div>
        ${over ? `<p class="warn">${v.body.length}/${settings.noteLimit} characters. Over LinkedIn's limit.</p>` : ''}
        <div class="rewrite">${v.subject ? `<div class="subj">Subject: ${esc(v.subject)}</div>` : ''}${esc(v.body)}</div>
        ${fcHtml}
        ${/\[[^\]]{2,60}\]/.test(v.body) ? '<p class="muted small">Fill in the [brackets] with your real work before sending.</p>' : ''}
        <div class="row gap wrap" style="margin-top:6px">
          <button class="primary sm" data-use="${i}" type="button">Use this one</button>
          <button class="secondary sm" data-copy="${i}" type="button">Copy</button>
          ${canTouchPage ? `<button class="secondary sm" data-insert="${i}" type="button">Insert into page</button>` : ''}
        </div></div>`;
    }).join('');
  out.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const v = r.versions[+(b.dataset.use ?? b.dataset.copy ?? b.dataset.insert)];
    if (!v) return;
    if (b.dataset.use != null) {
      if (channel === 'email' && v.subject) $('#subject').value = v.subject;
      $('#body').value = v.body; $('#rVariant').value = v.style; $('#recipientBox').open = true;
      regrade(); saveDraft(); toast(`Using the ${STYLES[v.style]?.label || v.style} version, tagged "${v.style}" for your stats`);
    } else if (b.dataset.copy != null) copy((v.subject && channel === 'email' ? `Subject: ${v.subject}\n\n` : '') + v.body);
    else if (b.dataset.insert != null) {
      try {
        const res = { result: await runOnPage(insertIntoPage, [channel === 'email' ? v.subject : '', v.body]) };
        const x = res && res.result;
        if (x && x.linkedin) await copy(v.body);
        $('#rVariant').value = v.style; saveDraft();
        toast(x && x.ok ? 'Inserted into ' + x.where : (x && x.reason) || 'Could not insert. Copy it instead.');
      } catch { toast("Can't edit this page. Copy it instead."); }
    }
  };
}

/* ---------------- Quick connect: the drawer's fast path on LinkedIn ----------------
   Your reason leads, Coldbrew writes one note under the limit from verified facts, you copy it,
   click Connect yourself and paste. Never clicks or types on LinkedIn. The send watcher logs it. */
const qc = { shown: [], on: '', mode: 'connect', url: '', picked: false };
const QC_TEXT = {
  connect: { title: 'Quick connect', ask: 'What caught your eye?', write: 'Write a connection note', ph: "Their post on onboarding new reps, we're both from Katy, the talk they gave at Mays",
    next: 'Next: click Connect on LinkedIn, then Add a note, and paste. Coldbrew logs it when you send.' },
  reply: { title: 'Quick reply', ask: 'What do you want to say?', write: 'Write a reply', ph: 'Thank them, Tuesday at 2 works, ask what I should read before we talk',
    next: 'Next: paste it into the chat, read it once, and hit send yourself.' },
};
function qcSetMode(m) {
  if (m === qc.mode) return;
  qc.mode = m; qc.shown = []; $('#qcOut').hidden = true; $('#qcNote').value = ''; $('#qcCheck').textContent = '';
  qcLabels();
}
function qcLabels() {
  const t = QC_TEXT[qc.mode];
  $('#qcTitle').textContent = t.title; $('#qcAsk').textContent = t.ask; $('#qcWrite').textContent = t.write;
  $('#qcCaught').placeholder = t.ph; $('#qcNext').textContent = t.next;
  document.querySelectorAll('#qcMode button').forEach((b) => { const on = b.dataset.qm === qc.mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
}
$('#qcMode').addEventListener('click', (e) => {
  const b = e.target.closest('[data-qm]'); if (!b) return;
  qc.picked = true; qcSetMode(b.dataset.qm); qcRender(qc.pc);
});
const firstName = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase();
function qcRender(pc) {
  const box = $('#qcBox');
  if (!isPanel || !pc || pc.host !== 'linkedin') { box.hidden = true; return; }
  box.hidden = false;
  qc.pc = pc;
  // Pick the mode from the page: a chat means reply, a profile or post means connect. Your own pick wins until the page changes.
  const inChat = /\/messaging\//.test(pc.url || '') || pc.composer === 'linkedin_msg';
  if (pc.url && pc.url !== qc.url) {
    if (qc.mode === 'reply' && qc.url) { qc.shown = []; $('#qcOut').hidden = true; $('#qcNote').value = ''; $('#qcCaught').value = ''; $('#qcCheck').textContent = ''; }
    qc.url = pc.url; qc.picked = false;
  }
  if (!qc.picked) qcSetMode(inChat ? 'reply' : 'connect');
  qcLabels();
  if (qc.mode === 'reply') {
    $('#qcWho').textContent = ''; $('#qcPost').hidden = true;
    $('#qcHint').textContent = inChat || pc.composer === 'linkedin_msg' ? '' : 'Open the chat you want to answer, then write.';
    return;
  }
  const name = $('#rName').value.trim();
  const onProfile = !!pc.personKey;
  $('#qcWho').textContent = name ? `for ${name}${qc.on === 'post' ? ', from their post' : ''}` : '';
  $('#qcPost').hidden = onProfile;
  $('#qcHint').textContent = name || onProfile ? '' : 'Open their profile, or highlight a line of their post and click Use the post I highlighted.';
}
function qcReset() { qc.shown = []; $('#qcOut').hidden = true; $('#qcNote').value = ''; $('#qcCaught').value = ''; $('#qcCheck').textContent = ''; }
function qcCount() {
  if (qc.mode === 'reply') {
    const w = $('#qcNote').value.trim().split(/\s+/).filter(Boolean).length;
    $('#qcCount').textContent = `${w} word${w === 1 ? '' : 's'}`; $('#qcCopy').disabled = !w; return;
  }
  const n = $('#qcNote').value.length, lim = settings.noteLimit;
  $('#qcCount').innerHTML = n > lim ? `<span class="over">${n}/${lim} characters. Over LinkedIn's limit.</span>` : `${n}/${lim} characters`;
  $('#qcCopy').disabled = !n;
}
$('#qcNote').addEventListener('input', qcCount);
$('#qcPost').addEventListener('click', async () => {
  let g;
  try { g = await runOnPage(grabPost); } catch { g = null; }
  if (!g || !g.ok) { toast((g && g.reason) || "Couldn't read the page. Highlight a line of their post first."); return; }
  const slug = (g.profileUrl.match(/\/in\/([^/?#]+)/) || [])[1];
  research = { sources: [{ label: g.label, url: g.profileUrl || g.url, text: g.text, at: new Date().toISOString() }], facts: [], work: $('#workSample').value, personKey: slug ? 'li:' + decodeURIComponent(slug).toLowerCase() : '' };
  $('#rName').value = g.name; $('#rRole').value = g.role; $('#rCompany').value = g.company; $('#rNotes').value = '';
  $('#recipientBox').open = !g.name;
  if (!$('#qcCaught').value.trim() && g.picked) $('#qcCaught').value = g.picked;
  qc.on = 'post'; qc.shown = []; $('#qcOut').hidden = true;
  setChannel('linkedin_note'); renderResearch(); saveDraft();
  qcRender({ host: 'linkedin' });
  toast(g.name ? `Loaded ${g.name}'s post` : 'Loaded the post');
  if (!setupGap(settings)) $('#findFacts').click();
});
async function qcWrite() {
  if (needsAI()) return;
  const perm = requestOrigins(originsFor());
  if (qc.mode === 'reply') { await perm; return qcReply(); }
  await perm;
  // Facts may still be on their way from the auto-read. Wait for them (up to 30 seconds) so the note can use them.
  for (let i = 0; i < 60 && $('#findFacts').disabled; i++) await new Promise((r) => setTimeout(r, 500));
  const btns = [$('#qcWrite'), $('#qcAgain')];
  btns.forEach((b) => { b.disabled = true; });
  const label = $('#qcWrite').textContent;
  $('#qcWrite').innerHTML = '<span class="spinner"></span> Writing...';
  try {
    const c = ctxNow();
    const lead = $('#qcCaught').value.trim();
    const styles = stylesFor(settings.styles, c.work, settings.tone || {});
    const style = styles[qc.shown.length % styles.length];
    const r = await writeVersions(settings, {
      channel: 'linkedin_note', ctx: c, facts: [...checkedFacts(), ...(c.notes ? [{ fact: c.notes, quote: '' }] : [])], work: c.work, styles: [style],
      about: settings.about, voice: settings.voice || '', tone: settings.tone || {}, noteLimit: settings.noteLimit,
      findings: settings.useInsights ? topFindings(insights) : [], goal: 'cold', banned: settings.ownBanned || [], offLimits: settings.offLimits || [],
      lead, avoid: qc.shown.slice(-3),
    });
    const v = r.versions[0];
    qc.shown.push(v.body);
    $('#qcNote').value = v.body; $('#qcOut').hidden = false; qcCount();
    const fc = analyze(v.body, { channel: 'linkedin_note', goal: 'cold', ctx: { ...c, notes: [c.notes, lead].filter(Boolean).join('\n') }, noteLimit: settings.noteLimit }).factCheck;
    const chk = $('#qcCheck');
    chk.className = 'small ' + (fc.unsupported.length ? 'warn' : 'fc ok');
    chk.textContent = fc.unsupported.length ? `Check this before sending: ${fc.unsupported[0].reasons[0]} in "${fc.unsupported[0].sentence.slice(0, 80)}".`
      : fc.active && fc.claims.length ? '✓ Every detail about them matches your facts.' : '';
    $('#qcAgain').hidden = false;
  } catch (e) { toast(e.message || 'Could not write a note. Try again.'); }
  finally { btns.forEach((b) => { b.disabled = false; }); $('#qcWrite').textContent = label; }
}
// Quick reply: reads the chat you have open (only that one), your gist leads, one reply. You paste and send.
async function qcReply() {
  let c;
  try { c = await readChatAllFrames(); } catch { c = null; }
  if (!c || !c.ok) { try { c = await runOnPage(readChat, []); } catch { /* keep the first answer */ } }
  if (!c || !c.ok) { toast((c && c.reason) || 'Open the LinkedIn conversation, then try again.'); return; }
  const btns = [$('#qcWrite'), $('#qcAgain')];
  btns.forEach((b) => { b.disabled = true; });
  const label = $('#qcWrite').textContent;
  $('#qcWrite').innerHTML = '<span class="spinner"></span> Writing...';
  $('#qcWho').textContent = c.name ? `to ${c.name}` : '';
  try {
    const lead = $('#qcCaught').value.trim();
    // Whoever wrote last decides the job: answer them, or nudge them if your messages are the last ones.
    const turn = 'First check who wrote last in the conversation. If the last message or messages are from the sender (shown as "You") and the other person has not answered, this is a follow-up, not a reply: do not answer your own message, do not repeat the earlier ask word for word, do not guilt them for not replying. Keep it shorter than the last message, add one small new reason or an easier version of the ask, and assume they are busy. If the other person wrote last, answer what they said first.';
    const ctx = { name: c.name || '', company: '', role: '', notes: `${turn}\n\nThe conversation so far (most recent at the bottom):\n${c.convo}`, facts: [], work: $('#workSample').value.trim(), about: settings.about || '' };
    const styles = stylesFor(settings.styles, ctx.work, settings.tone || {});
    const r = await writeVersions(settings, {
      channel: 'linkedin_msg', ctx, facts: [{ fact: ctx.notes, quote: '' }], work: ctx.work, styles: [styles[qc.shown.length % styles.length]],
      about: settings.about, voice: settings.voice || '', tone: settings.tone || {}, noteLimit: settings.noteLimit,
      findings: [], goal: 'reply', banned: settings.ownBanned || [], offLimits: settings.offLimits || [],
      lead, avoid: qc.shown.slice(-3),
    });
    const v = r.versions[0];
    qc.shown.push(v.body);
    $('#qcNote').value = v.body; $('#qcOut').hidden = false; qcCount();
    const fc = analyze(v.body, { channel: 'linkedin_msg', goal: 'reply', ctx: { ...ctx, notes: [ctx.notes, lead].filter(Boolean).join('\n') } }).factCheck;
    const chk = $('#qcCheck');
    chk.className = 'small ' + (fc.unsupported.length ? 'warn' : '');
    chk.textContent = fc.unsupported.length ? `Check this before sending: ${fc.unsupported[0].reasons[0]} in "${fc.unsupported[0].sentence.slice(0, 80)}".` : '';
  } catch (e) { toast(e.message || 'Could not write a reply. Try again.'); }
  finally { btns.forEach((b) => { b.disabled = false; }); $('#qcWrite').textContent = label; }
}
$('#qcWrite').addEventListener('click', qcWrite);
$('#qcAgain').addEventListener('click', qcWrite);
$('#qcCopy').addEventListener('click', () => copy($('#qcNote').value));

/* ---------------- Drawer: follow the profile you're looking at ---------------- */
let syncing = false;
async function syncWithPage() {
  if (syncing) return;
  syncing = true;
  try {
    const pc = await runOnPage(pageContext);
    if (!pc) return;
    captureFaces(pc);
    if (pc.personKey && pc.personKey !== research.personKey) {
      // A different person: an old Quick connect note must never get pasted to them.
      if (!(qc.on === 'post' && firstName(pc.name) && firstName(pc.name) === firstName($('#rName').value))) qcReset();
      qc.on = 'profile';
      // New person: reset the recipient and research, keep your draft text.
      research = { sources: [], facts: [], work: $('#workSample').value, personKey: pc.personKey };
      $('#rName').value = pc.name || ''; $('#rCompany').value = pc.company || ''; $('#rRole').value = pc.role || ''; $('#rNotes').value = '';
      // Research leads. The recipient folds into one line once the page told us who it is; tap it to edit.
      $('#recipientBox').open = !pc.name; $('#researchBox').open = true;
      if (pc.composer) setChannel(pc.composer); else if (pc.host === 'linkedin') setChannel('linkedin_note');
      await autoResearch(pc, true);
    } else if (pc.personKey && pc.personKey === research.personKey && pc.url && !research.sources.some((s) => s.url === pc.url) && pc.isActivity) {
      await autoResearch(pc, false); // their posts/activity page: add it as another source
    } else if (pc.composer && pc.composer !== channel) setChannel(pc.composer);
    renderResearch(); regrade(); saveDraft(); qcRender(pc);
  } catch { /* page not ready; the next navigation event retries */ }
  finally { syncing = false; }
}
async function autoResearch(pc, isNew) {
  const g = await runOnPage(grabResearch);
  if (!g || !g.ok) return;
  research.sources.push({ label: g.label, url: g.url, text: g.text, at: new Date().toISOString() });
  if (research.sources.length > 5) research.sources.shift();
  $('#resStatus').textContent = isNew ? `Loaded ${pc.name || 'this profile'}.` : 'Added their activity page as a source.';
  toast(isNew ? `Loaded ${pc.name || 'profile'}` : 'Added this page to research');
  if (settings.autoFacts && !setupGap(settings)) $('#findFacts').click();
}

/* ---------------- First-run tutorial ---------------- */
function runTour() {
  startTour({
    settings, providers: PROVIDERS,
    save: async () => { await saveSettings(settings); fillSettings(); aiHint(); regrade(); },
    showTab, openPane: openSettingsPane,
    onProvider: (p) => { requestOrigins(originsFor(p)); },
    onDone: () => renderToday(),
    wantsDemo: !log.length,
    onDemo: () => loadDemo(),
    onDemoEnd: () => dropDemo(),
  });
}
$('#replayTour').addEventListener('click', () => runTour());
initFindIt({ showTab, openPane: openSettingsPane });
// Report a problem: a prefilled GitHub issue. Only the version and browser go in it; you write the rest.
const SUPPORT_EMAIL = ''; // set this to show an Email me button
$('#reportBtn').href = 'https://github.com/blemons445/coldbrew/issues/new?title=' + encodeURIComponent('Problem: ') + '&body=' + encodeURIComponent(
  `What I did:\n\nWhat I expected:\n\nWhat happened:\n\n---\nColdbrew ${(() => { try { return ext.runtime.getManifest().version; } catch { return 'web'; } })()} · ${navigator.userAgent.match(/(Firefox|Edg|Chrome|Safari)\/[\d.]+/)?.[0] || ''}\n(Please don't paste anyone's private messages.)`);
if (SUPPORT_EMAIL) { $('#mailBtn').href = 'mailto:' + SUPPORT_EMAIL + '?subject=' + encodeURIComponent('Coldbrew'); $('#mailBtn').classList.remove('hidden'); }

/* ---------------- Boot ---------------- */
$('#swapTable').innerHTML = '<tr><th>Swap this</th><th></th><th>For this</th></tr>' + SWAPS.map(([a, b]) => `<tr><td class="from">${esc(a)}</td><td>→</td><td class="to">${esc(b)}</td></tr>`).join('');
try { $('#appVersion').textContent = 'v' + ext.runtime.getManifest().version + ' · build ' + BUILD; } catch {}
(async function boot() {
  settings = migrateSettings(await getSettings());
  wrongClaims = await get('wrongClaims', {}) || {};
  threads = await get('threads', {}) || {};
  dismissed = await get('dismissed', {}) || {};
  verdicts = await get('verdicts', {}) || {};
  log = await getLog();
  people = await get('people', {}) || {};
  faces = { people: {}, logos: {}, ...(await get('faces', null) || {}) };
  watch = { ...emptyWatch(), ...(await get('watch', null) || {}) };
  await absorbSeen();
  spend = await get('spend', spend);
  refreshInsights();
  fillSettings();
  renderSpend();
  aiHint();
  updateBatchButtons();
  let d = await get('draft', null);
  const stale = d && d.savedAt && Date.now() - Date.parse(d.savedAt) > FRESH_AFTER_H * 3600000;
  const sent = sentSince(d);
  if (d && (sent || stale) && (d.body || d.rName || (d.research && d.research.facts && d.research.facts.length))) {
    await set('prevDraft', d);
    $('#freshBar').innerHTML = `${sent ? `You sent to ${esc(d.rName)}, so this is a fresh start.` : 'Fresh start.'} <a href="#" id="bringBack">Bring back your draft${d.rName ? ` to ${esc(d.rName)}` : ''}</a>`;
    $('#freshBar').classList.remove('hidden');
    d = { channel: d.channel };
  }
  if (d) fields.forEach((f) => ($('#' + f).value = d[f] || ''));
  if (d) { goal = GOALS[d.goal] ? d.goal : 'cold'; followParent = d.followParent || null; checkinKey = d.checkinKey || null; }
  if (d && d.research) { research = { sources: [], facts: [], work: '', ...d.research }; $('#workSample').value = research.work || ''; }
  const fp = followParent, ck = checkinKey; setGoal(goal); followParent = fp; checkinKey = ck;
  renderResearch(); renderFollowBanner(); renderDue(); renderUndo(); renderWeek();
  setChannel(d?.channel || 'email');
  const la = await get('lastAI', null);
  if (la && la.r && d && la.body === d.body) { lastAI = la.r; renderAI(la.r); }
  prevVisit = await get('lastVisit', null);
  set('lastVisit', new Date().toISOString());
  const lastTab = await get('lastTab', null);
  const startTab = (isFull && location.hash.slice(1)) || lastTab || (isPanel ? 'grade' : 'today');
  showTab(['today', 'grade', 'log', 'network', 'insights', 'settings'].includes(startTab) ? startTab : startTab === 'batch' ? 'log' : 'today');
  if (startTab === 'batch') $('#batchBox').open = true;
  if (isFull && await get('importHint', false)) { set('importHint', false); toast('Opened in a full tab so the file picker works. Click Import again here.', 5000); }
  if (isPopup) $('#body').focus();
  demoButton();
  if (!settings.onboarded && !isPanel) runTour();
  if (isPanel) {
    pageEvents.push((d) => { if (d.event === 'navigated' || d.event === 'opened') syncWithPage(); });
    syncWithPage();
  }
})();
