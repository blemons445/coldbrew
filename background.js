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
