# Quality bar for user-facing outputs

Read this before building, reviewing, or approving anything a user will see: a page, a hub card, an email, a share card, Coach copy, a landing page, a push notification.

Why it exists: the first weekly brief email (week 11, 2026-11-25) went to all 13 accounts and was, in Isaiah's words, "objectively kind of crappy." It passed every gate the team had. CI was green, the reviewer merged it, the copy had no em dashes. Nobody, agent or human, had looked at the real email rendered with real league data before it reached users. The postmortem is `docs/team/postmortems/2026-11-25-weekly-brief.md`. This file is the fix: a definition of done that a test suite alone cannot satisfy.

## Definition of done (all five, or it is not done)

1. **Rendered with real data.** The output is rendered from real league data, not only hand-made fixtures. Render against the committed real-league snapshot (see "The real-league snapshot" below), so cloud agents never have to wait on Isaiah's Mac. If the snapshot does not exist yet, is older than 8 days, or lacks a league type you need, that is a **blocker to report**, not a reason to ship unseen; ask for a snapshot refresh rather than rendering live on his Mac for each change.
2. **Rendered across league types.** At minimum: dynasty, redraft, best ball, trade deadline passed, an account with no leagues, and an account with many leagues (7 or more). An output that is wrong for one league type is wrong.
3. **Screenshots in the PR.** The PR body links or attaches a screenshot of each rendered case (desktop and phone width for pages and emails). No screenshots, no review.
4. **Critiqued against the rubric below,** by someone other than the author: the `design-qa` agent, scored, with the score in the PR body. Part A (the rubric) is the floor; part B (Value and Delight, at the end of this file) is the ceiling, and a PR may not lower either grade.
5. **Owner preview before first exposure.** The first time a new surface or a new version of an email reaches users, Isaiah has seen that exact rendered output first and said yes to it. Approving a mockup is approving a direction, not a send. For email this is enforced in code by the send guard (`src/lib/email/send-guard.ts`): users get only the template version Isaiah approved. Email changes batch into one version per email per week, and the preview goes to his inbox as the rendered email body, never as an attachment (`docs/team/email/APPROVAL_CADENCE.md`).

If any of the five is missing, the reviewer blocks with `reviewer-blocked` and names the missing item.

## Small-change lane

Not every change needs the full matrix. A change qualifies for the small lane when it only edits copy, spacing, or colors inside an existing surface, and adds no new data, logic, section, or recipient. In the small lane:

- One screenshot of the changed area, rendered from the real-league snapshot, replaces the six-case matrix.
- design-qa scores only rubric lines 2, 3, 4 and 9 (personalization, contradictions, filler, Voice A), with no zero allowed.
- Owner preview is not required unless the change touches a broadcast email's subject or headline.

The author claims the small lane in the PR body; the reviewer or design-qa can move it to the full lane if it does more than the rule allows.

## The real-league snapshot

Cloud sessions cannot reach Sleeper (proxy 403), so real data comes from a committed snapshot instead of live calls.

- **What:** a JSON capture of Isaiah's real leagues (league settings, rosters, users, matchups, Sleeper state) covering every league type in item 2, written by a capture script run on his Mac. This snapshot is the source of truth for his Sleeper ids and league list; do not read them from project memory.
- **Where:** `evals/fixtures/real-leagues/` (status: **planned**; the capture script and first snapshot are a prerequisite follow-up, not yet built). Until it lands, the fallback is one Remote Control render on Isaiah's Mac per user-facing PR.
- **Refresh:** weekly, before the Monday brief, plus on demand when a surface needs a league type the snapshot lacks. The capture date is in the file; renders against a snapshot older than 8 days do not count.
- **Privacy:** league and manager names are fine (they already show in the product); never commit emails, auth tokens, or postal addresses.

A second prerequisite: an **admin-only render route** (status: **planned**) that returns the exact email HTML for a given user without sending, so the reviewer and design-qa can see the real email from the live data path.

## The rubric (design-qa scores each line 0, 1 or 2)

A user-facing output ships only with a total of 16 or more out of 20 **and** no zero on lines 1 to 4.

