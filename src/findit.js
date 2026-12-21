// Find it: a small search in the bottom right that takes you to any button or setting
// and points at it. No AI, nothing leaves the browser.
import { pointAt } from './spot.js';

// [name, words people might type, where it is on the page, what to point at if that's hidden right now]
const PLACES = [
  ["Who's waiting on you", 'today reply waiting inbox to do todo who', '#todoList'],
  ["This week's connection requests", 'week weekly limit invitations count connect', '#weekBox'],
  ['Help me reply', 'reply chat respond conversation answer message back', '#replyChat'],
  ['Pull in my LinkedIn draft', 'draft grab pull linkedin message box', '#grab'],
  ['New message', 'new clear reset start over fresh blank', '#newMsg'],
  ['Email, LinkedIn note, or message', 'channel type note email inmail connection request', '#channelSeg'],
  ['Goal', 'goal coffee chat referral intro introduce thank applied follow up', '#goalChips'],
  ['Recipient', 'recipient name company role who person them', '#recipientBox'],
  ['Grab this page', 'grab research profile linkedin page facts pull', '#grabSource'],
  ['Paste text', 'paste source article post text', '#pasteSourceBtn'],
  ['Find facts', 'find facts research ai quotes dates', '#findFacts'],
  ['Write versions', 'write versions draft generate ai options', '#writeVersionsBtn'],
  ['Free / Premium note limit', 'free premium 200 300 characters limit length note', '#limitSeg'],
  ['Grade my message', 'grade score fixes rewrite check feedback', '#aiBtn'],
  ['Ask the council', 'council second opinion five advisors', '#councilBtn'],
  ['Copy prompt', 'copy prompt chatgpt gemini claude no ai', '#copyPromptBtn'],
  ['Log as sent', 'log sent save track mark', '#logBtn'],
  ['Everything you sent', 'log history sent messages list replies status', '#logList'],
  ['Export your log', 'export download csv spreadsheet excel', '#exportLog'],
  ['Import LinkedIn export', 'import linkedin export zip csv history data', 'label:has(#importLinkedIn)'],
  ['Grade a list at once', 'batch bulk many list csv', '#batchBox'],
  ['Your network', 'network people contacts list wrote back', '#netList'],
  ['Add someone', 'add person contact career fair met manually', '#addPersonBox'],
  ['Check-in ideas', 'check in ideas follow up what to say just checking in', '.netctl'],
  ['About you', 'about me bio profile resume who i am', '#about'],
  ['Your tone', 'tone humor funny formal casual warm direct', '#toneQs'],
  ['How you write', 'voice writing samples style sound like me', '.voices'],
  ['Allow on LinkedIn and Gmail', 'allow permission sites linkedin gmail access not working not logging', '#enableSites'],
  ['LinkedIn check', 'linkedin check debug sends missing not counted report', '.lidebug'],
  ['Pick your AI', 'ai provider claude openai chatgpt gemini model local', '#providers'],
  ['Your AI key', 'api key paste token', '#keyRow', '#providers'],
  ['How to get an AI key', 'key guide steps how get api', '#keyGuide', '#providers'],
  ['Spending cap', 'spending cap budget cost money price limit', '#claudeBudget', '#providers'],
  ['Banned phrases', 'banned phrases words cliches never say', '#ownBanned'],
  ['Off-limits topics', 'off limits topics avoid never mention', '#offLimits'],
  ['Follow-up timing', 'wait days follow up timing when no reply', '#waitDays'],
  ['Dark or light mode', 'theme dark light mode colors', '#themeBtn'],
  ['Text size', 'text size font bigger smaller zoom', '#sizeSeg'],
  ['Your numbers', 'numbers stats reply rate results insights what works', '#insights'],
  ['Download a backup', 'backup download save restore', '#backup'],
  ['Restore a backup', 'restore backup load import', 'label:has(#restore)'],
  ['Delete all data', 'delete wipe erase reset everything', '#wipe'],
  ['Support me', 'support coffee donate tip buy', '#supportTab'],
  ['Replay the tutorial', 'tutorial tour help replay how', '#replayTour'],
  ['Report a problem', 'report bug problem issue broken help', '#reportBtn'],
];
const POPULAR = ['Grade my message', 'Find facts', 'Help me reply', 'Your AI key', 'Import LinkedIn export'];
const TAB_NAMES = { today: 'Today', grade: 'Write', log: 'Log', network: 'Network', settings: 'Settings' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean);

