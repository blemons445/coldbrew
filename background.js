// Shows on the toolbar icon when someone is waiting on you. Instead of the browser's small number
// badge (hard to read), the bean gets a bright cream dot, and hovering the icon says how many.
// Coldbrew stores the count when it's open; this just shows it.
const api = globalThis.browser ?? globalThis.chrome;
const action = api.action || api.browserAction;
const plain = {};
async function iconWithDot(size) {
  const blob = await (await fetch(api.runtime.getURL(`icons/icon-${size}.png`))).blob();
  const img = await createImageBitmap(blob);
  const c = new OffscreenCanvas(size, size), g = c.getContext('2d');
  g.drawImage(img, 0, 0, size, size);
  const r = size * 0.19, x = size - r - size * 0.06, y = r + size * 0.06;
  g.beginPath(); g.arc(x, y, r + size * 0.06, 0, Math.PI * 2); g.fillStyle = '#2a1a10'; g.fill(); // dark ring so it shows on light and dark toolbars
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = '#ffd59a'; g.fill();
  return g.getImageData(0, 0, size, size);
}
async function show(n) {
  n = +n || 0;
  try { action.setTitle({ title: n ? `Coldbrew · ${n} ${n === 1 ? 'person is' : 'people are'} waiting on you` : 'Coldbrew' }); } catch {}
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('no canvas');
    action.setBadgeText({ text: '' });
    if (!n) { await action.setIcon({ path: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' } }); return; }
    await action.setIcon({ imageData: { 16: await iconWithDot(16), 32: await iconWithDot(32) } });
  } catch {
    // Older browsers: fall back to a high-contrast number badge.
    action.setBadgeText({ text: n ? String(n) : '' });
    action.setBadgeBackgroundColor({ color: '#ffd59a' });
    try { action.setBadgeTextColor && action.setBadgeTextColor({ color: '#2a1a10' }); } catch {}
  }
}
api.storage.local.get('badge').then ? api.storage.local.get('badge').then((r) => show(r.badge)) : api.storage.local.get('badge', (r) => show(r.badge));
api.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.badge) show(ch.badge.newValue); });

// After an install or update, Chrome and Brave don't run Coldbrew on LinkedIn tabs that were
// already open, so sends there went unseen until a reload. Start the send watcher in those tabs once.
// It only runs on pages you already have open; it never opens or reloads anything.
api.runtime.onInstalled?.addListener(async () => {
  try {
    if (!api.scripting) return;
    const tabs = await api.tabs.query({ url: 'https://www.linkedin.com/*' });
    for (const t of tabs) api.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['linkedin-watch.js'] }).catch(() => {});
  } catch { /* no access yet; the next page load picks it up */ }
});

// LinkedIn now draws its chats inside an inner frame. The drawer only talks to the top of the page,
// so when it can't see the chat there, it asks here, and this reads the open chat in every LinkedIn
// frame of that one tab. Read-only: it never clicks or types.
api.runtime.onMessage.addListener((m, sender, sendResponse) => {
  if (!m || m.og !== 'readChatFrames' || !sender.tab || !api.scripting) return undefined;
  api.scripting.executeScript({
    target: { tabId: sender.tab.id, allFrames: true },
    func: (u) => (/(^|\.)linkedin\.com$/.test(location.hostname) ? import(u).then((mod) => mod.readChat()) : null),
    args: [api.runtime.getURL('src/page.js')],
  }).then((res) => {
    const all = (res || []).map((r) => r && r.result).filter(Boolean);
    sendResponse(all.filter((r) => r.ok).sort((a, x) => x.convo.length - a.convo.length)[0] || all[0] || null);
  }).catch((e) => sendResponse({ ok: false, reason: String((e && e.message) || e) }));
  return true;
});
