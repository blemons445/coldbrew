// First-run tutorial: five setup steps, then a short tour of each tab.
// Everything here only writes to your own settings. Skip it any time; replay it from Settings › Help.

// Optional "Where did you find Coldbrew?" at the end of the tour. Picking an answer opens Bruce's Google Form
// in a new tab with that answer filled in; the person presses Submit there. Coldbrew itself sends nothing.
// Empty url hides the question. entry is the form field id from a Google Forms pre-filled link (entry.123...).
export const SURVEY = { url: 'https://docs.google.com/forms/d/e/1FAIpQLSdzk_IGcvtPBUP0pWoTE4YLz281yL4R-mUMpf_HK1B4wC_WOQ/viewform', entry: 'entry.743970031' };
const FOUND = ['LinkedIn', 'A friend or classmate', 'A professor, class or club', 'Bruce reached out to me', 'Somewhere else'];
export const surveyLink = (answer) => {
  if (!SURVEY.url) return '';
  const u = new URL(SURVEY.url);
  if (SURVEY.entry && answer) { u.searchParams.set('usp', 'pp_url'); u.searchParams.set(SURVEY.entry, answer); }
  return u.toString();
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Each stop: [tab, name, what it does for you, a few short steps].
const STOPS = [
  ['today', 'Today', 'Who to reach out to today, and why.', [
    'People waiting on your reply come first. {Reply|#todoList [data-act-kind="reply"], #todoList [data-act-kind="late_reply"]} sets up your answer.',
    'Below them, a few people worth a nudge, each with the reason.',
    '{Not worth it|#todoList [data-skip]} hides someone until something new happens.',
  ]],
  ['grade', 'Write', 'Write messages that sound like you and get replies.', [
    'Pick what you\'re sending and your {goal|#goalChips, .goals}.',
    'Open their LinkedIn profile and click {Grab this page|#grabSource}, then {Find facts|#findFacts}. Every fact is quoted and dated.',
    '{Write versions|#writeVersionsBtn} drafts a few options. {Grade my message|#aiBtn} scores yours with up to three fixes.',
    'Copy it and send it yourself. Coldbrew never sends for you.',
  ]],
  ['log', 'Log', 'Everything you\'ve sent, tracked for you.', [
    'LinkedIn sends are logged when you click Send there.',
    'One tap on {Replied|.stbtns [data-st="replied"]}, Accepted, Chat booked, or No reply.',
    '{Import LinkedIn export|.filebtn} brings in your past messages.',
  ]],
  ['network', 'Network', 'The people who wrote back, so nobody goes cold.', [
    'Keep notes on each person.',
    'Check-in reminders spaced by how close you are.',
    'Prep before a coffee chat, and a quick debrief after.',
  ]],
  ['settings', 'Settings', 'Make Coldbrew yours.', [
    '{You|.stabs [data-pane="you"]}: about you and a few writing samples, so drafts sound like you.',
    '{AI|.stabs [data-pane="ai"]}: pick your AI. Your key stays in this browser.',
    '{Your data|.stabs [data-pane="data"]}: Your numbers shows what actually gets you replies.',
  ]],
];

// Page pixels for an element, undoing the text-size zoom so fixed boxes line up with it.
function boxOf(el, pad = 6) {
  const z = parseFloat(document.documentElement.style.zoom) || 1;
  const b = el.getBoundingClientRect();
  return { top: b.top / z - pad, left: b.left / z - pad, width: b.width / z + pad * 2, height: b.height / z + pad * 2 };
}
// "{Grade my message|#aiBtn}" in a tour step becomes a chip that looks like the button; tapping it points at the real one.
const stepHTML = (t) => t.replace(/\{([^|}]+)\|([^}]+)\}/g, (_, label, sel) => `<button type="button" class="cref" data-c="show" data-sel="${esc(sel)}" title="Show me where">${esc(label)}</button>`);
function showMe(sel) {
  const el = [...document.querySelectorAll(sel)].find((x) => x.offsetParent || x.closest('details:not([open])'));
  if (!el) return false;
  for (let d = el.closest('details:not([open])'); d; d = d.parentElement && d.parentElement.closest('details:not([open])')) d.open = true;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  // Move the spotlight onto the real button for a few seconds, then back to the tab.
  clearTimeout(showMe.back);
  setTimeout(() => {
    spotlight.on(el, true);
    showMe.back = setTimeout(() => spotlight.on(spotlight.tabEl, false), 3000);
  }, 450);
  return true;
}