| # | Check | 0 means |
|---|---|---|
| 1 | **Fits the user's situation.** Advice matches the league format and calendar: no trade or waiver advice where trading or waivers are off (best ball, deadline passed), the right week, the right season stage. | Tells a best-ball manager to sell. |
| 2 | **Correct personalization.** Names, leagues, teams and numbers belong to this user. Never shows an email address, raw id, or placeholder as a name. Every league is present or its absence is explained. | "Keep going or sell, isaiah@...?"; 3 of 8 leagues with no word on the rest. |
| 3 | **No contradictions.** No sentence argues against its own label or another sentence ("Lean push ... This is not the window"). | A voice contradicts itself. |
| 4 | **Every line earns its place.** No zero-value lines ("costs 0.0 pts"), no sentence repeated under every item, no jargon a sharp non-analyst cannot parse in one read. | The same upsell line under every player. |
| 5 | **Leads with the answer.** The first screen tells the user what to do or what changed, in one line. | The user has to read three blocks to learn the verdict. |
| 6 | **Visual hierarchy.** Scannable in 10 seconds: a summary on top, numbers shown as numbers (bars, chips, tables) where that is clearer than prose, consistent spacing. | A text wall. |
| 7 | **Matches the approved design.** If Isaiah approved a mockup, the shipped output matches it section by section (side-by-side render vs mockup in the scorecard). Any drift the data does not force, and Isaiah has not approved in his own words, blocks regardless of total. The mechanical check: the mockup is saved under `docs/design/approved/` with a design contract in `evals/design-contracts/` that passes on the mockup itself and on the real-league render in CI. | Mockup had a scale and tiles; ship is a bullet list. |
| 8 | **Honest numbers.** Every number has units, plausible magnitude, and a source (Principle 0, claims register). Implausible values are investigated before shipping, not after. | A number that looks off (a 32-year-old RB "loses about 1 value point by August") ships without anyone checking it. |
| 9 | **Voice A.** `BRAND_VOICE.md`: decisive, no hedging, no em dashes, no exclamation points in chrome. | Hype or hedging. |
| 10 | **Emotional ROI.** Would Isaiah forward it to a league-mate? It should feel like a senior advisor who knows his leagues, not a report generator. | Reads like a log file. |

### Standing product rules from owner feedback (machine-checked)

- **Every link lands on the thing it names, on a phone (2026-11-29).** A button that says "Fix 12 Man. lineup" must open 12 Man., tapped from iPhone Gmail, not just on desktop. Never link a lineup button straight to `sleeper.com`: Sleeper's phone app opens the last league viewed, and Sleeper publishes no deep link that selects a league. Lineup buttons go to our per-league page `/lineup/{leagueId}?u={username}` (`src/lib/email/game-day/links.ts`), which names the league, states its call, and tells the user how to switch leagues in Sleeper. Each button's text names its league. Checked by `lintLineupLinks` (blocks the send) and OR7 in `evals/game-day.test.ts`. Before approving any email that links into a third-party app, the author taps every button on a phone or states which ones were not tapped.
- **Every item states its own call (2026-11-29).** "See the Gambler above" is not a lineup call. Each league row says what to do in that league. Checked by OR2b.
- **A headline that counts decisions names the decision (2026-11-29).** "1 decision today: start X over Y in League by 3:25 PM CT", never a bare count. "No changes" wording appears only when the count is zero, and each league is named once. Checked by the headline cases in `evals/game-day.test.ts`.

- **Actionable intelligence, product wide (Isaiah, 2026-11-29: "it says spend my time on 12 Man. but also says I'm good, so what action am I spending? Give me actionable intelligence").** See the guideline below. Checked for the lineup panel by "order box never says 'spend your time' without an action" in `evals/game-day.test.ts`.

### Actionable intelligence (product guideline)

Intelligence work separates information (what is true) from intelligence (what it means for a decision the reader owns, in time to act). The standard tests used by military and business intelligence (the US joint doctrine attributes: timely, relevant, accurate, specific, actionable; the "so what, now what" brief) reduce to five rules for every line we show:

1. **A verb the user can do, with an object and a place.** "Start Braelon Allen over Woody Marks in Dynasty Disasters", not "spend your time on 12 Man." If the only honest answer is "do nothing", say so once and say what to watch instead ("Root for Ollie Gordon II and Carnell Tate, against Jonathan Taylor"; "check inactives at 10:30 AM CT").
2. **A deadline or trigger.** When the action stops being possible ("by 12:00 PM CT", "if he is ruled out at 10:30 AM CT"). A call that is past its deadline is removed or rewritten ("Too late to fill the empty K"), never left reading "change before kickoff."
3. **The stakes, in the user's terms, once.** Why it matters (playoffs 95% with a win, 55% with a loss). State it in one place per screen; do not repeat it in every card.
4. **The path to act lands on the thing.** Every button opens the exact league, player or offer it names, on a phone. If a third party cannot deep link, our page bridges the gap and says how to finish.
5. **No contradiction between emphasis and verdict.** Do not highlight, count, or "lead with" something and then say nothing needs doing. Emphasis (a highlight box, a primary button, "your time") is reserved for items with an action.

