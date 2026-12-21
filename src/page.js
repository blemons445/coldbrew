// Functions injected into the current tab (Gmail, LinkedIn, or any page).
// Each must be self-contained: executeScript serializes them on their own.

export function grabFromPage() {
  const out = { ok: false, host: location.hostname, subject: '', body: '', name: '', company: '', role: '', channel: null, source: '' };
  const act = document.activeElement;
  const textOf = (el) => ((el && (el.value ?? el.innerText)) || '').trim();
  const pickActive = (els) => els.find((x) => x === act || x.contains(act)) || els[els.length - 1];
  const freeMail = /^(gmail|googlemail|yahoo|outlook|hotmail|icloud|me|aol|proton|protonmail|live|msn)\./i;

  if (/mail\.google\.com$/.test(location.hostname)) {
    const bodies = [...document.querySelectorAll('div[aria-label="Message Body"][contenteditable="true"], div[g_editable="true"][contenteditable="true"]')];
    const b = pickActive(bodies);
    if (b) {
      out.body = b.innerText.replace(/\n{3,}/g, '\n\n').trim();
      out.channel = 'email';
      out.source = 'Gmail draft';
      let box = b.parentElement;
      while (box && !box.querySelector('input[name="subjectbox"]')) box = box.parentElement;
      const scope = box || document;
      const subj = scope.querySelector('input[name="subjectbox"]');
      if (subj) out.subject = subj.value.trim();
      const chip = scope.querySelector('[email][name], div[data-hovercard-id*="@"]');
      if (chip) {
        out.name = chip.getAttribute('name') || chip.getAttribute('data-name') || '';
        const email = chip.getAttribute('email') || chip.getAttribute('data-hovercard-id') || '';
        const domain = email.split('@')[1] || '';
        if (domain && !freeMail.test(domain) && !/\.edu$/.test(domain)) {
          const core = domain.split('.').slice(-2, -1)[0] || '';
          out.company = core.charAt(0).toUpperCase() + core.slice(1);
        }
      }
    }
  } else if (/(^|\.)linkedin\.com$/.test(location.hostname)) {
    const note = document.querySelector('textarea#custom-message, textarea[name="message"]');
    const msgs = [...document.querySelectorAll('.msg-form__contenteditable[contenteditable="true"], div[role="textbox"][contenteditable="true"]')];
    if (note && (note.offsetParent || note === act)) {
      out.body = note.value.trim(); out.channel = 'linkedin_note'; out.source = 'LinkedIn connection note';
    } else if (msgs.length) {
      out.body = textOf(pickActive(msgs)); out.channel = 'linkedin_msg'; out.source = 'LinkedIn message';
      const subj = document.querySelector('input[name="subject"]');
      if (subj) out.subject = subj.value.trim();
    }
    const h1 = document.querySelector('main h1');
    if (h1) out.name = h1.innerText.trim();
    const headline = document.querySelector('main .text-body-medium.break-words');
    if (headline) {
      const hl = headline.innerText.trim();
      out.role = hl.split(/\s+(?:at|@)\s+|\s*\|\s*/)[0].slice(0, 80);
      const at = hl.match(/\b(?:at|@)\s+([A-Z][\w&.\- ]{1,40})/);
      if (at) out.company = at[1].trim();
    }
    if (!out.name) {
      const thread = document.querySelector('.msg-entity-lockup__entity-title, .msg-overlay-bubble-header__title');
      if (thread) out.name = thread.innerText.trim();
    }
  }

  if (!out.body) {
    const sel = String(window.getSelection() || '').trim();
    if (sel) { out.body = sel; out.source = 'Selected text'; }
  }
  if (!out.body && act && (act.tagName === 'TEXTAREA' || act.isContentEditable)) {
    out.body = textOf(act); out.source = 'Focused text box';
  }
  out.ok = !!out.body;
  return out;
}

