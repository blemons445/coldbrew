// Coldbrew's send watcher, for LinkedIn only.
//
// What it does: when YOU click LinkedIn's Send button on a connection request or a
// message, it writes down who it went to, when, and the note or message text. When
// YOU open the Sent invitations, Connections, or Messaging pages, it reads what's on
// screen so sends from your phone get counted too.
//
// What it never does: click, type, scroll, open pages, or fetch anything. Nothing
// leaves your computer; events go to this browser's extension storage, where the
// Coldbrew window picks them up. Turn it off in Settings and it stops noticing.
(() => {
  // Runs in LinkedIn's own frames too: parts of LinkedIn (like its newer messaging) can live in a frame of their own.
  if (window.__coldbrewWatch) return;
  window.__coldbrewWatch = true;

  const api = globalThis.browser ?? globalThis.chrome;
  let enabled = true;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const profileUrl = (a) => { const h = a && a.getAttribute('href'); if (!h || !/\/in\//.test(h)) return ''; try { return new URL(h, location.origin).href.split('?')[0]; } catch { return ''; } };
  // A person's name from a link to their profile. Photo links ("Jane Doe's profile picture") and button-like
  // links ("Withdraw", "Message") don't count as names.
  const nameFromLink = (a) => {
    const hidden = a.querySelector('[aria-hidden="true"]');
    const raw = [hidden && hidden.innerText, a.innerText, a.getAttribute('aria-label'), a.getAttribute('title'), (a.querySelector('img[alt]') || {}).alt]
      .map((x) => clean((x || '').split('\n')[0])).find(Boolean) || '';
    if (!raw || /(['’]s)? (profile )?(picture|photo)$|^view .*profile|^(withdraw|message|follow|connect|pending|more|see all|manage)$/i.test(raw)) return '';
    return raw;
  };

  // LinkedIn's newer chat windows live inside a shadow root: a sealed-off part of the page that clicks and
  // searches from the outside can't see into. We look inside the ones LinkedIn draws (only reading, as everywhere).
  const shadowOf = (el) => { try { return el && (el.shadowRoot || (api.dom && api.dom.openOrClosedShadowRoot && api.dom.openOrClosedShadowRoot(el)) || el.openOrClosedShadowRoot || null); } catch { return null; } };
  const roots = new Set();
  const hosts = new WeakSet();
  function hook(host) {
    if (!host || hosts.has(host)) return !!(host && hosts.has(host));
    const root = shadowOf(host); if (!root) return false;
    hosts.add(host); roots.add(root);
    root.addEventListener('click', onClick, true);
    root.addEventListener('keydown', onKey, true);
    root.addEventListener('input', onInput, true);
    return true;
  }
  // Find every sealed-off section on the page, and ones nested inside them. A few thousand quick checks, every 2 seconds.
  function hookNear() {
    if (!document.body) return;
    const scan = (r) => { for (const el of r.querySelectorAll('*')) if (!hosts.has(el) && hook(el)) scan(shadowOf(el)); };
    scan(document);
    for (const r of [...roots]) scan(r);
  }
  // Where an event really happened, even inside a chat window's shadow root.
  const realTarget = (e) => { const t = e.target; if (t && hook(t) && e.currentTarget === document) return null; return t; };
  const allRoots = () => [document, ...roots];
  // For the LinkedIn check: where the page keeps its parts (frames, sealed-off sections), without any names.
  const framePath = (f) => { try { return new URL(f.getAttribute('src') || 'about:blank', location.href).pathname.replace(/\/[^/]*\d[^/]*/g, '/…').slice(0, 60); } catch { return '?'; } };
  const layout = () => { hookNear(); return allRoots().map((r) => ({
    root: r === document ? 'page' : 'shadow',
    frames: [...r.querySelectorAll('iframe')].slice(0, 6).map(framePath),
    shadowHosts: [...r.querySelectorAll('*')].filter((e) => shadowOf(e)).length,
    editors: r.querySelectorAll('[contenteditable="true"]').length,
    threadLinks: r.querySelectorAll('a[href*="/messaging/thread/"]').length,
    profileLinks: r.querySelectorAll('a[href*="/in/"]').length,
  })); };
  const deepAll = (sel) => allRoots().flatMap((r) => [...r.querySelectorAll(sel)]);

  async function save(ev) {
    if (!enabled) return;
    try {
      const r = await api.storage.local.get('liSeen');
      const list = (r && r.liSeen) || [];
      list.push({ id: uid(), at: new Date().toISOString(), ...ev });
      await api.storage.local.set({ liSeen: list.slice(-1000) });
    } catch { /* extension was reloaded; nothing to do */ }
  }

  /* ---------- LinkedIn check (only when you turn it on in Settings) ---------- */
  // Records the shape of what you click and what's on the catch-up pages, so a broken match can be fixed.
  // Names, emails and profile links are blanked out. It stays in this browser until you copy it.
  let debug = false;
  const redact = (t) => clean(t).slice(0, 120)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\b[A-Z][\w'’-]+(?:,? [A-Z][\w'’.-]+)+/g, '[Name]')
    .replace(/\b[A-Z][\w'’-]+(?= (?:and \d+ others? )?mutual)/g, '[Name]');
  const shapeOf = (el) => el ? {
    tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', aria: redact(el.getAttribute('aria-label') || ''),
    cls: (el.className && typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 4).join(' ') : ''),
    href: (el.getAttribute('href') || '').replace(/\/in\/[^/?#]+/, '/in/…').replace(/[?#].*/, '').slice(0, 60),
    text: el.children.length > 3 ? '' : redact(el.innerText || ''),
  } : null;
  const inFrame = window.top !== window;
  const where = () => (inFrame ? '[frame] ' : '') + location.pathname.replace(/\/in\/[^/]+/, '/in/…').replace(/\/thread\/[^/]+/, '/thread/…');
  async function record(ev) {
    if (!debug) return;
    try {
      const r = await api.storage.local.get('liDebug');
      const list = (r && r.liDebug) || [];
      list.push({ at: new Date().toISOString(), page: where(), ...ev });
      await api.storage.local.set({ liDebug: list.slice(-80) });
    } catch { /* nothing to do */ }
  }
  function recordClick(target, matched) {
    const chain = [];
    for (let el = target, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) chain.push(shapeOf(el));
    const dlg = target.closest && target.closest('[role="dialog"], [role="alertdialog"], dialog, [aria-modal="true"], .artdeco-modal');
    record({ kind: 'click', matched, chain, dialog: dlg ? { ...shapeOf(dlg), text: redact((dlg.innerText || '').slice(0, 200)) } : null });
  }

  /* ---------- 1. Connection requests ---------- */
  // What you type into a pop-up's note box, kept until you click Send. LinkedIn's note box has changed
  // shape before (textarea, then a rich-text box), so this catches the note whatever the box is.
  let typedNote = null;
  function onInput(e) {
    const t = realTarget(e);
    if (!t || !t.closest || !t.closest('[role="dialog"], [role="alertdialog"], dialog, [aria-modal="true"], .artdeco-modal')) return;
    const text = clean(t.value ?? t.innerText ?? '');
    typedNote = text ? { text, t: Date.now() } : null;
  }
  document.addEventListener('input', onInput, true);
  // Clicking "Connect" tells us who; clicking Send in the dialog that follows is the send.
  let pendingInvite = null;
  const buttonLabel = (b) => clean(b.getAttribute('aria-label') || b.innerText || '');

  function onConnectClick(btn) {
    const label = buttonLabel(btn);
    let m = label.match(/^Invite (.+?) to connect$/i);
    // Newer profile pages use a plain "Connect" button, or a link to /preload/custom-invite/.
    const plain = /^connect$/i.test(label) || /custom-invite/i.test(btn.getAttribute('href') || '');
    if (!m && plain && /^\/in\//.test(location.pathname)) m = [label, clean((document.querySelector('main h1') || {}).innerText || '')];
    const card = btn.closest('li, [role="listitem"], .entity-result, .artdeco-card, section, div[data-chameleon-result-urn]');
    const a = card && card.querySelector('a[href*="/in/"]');
    // A plain "Connect" on a card (My Network, search): the person is the card's profile link.
    if (!m && plain && a) m = [label, nameFromLink(a)];
    if (!m || !m[1]) return false;
    let url = a ? profileUrl(a) : '';
    if (!url && /^\/in\//.test(location.pathname)) url = location.href.split('?')[0];
    const inv = pendingInvite = { name: m[1], url, t: Date.now() };
    watchToast();
    // On My Network and search cards, Connect often sends right away with no dialog.
    // Count it once the button turns into Pending (or the card goes away) and no note dialog opened.
    const openDialog = () => document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open], .artdeco-modal');
    confirmLater(
      () => !openDialog() && (!document.contains(btn) || /pending|withdraw|invitation sent/i.test(buttonLabel(btn))),
      () => { if (pendingInvite === inv) { pendingInvite = null; lastInvite = { ...inv, t: Date.now() }; saveInvite({ name: inv.name, url: inv.url, note: '' }); } },
      8);
    return true;
  }

  function onInviteSend(btn) {
    const dialog = btn.closest('[role="dialog"], [role="alertdialog"], dialog, .artdeco-modal, [class*="send-invite"]');
    if (!dialog) return false;
    const label = buttonLabel(btn);
    if (!/^send\b/i.test(label)) return false;
    const justClickedConnect = pendingInvite && Date.now() - pendingInvite.t < 10 * 60e3;
    if (!justClickedConnect && !dialog.querySelector('textarea, [contenteditable="true"], [role="textbox"], [id*="invite" i], [class*="invite" i]') && !/invitation|connect/i.test(dialog.innerText || '')) return false;
    const box = dialog.querySelector('textarea#custom-message, textarea[name="message"], textarea, [contenteditable="true"], [role="textbox"]');
    let note = clean(box ? (box.value ?? box.innerText) : '');
    if (!note && typedNote && Date.now() - typedNote.t < 10 * 60e3) note = typedNote.text;
    typedNote = null;
    let { name, url } = pendingInvite && Date.now() - pendingInvite.t < 10 * 60e3 ? pendingInvite : { name: '', url: '' };
    if (!name && /^\/in\//.test(location.pathname)) {
      name = clean((document.querySelector('main h1') || {}).innerText || '');
      url = location.href.split('?')[0];
    }
    if (!name) { const strong = dialog.querySelector('strong'); name = clean(strong && strong.innerText); }
    pendingInvite = null;
    lastInvite = { name, url, t: Date.now() };
    // Only count it once the dialog closes, so a failed or cancelled send isn't counted.
    confirmLater(() => !document.contains(dialog) || dialog.offsetParent === null, () => saveInvite({ name, url, note }));
    watchToast();
    return true;
  }

  // One request, counted once, whichever way we noticed it.
  const counted = new Map();
  let lastInvite = null;
  function saveInvite(ev) {
    const keys = [ev.name, ev.url].filter(Boolean).map((x) => x.toLowerCase());
    if (!keys.length) return;
    if (keys.some((k) => Date.now() - (counted.get(k) || 0) < 5 * 60e3)) return;
    keys.forEach((k) => counted.set(k, Date.now()));
    save({ type: 'invite', ...ev });
  }

  // Backup: LinkedIn confirms a sent request with a short message ("Your invitation to Jane Doe was sent").
  // After you click Connect or Send, watch for it for a few seconds. Only reads what's on screen.
  let toastObs = null, toastTimer = null;
  function readToast(node) {
    const text = clean(node.innerText || node.textContent || '');
    const hide = (t) => redact(t).replace(/(invitation (?:sent )?to )[^.]+/i, '$1[Name]');
    record({ kind: 'toast', text: hide(text), shape: { ...shapeOf(node), text: hide(node.innerText || '') } });
    if (!/invitation/i.test(text) || !/sent/i.test(text)) return;
    // LinkedIn has said both "Your invitation to Jane Doe was sent" and "Invitation sent to Jane."
    const m = text.match(/invitation to (.+?) (?:was |has been )?sent/i) || text.match(/invitation sent to (.+?)\.?$/i);
    let name = m ? clean(m[1]) : '', url = '';
    // The toast often has only a first name. If it's the person you just sent to, use their full name and link.
    const same = (x) => x && x.name && name && x.name.toLowerCase().startsWith(name.toLowerCase());
    if (lastInvite && Date.now() - lastInvite.t < 60e3 && (!name || same(lastInvite))) ({ name, url } = lastInvite);
    else if (pendingInvite && (!name || same(pendingInvite))) ({ name, url } = pendingInvite);
    if (!name && /^\/in\//.test(location.pathname)) { name = clean((document.querySelector('main h1') || {}).innerText || ''); url = location.href.split('?')[0]; }
    if (lastInvite && name && lastInvite.name && name.toLowerCase() === lastInvite.name.toLowerCase()) url ||= lastInvite.url;
    if (pendingInvite && name && (pendingInvite.name || '').toLowerCase() === name.toLowerCase()) url ||= pendingInvite.url;
    // Give the click path a moment to save first, since it also has the note.
    setTimeout(() => saveInvite({ name, url, note: '' }), 1500);
  }
  function watchToast() {
    clearTimeout(toastTimer);
    if (!toastObs) {
      toastObs = new MutationObserver((muts) => {
        for (const mu of muts) for (const n of mu.addedNodes) {
          if (n.nodeType !== 1) continue;
          const hit = n.matches('[role="alert"], [class*="toast"]') ? n : n.querySelector && n.querySelector('[role="alert"], [class*="toast"]');
          if (hit) readToast(hit);
        }
      });
      toastObs.observe(document.body, { childList: true, subtree: true });
    }
    toastTimer = setTimeout(() => { if (toastObs) { toastObs.disconnect(); toastObs = null; } }, 12000);
  }

  /* ---------- 2. Messages ---------- */
  const EDITOR = '.msg-form__contenteditable, [contenteditable="true"][role="textbox"], [contenteditable="true"][aria-label*="message" i]';
  // The message box's form. LinkedIn's newer pages scramble class names, so fall back to the nearest
  // <form> or box that holds a text editor and a Send button.
  function formOf(el) {
    const old = el.closest('form.msg-form, .msg-form');
    if (old) return old;
    for (let x = el.parentElement, i = 0; x && x !== document.body && i < 8; x = x.parentElement, i++) {
      if (x.querySelector(EDITOR)) return x;
    }
    return null;
  }
  function conversationOf(el) {
    const old = el.closest('.msg-overlay-conversation-bubble, .msg-convo-wrapper, .msg-thread, .scaffold-layout__detail, [class*="msg-overlay-conversation"]');
    if (old) return old;
    // Climb until the box also holds the other person's profile link (the conversation header).
    for (let x = el.parentElement, i = 0; x && x !== document.body && i < 14; x = x.parentElement, i++) {
      if (x.querySelector('a[href*="/in/"]') && !x.matches('nav, header.global-nav')) return x;
    }
    const r = el.getRootNode && el.getRootNode();
    if (r && r !== document && r.querySelector) return r; // the chat window's own shadow root
    return document.querySelector('main') || document;
  }
  function recipient(scope) {
    const head = scope.querySelector('.msg-overlay-bubble-header, .msg-thread__link-to-profile, .msg-entity-lockup, header, h2');
    const a = (head && head.querySelector('a[href*="/in/"]')) || scope.querySelector('.msg-thread a[href*="/in/"], header a[href*="/in/"]');
    let name = clean((scope.querySelector('.msg-entity-lockup__entity-title, .msg-overlay-bubble-header__title, h2') || {}).innerText || '');
    if (!name) { const pill = scope.querySelector('.msg-connections-typeahead__recipient-list li, .artdeco-pill'); name = clean(pill && pill.innerText); }
    const link = a || [...scope.querySelectorAll('a[href*="/in/"]')].find((x) => nameFromLink(x));
    if (!name && link) name = nameFromLink(link);
    return { name: name.split('\n')[0], url: link ? profileUrl(link) : '' };
  }
  function onMessageSend(form) {
    const editor = form.querySelector(EDITOR) || form;
    const text = (editor.innerText || '').trim();
    if (!text) return;
    const scope = conversationOf(form);
    const { name, url } = recipient(scope);
    if (!name || /linkedin/i.test(name)) return;
    const prior = scope.querySelectorAll('.msg-s-event-listitem, li.msg-s-message-list__event, [class*="event-listitem"], [data-event-urn]').length;
    const before = text;
    confirmLater(() => (editor.innerText || '').trim() !== before, () => save({ type: 'message', name, url, text, first: prior === 0 }));
  }

  function confirmLater(check, then, tries = 12) {
    let n = 0;
    const tick = () => { if (check()) then(); else if (++n < tries) setTimeout(tick, 500); };
    setTimeout(tick, 400);
  }

  function onClick(e) {
    if (!enabled) return;
    const target = realTarget(e); if (!target) return;
    const btn = target.closest && target.closest('button, [role="button"], div[aria-label], a[href*="custom-invite"], a[aria-label$="to connect" i]');
    if (!btn) { if (debug) recordClick(target, 'none'); return; }
    if (onConnectClick(btn)) { recordClick(btn, 'connect'); return; }
    if (onInviteSend(btn)) { recordClick(btn, 'send-invite'); return; }
    if (debug) recordClick(btn, /send|connect|invite/i.test(buttonLabel(btn) + ' ' + (btn.innerText || '')) ? 'missed?' : 'other');
    if (btn.closest('[role="dialog"], [role="alertdialog"], dialog') && !/^\/messaging/.test(location.pathname)) return; // share pop-ups, not messages
    const form = formOf(btn);
    if (form && (btn.matches('.msg-form__send-button, button[type="submit"]') || /^send$/i.test(buttonLabel(btn)))) onMessageSend(form);
  }
  document.addEventListener('click', onClick, true);

  function onKey(e) {
    if (!enabled || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const target = realTarget(e); if (!target) return;
    const ed = target.closest && target.closest(EDITOR);
    if (!ed || ed.closest('[role="dialog"], [role="alertdialog"], dialog')) return;
    const form = formOf(ed);
    // Enter sends only when the box has a Send button (comment boxes on posts don't).
    if (form && [...form.querySelectorAll('button')].some((b) => /^send$/i.test(buttonLabel(b)) || b.matches('.msg-form__send-button'))) onMessageSend(form);
  }
  document.addEventListener('keydown', onKey, true);

  /* ---------- 3. Catch-up pages you open yourself ---------- */
  // Reads only what's on screen. If you scroll, it reads the new rows too; it never scrolls for you.
  const PAGES = [
    { type: 'sent-page', test: () => /^\/mynetwork\/invitation-manager\/sent/.test(location.pathname), read: readPeople(/sent|today|yesterday|\d+\s*\w+\s+ago/i, (row) => (row.innerText.match(/(sent\s+)?(today|yesterday|\d+\s+\w+\s+ago)/i) || [''])[0], true, /\b\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago\b|\bsent (?:today|yesterday)\b/gi) },
    { type: 'connections-page', test: () => /^\/mynetwork\/invite-connect\/connections/.test(location.pathname), read: readPeople(/connected/i, () => '', false, /\bconnected\b/gi) },
    { type: 'messaging-list', test: () => /^\/messaging/.test(location.pathname), read: readConversations },
  ];
  // A person's row: the nearest box around their profile link that has the row's text (like "Sent 3 days ago")
  // and no other person in it. LinkedIn's newer pages don't use list items, so don't count on <li>.
  // LinkedIn links one person several ways (a /in/name link, a /in/ACo... id link, the photo), so "another
  // person" means a link with a different first name, not just a different address.
  const firstWord = (s) => clean(s).toLowerCase().split(/[\s,]+/)[0] || '';
  function otherPersonIn(el, a) {
    const url = profileUrl(a), me = firstWord(nameFromLink(a));
    return [...el.querySelectorAll('a[href*="/in/"]')].some((x) => {
      if (x === a || profileUrl(x) === url) return false;
      const n = firstWord(nameFromLink(x));
      return n && me && n !== me;
    });
  }
  // The whole row: the biggest box around this person that has the row's text and nobody else in it.
  // (The smallest such box can miss the note, which LinkedIn puts in a sibling box.)
  function rowFor(a, rowMatch) {
    let best = null;
    for (let el = a.parentElement, i = 0; el && el !== document.body && i < 12; el = el.parentElement, i++) {
      if (otherPersonIn(el, a) || el.matches('main') || (el.innerText || '').length > 1500) break;
      if (rowMatch.test(el.innerText || '')) best = el;
    }
    return best;
  }
  // For the LinkedIn check: how a profile link's surroundings look as we climb, with no names.
  function climbOf(a, rowMatch) {
    const out = [];
    for (let el = a.parentElement, i = 0; el && el !== document.body && i < 12; el = el.parentElement, i++) {
      const links = [...el.querySelectorAll('a[href*="/in/"]')];
      out.push({ tag: el.tagName.toLowerCase(), links: links.length, people: new Set(links.map((x) => firstWord(nameFromLink(x))).filter(Boolean)).size,
        match: rowMatch.test(el.innerText || ''), chars: (el.innerText || '').length });
    }
    return out;
  }
  // The note you wrote shows under the "Sent ... ago" line on the Sent invitations page.
  function noteOf(row, name) {
    const lines = (row.innerText || '').split('\n').map(clean).filter(Boolean);
    const i = lines.findIndex((l) => /^sent\b/i.test(l) || /^(today|yesterday|\d+\s+\w+\s+ago)$/i.test(l));
    if (i < 0) return '';
    const rest = lines.slice(i + 1).filter((l) => !/^(withdraw|message|pending|see more|…?more)$/i.test(l) && l !== name);
    const note = rest.join(' ');
    return note.length >= 15 ? note.slice(0, 1000) : '';
  }
  // A row is the biggest box around a profile link that holds exactly one "Sent 3 days ago" (or
  // "Connected on ...") line. Two of those means the box holds two people. This works even when
  // LinkedIn's links carry no readable name, which is how the redesigned Sent page is built.
  function rowByStamp(a, stampRe) {
    let best = null;
    for (let el = a.parentElement, i = 0; el && el !== document.body && i < 14; el = el.parentElement, i++) {
      const text = el.innerText || '';
      const n = (text.match(stampRe) || []).length;
      if (n > 1 || el.matches('main') || text.length > 2000) break;
      if (n === 1) best = el;
    }
    return best;
  }
  const NOT_A_NAME = /^(sent|withdraw|message|pending|connect|follow|manage|more|see all|\d+\s+\w+\s+ago|today|yesterday|connected.*)$/i;
  function nameInRow(row) {
    for (const a of row.querySelectorAll('a[href*="/in/"]')) { const n = nameFromLink(a); if (n) return n; }
    return (row.innerText || '').split('\n').map(clean).find((l) => l && l.length <= 80 && !NOT_A_NAME.test(l) && !/^sent\b/i.test(l)) || '';
  }
  function readPeople(rowMatch, agoOf, withNote, stampRe) {
    return () => {
      const seen = new Map(), rows = new Set();
      for (const a of document.querySelectorAll('main a[href*="/in/"]')) {
        const url = profileUrl(a);
        if (!url || seen.has(url)) continue;
        const row = (stampRe && rowByStamp(a, stampRe)) || rowFor(a, rowMatch);
        if (!row || rows.has(row)) continue; // same person, linked another way
        const name = nameInRow(row);
        if (!name) continue;
        rows.add(row);
        const item = { name, url, ago: agoOf(row) };
        if (withNote) { const n = noteOf(row, name); if (n) item.note = n; }
        seen.set(url, item);
      }
      return [...seen.values()];
    };
  }
  function readConversations() {
    const out = [];
    hookNear();
    const items = deepAll('li.msg-conversation-listitem, li[class*="conversation-listitem"]');
    if (!items.length) {
      // Newer layout: one link per conversation. Its first line is the name, and "You:" marks your own last message.
      const seen = new Set();
      for (const a of deepAll('a[href*="/messaging/thread/"]')) {
        const href = (a.getAttribute('href') || '').split('?')[0];
        if (seen.has(href)) continue; seen.add(href);
        const box = a.closest('li') || a;
        const lines = (box.innerText || '').split('\n').map(clean).filter(Boolean);
        const name = lines[0] || '';
        if (!name || name.includes(',') || /linkedin/i.test(name)) continue;
        out.push({ name, fromYou: lines.some((l) => /^you:/i.test(l)) });
      }
      return out;
    }
    for (const li of items) {
      const name = clean((li.querySelector('.msg-conversation-listitem__participant-names, h3') || {}).innerText || '');
      const snip = clean((li.querySelector('.msg-conversation-card__message-snippet, p') || {}).innerText || '');
      if (!name || name.includes(',')) continue; // skip group chats
      out.push({ name, fromYou: /^you:/i.test(snip) });
    }
    return out;
  }

  let lastSig = '', pageTimer = null, emptyTimer = null;
  function scanPage() {
    clearTimeout(pageTimer);
    pageTimer = setTimeout(() => {
      if (!enabled) return;
      const page = PAGES.find((p) => p.test());
      if (!page) return;
      const items = page.read();
      if (debug) {
        const links = [...document.querySelectorAll('main a[href*="/in/"]')];
        const row = links.map((a) => rowFor(a, /sent|today|yesterday|ago|connected/i)).find(Boolean) || (links[0] && links[0].parentElement?.parentElement?.parentElement);
        const firstMain = links.find((a) => nameFromLink(a));
        record({ kind: 'page', type: page.type, found: items.length, profileLinks: links.length, layout: layout(), shadowRoots: roots.size, threadLinks: deepAll('a[href*="/messaging/thread/"]').length, listItems: document.querySelectorAll('main li').length,
          climb: firstMain ? climbOf(firstMain, /sent|today|yesterday|ago|connected/i) : null,
          linkShapes: links.slice(0, 6).map((a) => ({ href: (a.getAttribute('href') || '').replace(/\/in\/[^/?#]+/, '/in/…').replace(/[?#].*/, '').slice(0, 60), hasName: !!nameFromLink(a), aria: redact(a.getAttribute('aria-label') || '') })),
          firstRow: row ? { ...shapeOf(row), text: redact((row.innerText || '').slice(0, 160)) } : null });
      }
      if (!items.length) {
        // The page is open but we found nothing: LinkedIn may have changed it. Say so instead of guessing.
        clearTimeout(emptyTimer);
        emptyTimer = setTimeout(() => { const p = PAGES.find((x) => x.test()); if (p === page && !page.read().length && document.querySelector('main a[href*="/in/"]')) save({ type: 'unreadable', page: page.type }); }, 8000);
        return;
      }
      clearTimeout(emptyTimer);
      const sig = page.type + JSON.stringify(items);
      if (sig === lastSig) return;
      lastSig = sig;
      save({ type: page.type, items });
    }, 1500);
  }
  // Only watch the page for changes while you're on one of the catch-up pages.
  // Everywhere else on LinkedIn this costs nothing but a URL check once a second.
  const observer = new MutationObserver(scanPage);
  let observing = false, lastPath = '';
  function checkPage() {
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    const on = enabled && PAGES.some((p) => p.test());
    if (on && !observing) { observer.observe(document.querySelector('main') || document.body, { childList: true, subtree: true }); observing = true; }
    if (!on && observing) { observer.disconnect(); observing = false; }
    if (on) scanPage();
  }
  setInterval(checkPage, 1000);
  setInterval(() => { if (enabled) hookNear(); }, 2000);
  checkPage();

  // A small sign of life, so Coldbrew can tell you whether it is actually running on LinkedIn.
  let lastPing = 0;
  function ping() {
    if (Date.now() - lastPing < 60000) return;
    lastPing = Date.now();
    api.storage.local.set({ liPing: { at: new Date().toISOString(), page: where() } }).catch?.(() => {});
  }
  // Only the main page reports in; LinkedIn's frames (ads, tracking, messaging) would make the status confusing.
  if (!inFrame) { ping(); setInterval(ping, 60000); }

  /* ---------- On/off ---------- */
  api.storage.local.get('settings').then((r) => { const st = (r && r.settings) || {}; enabled = st.watchSends !== false; debug = !!st.liDebug; lastPath = ''; checkPage(); if (debug) record({ kind: 'loaded', on: enabled, layout: layout() }); });
  api.storage.onChanged.addListener((ch) => { if (ch.settings) { const st = ch.settings.newValue || {}; enabled = st.watchSends !== false; const was = debug; debug = !!st.liDebug; lastPath = ''; checkPage(); if (debug && !was) record({ kind: 'started', on: enabled, layout: layout() }); } });
})();
