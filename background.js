// Keeps the number on the toolbar icon in step with Coldbrew's To do list.
// Coldbrew stores the count when it's open; this just shows it. Nothing else runs here.
const api = globalThis.browser ?? globalThis.chrome;
const action = api.action || api.browserAction;
function show(n) {
  action.setBadgeText({ text: n ? String(n) : '' });
  action.setBadgeBackgroundColor({ color: '#a8642e' });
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
    for (const t of tabs) api.scripting.executeScript({ target: { tabId: t.id }, files: ['linkedin-watch.js'] }).catch(() => {});
  } catch { /* no access yet; the next page load picks it up */ }
});