Cut any line that fails rule 1 and has no fact the user would miss. design-qa scores this under "every line earns its place" and "leads with the answer": a line with emphasis and no action is a 0.

The judge writes one line of evidence per score, quoting the rendered output. A score with no quote counts as 0.

## Owner rules (pass or fail, any fail blocks)

These come from Isaiah's own feedback. The examples are illustrative, not real stats. The register with sources and checks is `docs/team/OWNER_RULES.md`; design QA checks each one that applies, with a quote, on top of the rubric.

- **OR1. A moment that matters carries a move.** Bad: three paragraphs on why the Sunday night game decides the week, with nothing to change. Good: "This game decides it. Your lineup is already your best for it" or "Start Pacheco over Warren for this one; KC faces the 28th-ranked run defense."
- **OR2. Lineup calls include a matchup read.** Bad: "Start Nacua, 18.2 points a game." Good: "Start Nacua: the Rams play a Seattle secondary allowing the 4th-most WR points." The first analyst says whether the lineup is optimized for this game.
- **OR3. Who to root for is a picture.** Bad: a sentence listing teams to cheer. Good: for and against chips (team, player, point swing) or a swing bar, one line of text at most.
- **OR4. No bare verdicts, no invented confidence.** Bad: "Decline. 72% confidence." Good: the analysts' reads with the numbers each used, then where they agree. A confidence or probability number shows only when a registered prediction type produced it.
- **OR5. Status words name the action.** Bad (shipped twice): "Lineup: Set: no bench player clearly beats a starter." and "Lineup: Not yet." Good: "Lineup: Already optimal." or "Lineup: Make 1 swap. Start DeMario Douglas by 3:05 PM CT."
- **OR6. The top panel opens with the decision count.** Bad (shipped twice): "12 Man. is your big game: playoffs 95% with a win, 55% with a loss. Lineup set. 1 fix below." Good: "1 decision today: start DeMario Douglas before 3:05 PM CT." or "No decisions today."
- **OR7. Fewer words, more facts (no fixed number).** Bad: a 40-word paragraph explaining why no bench player beats a starter. Good: "Your biggest game: 95% to make playoffs with a win, 55% without, only 35% to win, zero changes for your best shot." The team's old "9 words per fact" number was retired 2026-12-14; Isaiah never set it. The judge reads it as a Value and Delight question.
- **OR8. Keep the fun hook.** Good, and Isaiah liked it: "Revenge game: they beat you 162.0 to 87.3 in week 1." One per card, always with the real score.
- **OR9. Leagues look different.** Bad: seven league blocks told apart only by a gray caps label. Good: each league carries the same color or badge in email and app.
- **OR10. Auto-sub aware.** Bad: "Swap him out before 3:05 PM" in a league that auto-subs. Good: "Auto-sub is on here (3 a week): keep him in and keep a backup on the bench, or swap now if you want certainty."
- **OR12. Every button reads in Gmail.** Bad: white text on a `background:` shorthand Gmail strips, so the button is blank. Good: each button carries its own `background-color` at 4.5:1 or better.
- **OR13. An empty starting slot always gets a pickup.** Bad: both TEs Out and no TE named. Good: "No healthy TE to start: A (Out), B (IR). Add C, drop D (lowest value on your bench, 3). Close call: E (4)." plus a Coach link.
- **OR14. A seller line is an offer or it is cut.** Bad: "Could sell you Jonathan Taylor." Good: "At <2% to make the playoffs, Taylor is worth more to them as a trade chip. Offer X (41) for Taylor (44): he would start over your Y (30)."
- **OR15. Rows of facts read as one column at 390px.** Bad: a three-column header table. Good: name and league, move, why, then the line for you.

## Who does what

- **Author (engineer or specialist):** meets items 1 to 3 of the definition of done before opening the PR, and asks `design-qa` for item 4.
- **design-qa:** renders or reads the rendered cases, scores the rubric, posts the scorecard on the PR. Blocks below the bar.
- **Reviewer:** does not merge a user-facing PR without the screenshots and a passing scorecard. A code review is not a product review.
- **Chief of staff / coordinator:** when relaying an approval, says exactly what Isaiah saw ("approved the mockup with sample numbers" is not "approved the email"). A send window or cron deadline is never a reason to skip the bar; the next scheduled run is the fallback.
- **Isaiah:** approves the rendered preview, not the concept.

## Tests that back the bar

