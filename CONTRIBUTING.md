# Contributing to Coldbrew

Thanks for helping. Coldbrew is a small project kept simple on purpose, so anyone can fix it.

## Found a bug?

Open an issue (Settings › Help › Report on GitHub does this for you). Say what you did, what you expected, and what happened, plus your browser and Coldbrew version. **Never paste anyone's private messages or personal details.** Replace names with placeholders.

LinkedIn changes its pages often. If the weekly count says it couldn't read a page, that report is the most useful thing you can send.

## Making a change

- No build step. Plain ES modules in `src/`, the page in `app.html` and `app.css`, content scripts in `content.js` and `linkedin-watch.js`.
- Load the folder unpacked in Chrome or Brave (`chrome://extensions` › Developer mode › Load unpacked). Open `app.html` directly in a browser to try the app with local storage instead of extension storage.
- Run `npm test` (Node 20+) before you open a pull request. Logic that can be tested without a browser lives in pure functions (`grader.js`, `stats.js`, `network.js`, `watch.js`, `linkedin.js`, `banned.js`), with tests in `tests/`.

## Rules every change keeps

1. **Nothing leaves the computer** except a request to the AI provider the person picked, when they click a button. No analytics, no tracking, no servers.
2. **Never send anything for the person.** Insert into page is fine; clicking Send is not.
3. **Not a scraper.** Only read pages the person opened. No background fetching, auto-scrolling, or clicking.
4. **Never invent facts.** Any AI output that states a fact must be traceable to the person's own input or a page they chose.
5. **AI keys never go in backups or exports.**
6. **Every rule has a reason.** A new grading rule needs a line in EVIDENCE.md saying how strong the evidence is.
7. **Plain words, honest labels.** No marketing language in the app. If a number is an estimate, say so.
8. **Usable by everyone.** Keyboard reachable, visible focus, respects reduced motion, works at the Larger text size.

## Upkeep

- When a rule or the default AI model changes, re-run the practice set (about 20 messages with the grade each should get) and note the result in the pull request.
- When LinkedIn changes a page, update the matching reader in `linkedin-watch.js` and its test in `tests/watch.test.mjs`.
- English only for now.
