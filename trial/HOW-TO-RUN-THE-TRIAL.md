# Engine trial: local vs. Claude vs. Claude plan

Ten realistic cold messages (6 emails, 2 LinkedIn notes, 1 LinkedIn message, 1 recruiter email), ranging from bad to already good. The recipients are fictional. Run each engine on the same ten, then pick the version you'd actually send.

Emails 5, 7, 8, and 10 are already good. A good engine should leave them mostly alone. Watch for engines that "fix" what isn't broken.

## A. Local only (free)
1. Install the updated extension (`dist/coldbrew-chromium.zip` or `.xpi`).
2. Settings: pick **Local (Ollama)**, connect, choose your model (`gemma3:12b` is the best fit for a 12B limit).
3. Batch: **Import CSV** and pick `trial-drafts.csv`.
4. Click **Review all locally**. Ten messages take a few minutes on a 12B model.
5. **Export results CSV** and save it as `option-a-local.csv`.

## B. Claude ($5 cap)
1. At platform.claude.com: buy $5 of credits, **turn off auto-reload**, create an API key.
2. Settings: paste the key, click **Test key**, and leave the spending cap at $5.
3. To test **Claude alone**: re-import `trial-drafts.csv`, check all rows, and click **Refine checked with Claude** *before* running local.
4. To test **Hybrid**: run **Review all locally** first, then check all and **Refine checked with Claude**. Claude gets the local draft and improves it.
5. Export each run. Ten messages on Sonnet 5.5 should cost about 10 to 20 cents in total, and the counter in Settings shows the real number.

## C. Claude plan (no API cost)
Already done: `option-c-claude-plan.csv` has rewrites I wrote here, inside your Claude plan.

## How to judge
For each of the ten, open the versions side by side and score them:
- **Would I send this?** (yes / with edits / no)
- **Did it invent anything?** Fake facts are the main risk with small local models.
- **Does it sound like me?**
- **Did it keep the LinkedIn notes under the character limit?**

The rule score in the extension is a useful tiebreaker, but don't let it be the judge here. It's the same rubric the AIs were told to follow, so it rewards them for following instructions, not for writing emails that land. The real judge is the reply data from your 500 sends.
