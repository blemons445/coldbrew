# Coldbrew

<img src="icons/logo-512.png" width="96" alt="Coldbrew logo: a coffee bean">

**Cold outreach that warms up over time.**

**Mission:** help students with no connections turn cold messages into real conversations, and real conversations into internships and full-time offers.

What it does for you:
- **Writes messages that stand out** and sound like you, built only on facts it can quote from their profile, so nothing is made up.
- **Grades every draft** before you send it, with the fixes worth the most points.
- **Reminds you to follow up** at 3 and 7 days, where most replies come from.
- **Tracks what lands**, from first message to coffee chat, referral, interview, and offer, so you learn from your own results.

A browser extension that grades cold emails and LinkedIn messages, rewrites them, logs every send, and learns from your own reply data what actually gets answers.

Works in **Brave**, **Chrome**, **Edge**, **LibreWolf**, and **Firefox** (one codebase, Manifest V3).

## Lives on LinkedIn and Gmail

On LinkedIn and Gmail there's a small brown **Coldbrew** tab on the right edge of the page (or press **Alt+G**). It slides out the full grader next to the page:
- Open someone's LinkedIn profile and it fills in their name, role, and company, reads the profile, and finds verified facts on its own.
- Open their activity page and it adds their posts as another source.
- Move to the next profile and it switches to the new person.
- **Insert into page** puts the message straight into the LinkedIn note or Gmail draft. You still click Send yourself.

Turn the tab or the auto-research off in Settings. In LibreWolf/Firefox, click **Allow on LinkedIn + Gmail** in Settings once.

## Built for the job hunt

- **Pick a goal** above the message: advice / intro, coffee chat, recruiter or application note, referral ask, thank-you after a call, or follow-up. Grading and rewrites change with it. A thank-you isn't marked down for having no ask, and a referral ask is told to make it easy (job link, one-line pitch).
- **Follow-up reminders.** Anything with no reply after 3 days shows up in a banner on the Grade tab ("1 follow-up due") and as a count on the Log tab, then again at 7 days. Click **Write it** and the grader loads the person and their unanswered message, so the AI writes a short bump that adds something new. Logging it adds to the same thread instead of a new row. After two follow-ups it stops nagging.
- **Pipeline.** Mark outcomes past "Replied": Coffee chat, Referral, Interview, Offer. Insights shows a funnel from Contacted down to Offer and a by-goal table, so you can see which kind of outreach actually moves you toward a job.

## Swap this for this

The full rulebook is in [PROTOCOL.md](PROTOCOL.md). The big one: never open by complimenting their LinkedIn post. If you bring up something they wrote, respond to a specific point in it.

The grader catches the phrases that get cold messages ignored and tells you what to write instead. The full list is in **Settings > Swap this for this**, and the AI rewrites follow it too.