// Where something lives, in words: "Write tab", "Settings › AI".
function whereOf(el) {
  const sec = el.closest('section[id^="tab-"]');
  if (!sec) return 'Top bar';
  const tab = TAB_NAMES[sec.id.slice(4)] || '';
  const pane = el.closest('.pane');
  return pane ? `${tab} › ${pane.dataset.label || pane.dataset.pane}` : `${tab} tab`;
}

export function search(q) {
  const qw = words(q);
  if (!qw.length) return PLACES.filter((p) => POPULAR.includes(p[0]));
  return PLACES.map((p) => {
    const name = words(p[0]), keys = words(p[1]);
    let score = 0;
    for (const w of qw) {
      if (name.some((n) => n === w)) score += 3;
      else if (name.some((n) => n.startsWith(w))) score += 2;
      else if (keys.some((k) => k === w || (w.length > 2 && k.startsWith(w)))) score += 1;
      else return null;
    }
    return [score, p];
  }).filter(Boolean).sort((a, b) => b[0] - a[0]).slice(0, 7).map((x) => x[1]);
}

export function initFindIt({ showTab, openPane }) {
  const btn = document.createElement('button');
  btn.id = 'findIt'; btn.type = 'button'; btn.className = 'findit';
  btn.setAttribute('aria-expanded', 'false'); btn.title = 'Find any button or setting';
  btn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><span>Find it</span>';
  const panel = document.createElement('div');
  panel.id = 'findPanel'; panel.className = 'findpanel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Find it');
  panel.innerHTML = `<input type="search" id="findQ" placeholder="What are you looking for?" autocomplete="off" aria-label="What are you looking for?">
    <div class="findhint muted small" id="findHint">Popular</div><ul id="findList" class="findlist" role="listbox"></ul>`;
  document.body.append(panel, btn);
  const q = panel.querySelector('#findQ'), list = panel.querySelector('#findList'), hint = panel.querySelector('#findHint');

  const render = () => {
    const found = search(q.value);
    hint.textContent = q.value.trim() ? (found.length ? '' : 'Nothing matches. Try another word, like grade, export, or key.') : 'Popular';
    list.innerHTML = found.map(([name, , sel, alt]) => {
      const el = document.querySelector(sel);
      return el ? `<li><button type="button" data-sel="${esc(sel)}" data-alt="${esc(alt || '')}"><b>${esc(name)}</b><span class="muted small">${esc(whereOf(el))}</span></button></li>` : '';
    }).join('');
  };
  const open = (on) => {
    panel.hidden = !on; btn.setAttribute('aria-expanded', String(on)); btn.classList.toggle('on', on);
    if (on) { q.value = ''; render(); q.focus(); }
  };
  const go = (sel, alt) => {
    const el = document.querySelector(sel); if (!el) return;
    open(false);
    const sec = el.closest('section[id^="tab-"]');
    if (sec) showTab(sec.id.slice(4));
    const pane = el.closest('.pane');
    if (pane && openPane) openPane(pane.dataset.pane);
    // Some things only show up after a choice (the key box needs an AI picked first). Point at the choice instead.
    setTimeout(() => {
      const shown = (x) => x && x.getClientRects().length > 0;
      let target = shown(el) ? el : (alt && document.querySelector(alt));
      for (let x = el.parentElement; !shown(target) && x; x = x.parentElement) if (shown(x)) target = x;
      if (target) pointAt(target, 3000);
    }, 120);
  };
  btn.addEventListener('click', () => open(panel.hidden));
  q.addEventListener('input', render);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { open(false); btn.focus(); }
    if (e.key === 'Enter') { const first = list.querySelector('button'); if (first) go(first.dataset.sel, first.dataset.alt); }
  });
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-sel]'); if (b) go(b.dataset.sel, b.dataset.alt); });
  document.addEventListener('mousedown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) open(false); });
}