Every user-facing renderer gets a fixture test per league type (the list in item 2) that asserts the rubric lines a machine can check: no "@" in names, no trade copy when trading is off, no zero-value lines, no duplicate sentences, every league present or explained, week label matches its source. Status: **planned**. The email version is being built by the email redesign work; until it exists, nothing in CI checks these lines and design-qa covers them by hand. Once built, CI should keep the rendered HTML as an artifact so a reviewer can open it (also **planned**). Lines a machine cannot check (hierarchy, emotional ROI, design match) are the `design-qa` judge's job.

## Actionable intelligence: hard rules AI1 to AI8 (block on any)

Every item a user sees is a **move** (who, what, where, by when, why) or a **hold** ("no change, because X; we recheck at Y"), never both and never neither. The full guideline, with its research basis, the mapping to the five-rule summary added with the lineup-link work (PR #224), and real do and don't examples, is `docs/team/ACTIONABLE_INTELLIGENCE.md`. A break of any rule below blocks, whatever the rubric total, and scores 0 on rubric line 4.

| Rule | Bad (shipped) | Good |
|---|---|---|
| AI1 move or hold, never neither | "This season is the whole story." | "Redraft, 7-4: 62% to make the playoffs. No trade needed this week." |
| AI2 never both in one item | "Spend your time on 12 Man." over "Open 12 Man. →" / "nothing to fix" | "No decisions today. 12 Man. is your big game; its lineup is already your best." |
| AI3 counts match the items | "1 decision to make today (777.) ... 12 Man. needs no changes." | "1 decision today: put Dominic Zvada in your empty K in 777. by 12:00 PM CT." |
| AI4 every button lands where it says | "Open 12 Man. →" opening sleeper.com (Sleeper's app shows the last league viewed) | "Open 12 Man. lineup →" opening our /lineup page for that league |
| AI5 every item stands alone | "Lineup: See the Gambler above." | "Lineup: No changes (already your best)." |
| AI6 priority names the decision, not a place | "Spend your time on 12 Man." | "Your one decision is in 777.: put Zvada in the empty K by 12:00 PM CT." |
| AI7 every move has a clock | "Check the inactives for Derrick Henry." | "Check Derrick Henry at the 10:30 AM CT inactives; if he sits, start Braelon Allen." |
| AI8 confidence from the model, not the tone | "That is a live ticket; ride it." | "18% to win the league, against an average team's 8%." |

Automated: `src/lib/copy/actionable.ts` (checks for AI1 to AI6), unit-tested on the lines above in `evals/actionable-intelligence.test.ts`. Run `npx tsx scripts/audit-actionable.ts <username> <rendered files>` over every render in a user-facing PR and paste the result in the PR; design-qa reads it before scoring.

## Part B: Value and Delight (the ceiling)

Part A asks "is this correct and clear enough to ship?" Part B asks "is this worth opening, and would anyone enjoy it?" Isaiah (2026-12-14): "Deliver VALUE and DELIGHT. We should be grading our work based on those criteria." So every surface carries two grades, 0 to 10, and they are the headline of every scorecard. The eight principles below are how a scorer explains where value or delight was lost; they are not the grade.

**Value (0 to 10): did the manager leave better at the decision in front of them?**

| Score | Anchor |
|---|---|
| 0 | Nothing to act on, or something wrong (a bad fact, a call that contradicts another surface). |
| 3 | The right information is there, but the manager has to dig for it or work out the call themselves. |
| 5 | The decision, the move and the deadline are clear, but it reads like advice any site gives. |
| 8 | The first screen answers the decision with a fact about this league no other site has (the rival who needs your spare WR, the 2-point gap that decides the start). |
| 10 | A manager would pay for this screen alone, and the numbers behind it hold up when they check. |

**Delight (0 to 10): would they smile, feel smart, or show someone?**

| Score | Anchor |
|---|---|
| 0 | Feels broken or like a log file: overlapping or cut-off text, raw ids, walls of if-clauses. |
| 3 | Clean and correct, forgettable. |
| 5 | One real moment of personality: a line with wit, a race, a rivalry, a well-made chart. |
| 8 | Something they would post in the league chat as it is, and it looks good when they do (style guide, "Built to be shared"). |
| 10 | They open it again for the fun of it, and league-mates ask what app it is. |

Delight is judged against `docs/team/STYLE_GUIDE.md`, the team's taste written down from what people actually share in sports and fantasy products. Delight never buys a lower Value: a funny line on a wrong call is a 0 on both.

**The eight principles (diagnostics).** The scorer marks each 0, 1 or 2 with a quoted line, to show where the grade went. Sources: REDESIGN_INTENTIONS principles 5, 9, 10, 11; the core principles of 2026-11-27; the /home brief of 2026-11-25.

| # | Principle | Feeds | 2 means | 0 means |
|---|---|---|---|---|
| P1 | Scan, focus, consume | Value | The first phone screen is the number and the verdict; a tap opens the chart and a few sentences; provenance sits one layer deeper. | The answer is below the fold, or methodology sits in the hero. |
| P2 | The information is the interface | Value | The data itself (rows, bars, chips, scales) is what you read and tap. Every league is on screen. | Paragraphs stand in for a table; leagues hide behind "show more". |
| P3 | Fresh most visits, visible delta | Value | What changed since the last visit is findable in 1.5 seconds. | Same page every visit, nothing marked. |
| P4 | Smart and playful | Delight | A real-number hook: a rival race, a revenge game, how far behind first you are. | Reads like a log file. |
| P5 | Characterize my teams | Both | Words for each roster no other site gives, with a fact, then the first 1-2 decisions. | Record and odds only. |
| P6 | Competing voices | Value | Moneyballer, Strategist and Gambler shown on the same facts, disagreement visible. | One bare verdict. |
| P7 | Casual user feels like a genius | Both | Plain league-mate language a reader gets in one pass. | Chains of if-clauses; jargon. |
| P8 | Built to be shared | Delight | A call or rank crops into a clean image with the dynastygeneral.app mark; nothing overlaps, cuts off or floats over it. | Broken layout; no croppable unit. |

**Scoring.** design-qa grades every user-facing PR for each surface it changes: Value and Delight, each with one quoted line of evidence, plus the eight diagnostics, and appends the entry to that surface's history in `docs/team/principles/scores.json`. A grade without a quote is a 0. The first P-score pass (2026-12-03): /home 8, league page 4, weekly email 9, Coach 2, all of 16; Value and Delight are graded from 2026-12-14.

**The ratchet.** A PR may not lower a surface's Value or Delight. `evals/principles-score.test.ts` fails CI if an entry grades lower than the one before it, unless the entry carries `accepted_drop` naming who approved the drop and why.

**The machine checks** fail CI on their own. They catch what a scorer should never have to:

- **Visual layout** (`scripts/lib/layout-lint.cjs`): no text drawn over other text, no text cut off or running past the screen edge, nothing under 9px, no code in the copy (undefined, NaN, raw snake_case ids, "the the", stray punctuation, em dashes), no broken images. It runs on every browser journey at 390px and 1280px on the page the journey ends on (`scripts/journeys/run.cjs`), and on the weekly email at 390px and 640px (`scripts/check-principles.tsx`). The day it was built it found the scout page's team names drawn over the rank chips, the homepage sample cutting league names off, and 8px labels.
- **Floating chrome** (journeys and `evals/floating-pills.test.ts`): nothing fixed or sticky covers content at rest.
- **Every league is named** on the email (P2).
- **No silent growth** (`docs/team/principles/budgets.json`): the email may not get longer, or carry more paragraphs over 30 words, than it did when last measured. These are tripwires, not goals: Isaiah set no length number (2026-12-14), and a surface gets shorter because its Value and Delight go up, not to hit a count. When a PR makes the email shorter, the check prints the new value and the PR lowers the tripwire.
- **The first screen names a move and when** (P1), known open on the email until the ceiling run fixes it.

The machine cannot tell whether a sentence sounds stupid. That is the judge's job: every scorer reads each visible sentence on the 390px renders and lists any that a league-mate would laugh at for the wrong reason, as a Delight 0 line.

**What happened without it (2026-12-14).** Between Dec 3 and Dec 14 nothing measured the email, and it grew from 6.7 to 7.5 phone screens and from 6 to 9 paragraphs over 30 words. The tripwires hold it at the Dec 14 values.

**The weekly judge.** Every Monday a scheduled run (on a different model from the builders) grades /home, the league page, the weekly email and Coach from real-league renders at 390px, appends the entries to `scores.json` in a docs PR, and posts the lowest Value or Delight line first. The one list of principles is `docs/team/PRINCIPLES.md`; the taste it is judged against is `docs/team/STYLE_GUIDE.md`.

**Who improves it.** Each week the product lead picks the lowest Value or Delight grade on the most-used surface and ships one improvement aimed at it, fed by the customer council's findings. The Monday report shows Value and Delight per surface next to the funnel. Once a month Isaiah blind-grades five screens; every disagreement with design-qa becomes a written rule here.
