// Rule-based cold outreach grader. Runs instantly, offline, with no API key.
// Pure functions only, so it also runs in Node for tests.

export const CHANNELS = {
  email: { label: 'Cold email', short: 'Email' },
  linkedin_note: { label: 'LinkedIn connection note', short: 'LI note' },
  linkedin_msg: { label: 'LinkedIn message / InMail', short: 'LI message' },
};

export const DEFAULT_OPTS = { noteLimit: 300 };

// What the message is for. Each goal changes the grading rules a little and tells the AI what to write.
export const GOALS = {
  cold: { label: 'Introduce myself', guide: 'First contact. Ask for advice, one answerable question, or a short call. Earn the reply with a specific reason for picking them.' },
  coffee: { label: 'Ask for a coffee chat', guide: 'Ask for a 15 to 20 minute virtual coffee chat to learn about their path or team. Say why them specifically. Make yes easy: offer to work around their schedule.' },
  recruiter: { label: 'I applied there', guide: 'The sender applied, or is about to apply, to a specific role. Put a face to the application, give one proof point, and ask one question that is easy to answer.' },
  referral: { label: 'Ask for a referral', guide: 'They already know the sender from a chat or a reply. Thank them for one specific thing, name the exact role, and make it easy: offer a 2 to 3 sentence blurb they can forward. Give them an easy out.' },
  reply: { label: 'Reply to them', guide: 'They wrote back and the sender is answering. Answer exactly what they said or asked first, in plain words, then keep it moving with one easy next step (confirm a time, send what was promised, or a short question). No cold hook, no re-introduction, no recap of the earlier message. Short: often two to four sentences.' },
  follow_up: { label: "They didn't reply", guide: 'They have not replied to the previous message. Do not repeat it and never say "just checking in", "bumping this", or "following up on my last email". Add one new thing: a fresh fact about them, a relevant result, or a sharper question. Shorter than the first message. An easy out is fine.' },
  thanks: { label: 'Thank you after a chat', guide: 'Sent the same day as the chat, ideally within 3 hours. In order: thank them for their time; one specific detail from their story; one piece of advice that stuck and what the sender will do with it; only if the chat went great and the sender gave a role or link, a polite referral ask that asks permission first, names the exact role, offers to send a short blurb, and gives an easy out; then "I\'ll keep you posted" or "I\'d love to stay connected"; then a sign-off. Use only what the sender wrote in their chat notes.' },
  checkin: { label: 'Catch up', guide: 'They already know the sender. This is a friend keeping in touch, not a networking move. No ask. Lead with something real: how their advice played out, a small win they helped with, something the sender saw that connects to what they talked about, or a genuine question about their life or work (use the relationship notes). Never "just checking in", never a job ask, never a compliment on their post. Short, warm, casual, like a text to someone you like.' },
  custom: { label: 'Something else', guide: 'First contact unless the sender says otherwise. Earn the reply with a specific reason for picking them.' },
};
const CUSTOM_BASE = GOALS.custom.guide;
// "Something else": the sender says in their own words what this message is for.
export function setCustomGoal(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  GOALS.custom.guide = t ? `In the sender's own words, this message is for: ${t}. Write for exactly that, and nothing more. ${CUSTOM_BASE}` : CUSTOM_BASE;
}

const STOP = new Set(('the a an and or but to of in on for with at by from is are was were be been it this that your you ' +
  'i me my we our us as so if not just about have has had do did can could would will what how when who which there their ' +
  'they them he she his her its than then also really very more most some any into over like been being work working ' +
  'company team role want wanted love would think know').split(' '));

