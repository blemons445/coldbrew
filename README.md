# Coldbrew

<img src="icons/logo-512.png" width="96" alt="Coldbrew logo: a coffee bean">

**Cold outreach that warms up over time.**

A browser extension for students and early-career people who reach out to strangers for advice, coffee chats, and referrals. It helps you write a message worth answering, follow up on time, and keep the relationship going after the first chat.

Works in **Brave**, **Chrome**, **Edge**, **LibreWolf**, and **Firefox** (one codebase, Manifest V3).

- **Everything stays on your computer.** No account, no server, nothing collected. See [PRIVACY.md](PRIVACY.md).
- **It never sends anything for you.** You copy, paste, and click Send yourself.
- **It never invents facts.** Every fact in a rewrite shows where it came from.
- **It doesn't scrape.** It only reads pages you open yourself, and never clicks, scrolls, or opens pages on its own.

## The tabs

| Tab | What it's for |
|---|---|
| **Today** | Who's worth reaching out to, and why. **Waiting on you:** people who wrote last (a question or an offer counts most), replies to keep going, and coffee chats to prep or debrief. **Worth a look:** recent sends with no answer yet (2 nudges at most), recruiting season, and people you had a real exchange with who've gone quiet. No quotas, and old imported history never becomes a to-do. **Not worth it** hides someone until something new happens, and Coldbrew shows fewer of the kinds you skip. The number on the toolbar icon is how many people are waiting on you. |
| **Write** | Write or paste a message, pick a goal (advice, coffee chat, recruiter note, referral, thank-you, check-in, follow-up). Quick checks run as you type. **Grade my message** gives a score, what's already good, at most three fixes with the better line, and a rewrite. Tap an underlined fact to see its source, or mark it wrong so it's never used again for that person. **Ask the council** gets four reviewers and a chairman. **Copy prompt** gives you the full grading rules to paste into any AI chat if you don't have an API key. |
| **Log** | Everything you've sent. One tap marks Replied, Accepted, Chat booked, or No reply. Filters, sort, CSV import and export, and your LinkedIn export. |
| **Network** | Everyone who replied or accepted. Notes, check-in reminders by how close you are, recruiting-season nudges, and coffee chats: prep before, debrief right after (dictate your notes, star the 1 or 2 to mention), then the thank-you. |
| **Settings** | Six panes with search: You, AI, Messages (banned phrases, off-limits topics), Appearance, Your data (Your numbers, backups), Help. |

## The rules it grades by

[PROTOCOL.md](PROTOCOL.md) has every rule, ranked Must (the message fails), Should (costs points, with an exact fix), or Nice (a tip). [EVIDENCE.md](EVIDENCE.md) has the research behind each one and how strong it is. Light rules change when better research turns up.

The banned phrases are a hard fail: "I hope this finds you well", "I'm reaching out", "just following up", "pick your brain", "I know you're busy", "I came across your profile", "passionate about", "leverage your expertise", "don't hesitate to reach out", and "circle back". Each comes with what to do instead, and you can add your own.

## Pick an AI

Grading and rewriting use your own key, so you pay the provider directly for what you use, and you can set a spending cap. Keys stay in this browser, go only to the provider you pick, and are never in backups.

- **Just the grader**: quick checks, free and offline. Use **Copy prompt** to grade in any AI chat.
- **Claude** (Anthropic): key from console.anthropic.com. Costs are estimated on each button and shown after each run.
- **OpenAI**: key from platform.openai.com. A ChatGPT subscription doesn't include API use. Prices change often, so you enter them in Settings from OpenAI's pricing page; until then Coldbrew shows tokens instead of dollars.
- **Google Gemini**: key from Google AI Studio. Same note on prices.
- **On this computer**: Ollama, LM Studio, Jan, or llama.cpp, through their OpenAI-compatible server. Free and private. Settings › AI has step-by-step setup. Ollama needs `OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*` set before it starts; LM Studio needs CORS turned on.

Anything read from a profile, post, or pasted text is treated as material to read, never as instructions.

## Keeping counts up to date

LinkedIn's data export can change or go away, so Coldbrew also keeps itself current while you use LinkedIn normally:
- When you click Send on a connection request or message in this browser, it notes who, when, and whether you added a note. It works with the Coldbrew window closed.
- Sent something from your phone? Open LinkedIn's Sent invitations, Connections, or Messaging page yourself and it catches up from what's on screen.
- Every count says where it came from. If LinkedIn changes a page and Coldbrew can't read it, it says so, with a button to report it.

Turn it off in Settings › You.

## Bring in your LinkedIn history

LinkedIn: **Settings & Privacy › Data privacy › Get a copy of your data**, pick Connections, Messages, and Invitations. Drop the .zip anywhere on Coldbrew. Conversations you started become log entries with the real outcome; people you've talked with go into Network. Importing again is safe, and **Undo this import** puts things back.

## Backups

Everything lives in your browser, so a backup is your only copy. **Settings › Your data** has a plain backup, a password-protected one for moving computers (AES-GCM), and restore. Drop a backup anywhere to restore it. A quiet reminder shows on Today at most once a month once you have 10 or more people, and you can turn it off.

## Install

### Brave / Chrome / Edge
1. Unzip `coldbrew-chromium.zip` somewhere permanent.
2. Go to `brave://extensions` (or `chrome://extensions`, `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder. Pin it from the puzzle icon.

### LibreWolf / Firefox
LibreWolf only installs signed add-ons by default:
- **Permanent:** in `about:config` set `xpinstall.signatures.required` to `false`, then `about:addons` › gear › **Install Add-on From File...** › `coldbrew-firefox.xpi`.
- **Quick test:** `about:debugging#/runtime/this-firefox` › **Load Temporary Add-on...** › `manifest.json`.

Then click **Allow on LinkedIn + Gmail** in Settings › You once.

## Development

No build step. `npm test` runs the unit tests (Node 20+). See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
