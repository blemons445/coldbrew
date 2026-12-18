// Thin wrapper over extension storage. Falls back to localStorage so the
// page also works when opened as a plain file (handy for demos and tests).
export const ext = globalThis.browser ?? globalThis.chrome;
const hasExt = !!(ext && ext.storage && ext.storage.local);

export async function get(key, fallback) {
  try {
    if (hasExt) {
      const r = await ext.storage.local.get(key);
      return r[key] ?? fallback;
    }
    const v = localStorage.getItem('cog:' + key);
    return v ? JSON.parse(v) : fallback;
  } catch { return fallback; }
}

export async function set(key, value) {
  if (hasExt) return ext.storage.local.set({ [key]: value });
  try { localStorage.setItem('cog:' + key, JSON.stringify(value)); } catch { /* private mode */ }
}

export const isExtension = hasExt && !!(ext.runtime && ext.runtime.id);

export const DEFAULT_SETTINGS = {
  // provider (none | claude | openai | gemini | local) is set by migrateSettings, from the old mode setting if you had one
  mode: 'rules',
  openaiKey: '',
  openaiModel: '',
  geminiKey: '',
  geminiModel: '',
  localUrl: 'http://localhost:11434/v1',
  localModel: '',
  ownBanned: [],
  offLimits: [],
  voice: '',
  stage: 'student',
  backupNudge: true,
  claudeKey: '',
  claudeModel: 'claude-sonnet-5-5',
  claudeEffort: 'low',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: '',
  noteLimit: 200, // LinkedIn free accounts; Premium is 300
  waitDays: 5,
  about: '',
  useInsights: true,
  theme: 'espresso',
  textSize: 'large',
  claudeBudget: 5,
  autoFacts: true,
  savePhotos: true,
  showTab: true,
  drawerSide: 'right',
  watchSends: true,
  weeklyLimit: 100,
  styles: ['funny', 'work'],
};

export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(await get('settings', {})) };
}
export const saveSettings = (s) => set('settings', s);
export const getLog = () => get('log', []);
export const saveLog = (l) => set('log', l);