// [regex, label]. Text is normalized to straight apostrophes before matching.
const CLICHES = [
  [/\bi hope (this|my) (e-?mail|message|note) finds you well\b/i, '"I hope this email finds you well"', '"Quick question about how your team [does one specific thing]..."'],
  [/\bi hope (you're|you are) (doing )?(well|good|great)\b/i, '"I hope you\'re doing well"', '"Quick question about how your team [does one specific thing]..."'],
  [/\bhope (all is|everything is|you're) well\b/i, '"Hope all is well"', '"Quick question about how your team [does one specific thing]..."'],
  [/\bmy name is\b/i, '"My name is..."', '"[Their name], noticed that..."'],
  [/\bi (just )?wanted to reach out\b/i, '"I wanted to reach out"', '"Quick question about [their work]: ..."'],
  [/\b(i'm|i am) (just )?reaching out\b/i, '"I\'m reaching out"', '"Quick question about [their work]: ..."'],
  [/\b(loved|love|enjoyed|really liked|great|amazing|awesome|insightful|inspiring|fantastic|brilliant) (your|that|this) (recent |last |latest )?(linkedin )?(post|article|share)\b|\byour (recent |last |latest )?(linkedin )?post (was|is) (so |really )?(great|amazing|insightful|inspiring|awesome|fantastic|spot on)\b|\bthanks for (sharing|posting) (your|that|this)\b/i, '"Loved your post"-style compliments', '"You said [point]. In my [class / job] I saw..." (respond to it, don\'t praise it)'],
  [/\b(i'm|i am|i'd be) (the|a|an) (perfect|ideal|best|great|strong|excellent) (fit|candidate|addition)\b|\bwould be a (great|perfect|strong) (fit|addition)\b/i, 'telling them you\'re a great fit', '"I read [their team\'s write-up / project] and..." (show it, don\'t claim it)'],
  [/\btouch base\b/i, '"touch base"'],
  [/\bcircle back\b/i, '"circle back"'],
  [/\bsynerg/i, '"synergy"'],
  [/\bleverag(e|ing)\b/i, '"leverage"'],
  [/\bbest[- ]in[- ]class\b/i, '"best-in-class"'],
  [/\bpick your brain\b/i, '"pick your brain"'],
  [/\bjust (following up|checking in|circling back)\b/i, '"just following up"'],
  [/\bi know (you're|you are) (very |extremely |super |incredibly )?busy\b/i, '"I know you\'re busy"'],
  [/\bat your earliest convenience\b/i, '"at your earliest convenience"'],
  [/\b(don't|do not) hesitate to\b/i, '"don\'t hesitate to"'],
  [/\blooking forward to hearing (back )?from you\b/i, '"looking forward to hearing from you"'],
  [/\bthank you for your time and consideration\b/i, '"thank you for your time and consideration"'],
  [/\bto whom it may concern\b/i, '"To whom it may concern"'],
  [/\bdear (sir|madam|sir or madam|hiring manager)\b/i, '"Dear Sir/Madam"'],
  [/\bi came across your (profile|page|linkedin)\b/i, '"I came across your profile"'],
  [/\b(i'm|i am|i was) (very |really |truly |so )?(impressed|inspired) (by|with) your\b/i, '"I was impressed by your..."'],
  [/\bpassionate about\b/i, '"passionate about"'],
  [/\b(i would|i'd) love to connect\b/i, '"I\'d love to connect"'],
  [/\badd you to my (professional )?network\b/i, '"add you to my network"'],
  [/\b(go-getter|self-starter|hard[- ]working|highly motivated)\b/i, 'calling yourself hardworking or a self-starter'],
];

const AI_TELLS = [
  [/—/, 'em dashes (—)'],
  [/\bdelv(e|ing)\b/i, '"delve"'],
  [/\bit's not (just )?(about )?[^.,;!?]{1,40}[,;] it's\b/i, 'the "It\'s not X, it\'s Y" reveal'],
  [/\bin today's (fast[- ]paced|competitive|ever[- ]changing|digital)\b/i, '"in today\'s fast-paced..."'],
  [/\bunlock(ing|s)?\b/i, '"unlock"'],
  [/\bgame[- ]?changer\b/i, '"game-changer"'],
  [/\belevat(e|ing)\b/i, '"elevate"'],
  [/\bseamless(ly)?\b/i, '"seamless"'],
  [/\bresonat(e|es|ed) (with|deeply)\b/i, '"resonated with me"'],
  [/\bi'll be honest\b/i, '"I\'ll be honest"'],
  [/\bhere's the thing\b/i, '"Here\'s the thing"'],
  [/\btestament to\b/i, '"a testament to"'],
  [/\btapestry\b/i, '"tapestry"'],
  [/\bnavigat(e|ing) the (complex|ever)/i, '"navigate the complex..."'],
  [/\bfoster(ing)?\b/i, '"foster"'],
  [/\b(truly|incredibly|deeply) (inspiring|impressive|passionate|grateful)\b/i, 'gushing intensifiers ("truly inspiring")'],
];

const HOOK = /\b(saw|noticed|read|watched|listened|heard|congrat\w*|loved your|enjoyed your|came across your (post|article|talk|podcast|video|comment)|your (recent )?(post|article|talk|podcast|interview|panel|launch|promotion|new role|keynote|comment|video|thread|newsletter|book)|recently (joined|launched|posted|announced|raised|moved|started|spoke|wrote|shared|hired|expanded|opened)|just (joined|launched|announced|raised|opened|expanded))\b/i;
const COMMON_GROUND = /\b(fellow|also (a|an|from|went|studied|grew|worked)|same (school|university|major|hometown|program|club)|aggies?|alum(ni|nus|na)?|gig 'em|texas a&m|tamu|both (went|studied|grew|work|worked))\b/i;
const CRED = /\b(student|freshman|sophomore|junior|senior|major(ing)?|intern(ed|ing|ship)?|studying|class of|graduat\w*|i'm an? |i am an? |i work (at|in|on)|i run |i lead )/i;
const ASK = /\?|\b(would you be (open|willing|up for)|are you open|could we|can we|mind if|would it be (ok|okay|possible)|let me know if|happy to (chat|hop|connect)|worth a)\b/i;
const LOW_FRICTION = /(\bwant me to (send|share)\b|\bcan i (send|show|share)\b|\bmind if i (send|share|ask)\b|\bshould i send\b|\b(10|15|ten|fifteen|five|5|20)[- ]?(min|minute)s?\b|\bquick (chat|call|question)\b|\bopen to\b|\bworth a\b|\binterested\b|\bany (advice|tips|thoughts)\b|\bone question\b|\bmind if\b|\bshort (chat|call)\b|\bpoint me\b|\bopen to connecting\b)/i;
const BIG_ASK = /(\b(30|thirty|45|60)[- ]?(min|minute)s?\b|\b(an|one) hour\b|\brefer(ral| me)\b|\bhire me\b|\b(give|get|offer) me (a|an) (job|internship|position)\b|\bresume (is )?(attached|below)\b|\battached (is )?my resume\b|\bin person\b|\bset up a (meeting|call) this week\b|\bschedule a (meeting|call)\b)/i;
// Swap this for this: asks that make a stranger book time, vague words, and offers they have to approve.
// Opening on their LinkedIn post without engaging with anything in it is the automation-tool template.
const POST_OPENER = /^(hey |hi )?(i )?(just )?(saw|read|noticed|came across|caught) (your|the) (recent |last |latest |new )?(linkedin )?post\b/i;
const ENGAGES = /\b(you (said|wrote|mentioned|argued|pointed out|asked)|your point (about|that)|when you (said|wrote)|push back|disagree|i'd add|one thing (you|your post)|made me (try|rethink|wonder))\b/i;
const GIVES = /\b(took your advice|tried (your|what you)|you (said|mentioned|told me|recommended|suggested)|thought (of you|you'd)|reminded me of|made me think of|wanted to (tell|let) you|figured you'd|ended up|turns out|update)\b/i;
const CALL_ASK = /\b(hop|jump|get) on a (quick |short |brief )?((\d+|fifteen|thirty)[- ]?min(ute)?s? )?(call|zoom|phone call)\b|\bhave (\d+|thirty|fifteen|a few) min(ute)?s? (for|to)\b|\b(set up|schedule|book) a (quick |short )?(call|meeting|zoom)\b|\bcall this week\b/i;
const OFFER_WORK = /\b(can|could|may) i (make|do|build|put together|create|write) (you )?(a|an) (list|plan|analysis|report|deck|summary|mock|sample|project)\b/i;
const VAGUE = /\b(your (industry|space|field|organization|sector)|companies like yours|in the \w+ (industry|space)|interested in (your|the) (company|team|work|field)|your (amazing|great|impressive) (work|career|journey))\b/i;
const FORMAL_SUBJECT = /\b(proposal|partnership|opportunity|collaboration|introduction|inquiry|enquiry|request|connecting|reaching out|follow[- ]?up)\b/i;
const SPAM_SUBJECT = /(\bfree\b|\burgent\b|\bact now\b|\bguarantee|\blimited time\b|!|\$\$|100%|\bopportunity\b)/i;
const FAKE_RE = /^\s*(re|fwd?|fw)\s*:/i;
const PLACEHOLDER = /\{\{[^}]+\}\}|\[(first ?name|name|company|company name|role|title|recipient)\]|<(first ?name|name|company)>/i;
const GREETING_LINE = /^\s*(hi|hey|hello|dear|good (morning|afternoon|evening)|greetings)\b[^\n]{0,40}$/i;
const ACRONYMS = new Set(['SDR', 'BDR', 'AE', 'CEO', 'CTO', 'CFO', 'COO', 'VP', 'TAMU', 'USA', 'SAAS', 'B2B', 'B2C', 'AI', 'ML', 'API', 'CRM', 'GPA', 'MBA', 'NYC', 'LLC', 'HR', 'PM', 'Q1', 'Q2', 'Q3', 'Q4']);

const norm = (s) => (s || '').replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"');
const words = (s) => (s.match(/[A-Za-z0-9][A-Za-z0-9'&-]*/g) || []);
const countMatches = (s, re) => (s.match(re) || []).length;
const hits = (s, list) => list.filter(([re]) => re.test(s)).map(([, label]) => label);
const swapsFor = (s, list) => list.filter(([re, , to]) => to && re.test(s)).map(([, from, to]) => ({ from, to }));
const contentTokens = (s) => words(norm(s).toLowerCase()).filter((w) => w.length >= 4 && !STOP.has(w));
const includesWord = (hay, needle) => {
  if (!needle) return false;
  const n = needle.trim().toLowerCase().replace(/[^a-z0-9& ]/g, '');
  if (n.length < 2) return false;
  return new RegExp('\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(hay);
};

// ---- Fact check: catch specific claims about the recipient that you can't back up ----
const GENERIC = new Set(('saw noticed read post posts congrats congratulations recently recent launch launched loved enjoyed watched ' +
  'listened heard about your really great interesting team teams junior senior student texas aggie aggies internship internships ' +
  'sales call minute minutes week next open quick chat love curious made difference hear last month year just huge big '+
  'awesome cool fun nice thought thoughts share shared sharing work working role roles company everything something stuck part').split(' '));
const KNOWN_PROPER = new Set(['I', 'A&M', 'Texas', 'Aggie', 'Aggies', 'SDR', 'SDRs', 'BDR', 'AE', 'AEs', 'LinkedIn', 'Congrats', 'Saw', 'Hi', 'Hey',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December', 'Summer', 'Fall', 'Spring', 'Winter', 'AI', 'Google', 'Gmail', 'Zoom']);
const stem = (w) => w.toLowerCase().replace(/[^a-z0-9&]/g, '').slice(0, 5);
const numbersIn = (s) => (s.replace(/\b\d+[- ]?(min|mins|minute|minutes)\b/gi, '').match(/\d+(?:\.\d+)?/g) || []);

const CLAIM = /^(saw|noticed|read|watched|caught|heard|loved|enjoyed|congrat)|\bi (just )?(saw|noticed|read|watched|caught|heard|loved|enjoyed)\b|\bcongrat|\byour (recent )?(post|article|talk|podcast|interview|panel|launch|promotion|new role|keynote|comment|video|thread|newsletter|book)\b|\brecently\b|\bjust (joined|launched|announced|raised|opened|expanded|hired|posted)\b/i;

export function factCheck(body, ctx = {}) {
  const evidence = [ctx.notes, ctx.name, ctx.company, ctx.role, ctx.work, ctx.about, ...(ctx.facts || [])].filter(Boolean).join(' \n ');
  if (!evidence.trim() || !(ctx.notes || (ctx.facts && ctx.facts.length) || ctx.work)) return { active: false, claims: [], unsupported: [] };
  const evStems = new Set(words(norm(evidence)).map(stem));
  const evLower = norm(evidence).toLowerCase();
  const evNums = new Set(numbersIn(evidence));
  const claims = [];
  const sentences = splitSentences(norm(body));
  for (const s of sentences) {
    // A number only counts as a claim about them when it sits in a clause about them ("you hired 6"), not "I booked 2".
    const youClauses = s.split(/[,;]|\s(?:and|but|so)\s/i).filter((c) => /\b(you|your|you've|you're)\b/i.test(c) && !/\b(i|i'm|i've|my)\b/i.test(c));
    const claimLike = CLAIM.test(s) || (ctx.company && includesWord(s, ctx.company) && /\b(just|recently|new|launch\w*|raised|opened|hiring|announced|series)\b/i.test(s));
    const numClaim = youClauses.some((c) => numbersIn(c).length);
    if (!claimLike && !numClaim) continue;
    const reasons = [];
    const nums = (claimLike ? numbersIn(s) : youClauses.flatMap(numbersIn)).filter((n) => !evNums.has(n));
    if (nums.length) reasons.push(`the number ${nums[0]}`);
    const propers = (s.match(/(?<!^)(?<![.!?]\s)\b[A-Z][A-Za-z0-9&.'-]+/g) || [])
      .map((w) => w.replace(/[.,;:!?]+$/, '').replace(/'s$/, ''))
      .filter((w) => w.length > 1 && !/^I'/.test(w) && !KNOWN_PROPER.has(w) && !evLower.includes(w.toLowerCase()));
    if (propers.length) reasons.push(`"${propers[0]}"`);
    const specific = contentTokens(s).filter((t) => !GENERIC.has(t));
    const hit = specific.filter((t) => evStems.has(stem(t)));
    if (!reasons.length && !/\?\s*$/.test(s) && specific.length >= 2 && hit.length === 0) reasons.push('none of its details');
    claims.push({ sentence: s, ok: !reasons.length, reasons });
  }
  return { active: true, claims, unsupported: claims.filter((c) => !c.ok) };
}

function splitSentences(s) {
  return s.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => words(x).length > 0);
}

/**
 * analyze(body, { subject, channel, ctx: {name, company, role, notes}, noteLimit })
 * returns { total, grade, verdict, categories[], fixes[], features{}, stats{} }
 */
// The last sentence of a message, for closers.
export const lastSentence = (t) => String(t || '').trim().split(/(?<=[.!?])\s+/).filter(Boolean).pop() || '';
// "Would love to connect", "let's connect", "hope to connect"... but not "connect you with".
export const CONNECT_CLOSER = /\b(would love|i'd love|i would love|love|let's|lets|hope|hoping|looking forward|keen|happy|glad)( to)? (stay )?connect(ing)?\b(?!\s+(you|them|him|her|us)\b)/i;

export function analyze(rawBody, opts = {}) {
  const channel = CHANNELS[opts.channel] ? opts.channel : 'email';
  const ctx = opts.ctx || {};
  const noteLimit = opts.noteLimit || DEFAULT_OPTS.noteLimit;
  const body = norm(rawBody).trim();
  const subject = norm(opts.subject).trim();
  const isEmail = channel === 'email';
  const isNote = channel === 'linkedin_note';
  const goal = GOALS[opts.goal] ? opts.goal : 'cold';

  if (!body) {
    return { total: 0, grade: '-', verdict: 'Paste or write a message to grade it.', categories: [], fixes: [], features: {}, stats: { words: 0, chars: 0 }, empty: true };
  }

  const lines = body.split('\n');
  const greeting = GREETING_LINE.test(lines[0]) ? lines[0] : '';
  const main = greeting ? lines.slice(1).join('\n').trim() : body;
  const wordList = words(body);
  const wc = wordList.length;
  const chars = rawBody.trim().length;
  const sentences = splitSentences(main);
  const firstSentence = sentences[0] || '';
  const lastTwo = sentences.slice(-2).join(' ');
  const paragraphs = main.split(/\n\s*\n/).map((p) => words(p).length);
  const questions = countMatches(body, /\?/g);
  const you = countMatches(body, /\b(you|your|yours|you're|you've|you'll|you'd|yourself)\b/gi);
  const me = countMatches(body, /\b(i|me|my|mine|i'm|i've|i'd|i'll|myself)\b/gi);
  const links = countMatches(body, /https?:\/\/|www\./gi);
  const exclaims = countMatches(body, /!/g);
  const emojis = countMatches(body, /\p{Extended_Pictographic}/gu);
  const capsWords = wordList.filter((w) => w.length >= 4 && w === w.toUpperCase() && /[A-Z]/.test(w) && !ACRONYMS.has(w));
  const cliches = hits(body, CLICHES);
  const swaps = swapsFor(body, CLICHES);
  const callAsk = CALL_ASK.test(body);
  const offerWork = OFFER_WORK.test(body);
  const vague = (VAGUE.exec(body) || [])[0] || '';
  const aiTells = hits(rawBody.replace(/[‘’]/g, "'"), AI_TELLS);
  const placeholder = PLACEHOLDER.test(body) || PLACEHOLDER.test(subject);
  const brackets = (body.match(/\[[^\]\n]{2,60}\]/g) || []);

  const firstName = (ctx.name || '').trim().split(/\s+/)[0];
  const greetName = /^\s*(?:[Hh]i|[Hh]ey|[Hh]ello|[Dd]ear|[Gg]ood (?:morning|afternoon|evening))[,]?\s+([A-Z][a-z]+)/.exec(greeting || lines[0]);
  const usesName = firstName ? includesWord(body, firstName) : !!(greetName && !/^(there|all|team|everyone|sir|madam|folks)$/i.test(greetName[1]));
  const companyKnown = !!(ctx.company || '').trim();
  const companyWord = (ctx.company || '').trim().split(/\s+/).filter((w) => w.length >= 3)[0] || (ctx.company || '').trim();
  const mentionsCompany = companyKnown && (includesWord(body, ctx.company) || includesWord(body, companyWord));
  const engages = ENGAGES.test(body);
  const hook = (HOOK.test(body) || engages) && !cliches.includes('"Loved your post"-style compliments');
  const postOpener = POST_OPENER.test(firstSentence) && !engages;
  const commonGround = COMMON_GROUND.test(body);
  const noteTokens = new Set(contentTokens(ctx.notes || ''));
  const bodyTokens = new Set(contentTokens(body));
  const noteOverlap = [...noteTokens].filter((t) => bodyTokens.has(t)).length;
  const hasAsk = ASK.test(body);
  const lowFriction = LOW_FRICTION.test(body);
  const bigAsk = BIG_ASK.test(body);
  const askAtEnd = ASK.test(lastTwo);
  const cred = CRED.test(body);
  const opensWithI = /^(i|my|i'm|i am)\b/i.test(firstSentence);
  const avgSentence = sentences.length ? wordList.length / sentences.length : wc;
  const longestPara = Math.max(0, ...paragraphs);
  const subjectWords = words(subject).length;
  const fc = factCheck(body, ctx);

  const categories = [];
  const add = (key, label, max, fn) => {
    const notes = [];
    let score = 0;
    const good = (text, pts = 0) => { score += pts; notes.push({ type: 'good', text }); };
    const bad = (text, lost, pts = 0) => { score += pts; notes.push({ type: 'bad', text, lost }); };
    const tip = (text, pts = 0, lost = 0) => { score += pts; notes.push({ type: 'tip', text, lost }); };
    const override = fn(good, bad, tip);
    if (typeof override === 'number') score = override;
    categories.push({ key, label, max, score: Math.max(0, Math.min(max, Math.round(score))), notes });
  };

  // Weights per channel. Connection notes lean harder on personalization and tone.
  const W = isNote
    ? { pers: 30, ask: 20, len: 15, focus: 10, clar: 5, tone: 20, subj: 0 }
    : { pers: 25, ask: 20, len: 15, focus: 10, clar: 10, tone: 15, subj: isEmail ? 5 : 0 };
  if (!isEmail && !isNote) { W.tone += 5; }

  add('personalization', 'Personalization', W.pers, (good, bad, tip) => {
    const k = W.pers / 25;
    if (placeholder) { bad('Unfilled template placeholder like {{first_name}} or [Company]. This gets deleted on sight.', W.pers); return; }
    if (brackets.length) bad(`Fill in ${brackets.slice(0, 2).join(' and ')} with a real detail before sending.`, 10 * k, -10 * k);
    for (const c of fc.unsupported.slice(0, 3)) bad(`Can't verify "${c.sentence.length > 70 ? c.sentence.slice(0, 67) + '...' : c.sentence}": ${c.reasons[0]} isn't in your notes or checked facts. Fix it or add the source.`, 12, -8 * k);
    if (fc.active && fc.claims.length && !fc.unsupported.length) good('Every specific detail about them matches your notes or checked facts.');
    if (usesName) good('Uses their name.', 5 * k);
    else bad(firstName ? `Doesn't use ${firstName}'s name.` : 'No name in the greeting. "Hi there" reads like a mass send.', 5 * k);
    const known = goal === 'checkin' || goal === 'thanks' || goal === 'reply';
    if (companyKnown && known && !mentionsCompany) good('They know where they work. No need to name it in a check-in.', 5 * k);
    else if (companyKnown) {
      if (mentionsCompany) good(`Mentions ${ctx.company}.`, 5 * k);
      else bad(`Doesn't mention ${ctx.company}. Name their company so it can't be a copy-paste.`, 5 * k);
    } else tip('Add their company under Recipient so I can check you mention it.', 2 * k, 3 * k);
    if (goal === 'reply') good('Answers their message, so it doesn\'t need a cold hook.', 10 * k);
    else if (hook) good('Has a specific reason for reaching out (a post, a launch, a new role).', 10 * k);
    else if (goal === 'thanks' || goal === 'referral' || goal === 'checkin') good('Builds on your earlier conversation instead of needing a cold hook.', 10 * k);
    else if (goal === 'follow_up') tip('Add one new thing they haven\'t heard from you yet: a fresh post of theirs, a result, a sharper question.', 6 * k, 4 * k);
    else bad('No specific reason for picking them. Lead with a question about their work, shared background, or something you made for them.', 10 * k);
    if (goal === 'checkin' && /\b(just )?(checking in|touching base|wanted to (check in|say hi|catch up))\b/i.test(body) && !GIVES.test(body)) bad('A check-in with nothing in it gives them nothing to reply to. Lead with something real: an update, a win, something that made you think of them.', 6, -6);
    if (postOpener) bad('"Saw your post about..." is the opener every automation tool writes. Either respond to one specific point in it ("You said X. In my...") or skip it and ask about their work.', 4, -4);
    if (vague) bad(`"${vague}" is vague. Name the exact thing ("how your team ramps new SDRs", not "your industry").`, 3 * k, -3 * k);
    if (noteOverlap >= 1) good('Uses a detail from your notes about them.', 5 * k);
    else if (commonGround) good('Points to common ground (school, club, hometown).', 5 * k);
    else if (noteTokens.size) bad('None of your notes about them made it into the message.', 5 * k);
    else tip('Mention something you share with them (your school, a club, a hometown) if it\'s true.', 0, 5 * k);
  });

  add('ask', 'The ask', W.ask, (good, bad, tip) => {
    if (goal === 'thanks') {
      if (bigAsk) { bad('A thank-you that turns into a big ask feels transactional. Save the ask for a later message.', 10, 10); return; }
      good('No ask needed in a thank-you.', 16);
      if (/\b(will|going to|plan to|i'll|tried|started)\b/i.test(body)) good('Says what you\'ll do with their advice.', 4);
      else tip('Say what you\'ll do with their advice. It shows you listened.', 0, 4);
      return;
    }
    if (goal === 'checkin') {
      const careerAsk = /\b(referr\w*|refer me|(any|open|available) (jobs?|roles?|positions?|spots?)|openings?|hiring|resume|new[- ]grad (roles?|positions?|jobs?|program)|apply|put in a (good )?word)\b/i.test(body);
      if (careerAsk) bad('This is a check-in, so keep it about them and the two of you. Save job asks for their own message. Coldbrew reminds you before recruiting season.', 10, 4);
      else good('No ask. It reads like a friend, not a networking move.', 12);
      if (GIVES.test(body)) good('Gives them something: an update on their advice, a win, or something you thought of them for.', 5);
      else tip('Give before you ask: tell them how their advice played out, or send something that made you think of them.', 0, 5);
      if (/\?/.test(body)) good('Asks about them, so it\'s easy to reply.', 3);
      else tip('Add one easy question about them (how the launch went, how their team is doing).', 0, 3);
      return;
    }
    if (goal === 'reply') {
      if (bigAsk && !/\b(time|times|calendar|tuesday|wednesday|thursday|friday|monday|works)\b/i.test(body)) tip('Answer them first. A big new ask in a reply can wait for the next message.', 12, 4);
      else good('Keeps the conversation going without a big new ask.', 12);
      if (hasAsk) good('Ends with an easy next step.', 8);
      else tip('End with one easy next step, like confirming a time or a short question.', 4, 4);
      return;
    }
    const big = bigAsk && !(goal === 'referral' && /\brefer(ral| me)?\b/i.test(body));
    if (goal === 'referral') {
      if (/\b(blurb|summary|forward|link|job id|req|posting)\b/i.test(body)) good('Makes the referral easy (a blurb, a link, or the exact posting).', 0);
      else tip('Make the referral easy: include the job link and offer a short blurb they can forward.', 0, 0);
    }
    if (hasAsk) good('Has a clear ask.', 8);
    else bad('No clear ask. End with one question they can answer in a sentence.', 8);
    const interestGoal = goal === 'cold' || goal === 'recruiter' || goal === 'follow_up';
    if (callAsk && interestGoal) bad('Asking a stranger to get on a call is a big first step. Ask something they can answer right here: "Mind if I send 2 quick questions?" or, if you made something for them, "Want me to send it over?"', 4, -4);
    else if (callAsk && goal === 'coffee' && /\bthis week\b|\b(30|thirty)[- ]?min/i.test(body)) tip('Give them room: "sometime in the next few weeks" and 15 minutes, not "30 mins this week."', 0, 2);
    if (offerWork) tip('Don\'t ask permission to make something. Make it first, then offer it: "I put together [a 1-page list of 10 Austin accounts for your team]. Want me to send it?"', -2, 2);
    if (big) bad('The ask is big for a first message (a 30+ minute call, a referral, a job). Ask for advice or 15 minutes first.', 6);
    else if (lowFriction && !(callAsk && interestGoal)) good('The ask is low-friction and easy to say yes to.', 6);
    else if (hasAsk) tip('Make the ask smaller and more specific, like "open to a 15-minute call next week?"', 3, 3);
    else bad('Nothing easy to say yes to.', 6);
    if (questions <= 2) good(questions ? 'Sticks to one or two questions.' : 'Not cluttered with questions.', 4);
    else bad(`${questions} questions. Pick the one you care about most.`, 4);
    if (hasAsk && askAtEnd) good('The ask comes at the end, where people look for it.', 2);
    else if (hasAsk) tip('Move the ask to the last line.', 0, 2);
    // "Would love to connect" at the end of a connection request says what the request already says.
    if (isNote && CONNECT_CLOSER.test(lastSentence(body))) bad('Ends with "would love to connect", which the request already says, and everyone writes it. Use those words on something they\'d answer: a real question ("Do you still draft posts by hand?"), what you\'ll do next, or just stop after your reason.', 4, -4);
  });

  add('length', isNote ? 'Length (character limit)' : 'Length', W.len, (good, bad, tip) => {
    if (isNote) {
      if (chars > noteLimit) bad(`${chars} characters. LinkedIn caps connection notes at ${noteLimit}, so it will be cut off.`, 15);
      else if (chars < 60) tip(`${chars} characters is very short. Add the reason you're connecting.`, 8, 7);
      else good(`${chars}/${noteLimit} characters. Fits the limit.`, 15);
      return;
    }
    const [lo, hi, max] = goal === 'reply' ? [5, 80, 140] : goal === 'checkin' ? [20, 100, 160] : isEmail ? [50, 125, 200] : [30, 100, 160];
    if (wc >= lo && wc <= hi) good(`${wc} words. Right in the ${lo} to ${hi} word sweet spot.`, 15);
    else if (wc < lo / 2) bad(`${wc} words is too thin to give them a reason to reply.`, 10, 5);
    else if (wc < lo) tip(`${wc} words. A touch short; one more specific line could help.`, 11, 4);
    else if (wc <= hi + 50) bad(`${wc} words. Cut to under ${hi}; most replies come from short messages.`, 5, 10);
    else if (wc <= max + 50) bad(`${wc} words. That's long for a cold message. Aim for under ${hi}.`, 10, 5);
    else bad(`${wc} words. Most people won't read this much from a stranger. Aim for under ${hi}.`, 15);
  });

  add('focus', 'About them, not you', W.focus, (good, bad, tip) => {
    let s;
    // A check-in or thank-you is partly your own update, so it can lean on "I" more.
    const ratio = Math.min(1, (you + me ? you / (you + me) : 0.5) + (goal === 'checkin' || goal === 'thanks' ? 0.2 : 0));
    if (you + me === 0) { s = 6; tip('Talk to them directly with "you" and "your".', 0, 4); }
    else if (ratio >= 0.5) { s = 10; good(`"You/your" ${you} times vs. "I/me/my" ${me}. Reader-focused.`); }
    else if (ratio >= 0.35) { s = 7; tip(`"I/me/my" ${me} times vs. "you/your" ${you}. Flip a sentence or two to be about them.`, 0, 3); }
    else if (ratio >= 0.2) { s = 4; bad(`Mostly about you: "I/me/my" ${me} times vs. "you/your" ${you}.`, 6); }
    else { s = 1; bad(`Almost all about you: "I/me/my" ${me} times vs. "you/your" ${you}.`, 9); }
    if (opensWithI) { s -= 3; bad('Opens with "I" or "My". Lead with them instead.', 3); }
    return s;
  });

  add('clarity', 'Clarity', W.clar, (good, bad, tip) => {
    const k = W.clar / 10;
    if (avgSentence <= 18) good('Short, readable sentences.', 4 * k);
    else if (avgSentence <= 25) tip(`Sentences average ${Math.round(avgSentence)} words. Break up the long ones.`, 2 * k, 2 * k);
    else bad(`Sentences average ${Math.round(avgSentence)} words. Hard to skim on a phone.`, 4 * k);
    if (longestPara <= 60 || isNote) good('No walls of text.', 2 * k);
    else bad(`One paragraph is ${longestPara} words. Split it so it skims on a phone.`, 2 * k);
    if (links <= 1) good(links ? 'One link, fine.' : 'No links, which helps deliverability.', 2 * k);
    else bad(`${links} links. More than one link looks like marketing and hurts deliverability.`, 2 * k);
    if (cred || goal === 'checkin' || goal === 'thanks' || goal === 'reply') good(cred ? 'Says who you are in a line.' : 'They already know who you are.', 2 * k);
    else tip('Add one line on who you are (e.g., "I\'m a junior at [your school] studying...").', 0, 2 * k);
  });

  add('tone', 'Sounds human', W.tone, (good, bad, tip) => {
    let s = W.tone;
    for (const c of cliches) {
      const sw = swaps.find((x) => x.from === c);
      s -= 4; bad(sw ? `Swap ${c} for ${sw.to}` : `Cliché: ${c}. Cut it or say it plainly.`, 4);
    }
    for (const a of aiTells) { s -= 3; bad(`Reads as AI-written: ${a}.`, 3); }
    if (capsWords.length) { s -= Math.min(4, 2 * capsWords.length); bad(`ALL CAPS (${capsWords.slice(0, 3).join(', ')}) reads as shouting.`, Math.min(4, 2 * capsWords.length)); }
    if (exclaims > 1) { s -= 2; bad(`${exclaims} exclamation points. Keep it to one at most.`, 2); }
    if (emojis > 1) { s -= 1; tip('Skip the emojis in cold outreach.', 0, 1); }
    if (!cliches.length && !aiTells.length && !capsWords.length && exclaims <= 1) good('No clichés or AI tells. Sounds like a person.', 0);
    return s;
  });

  if (W.subj) {
    add('subject', 'Subject line', W.subj, (good, bad) => {
      if (!subject) { bad('No subject line.', 5); return; }
      if (subjectWords <= 6) good(`"${subject}" is short (${subjectWords} words).`, 2);
      else if (subjectWords <= 9) bad(`Subject is ${subjectWords} words. Two to four words opens best.`, 1, 1);
      else bad(`Subject is ${subjectWords} words. Two to four words opens best.`, 2);
      if (FAKE_RE.test(subject) && goal !== 'follow_up' && goal !== 'thanks' && goal !== 'referral' && goal !== 'checkin' && goal !== 'reply') bad('Fake "Re:" or "Fwd:" subject. It burns trust the moment they open it.', 1);
      else good('No fake "Re:".', 1);
      const titleCase = subjectWords >= 3 && words(subject).filter((w) => /^[A-Z][a-z]/.test(w)).length >= Math.max(3, subjectWords - 1);
      if (SPAM_SUBJECT.test(subject) || /[A-Z]{5,}/.test(subject)) bad('Subject has spammy words, caps, or "!". Keep it plain, like a note from a coworker.', 2);
      else if (FORMAL_SUBJECT.test(subject) || titleCase) bad(`Swap "${subject}" for a plain lowercase question, like "sdr ramp question". Formal Title Case subjects read like a pitch.`, 2);
      else good('Plain and non-salesy.', 2);
    });
  }

  // A message stuffed with clichés, AI tells, caps, or !!! reads as spam no matter
  // how well it does elsewhere, so cap the total.
  const redFlags = cliches.length + aiTells.length + (capsWords.length ? 1 : 0) + (exclaims > 2 ? 1 : 0);
  const factCap = fc.unsupported.length || brackets.length ? 69 : 100;
  const cap = Math.min(redFlags >= 4 ? 59 : redFlags >= 3 ? 69 : 100, factCap);
  const rawTotal = Math.round(categories.reduce((a, c) => a + c.score, 0));
  const total = Math.min(rawTotal, cap);
  const grade = total >= 90 ? 'A' : total >= 80 ? 'B' : total >= 70 ? 'C' : total >= 60 ? 'D' : 'F';
  const verdict = rawTotal > cap && factCap === cap && (fc.unsupported.length || brackets.length)
    ? `Capped at ${cap}: ${fc.unsupported.length ? 'it makes a claim about them you haven\'t verified' : 'it still has [brackets] to fill in'}. A wrong fact kills the reply.`
    : rawTotal > cap ? `Capped at ${cap}: ${redFlags} spam signals (clichés, AI phrasing, caps, or !!!) make this read like a mass send.`
    : total >= 90 ? 'Ready to send.' : total >= 80 ? 'Strong. A couple of tweaks and it\'s ready.'
    : total >= 70 ? 'Decent, but fix the top issues first.' : total >= 60 ? 'Likely ignored as is. Fix the top issues.'
      : 'Rewrite this one before sending.';

  const fixes = categories.flatMap((c) => c.notes.filter((n) => n.type !== 'good' && n.lost > 0).map((n) => ({ ...n, category: c.label })))
    .sort((a, b) => (b.lost + (/^Swap /.test(b.text) ? 3 : 0)) - (a.lost + (/^Swap /.test(a.text) ? 3 : 0))).slice(0, 3);

  const features = {
    short: isNote ? chars <= 200 : wc < 75,
    long: isNote ? chars > 260 : wc > 150,
    hook,
    usesName,
    mentionsCompany,
    commonGround,
    lowFriction: lowFriction && !bigAsk,
    bigAsk,
    noAsk: !hasAsk,
    clean: !cliches.length && !aiTells.length,
    opensWithI,
    hasLink: links > 0,
    youFocused: you + me > 0 && you / (you + me) >= 0.5,
    saysWhoYouAre: cred,
    verified: fc.active && fc.claims.length > 0 && !fc.unsupported.length,
    questionEnd: /\?\s*$/.test((sentences[sentences.length - 1] || '').replace(/\s*(thanks|best|cheers|thank you)[\s\S]*$/i, '').trim()) || /\?/.test(lastTwo),
    shortSubject: isEmail && subjectWords >= 1 && subjectWords <= 4,
    callAsk,
    interestAsk: /\bwant me to (send|share)\b|\bcan i (send|show|share)\b|\bmind if i (send|share|ask)\b|\bshould i send\b/i.test(body),
  };

  return {
    total, grade, verdict, categories, fixes, features, channel, goal, factCheck: fc,
    stats: { words: wc, chars, sentences: sentences.length, questions, you, me, links, noteLimit },
  };
}

export const FEATURE_LABELS = {
  short: 'Short message',
  long: 'Long message',
  hook: 'Specific hook (post, launch, new role)',
  usesName: 'Uses their name',
  mentionsCompany: 'Mentions their company',
  commonGround: 'Common ground (school, club)',
  lowFriction: 'Small, easy ask',
  bigAsk: 'Big ask (30+ min, referral, job)',
  noAsk: 'No clear ask',
  clean: 'No clichés or AI tells',
  opensWithI: 'Opens with "I" or "My"',
  hasLink: 'Includes a link',
  youFocused: 'More "you" than "I"',
  saysWhoYouAre: 'Says who you are',
  questionEnd: 'Ends on a question',
  shortSubject: 'Subject of 1 to 4 words',
  verified: 'Details verified against notes',
  followedUp: 'Sent at least one follow-up',
  callAsk: 'Asks to hop on a call',
  interestAsk: 'Interest ask ("want me to send...?")',
};

// The swap sheet, for the AI prompts and the Settings reference card.
export const SWAPS = [
  ['Internship Opportunity Inquiry (subject)', 'sdr ramp question'],
  ['My name is [you] and...', 'Sarah, noticed that...'],
  ['I hope all is well', 'Quick question about how your team [does one specific thing]...'],
  ['I wanted to reach out because', 'Quick question about [their work]: ...'],
  ['Loved your last LinkedIn post!', 'You said [point]. In my [class / job] I saw... (respond, don\'t praise)'],
  ['Saw your post about [topic]. (and nothing else)', 'Skip it, or reply to one specific point in it'],
  ["I'd be a great fit for your team", "I read your team's [write-up / project] and..."],
  ["I'm interested in your industry", "I'm curious how your team ramps new SDRs"],
  ['Have 30 mins for a call this week?', 'Open to 15 minutes sometime this month?'],
  ['Can we hop on a quick call?', 'Mind if I send 2 quick questions?'],
  ['Can I make you a prospect list?', 'I made you a 1-page prospect list. Want it?'],
];
export const SWAP_GUIDE = 'Swap this for this: ' + SWAPS.map(([a, b]) => `"${a}" -> "${b}"`).join('; ') +
  '. The sender is a student asking for advice, a chat, or a job, not selling anything: never write sales-pitch language (no "we", no product, no "how we did it", no ROI). Never open by complimenting their LinkedIn post or saying you loved what they wrote: it reads like an automation tool scraped their profile. If you use something they posted, respond to one specific point in it (agree with a reason, push back, or ask about it), and never just say you saw it. Plain lowercase subject, open on them not on you, name the exact thing about them, and on a first touch prefer a question they can answer in the thread to asking for a call, unless the goal is a coffee chat.';