export function insertIntoPage(subject, body) {
  const act = document.activeElement;
  const pickActive = (els) => els.find((x) => x === act || x.contains(act)) || els[els.length - 1];
  const setValue = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const setEditable = (el, v) => {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    if (!document.execCommand('insertText', false, v)) el.innerText = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  if (/mail\.google\.com$/.test(location.hostname)) {
    const bodies = [...document.querySelectorAll('div[aria-label="Message Body"][contenteditable="true"], div[g_editable="true"][contenteditable="true"]')];
    const b = pickActive(bodies);
    if (!b) return { ok: false, reason: 'Open a Gmail compose window first.' };
    let box = b.parentElement;
    while (box && !box.querySelector('input[name="subjectbox"]')) box = box.parentElement;
    const subj = (box || document).querySelector('input[name="subjectbox"]');
    if (subj && subject) setValue(subj, subject);
    setEditable(b, body);
    return { ok: true, where: 'Gmail draft' };
  }
  // Coldbrew never types on LinkedIn: its terms forbid automating the site. The app copies the text instead.
  if (/(^|\.)linkedin\.com$/.test(location.hostname)) return { ok: false, linkedin: true, reason: 'Copied. Paste it into LinkedIn and press Send yourself.' };
  if (act && act.tagName === 'TEXTAREA') { setValue(act, body); return { ok: true, where: 'text box' }; }
  if (act && act.isContentEditable) { setEditable(act, body); return { ok: true, where: 'text box' }; }
  return { ok: false, reason: 'Click into the message box on the page first.' };
}

// Pull readable text about the person from the page you're on (a LinkedIn profile,
// their activity feed, a post, a company news page). Selected text wins if there is any.
// The LinkedIn conversation you have open, so a reply can answer what they actually said. Reads only this page,
// including LinkedIn's chat window, which sits in a shadow root. Never clicks, scrolls or types.
export function readChat() {
  const out = { ok: false, name: '', url: '', convo: '' };
  if (!/(^|\.)linkedin\.com$/.test(location.hostname)) return { ...out, reason: 'Open the LinkedIn conversation first.' };
  const api = globalThis.chrome || globalThis.browser;
  const shadow = (el) => { try { return el.shadowRoot || (api && api.dom && api.dom.openOrClosedShadowRoot && api.dom.openOrClosedShadowRoot(el)) || el.openOrClosedShadowRoot || null; } catch { return null; } };
  const roots = [document];
  for (const el of document.body.querySelectorAll(':scope > *, :scope > * > *')) { const r = shadow(el); if (r) roots.push(r); }
  const EDITOR = '.msg-form__contenteditable[contenteditable="true"], [contenteditable="true"][role="textbox"], [contenteditable="true"][aria-label*="message" i]';
  const eds = roots.flatMap((r) => [...r.querySelectorAll(EDITOR)]).filter((e) => e.getClientRects().length);
  const act = document.activeElement;
  const ed = eds.find((e) => e === act || e.contains(act) || (act && act.shadowRoot && act.shadowRoot.contains(e))) || eds[eds.length - 1];
  if (!ed) return { ...out, reason: 'Open the conversation so its message box shows, then try again.' };
  // Climb from the message box to the box that also holds the person's profile link and the messages.
  let box = ed;
  for (let x = ed.parentElement, i = 0; x && i < 16; x = x.parentElement, i++) {
    box = x;
    if (x.querySelector('a[href*="/in/"]') && (x.innerText || '').length > 150) break;
  }
  const scope = box.getRootNode && box.getRootNode() !== document && !box.querySelector('a[href*="/in/"]') ? box.getRootNode() : box;
  const link = [...scope.querySelectorAll('a[href*="/in/"]')].find((a) => (a.innerText || a.getAttribute('aria-label') || '').trim());
  if (link) {
    out.name = ((link.querySelector('[aria-hidden="true"]') || link).innerText || link.getAttribute('aria-label') || '').split('\n')[0].trim();
    try { out.url = new URL(link.getAttribute('href'), location.origin).href.split('?')[0]; } catch { /* keep empty */ }
  }
  const typed = (ed.innerText || '').trim();
  let text = ((scope.innerText || scope.textContent || '')).replace(/\n{3,}/g, '\n\n');
  if (typed) text = text.replace(typed, '');
  out.convo = text.trim().slice(-2500);
  out.ok = out.convo.length > 20;
  if (!out.ok) out.reason = "Couldn't read the conversation. Scroll it into view and try again.";
  return out;
}

export function grabResearch() {
  const clean = (t) => (t || '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  const sel = String(window.getSelection() || '').trim();
  const title = document.title.replace(/\s*\|\s*LinkedIn\s*$/i, '').trim();
  if (sel.length > 40) return { ok: true, label: 'Selection: ' + title, url: location.href, text: clean(sel).slice(0, 15000) };
  let root = null;
  if (/(^|\.)linkedin\.com$/.test(location.hostname)) {
    root = document.querySelector('main') || document.querySelector('.scaffold-layout__main');
  }
  root = root || document.querySelector('article') || document.querySelector('main') || document.body;
  // innerText (not a clone) keeps line breaks and skips hidden elements.
  const text = clean(root.innerText || root.textContent)
    .split('\n')
    .filter((l) => l.length > 2 && !/^(follow|message|connect|more|show all|see more|like|comment|repost|send|\d+ (followers|connections|reactions|comments))$/i.test(l.trim()))
    .join('\n');
  return { ok: text.length > 40, label: title || location.hostname, url: location.href, text: text.slice(0, 15000) };
}

// Quick connect on a post: read the one post you highlighted (or the only post on a single-post page).
// Reads only what's on screen. Never clicks, scrolls or opens anything.
export function grabPost() {
  const clean = (t) => (t || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  const sel = window.getSelection();
  const selText = String(sel || '').trim();
  const POST = '[data-urn*="activity"], [data-id*="activity"], .feed-shared-update-v2, article';
  let post = null;
  if (sel && sel.rangeCount && selText) {
    const n = sel.getRangeAt(0).commonAncestorContainer;
    post = (n.nodeType === 1 ? n : n.parentElement).closest(POST);
  }
  if (!post && /^\/(posts|feed\/update)\//.test(location.pathname)) post = document.querySelector('main ' + POST);
  if (!post) return { ok: false, reason: selText ? 'Highlight text inside one post.' : 'Highlight a line of their post first.' };
  const actor = post.querySelector('.update-components-actor__title span[aria-hidden="true"], .update-components-actor__name span[aria-hidden="true"], .update-components-actor__title, .update-components-actor__name');
  const name = actor ? clean(actor.innerText).split('\n')[0].replace(/\s*(•|·).*$/, '').trim() : '';
  const desc = post.querySelector('.update-components-actor__description span[aria-hidden="true"], .update-components-actor__description');
  const headline = desc ? clean(desc.innerText).split('\n')[0] : '';
  const link = [...post.querySelectorAll('a[href*="/in/"]')].map((a) => a.href.split('?')[0])[0] || '';
  const body = post.querySelector('.update-components-text, .feed-shared-update-v2__description, .feed-shared-text');
  const text = clean(body ? body.innerText : post.innerText).slice(0, 6000);
  if (text.length < 20 && selText.length < 20) return { ok: false, reason: "Couldn't read that post. Highlight its text and try again." };
  const role = headline.split(/\s+(?:at|@)\s+|\s*\|\s*/)[0].slice(0, 80);
  const at = headline.match(/\b(?:at|@)\s+([A-Z][\w&.\- ]{1,40})/);
  return { ok: true, name, role, company: at ? at[1].trim() : '', profileUrl: link, url: location.href,
    label: 'Post' + (name ? ' by ' + name : ''), text: (selText.length > 40 && !text.includes(selText.slice(0, 30)) ? selText + '\n\n' : '') + text, picked: selText.slice(0, 300) };
}

// What the drawer needs to know about the page you're on right now.
export function pageContext() {
  const host = /linkedin\.com$/.test(location.hostname) ? 'linkedin' : /mail\.google\.com$/.test(location.hostname) ? 'gmail' : 'other';
  const out = { host, url: location.href, personKey: '', name: '', role: '', company: '', composer: null, isActivity: false };
  if (host === 'linkedin') {
    const m = location.pathname.match(/^\/in\/([^/]+)/);
    if (m) {
      out.personKey = 'li:' + decodeURIComponent(m[1]).toLowerCase();
      out.isActivity = /\/recent-activity\//.test(location.pathname);
      const h1 = document.querySelector('main h1');
      if (h1) out.name = h1.innerText.trim();
      // Their photo and current company logo live in the same top card as their name.
      const card = (h1 && (h1.closest('section') || h1.parentElement?.parentElement?.parentElement)) || null;
      if (card) {
        const src = (i) => i.currentSrc || i.src || '';
        const ph = [...card.querySelectorAll('img')].find((i) => /profile-displayphoto/.test(src(i)));
        if (ph) out.photo = src(ph);
        const lg = [...card.querySelectorAll('img')].find((i) => /company-logo/.test(src(i)));
        if (lg) {
          out.logo = src(lg);
          const btn = lg.closest('button, a');
          const label = ((btn && btn.getAttribute('aria-label')) || '').replace(/^current company:\s*/i, '').replace(/\.\s*click.*$/i, '').trim();
          out.logoCompany = label || (lg.alt || '').replace(/\s*logo$/i, '').trim();
        }
      }
      const hl = document.querySelector('main .text-body-medium.break-words');
      if (hl) {
        const full = hl.innerText.trim();
        const at = full.match(/\b(?:at|@)\s+([A-Z][\w&.\- ]{1,40})/);
        if (at) out.company = at[1].trim();
        out.role = full.split(/\s+(?:at|@)\s+|\s*\|\s*/)[0].slice(0, 80);
      }
    }
    const note = document.querySelector('textarea#custom-message, textarea[name="message"]');
    if (note && note.offsetParent) out.composer = 'linkedin_note';
    else {
      // LinkedIn's pop-up chat can live inside a sealed-off (shadow) section, so look there too.
      const api = globalThis.chrome || globalThis.browser;
      const shadow = (el) => { try { return el.shadowRoot || (api && api.dom && api.dom.openOrClosedShadowRoot && api.dom.openOrClosedShadowRoot(el)) || el.openOrClosedShadowRoot || null; } catch { return null; } };
      const roots = [document];
      for (const el of document.body.querySelectorAll(':scope > *, :scope > * > *')) { const r = shadow(el); if (r) roots.push(r); }
      const ED = '.msg-form__contenteditable[contenteditable="true"], [contenteditable="true"][role="textbox"][aria-label*="message" i]';
      if (roots.some((r) => [...r.querySelectorAll(ED)].some((e) => e.getClientRects().length))) out.composer = 'linkedin_msg';
    }
    if (!out.name) {
      const t = document.querySelector('.msg-entity-lockup__entity-title, .msg-overlay-bubble-header__title');
      if (t) out.name = t.innerText.trim();
      const head = document.querySelector('.msg-thread, .msg-overlay-conversation-bubble');
      const ph = head && [...head.querySelectorAll('img')].find((i) => /profile-displayphoto/.test(i.currentSrc || i.src || ''));
      if (ph && out.name) out.photo = ph.currentSrc || ph.src;
    }
  } else if (host === 'gmail') {
    const body = [...document.querySelectorAll('div[aria-label="Message Body"][contenteditable="true"]')].pop();
    if (body) {
      out.composer = 'email';
      let box = body.parentElement;
      while (box && !box.querySelector('input[name="subjectbox"]')) box = box.parentElement;
      const chip = (box || document).querySelector('[email][name]');
      if (chip) {
        out.personKey = 'mail:' + chip.getAttribute('email').toLowerCase();
        out.name = chip.getAttribute('name') || '';
        const domain = chip.getAttribute('email').split('@')[1] || '';
        if (domain && !/^(gmail|googlemail|yahoo|outlook|hotmail|icloud|me|aol|proton|protonmail|live|msn)\./i.test(domain) && !/\.edu$/.test(domain)) {
          const core = domain.split('.').slice(-2, -1)[0] || '';
          out.company = core.charAt(0).toUpperCase() + core.slice(1);
        }
      }
    }
  }
  return out;
}