// Spotlight: dims the whole window except the tab the tour is talking about, with a small arrow pointing at it.
function spotlight(tab) {
  clearTimeout(showMe.back);
  const target = tab && document.querySelector(`header.top [data-tab="${tab}"]`);
  spotlight.tabEl = target;
  spotlight.on(target, false);
}
spotlight.on = (target, ping) => {
  let sp = document.getElementById('tourSpot');
  cancelAnimationFrame(spotlight.raf);
  if (!target) { if (sp) sp.remove(); return; }
  if (!sp) {
    sp = document.createElement('div'); sp.id = 'tourSpot'; sp.className = 'tourspot'; sp.setAttribute('aria-hidden', 'true');
    sp.innerHTML = '<div class="tourarrow"></div>';
    document.body.appendChild(sp);
  }
  sp.classList.toggle('ping', !!ping);
  // Follow the target every frame, so it stays put when the page shifts (opening Settings, resizing, the counts loading).
  let last = '';
  const place = () => {
    const r = boxOf(target);
    const key = [r.top, r.left, r.width, r.height].join();
    if (key !== last) {
      last = key;
      Object.assign(sp.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' });
    }
    spotlight.raf = requestAnimationFrame(place);
  };
  place();
};

export function startTour({ settings, save, showTab, openPane, providers, onProvider, onDone, wantsDemo, onDemo, onDemoEnd }) {
  let demo = !!wantsDemo;
  let loadedDemo = false;
  const clearDemo = async () => { if (loadedDemo && onDemoEnd) { loadedDemo = false; await onDemoEnd(); } };
  const root = document.getElementById('tour');
  const s = settings;
  let step = 0;
  const steps = ['welcome', 'you', 'ai', 'about', 'import'];
  const dots = () => `<div class="tdots">${steps.map((_, i) => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div>`;
  const head = (h, sub) => `${dots()}<div class="tlogo"><img src="icons/icon-48.png" alt="" width="34" height="34"><span><b class="bcold">cold</b>brew</span></div>
    <div class="tstep">Step ${step + 1} of ${steps.length}</div><h2>${h}</h2>${sub ? `<p class="tsub">${sub}</p>` : ''}`;
  const nav = (next = 'Next') => `<div class="tnav"><a href="#" data-t="skip">Skip the tour</a><span></span>${step ? '<button class="secondary" type="button" data-t="back">Back</button>' : ''}<button class="primary" type="button" data-t="next">${next}</button></div>`;

  function render() {
    const k = steps[step];
    let html = '';
    if (k === 'welcome') html = head('Write better outreach. Keep the relationships warm.', 'Coldbrew helps you write cold messages that get replies, follow up on time, and stay in touch with the people who answered.') + `
      <ul class="tlist">
        <li><b>Everything stays on this computer.</b> No account, nothing collected.</li>
        <li><b>It never sends anything for you.</b> You copy, paste, and click Send yourself.</li>
        <li><b>It never invents facts.</b> Every claim in a rewrite shows where it came from.</li>
      </ul>` + nav("Let's start");
    if (k === 'you') html = head('Where are you right now?', 'This sets the tone of rewrites. You can change it later.') + `
      <div class="tchoices" data-g="stage">${[['student', 'Student'], ['grad', 'Recent grad'], ['early', 'Early career']].map(([v, l]) => `<button type="button" data-v="${v}" class="${s.stage === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="tq">Your LinkedIn account</p>
      <div class="tchoices" data-g="noteLimit">${[[200, 'Free'], [300, 'Premium']].map(([v, l]) => `<button type="button" data-v="${v}" class="${+s.noteLimit === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="muted small">Free accounts get 200-character connection notes and only a few a month. Premium gets 300.</p>` + nav();
    if (k === 'ai') html = head('How should Coldbrew help you write?', 'You use your own key and only pay for what you use. Change it any time in Settings.') + `
      <div class="tcards">${[
        ['none', 'Just the grader', 'Quick checks as you type. Copy prompt sends the full rules to any AI chat you already use.', 'Free'],
        ['claude', 'Claude', 'Anthropic. Strong at following the rules and keeping your voice. Uses your API key with a spending cap.', '1 to 2¢ a grade'],
        ['openai', 'OpenAI (ChatGPT)', 'Your OpenAI API key. A ChatGPT subscription does not include API use.', 'Your key'],
        ['gemini', 'Google Gemini', 'Your key from Google AI Studio.', 'Your key'],
        ['local', 'On this computer', 'Ollama, LM Studio, Jan, or llama.cpp. Free and private. Needs a decent laptop.', 'Free'],
      ].map(([v, t, d, tag]) => `<button type="button" class="tcard2 ${s.provider === v ? 'on' : ''}" data-prov="${v}"><span><b>${t}</b><small>${d}</small></span><em>${tag}</em></button>`).join('')}</div>
      ${s.provider && s.provider !== 'none' && s.provider !== 'local' ? `<label class="tkey">${esc(providers[s.provider].label)} API key<input id="tKey" type="password" autocomplete="off" placeholder="${esc(providers[s.provider].keyHint)}" value="${esc(s[s.provider + 'Key'] || '')}"></label><p class="muted small"><a href="${providers[s.provider].keyUrl}" target="_blank" rel="noopener">Get a key</a>. Stored only in this browser, never in backups. You'll pick a model in Settings › AI.</p>` : ''}
      ${s.provider === 'local' ? '<p class="muted small">You\'ll connect it in Settings › AI, with step-by-step setup for each app.</p>' : ''}` + nav();
    if (k === 'about') html = head('Tell Coldbrew about you', 'Only true things. The AI uses this for your voice and credibility, and never adds to it.') + `
      <label>About you<textarea id="tAbout" rows="4" placeholder="Junior at State studying accounting. Interned at a regional firm last summer. Looking for audit internships.">${esc(s.about || '')}</textarea></label>` + nav();
    if (k === 'import') html = head('Bring in your LinkedIn history', 'Optional, and it stays on this computer.') + `
      <ol class="tlist">
        <li>On LinkedIn: Settings › Data privacy › Get a copy of your data.</li>
        <li>Pick Connections, Messages, and Invitations, then Request archive.</li>
        <li>When the email comes, drop the .zip anywhere on Coldbrew's Log tab.</li>
      </ol>
      <p class="muted small">No export yet? Skip this. Coldbrew also notices your sends on LinkedIn as you make them.</p>
      ${onDemo ? `<label class="check"><input id="tDemo" type="checkbox" ${demo ? 'checked' : ''}> Fill it with sample people for the tour. You can remove them in Settings › Your data.</label>` : ''}` + nav('Show me around');
    root.innerHTML = `<div class="tbox" role="dialog" aria-modal="true" aria-label="Welcome to Coldbrew">${html}</div>`;
    root.classList.remove('hidden');
    const f = root.querySelector('textarea, input, .primary'); if (f) f.focus();
  }
  function collect() {
    const a = root.querySelector('#tAbout'); if (a) s.about = a.value.trim();
    const kk = root.querySelector('#tKey'); if (kk) s[s.provider + 'Key'] = kk.value.trim();
    const d = root.querySelector('#tDemo'); if (d) demo = d.checked;
  }
  async function finishSetup() {
    s.onboarded = true; await save(); root.innerHTML = ''; root.classList.add('hidden');
    if (demo && onDemo) { await onDemo(); loadedDemo = true; }
    coach(0);
  }
  function coach(i) {
    const [tab, name, lead, steps] = STOPS[i];
    showTab(tab); if (tab === 'settings') openPane('data');
    let el = document.getElementById('coach');
    if (!el) { el = document.createElement('div'); el.id = 'coach'; el.className = 'coach'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
    const last = i === STOPS.length - 1;
    el.innerHTML = `<div class="cstep">${i + 1} of ${STOPS.length}</div><b>${name}</b><p class="clead">${lead}</p><ol class="csteps">${steps.map((t) => `<li>${stepHTML(t)}</li>`).join('')}</ol>
      <div class="row gap"><a href="#" data-c="end" class="muted small">End tour</a><span style="flex:1"></span>${i ? '<button class="secondary sm" type="button" data-c="back">Back</button>' : ''}<button class="primary sm" type="button" data-c="next">${last ? 'Done' : 'Next'}</button></div>`;
    document.querySelectorAll('header.top [data-tab]').forEach((b) => b.classList.toggle('pulse', b.dataset.tab === tab));
    spotlight(tab);
    el.onclick = async (e) => {
      const c = e.target.closest('[data-c]'); if (!c) return;
      e.preventDefault();
      if (c.dataset.c === 'show') { if (!showMe(c.dataset.sel)) { c.classList.add('gone'); c.title = 'Not on this page right now'; } return; }
      if (c.dataset.c === 'back') return coach(i - 1);
      if (c.dataset.c === 'next' && !last) return coach(i + 1);
      document.querySelectorAll('.pulse').forEach((b) => b.classList.remove('pulse'));
      spotlight(null);
      const hadDemo = loadedDemo;
      await clearDemo();
      if (c.dataset.c === 'next' && last) {
        const steep = `<b>Now let it steep.</b><p>${hadDemo ? 'The sample people are cleared, so this is all yours now. ' : ''}Write one message today. Coldbrew handles the remembering.</p>`;
        if (!SURVEY.url) {
          el.innerHTML = `<div class="steep">${steep}</div>`;
          setTimeout(() => { el.remove(); showTab('today'); onDone && onDone(); }, 2200);
          return;
        }
        el.innerHTML = `<div class="steep">${steep}</div>
          <p class="tq">One last thing, and it's optional: where did you find Coldbrew?</p>
          <div class="fchips found">${FOUND.map((f) => `<a class="btn secondary sm" href="${esc(surveyLink(f))}" target="_blank" rel="noopener" data-c="found">${esc(f)}</a>`).join('')}</div>
          <p class="muted small">Opens a one-question Google Form with your answer filled in. You press Submit there, and it's anonymous. Coldbrew doesn't send anything.</p>
          <div class="row gap"><span style="flex:1"></span><button class="primary sm" type="button" data-c="close">Skip</button></div>`;
        el.onclick = (ev) => {
          const b = ev.target.closest('[data-c]'); if (!b) return;
          if (b.dataset.c === 'close') ev.preventDefault();
          setTimeout(() => { el.remove(); showTab('today'); onDone && onDone(); }, b.dataset.c === 'found' ? 300 : 0);
        };
      } else { el.remove(); showTab('today'); onDone && onDone(); }
    };
    el.querySelector('.primary').focus();
  }
  root.onclick = async (e) => {
    const t = e.target.closest('[data-t],[data-v],[data-prov]'); if (!t) return;
    e.preventDefault();
    if (t.dataset.prov && t.dataset.prov !== 'none') onProvider && onProvider(t.dataset.prov, true); // ask for access inside the click
    collect();
    if (t.dataset.v) { const g = t.closest('[data-g]').dataset.g; s[g] = g === 'noteLimit' ? +t.dataset.v : t.dataset.v; await save(); return render(); }
    if (t.dataset.prov) { s.provider = t.dataset.prov; await save(); return render(); }
    if (t.dataset.t === 'skip') { s.onboarded = true; await save(); root.classList.add('hidden'); root.innerHTML = ''; onDone && onDone(); return; }
    if (t.dataset.t === 'back') { step = Math.max(0, step - 1); return render(); }
    if (t.dataset.t === 'next') { await save(); if (step < steps.length - 1) { step++; return render(); } return finishSetup(); }
  };
  root.onkeydown = (e) => { if (e.key === 'Escape') root.querySelector('[data-t="skip"]').click(); };
  render();
}
