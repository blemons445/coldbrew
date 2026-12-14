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
  if (window.top !== window || window.__coldbrewWatch) return;
  window.__coldbrewWatch = true;

  const api = globalThis.browser ?? globalThis.chrome;
  let enabled = true;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const profileUrl = (a) => { const h = a && a.getAttribute('href'); if (!h || !/\/in\//.test(h)) return ''; try { return new URL(h, location.origin).href.split('?')[0]; } catch { return ''; } };
  const nameFromLink = (a) => clean((a.querySelector('[aria-hidden="true"]') || a).innerText || a.getAttribute('aria-label') || '').split('\n')[0];

  async function save(ev) {
    if (!enabled) return;
    try {
      const r = await api.storage.local.get('liSeen');
      const list = (r && r.liSeen) || [];
      list.push({ id: uid(), at: new Date().toISOString(), ...ev });
      await api.storage.local.set({ liSeen: list.slice(-1000) });
    } catch { /* extension was reloaded; nothing to do */ }
  }

  /* ---------- 1. Connection requests ---------- */
  // Clicking "Connect" tells us who; clicking Send in the dialog that follows is the send.
  let pendingInvite = null;
  const buttonLabel = (b) => clean(b.getAttribute('aria-label') || b.innerText || '');

  function onConnectClick(btn) {
    const label = buttonLabel(btn);
    let m = label.match(/^Invite (.+?) to connect$/i);
    // Newer profile pages use a plain "Connect" button, or a link to /preload/custom-invite/.
    const plain = /^connect$/i.test(label) || /custom-invite/i.test(btn.getAttribute('href') || '');
    if (!m && plain && /^\/in\//.test(location.pathname)) m = [label, clean((document.querySelector('main h1') || {}).innerText || '')];
    if (!m || !m[1]) return false;
    let url = '';
    const card = btn.closest('li, .entity-result, .artdeco-card, section, div[data-chameleon-result-urn]');
    const a = card && card.querySelector('a[href*="/in/"]');
    if (a) url = profileUrl(a);
    if (!url && /^\/in\//.test(location.pathname)) url = location.href.split('?')[0];
    pendingInvite = { name: m[1], url, t: Date.now() };
    watchToast();
    return true;
  }

  function onInviteSend(btn) {
    const dialog = btn.closest('[role="dialog"], [role="alertdialog"], dialog, .artdeco-modal, [class*="send-invite"]');
    if (!dialog) return false;
    const label = buttonLabel(btn);
    if (!/^send\b/i.test(label)) return false;
    if (!dialog.querySelector('textarea, [id*="invite" i], [class*="invite" i]') && !/invitation|connect/i.test(dialog.innerText || '')) return false;
    const note = clean((dialog.querySelector('textarea#custom-message, textarea[name="message"], textarea') || {}).value || '');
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
    const k = (ev.name || ev.url || '').toLowerCase();
    if (!k) return;
    const t = counted.get(k);
    if (t && Date.now() - t < 5 * 60e3) return;
    counted.set(k, Date.now());
    save({ type: 'invite', ...ev });
  }

  // Backup: LinkedIn confirms a sent request with a short message ("Your invitation to Jane Doe was sent").
  // After you click Connect or Send, watch for it for a few seconds. Only reads what's on screen.
  let toastObs = null, toastTimer = null;
  function readToast(node) {
    const text = clean(node.innerText || node.textContent || '');
    if (!/invitation/i.test(text) || !/sent/i.test(text)) return;
    const m = text.match(/invitation to (.+?) (?:was |has been )?sent/i);
    let name = m ? clean(m[1]) : '', url = '';
    if (!name && lastInvite && Date.now() - lastInvite.t < 60e3) ({ name, url } = lastInvite);
    if (!name && pendingInvite) ({ name, url } = pendingInvite);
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
  const EDITOR = '.msg-form__contenteditable, [contenteditable="true"][role="textbox"]';
  function conversationOf(el) {
    return el.closest('.msg-overlay-conversation-bubble, .msg-convo-wrapper, .msg-thread, .scaffold-layout__detail, [class*="msg-overlay-conversation"], main') || document;
  }
  function recipient(scope) {
    const head = scope.querySelector('.msg-overlay-bubble-header, .msg-thread__link-to-profile, .msg-entity-lockup, header, h2');
    const a = (head && head.querySelector('a[href*="/in/"]')) || scope.querySelector('.msg-thread a[href*="/in/"], header a[href*="/in/"]');
    let name = clean((scope.querySelector('.msg-entity-lockup__entity-title, .msg-overlay-bubble-header__title, h2') || {}).innerText || '');
    if (!name) { const pill = scope.querySelector('.msg-connections-typeahead__recipient-list li, .artdeco-pill'); name = clean(pill && pill.innerText); }
    return { name: name.split('\n')[0], url: a ? profileUrl(a) : '' };
  }
  function onMessageSend(form) {
    const editor = form.querySelector(EDITOR) || form;
    const text = (editor.innerText || '').trim();
    if (!text) return;
    const scope = conversationOf(form);
    const { name, url } = recipient(scope);
    if (!name || /linkedin/i.test(name)) return;
    const prior = scope.querySelectorAll('.msg-s-event-listitem, li.msg-s-message-list__event').length;
    const before = text;
    confirmLater(() => (editor.innerText || '').trim() !== before, () => save({ type: 'message', name, url, text, first: prior === 0 }));
  }

  function confirmLater(check, then, tries = 12) {
    let n = 0;
    const tick = () => { if (check()) then(); else if (++n < tries) setTimeout(tick, 500); };
    setTimeout(tick, 400);
  }

  document.addEventListener('click', (e) => {
    if (!enabled) return;
    const btn = e.target.closest && e.target.closest('button, [role="button"], div[aria-label], a[href*="custom-invite"]');
    if (!btn) return;
    if (onConnectClick(btn)) return;
    if (onInviteSend(btn)) return;
    const form = btn.closest('form.msg-form, .msg-form');
    if (form && (btn.matches('.msg-form__send-button, button[type="submit"]') || /^send$/i.test(buttonLabel(btn)))) onMessageSend(form);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (!enabled || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const ed = e.target.closest && e.target.closest(EDITOR);
    const form = ed && ed.closest('form.msg-form, .msg-form');
    if (form) onMessageSend(form);
  }, true);

  /* ---------- 3. Catch-up pages you open yourself ---------- */
  // Reads only what's on screen. If you scroll, it reads the new rows too; it never scrolls for you.
  const PAGES = [
    { type: 'sent-page', test: () => /^\/mynetwork\/invitation-manager\/sent/.test(location.pathname), read: readPeople(/sent|today|yesterday|\d+\s*\w+\s+ago/i, (row) => (row.innerText.match(/(sent\s+)?(today|yesterday|\d+\s+\w+\s+ago)/i) || [''])[0]) },
    { type: 'connections-page', test: () => /^\/mynetwork\/invite-connect\/connections/.test(location.pathname), read: readPeople(/connected/i, () => '') },
    { type: 'messaging-list', test: () => /^\/messaging/.test(location.pathname), read: readConversations },
  ];
  function readPeople(rowMatch, agoOf) {
    return () => {
      const seen = new Map();
      for (const a of document.querySelectorAll('main a[href*="/in/"]')) {
        const row = a.closest('li') || a.parentElement?.parentElement?.parentElement;
        if (!row || !rowMatch.test(row.innerText || '')) continue;
        const url = profileUrl(a), name = nameFromLink(a);
        if (!url || !name || seen.has(url)) continue;
        seen.set(url, { name, url, ago: agoOf(row) });
      }
      return [...seen.values()];
    };
  }
  function readConversations() {
    const out = [];
    for (const li of document.querySelectorAll('li.msg-conversation-listitem, li[class*="conversation-listitem"]')) {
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
  checkPage();

  /* ---------- On/off ---------- */
  api.storage.local.get('settings').then((r) => { enabled = ((r && r.settings) || {}).watchSends !== false; lastPath = ''; checkPage(); });
  api.storage.onChanged.addListener((ch) => { if (ch.settings) { enabled = (ch.settings.newValue || {}).watchSends !== false; lastPath = ''; checkPage(); } });
})();
