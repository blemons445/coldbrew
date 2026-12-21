// Adds a slide-out Coldbrew drawer to LinkedIn and Gmail.
// The drawer is the extension's own page in an iframe; it talks to this script
// over a private MessageChannel to read the profile and insert messages.
(() => {
  if (window.top !== window || window.__outreachGrader) return;
  window.__outreachGrader = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const APP_URL = api.runtime.getURL('app.html?panel=1');
  let pageMod = null;
  const page = () => (pageMod ||= import(api.runtime.getURL('src/page.js')));

  let host, shadow, drawer, frame, port, isOpen = false;

  function build() {
    host = document.createElement('div');
    host.id = 'outreach-grader-host';
    shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .tab { position: fixed; right: 0; top: 42%; z-index: 2147483000; writing-mode: vertical-rl; transform: rotate(180deg);
          background: #2e1b10; color: #f6eee3; border: 0; border-radius: 0 8px 8px 0; padding: 12px 7px; cursor: pointer;
          font: 600 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: .5px; box-shadow: 0 2px 10px rgba(0,0,0,.25); opacity: .9; }
        .tab:hover { opacity: 1; padding-right: 10px; }
        .drawer { position: fixed; top: 0; right: 0; height: 100vh; width: 440px; max-width: 100vw; z-index: 2147483001;
          transform: translateX(105%); transition: transform .22s ease; box-shadow: -6px 0 24px rgba(0,0,0,.22); background: #f6eee3; }
        .drawer.open { transform: translateX(0); }
        .drawer.left { right: auto; left: 0; transform: translateX(-105%); box-shadow: 6px 0 24px rgba(0,0,0,.22); }
        .drawer.left.open { transform: translateX(0); }
        .tab.left { right: auto; left: 0; border-radius: 8px 0 0 8px; }
        .tab.left:hover { padding-right: 7px; padding-left: 10px; }
        iframe { border: 0; width: 100%; height: 100%; display: block; color-scheme: normal; }
        @media (prefers-color-scheme: dark) { .drawer:not(.cream) { background: #2a1a10; } }
        .drawer.espresso { background: #2a1a10; }
        .tab.espresso { background: #d9b48a; color: #2a1a10; }
      </style>
      <button class="tab" part="tab" title="Coldbrew (Alt+G)">Coldbrew</button>
      <div class="drawer" role="complementary" aria-label="Coldbrew"></div>`;
    drawer = shadow.querySelector('.drawer');
    shadow.querySelector('.tab').addEventListener('click', toggle);
    document.documentElement.appendChild(host);
  }

  function ensureFrame() {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.src = APP_URL;
    frame.allow = 'clipboard-write';
    frame.addEventListener('load', () => {
      const ch = new MessageChannel();
      port = ch.port1;
      port.onmessage = onCall;
      frame.contentWindow.postMessage({ og: 'init' }, new URL(APP_URL).origin, [ch.port2]);
    });
    drawer.appendChild(frame);
  }

  async function onCall(e) {
    const d = e.data || {};
    if (d.event === 'close') { setOpen(false); return; }
    if (!d.id) return;
    try {
      const mod = await page();
      const fn = { grabFromPage: mod.grabFromPage, insertIntoPage: mod.insertIntoPage, readChat: mod.readChat, grabResearch: mod.grabResearch, pageContext: mod.pageContext, grabPost: mod.grabPost }[d.call];
      if (!fn) throw new Error('Unknown call');
      let result = fn(...(d.args || []));
      // The chat may live in LinkedIn's inner frame, out of this script's sight. Ask for every frame.
      if (d.call === 'readChat' && !(result && result.ok)) {
        try { const r = await api.runtime.sendMessage({ og: 'readChatFrames' }); if (r && (r.ok || !result)) result = r; } catch { /* keep the top-frame answer */ }
      }
      port.postMessage({ id: d.id, result });
    } catch (err) {
      port.postMessage({ id: d.id, error: String(err && err.message || err) });
    }
  }

  function setOpen(v) {
    isOpen = v;
    if (v) ensureFrame();
    drawer.classList.toggle('open', v);
    shadow.querySelector('.tab').style.display = v ? 'none' : '';
    if (v && port) port.postMessage({ event: 'opened' });
  }
  function toggle() { setOpen(!isOpen); }

  // LinkedIn and Gmail are single-page apps: watch for URL changes and tell the drawer.
  let lastUrl = location.href;
  let navTimer;
  setInterval(() => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    clearTimeout(navTimer);
    navTimer = setTimeout(() => { if (port && isOpen) port.postMessage({ event: 'navigated', url: location.href }); }, 1500);
  }, 500);

  document.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'g' || e.key === 'G')) { e.preventDefault(); toggle(); }
  }, true);

  // Which side the drawer opens on. Left keeps LinkedIn's chat windows (bottom right) in view.
  const side = (s) => { if (!host) return; const left = (s && s.drawerSide) === 'left'; drawer.classList.toggle('left', left); shadow.querySelector('.tab').classList.toggle('left', left); };
  const theme = (s) => { if (!host) return; side(s); const t = (s && s.theme) || 'auto'; drawer.classList.toggle('espresso', t === 'espresso'); drawer.classList.toggle('cream', t === 'cream'); shadow.querySelector('.tab').classList.toggle('espresso', t === 'espresso'); };
  api.storage.local.get('settings').then((r) => {
    const s = (r && r.settings) || {};
    if (s.showTab === false) return;
    build(); theme(s);
  });
  api.storage.onChanged.addListener((ch) => {
    if (!ch.settings) return;
    const show = (ch.settings.newValue || {}).showTab !== false;
    if (show && !host) build();
    if (host) host.style.display = show ? '' : 'none';
    theme(ch.settings.newValue);
  });
})();
