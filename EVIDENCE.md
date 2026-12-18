# What backs each Coldbrew decision

Every rule and number in Coldbrew should have a reason you can point to. This file sorts each decision by how strong that reason is, and says how to test the weak ones.

Draft of Dec 7, 2026. The three suggested changes were approved (same-day thank-you, 40 to 100 words, lowercase optional) as light rules that can change with new research.

## How strong is the evidence?

| Grade | Meaning |
|---|---|
| **A. Research** | A published study or a large real-world dataset. |
| **B. Expert advice** | Several career centers or experts agree, without hard data. |
| **C. Vendor data** | Big datasets from sales-tool companies. Useful, but it's sales email, not students asking for advice, and they have a stake in the answer. |
| **D. the builder's practice** | It worked for the person who built Coldbrew. Test it before calling it a rule. |
| **Values** | A choice about what Coldbrew stands for (privacy, honesty). Data doesn't decide these. |

---

## The timing rules

| Decision | Grade | What backs it | How to test it |
|---|---|---|---|
| Check-ins by closeness: 6 to 8 weeks for close contacts, 3 months after a chat, 6 months for light contacts | B | Career centers cluster at every 2 to 4 months: [WayUp](https://www.wayup.com/guide/community/contributor-keep-in-touch-professional-raquel-serrano/amp/), [Syracuse](https://resources.newhouse.syr.edu/cdc/art-of-networking-3-key-ingredients), [CMU](https://www.cmu.edu/career/documents/my-career-path/networking.pdf), [Chron](https://work.chron.com/should-follow-up-after-informational-interview-18762.html). The tiers are our own idea. | Post a poll for professionals: "How often is too often to hear from a student you had a coffee chat with?" |
| Follow-ups around day 3 and day 7, then stop after 2 | C | Day 3 is common advice. [Smartlead](https://www.smartlead.ai/benchmarks/how-long-to-wait-for-cold-email-reply) found 94% of replies come within 3 days, and [Lemlist](https://www.lemlist.com/blog/how-many-cold-email-follow-ups) found reply rates drop with each extra email. No one has tested one gap against another. Stopping after 2 is a values choice for students, who aren't selling. | Track your own reply timing in Coldbrew (see question 1 below). |
| **Thank-you within 3 hours** | **D, and stricter than the advice** | Career centers say within **24 hours** ([Lawrence](https://blogs.lawrence.edu/careercenter/?p=6570), [WashU](https://sites.law.wustl.edu/WashULaw/CCD_Blog/?p=9353), [CSUSM](https://www.csusm.edu:443/careers/careerservices/roadmap/thankyoutips.pdf)). [UTSA](https://careercenter.utsa.edu/?p=3282) allows 3 to 5 days for informational chats. 3 hours is the builder's own habit. | **Suggestion:** make "same day" the rule and "within 3 hours" a Nice tip. Or ask professionals in a post whether the speed matters to them. |
| "Good enough, send it" nudge after about 10 minutes | D | Our guess, meant to stop over-editing. | Watch how long testers spend on one message. |
| **Today suggests only when there's a reason, with no daily quota** | B | Time passing is not a reason by itself. A thread where they wrote last is the strongest signal: in 16 billion Yahoo emails, replies come fast when they come at all, and people who get more mail answer a smaller share of it ([Kooti et al., WWW 2015](https://arxiv.org/abs/1504.00704)). So an unanswered message loses value quickly. | Count how often you act on each kind of suggestion. Coldbrew already does this, and it shows fewer of the kinds you skip. |
| "Waiting on you" lasts 14 days, then only questions and offers stay, up to 60 days | C | 14 days is the builder's call ("if there hasn't been a message in the last week or two, it's not worth it"), and it fits how fast replies decay above. Keeping questions and offers longer is our own idea: an unanswered question or offer is an open loop, and closing it late beats never. | Check whether late replies to questions get answered. |
| Your own unanswered sends: 2 follow-ups max, within 30 days | B | Each follow-up earns fewer replies than the one before ([Smartlead, 850M+ emails](https://www.smartlead.ai/benchmarks/do-cold-email-follow-ups-work); [Belkins, 7.5M+ emails](https://belkins.io/blog/sales-follow-up-statistics)), and 4 or more emails more than triple spam complaints (Belkins). Senior contacts "ghost quickly and punish persistence" (Belkins), which fits students writing to professionals. | Track follow-up reply rates in Coldbrew's Insights. |
| Reconnect only with people you had a real exchange with | B | Dormant ties can be as useful as current ones ([Levin, Walter and Murnighan, 2011](https://www.kellogg.northwestern.edu/faculty/research/detail/2011/dormant-ties-the-value-of-reconnecting/)). The most valuable ones are people who were engaged: trustworthy and willing to help ([Walter, Levin and Murnighan, 2015](https://econpapers.repec.org/RePEc:inm:ororsc:v:26:y:2015:i:5:p:1447-1465)). Coldbrew uses back-and-forth, a chat, or a referral as signs of that. | See which reconnect suggestions you act on. |
| Imports never create to-dos | A | Imported history describes the past. Treating every old unanswered send as a task produced 105 items for the builder's real account, which nobody would act on. | None needed. |

## The writing rules

| Decision | Grade | What backs it | How to test it |
|---|---|---|---|
| **Email 50 to 125 words** | **C, and dated** | This comes from a 2016 [Boomerang](https://hunter.io/blog/cold-email-word-count) study of 40M emails, most of them warm. [Hunter's](https://hunter.io/blog/cold-email-word-count) newer data on 34M cold emails found that **20 to 39 words** got the most replies. | **Suggestion:** lower the target to 40 to 100 words for a first email. Students need a little room for the "why them" line, so 20 is probably too tight. |
| LinkedIn message under 100 words | C | Follows the same data as email length. | Same as above. |
| **Lowercase subject, 2 to 4 words** | **C, half supported** | The length is backed: [Reply.io](https://reply.io/reply-research-subject-lines/) (712k emails) and [Woodpecker](https://woodpecker.co/cold-email-benchmarks/.) found that 1 to 4 words does best. The lowercase part isn't: Reply.io found all-lowercase subjects got **11% fewer replies**, though another dataset showed the opposite. | **Suggestion:** keep 2 to 4 words, and make lowercase optional instead of the rule. |
| Offer 2 to 4 specific times | B | Scheduling advice says to offer times, and survey research ([Pew](https://pewresearch.org/decoded/2021/10/why-do-some-open-ended-survey-questions-result-in-higher-item-nonresponse-rates-than-others/)) shows people skip open-ended questions more often than ones with set choices. That's indirect. | Track it: compare replies to "when works for you?" against messages that offered set times. |
| Connection note just lands the hook | C, mixed | The data is murky. [La Growth Machine](https://lagrowthmachine.com/should-i-add-a-note-to-my-linkedin-connection-request/) tested 9,000 leads and found a note barely changed acceptance (31% with no note, 32% with a vague one). Free accounts only get a few notes a month anyway. | Track your own acceptance rate with a note and without one. |
| Banned phrases (top 10 clichés) | B/C | [ZeroBounce's count of 1M+ work emails](https://993thefox.iheart.com/content/2026-01-22-list-the-most-overused-email-buzzwords) puts "reaching out", "follow up", "circle back", "hope you're doing well" and "hope this email finds you well" among the most overused. Executive-outreach advice flags "pick your brain", "I know you're busy" and "hope you're well" ([GTMnow](https://gtmnow.com/cold-email-executives-phrases-to-avoid/), [Built In](https://builtin.com/sales/eliminate-fluff-sales-emails)). AI-tell lists are mostly vendor blogs ([Entrepreneur on "delve"](https://www.entrepreneur.com/business-news/delve-is-a-giveaway-chatgpt-wrote-that-email-expert/472566)). | Wednesday's teaser post: add whatever people say they hate. |
| Today only lists messages that need a reply; unsure ones are asked, not guessed | Values + D | Bruce's rule: if it takes human judgment, ask. On Dec 14 nearly his whole Waiting on you list was sign-offs or booked chats (Will, Dana, Austin, Naomi). | Count how often you tap Needs a reply vs No on the ask cards; if most are No, the sorting is still too eager. |
| "So happy to connect" banned (#11); "would love to connect" as a note closer costs 4 points | D + one practitioner | Bruce's read that it sounds like a template, sparked by a Dec 2026 LinkedIn post from a startup's founding GTM lead: "nobody has ever been that happy to connect". In a connection note the request already says it, so the closer adds nothing. No reply-rate data yet. | Compare reply rates in your own Log for notes that open or close this way vs. not, once there are 30+ of each. |
| Thank-you notes matter more than you think | A | [Kumar and Epley, 2018](https://news.uchicago.edu/story/people-underestimate-value-sending-letters-appreciation): people who write thank-you notes underestimate how happy the reader will be and overestimate how awkward it will be. | Already backed. This is a good line for a post. |
| Why them in the first line; curiosity first | B | Common career advice. | Ask professionals: "What makes you answer a cold message from a student?" |
| Never compliment their post | D | The builder's rule. Flattery reads as fake, but we have no data. | Ask professionals the same question. |
| Referral ask only after a great chat | B | Common advice: earn the relationship before you ask. | |

## The values choices

Data doesn't decide these, and that's fine:
- Nothing invented
- Never auto-send
- Not a scraper; reads only the page you're on
- All data stays on your computer
- AI keys are never backed up
- Free for everyone
- Stop after 2 follow-ups, and respect a no
- No fake tricks
- Credit honestly

## The design choices

| Decision | Grade | What backs it |
|---|---|---|
| Layout: people first, Today tab, status button | A, for us | The builder's intuition test: 7 right, 2 close, 1 missed. |
| Dark by default, Manrope font, the cream-pour button | D | Taste. Test them with a few beta users. |
| Weekly requests shown as a plain count, no limit | B | LinkedIn doesn't publish a limit. The often-quoted 100 a week doesn't hold for everyone (our own tester sent past it with no block), so Coldbrew counts sends and doesn't set a target or warn. |

---

## Three ways to get more evidence

1. **Ask professionals in a post.** You get real answers from the people receiving the messages, and it makes a good post. Ask one question at a time. The best first questions:
   - "How soon do you expect a thank-you after a coffee chat with a student?"
   - "How often is too often to hear from a student you had a coffee chat with?"
   - "What makes you answer a cold message from a student?"
2. **Your own numbers.** Coldbrew could show you your own reply rate, acceptance rate, and reply timing, all computed on your computer. You'd learn what works for you, and your posts would have real numbers.
3. **Beta testers.** Give it to 5 to 10 friends before launch and watch where they get stuck.

When a test changes a rule, update this file and WHY.md together.