| Swap this | For this |
|---|---|
| Internship Opportunity Inquiry (subject) | sdr ramp question |
| My name is Bruce and... | Sarah, noticed that... |
| I hope all is well | Quick question about how your team [does one specific thing]... |
| I wanted to reach out because | Quick question about [their work]: ... |
| Loved your last LinkedIn post! | You said [point]. In my [class / job] I saw... (respond, don't praise) |
| Saw your post about [topic]. (and nothing else) | Skip it, or reply to one specific point in it |
| I'd be a great fit for your team | I read your team's [write-up / project] and... |
| I'm interested in your industry | I'm curious how your team ramps new SDRs |
| Have 30 mins for a call this week? | Open to 15 minutes sometime this month? |
| Can we hop on a quick call? | Mind if I send 2 quick questions? |
| Can I make you a prospect list? | I made you a 1-page prospect list. Want it? |

On a coffee-chat message, asking for a short call is the point, so it isn't marked down.

## Keep warm

Getting a reply is the start. The **Network** tab holds everyone who wrote back (and anyone you add by hand, like a career fair contact):
- **Notes on each person:** what you talked about, their advice, what you promised, and things to remember about them. Check-in drafts use these.
- **Check-in reminders** every 6 weeks by default, or every 3 weeks up to every 3 months per person. **We talked** logs a call or an in-person chat so the reminder resets.
- **Keep warm / check-in** goal: graded on giving, not asking. It flags "just checking in" with nothing in it, and flags job asks.
- **Recruiting-season nudge:** set the month full-time applications open at their company, and Coldbrew reminds you the month before to ask how new-grad hiring looks.
- Check-ins are stored per person and don't count as new cold sends, so your reply-rate stats stay clean.
- **Faces:** when you open someone's LinkedIn profile with Coldbrew, it saves their photo and their current company's logo, and shows them next to their name in Network and Log. Everyone else at that company gets the logo too. Anyone without a photo gets their initials. Images are shrunk to a few KB and stay on your computer. You can turn this off in Settings.

## Bring in your LinkedIn history

Request your data from LinkedIn (**Settings & Privacy > Data privacy > Get a copy of your data**, and pick the full archive or at least Messages, Connections, and Invitations). When the email arrives, open Coldbrew in full view, go to **Log**, and click **Import LinkedIn export**. Pick the .zip as is, no need to unzip it.
- Conversations **you** started become log entries, with the real outcome: replied (and when), follow-ups you sent, or no reply.
- Connection requests you sent **with a note** come in as LinkedIn notes.
- Company and role come from your connections list.
- Anyone you've had a real back-and-forth with goes into **Network**, with when you last talked.
- Group chats and messages you never answered are skipped, and so are ads, company pages, spam and drafts. Importing the same file twice adds nothing.
- **Importing a newer export is safe:** nothing already in your log is added again, and sends you already have get updated if someone replied since. **Undo this import** in the Log tab puts everything back the way it was before the last import (LinkedIn or CSV).
- Works on the raw export exactly as LinkedIn sends it: the .zip (Basic or Complete, or both at once) or the loose CSVs. It figures out which person is you from your profile, keeps names like "Jane Doe, MBA" in one piece, counts replies that were only an attachment, and doesn't double-count a connection note that later shows up as a message.
- Every imported message gets graded, so Insights can show what actually got replies before you ever used Coldbrew.


## Keeping counts up to date

Coldbrew counts your connection requests for the week against LinkedIn's limit (about 100; LinkedIn doesn't publish it, so you can change it in Settings). The count lives at the top of the Log tab.

- **Sends in this browser:** when you click Send on a connection request or a message, Coldbrew notes who it went to, when, and whether you added a note. This works even when the Coldbrew window is closed.
- **Sends from your phone:** open LinkedIn's Sent invitations page yourself and Coldbrew reads what's on screen to catch up. Connections and Messaging work the same way for accepted requests and replies.
- **Your export:** importing it also fills in requests sent before you installed Coldbrew.
- **Honest labels:** every count says where it came from and how fresh it is. If LinkedIn changes a page and Coldbrew can't read it, it says so.

It never clicks, scrolls, opens pages, or fetches anything by itself, and nothing leaves your computer. Turn it off in Settings under "Keep my counts up to date".

## What it does

| Tab | What you get |
|---|---|
| **Grade** | Paste a message or click **Grab draft from page** in Gmail or LinkedIn. You get an instant 0 to 100 score across personalization, the ask, length, "about them, not you", clarity, sounding human, and the subject line, plus the top 3 fixes worth the most points. **AI review + rewrite** gives you a rewritten version you can copy or insert straight back into Gmail/LinkedIn. |
| **Research** (on the Grade tab) | Open their LinkedIn profile, a post, or a news page about their company and click **Grab this page** (or paste text). **Find facts** pulls out usable facts, each with the exact quote it came from, and drops any fact whose quote isn't actually on the page. You tick the ones worth using. **Write versions** writes a **Funny / absurd** and a **Do the job** version (plus **Straight** if you turn it on in Settings) using only those facts. Each version is tagged with its style, so Insights shows which style gets replies. The grader flags any name, number, or event in a message that isn't in your notes or checked facts, and caps the score at 69 until you fix it. |
| **Log** | One click on **Log as sent** saves the message, recipient, score, and a version tag. Mark each one Replied / Positive / Call booked / Coffee chat / Referral / Interview / Offer / No reply / Bounced. Import and export CSV (opens in Excel or Google Sheets). |
| **Insights** | Your reply rate by grader score, and which traits get replies for *you* (specific hook, small ask, mentioning their company, and so on) with how strong the evidence is. After 30 sends with outcomes, the Grade tab shows a predicted reply chance for each draft based on your own data. **Copy results summary** gives you text for a LinkedIn post. |
| **Batch** | Paste or import hundreds of messages, grade them all instantly, run them through your local model, then have Claude polish the weakest ones. Export the results to CSV. |
| **Settings** | Pick the AI engine, add your API key or Ollama server, describe yourself so rewrites keep your voice. |

