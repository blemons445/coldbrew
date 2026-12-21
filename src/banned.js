// Banned phrases: a hard fail. They're overused, say nothing, and read as AI.
// Each comes with what to do instead. See PROTOCOL.md, "Must".
// People can add their own in Settings › Messages.

export const BANNED = [
  { id: 'finds_you_well', label: 'I hope this finds you well', re: /\b(i )?hope (this|my) (e-?mail|message|note)? ?finds you (well|good)\b|\bhope (you're|you are|all is|everything is) (doing )?(well|good|great)\b/i, instead: 'Open with why them.' },
  { id: 'reaching_out', label: "I'm reaching out", re: /\b(i'm|i am|i wanted to|i just wanted to|wanted to|i'd like to|just) (be )?reach(ing)? out\b/i, instead: 'Skip it and say the thing.' },
  { id: 'just_following_up', label: 'Just following up / checking in / bumping this', re: /\bjust (following up|checking in|circling back|bumping)\b|\bbumping (this|my (last )?(e-?mail|message|note))\b/i, instead: "Say what's new." },
  { id: 'pick_your_brain', label: 'Pick your brain', re: /\bpick (your|ur) brain\b/i, instead: 'Ask the one specific question you have.' },
  { id: 'know_youre_busy', label: "I know you're busy", re: /\bi know (you're|you are|you must be) (very |extremely |super |incredibly |really )?busy\b/i, instead: 'Show it by keeping the message short.' },
  { id: 'came_across', label: 'I came across your profile', re: /\b(i )?came across your (profile|page|linkedin|background)\b|\bimpressive (profile|background|journey)\b|\binspired by your (journey|story|career|path)\b/i, instead: 'Name the specific thing you read.' },
  { id: 'passionate', label: 'Passionate about', re: /\bpassionate about\b/i, instead: 'Show it with one specific thing you did.' },
  { id: 'leverage', label: 'Leverage your expertise', re: /\bleverag(e|ing) (your|their|his|her) (expertise|experience|knowledge|insights?)\b/i, instead: 'Say what you want to learn.' },
  { id: 'dont_hesitate', label: "Don't hesitate to reach out / at your earliest convenience", re: /\b(don't|do not) hesitate to\b|\bat your earliest convenience\b/i, instead: 'Offer real times.' },
  { id: 'happy_to_connect', label: 'So happy to connect / glad to connect', re: /\b(so |really |very |super )?(happy|glad|great|excited|thrilled|pleased|nice|delighted) (to (be )?connect(ed)?|connecting)\b/i, instead: 'Skip the greeting. Open with the one specific reason you are writing.' },
  { id: 'circle_back', label: 'Circle back / touch base', re: /\bcircle back\b|\btouch base\b/i, instead: 'Say exactly when and why.' },
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Turn a phrase someone typed into a forgiving pattern: case, curly quotes and spacing don't matter.
export function phraseRe(p) {
  const words = String(p || '').toLowerCase().replace(/[‘’]/g, "'").trim().split(/\s+/).filter(Boolean).map(escapeRe);
  return words.length ? new RegExp('\\b' + words.join('\\s+') + '\\b', 'i') : null;
}

// Every banned phrase in `text`, built-in ones first, then your own.
export function findBanned(text, extra = []) {
  const t = String(text || '').replace(/[‘’]/g, "'");
  const out = [];
  for (const b of BANNED) {
    const m = t.match(b.re);
    if (m) out.push({ id: b.id, label: b.label, found: m[0], instead: b.instead });
  }
  for (const p of extra || []) {
    const re = phraseRe(p);
    const m = re && t.match(re);
    if (m) out.push({ id: 'own:' + p, label: p, found: m[0], instead: 'You banned this one.', own: true });
  }
  return out;
}

// Off-limits topics you set in Settings: never mentioned in a rewrite.
export function findOffLimits(text, topics = []) {
  const t = String(text || '').replace(/[‘’]/g, "'");
  return (topics || []).map((p) => ({ p, re: phraseRe(p) })).filter((x) => x.re && x.re.test(t)).map((x) => x.p);
}