The rule-based grader always runs locally and costs nothing. AI is optional.

## AI engines

- **Rules only**: instant, offline, free. Score and fixes, no rewrite.
- **Local (Ollama)**: free and private. Good for big batches.
- **Claude**: your Anthropic API key. Best rewrites. Default model is Sonnet 5.5. Set a spending cap in Settings and calls stop before going over it.
- **Hybrid**: the local model does the heavy lifting (grading, a first rewrite, and reading long profile pages for facts), then Claude does the writing. In Batch, the local model reviews everything and Claude polishes only the rows you check (it pre-checks the 10 weakest).

When **Feed my reply data to the AI** is on, both engines see what has actually worked in your own sends and weigh it over generic advice.

## Install

### Brave / Chrome / Edge
1. Unzip `coldbrew-chromium.zip` somewhere permanent (e.g. `Documents\coldbrew`).
2. Go to `brave://extensions` (or `chrome://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder.
5. Pin the extension (puzzle icon, then the pin).

### LibreWolf / Firefox
LibreWolf only installs signed add-ons by default, so pick one:

- **Permanent:** go to `about:config`, set `xpinstall.signatures.required` to `false`, then open `about:addons`, click the gear, **Install Add-on From File...**, and pick `coldbrew-firefox.xpi`.
- **Quick test (removed when you restart):** go to `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and pick `manifest.json` inside the unzipped folder.

The first time you use Claude or Ollama, LibreWolf asks you to allow access to that site. Say yes.

## Set up Claude
1. Get an API key at https://platform.claude.com (Settings, API keys).
2. In the extension: **Settings**, pick **Claude** or **Hybrid**, paste the key, click **Test key**.

The key stays in your browser's extension storage and is only sent to `api.anthropic.com`. Backups never include it.

## Set up Ollama (local model)

Ollama blocks browser extensions unless you allow them. On the machine running Ollama:

**Windows** (PowerShell, then quit Ollama from the tray and reopen it):
```powershell
setx OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"
# Only if Ollama runs on a different PC than your browser (e.g. your AI PC):
setx OLLAMA_HOST "0.0.0.0"
```
**macOS:** `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"` then restart Ollama.
**Linux (systemd):** `sudo systemctl edit ollama` and add `Environment="OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*"` under `[Service]`, then `sudo systemctl restart ollama`.

Then in the extension: **Settings**, pick **Local** or **Hybrid**, set the server URL (`http://localhost:11434`, or `http://<AI-PC-IP>:11434` if it's another machine on your network), and click **Connect + load models**.

Models that follow the JSON format well: `qwen3:14b`, `qwen3:8b`, `llama3.1:8b`, `gemma3:12b`, `mistral-small`. Bigger is better for rewrites; 7-8B is fine for bulk scoring.

## Running the 500-email experiment
1. Write 2 or 3 versions of your email and give each a **Version tag** (e.g. `hook-first`, `short-ask`).
2. Grade each draft before sending, aim for 80+.
3. Send in batches of 20 to 40 a day so you stay out of spam, and hit **Log as sent** after each.
4. Mark replies in the **Log** tab as they come in. Sends with no answer after 5 days count as "no reply" automatically (change this in Settings).
5. After about 30 sends with outcomes, check **Insights**. After a few hundred, the trait table tells you what your audience actually responds to, and the reply-chance prediction gets sharper.

Already tracking sends in a spreadsheet? Use `outreach-tracker-template.csv` as the layout, then **Log > Import CSV**. The `replied` column takes yes/no.

## Demo data
**Settings > Load demo data** adds 200 clearly labeled fake sends so you can see the Insights tab in action. The reply odds in it are made up. Remove it from the banner on the Insights tab before you log real sends.

## Privacy
Everything (log, settings, drafts) is stored locally in the browser. Nothing is sent anywhere except the message you choose to send to the AI engine you picked.

## Files
```
manifest.json      Extension manifest (MV3, Chromium + Firefox)
app.html/.css      The popup and full-page app
src/grader.js      Rule-based grader (pure JS, no dependencies)
src/stats.js       Learning from your log: reply rates, trait lift, reply prediction
src/ai.js          Claude, Ollama, and hybrid review + rewrite
src/page.js        Grab from / insert into Gmail and LinkedIn
src/app.js         UI
src/csv.js         CSV import/export
src/demo.js        Demo data
tests/             node --test tests/grader.test.mjs
```
