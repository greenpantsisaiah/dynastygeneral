# Purpose tree

Generated from `evals/purpose/pillars.ts` by `scripts/purpose/render-tree.ts`. Edit the .ts file, then re-run the script; CI fails if this file is stale. How it is enforced: `docs/purpose/README.md`.

## The tree

- **DynastyGeneral** (`mission`): A fantasy advisor managers trust enough to come back to every week and pay for.
  - **Win the decision in front of you** (`win-the-decision`): Tell each manager the one right move (or an honest hold) for every league, every week, that is true, the same everywhere, and still valid when they read it. When several views are close, show the alternatives instead of hiding them.
    - **Decision engine** (`decision-engine`): Decide each league's moves once or twice a week, and again when significant news lands (an injury report, a depth chart change): the action with named players and teams, why, valid until when, how sure, and how the three analysts vote. Every surface is built off that one decision, which comes from our own root data (the product's data advantage), never from an LLM reasoning over the latest web context alone.
      - **Lineup and waivers** (`lineup-waivers`): Each week, name who to start, who to add and who to drop, from who is actually playing and producing.
      - **Trade advice** (`trade-advice`): Give a sendable offer: the partner, the pieces each side gives, how fair it is, by when, and why it fits this roster.
      - **Title odds and contend-or-sell** (`title-odds`): Say honestly how likely this team is to make the playoffs and win, and whether to push or sell, with one number everywhere.
    - **Weekly brief email** (`weekly-brief`): Every Tuesday, bring each manager back with this week's moves across all their leagues and how last week's calls did, with some fun that gets people engaged. The brief is the primary sales tool: how good it is decides how many readers come into the platform and move to paid.
      - **Email delivery** (`email-delivery`): Every scheduled email reaches every eligible person exactly once, on time, without Isaiah tapping, pasting, or touching settings, and reports bounces and clicks and accepts replies so readers can give feedback.
    - **Game-day email** (`game-day-email`): Before kickoff, tell each manager the lineup changes worth making and nothing else.
    - **/home** (`home`): Show a manager with many leagues, in one screen, which decision to make first and where, and characterize each of their teams at a glance.
    - **League page** (`league-page`): Characterize one team, place it against its league and give its moves, with the reasoning one tap away. Show engaging charts, strengths and weaknesses, opponent analysis, and guide the owner on which move types fit their team's strategic options over the long run.
    - **Coach chat** (`coach`): Let a manager argue with the call: Coach explains and debates the engine's decision with the three analysts, and answers what-ifs through the engine, never by re-deciding on its own.
  - **Get managers in the door** (`grow`): Turn a visit into a connected Sleeper account that gets its first useful read in under a minute.
    - **Marketing site** (`marketing-site`): Show a visitor, with true examples, what they will get, and get them to connect a league.
    - **Signup and first read** (`signup-onboarding`): Get a new manager from Sleeper username to a true, specific read of their own team in under a minute, and capture enough about them to start the emails that convert them to paid.
  - **Get paid** (`earn`): Charge the managers who use it a lot, without taking the weekly email away from anyone.
    - **Billing** (`billing`): Let heavy users pay (Day Pass, Pro) and keep free users capped, never charging wrongly or locking out the weekly email. Marketing and UX seats keep analyzing and experimenting with ways to raise conversion.

## Decision engine (`decision-engine`)

**Purpose.** Decide each league's moves once or twice a week, and again when significant news lands (an injury report, a depth chart change): the action with named players and teams, why, valid until when, how sure, and how the three analysts vote. Every surface is built off that one decision, which comes from our own root data (the product's data advantage), never from an LLM reasoning over the latest web context alone.

**Serves** `win-the-decision`: One call computed once is the only way email, /home, the league page and Coach can agree.

**Owner.** engineer (engine lane). Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Two surfaces show different calls for the same league and week (F2).
- A call outlives its clock: a trade after the deadline, a lineup after kickoff (F3).
- Recommends a player who is out, cut, or not on the roster (F4).
- States an opinion with no named move (F5).

**Journeys.**

- `engine-one-call` (partly checked, `evals/surface-parity.test.ts`): Isaiah opens the email, then /home, then the league page, then asks Coach, for 12 Man. in week 13. Passes when: The drop, the add, the trade partner, the ask, the odds and the deadline are identical on all four. Gap: Checks email vs /home vs league page for trades and odds only. Drops, waiver adds and lineup calls are not compared, and Coach is not in the comparison at all.
- `engine-clock` (partly checked, `evals/scenario-matrix.test.ts`): A manager reads the brief one minute after the trade deadline, and again after Sunday kickoff. Passes when: No surface offers a trade after the deadline or a lineup change for a player whose game started. Gap: Email and /home builders are checked at several clocks; Coach is not (issue #320, Coach offered a trade after the Europa deadline).
- `engine-real-player` (checked in CI, `evals/scenario-matrix.test.ts`): A manager with an Out, IR or bye-week starter gets lineup and waiver advice. Passes when: Nothing names an unavailable or unrostered player as a start, add, or trade piece.

**Code.** `src/lib/decisions/**`, `src/lib/strategy/**`, `src/lib/engine/**`, `src/lib/players/**`, `src/lib/roster/**`, `src/lib/sleeper/**`, `src/lib/predictions/**`

## Lineup and waivers (`lineup-waivers`)

**Purpose.** Each week, name who to start, who to add and who to drop, from who is actually playing and producing.

**Serves** `decision-engine`: Lineup and waiver calls are most of the weekly moves a manager can act on.

**Owner.** engineer (engine lane). Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Email and Coach name different drops for the same add.
- Picks up a player with no role (ranked by dynasty value, not production).
- Tells a manager to swap in an auto-sub league.
- Sends a manager to Sleeper as the next step, where the phone app opens whichever league was viewed last, instead of our own deeper read of that league (Isaiah, 2026-12-04, 12 Man.).
- A "Fix lineup" button lands on more advice and more buttons instead of the change to make (Isaiah, 2026-12-05, Finders Keepers).
- A start/sit reason prints only Sleeper's projections, so the call reads as Sleeper repeated back instead of the engine's own read. Every start/sit reason leads with the engine's expected points and chance and names Sleeper's projection only as an input it blended (Isaiah, 2026-12-19, Imaginary Football).

**Journeys.**

- `waiver-same-drop` (not checked): 12 Man.: both TEs are out. The email names an add and a drop; Isaiah asks Coach who to drop. Passes when: Coach names the same add and drop as the email, in every turn. Gap: No test compares Coach's drop to the email's. PR #319 (one drop rule) is blocked.
- `lineup-who-is-playing` (checked in CI, `evals/game-day.test.ts`): Game-day email for a manager with a Questionable starter and a hot backup. Passes when: The call reads the matchup and recent points, never names a player with zero recent snaps.
- `lineup-engine-reason` (checked in CI, `evals/lineup-engine-reason.test.ts`): Imaginary Football: Isaiah has Tyler Allgeier at FLEX and Malik Nabers benched; Sleeper projects 11.5 and 7.3. He reads the Game Day call and asks whether it is our model or Sleeper's. Passes when: The email moves row, the Moneyballer card, the /home and league-page move, and Coach lineup_call.swaps all lead with the engine's expected points and chance, and name Sleeper's projections as the input; no lineup reason opens with "Sleeper projects". Gap: The engine still does not read a role change (Allgeier's 21 and 29 carries since Jeremiyah Love went on IR) or the defense matchup inside the blend; that needs a backtest before it moves a number.
- `lineup-one-scale` (checked in CI, `evals/league-scored-projections.test.ts`): 777. pays 0.2 a carry, first downs and long-play bonuses. Isaiah weighs Cam Ward, his starter (28.5 a game in 777. scoring), against Anthony Richardson, just added, before kickoff. Passes when: Both QBs' expected points are on 777.'s own scoring: each Sleeper projection is scored with the league's scoring_settings before it is blended with a season rate from 777.'s matchup points, so a new pickup is never behind by the gap between scales. Gap: The captured fixture projections carry points only, so the test injects two stat lines; recapturing with CAPTURED_STAT_KEYS makes every replayed line league-scored. Position-only bonuses (bonus_rec_te) are not in a projection line and are left out.
- `one-hole-one-player` (checked in CI, `evals/one-free-agent-pick.test.ts`): Europa: Quinshon Judkins is Out and the best healthy player on the bench is projected 3.9 points. Isaiah reads the lineup fix and the brief's claim for that hole. Passes when: One rule names the free agent for a hole (the Out starter's backup, then this week's projection, then recent points), and he is named over a healthy bench fit only when projected 2 or more points above it. A backup's number is labelled as the Out starter's, never printed as his own.
- `lineup-page-stays-in-app` (checked in CI, `evals/lineup-landing-in-app.test.ts`): Isaiah taps "Check 12 Man." on /home, reads the lineup call, and wants more. Passes when: The lineup page's main button opens our 12 Man. league page as him, Coach opens on that lineup, and Sleeper is only a secondary link that names no league, at 390px and desktop. Gap: The browser journey (scripts/journeys/run.cjs, lineup-page-stays-in-app) checks 390px and desktop nightly on production (preview runs are skipped until the Vercel bypass secret is set); the eval checks the rendered page on the real-league snapshot. Neither proves a Sleeper deep link opens the right league on iOS or Android, which is why Sleeper stays secondary.
- `fix-lands-on-fix` (checked in CI, `evals/lineup-landing-in-app.test.ts`): Isaiah taps "Fix Finders Keepers lineup" in the Game Day email (start Kyle Monangai for Jadarian Price) and expects the next screen to be where he makes the change. Passes when: The lineup page lists the change as a step, checks the league name above the button, and its first and only filled button is Make the change in Sleeper; the long call paragraph and a second primary button are gone; our breakdown and Coach are secondary links. Pages with nothing to change keep our league page as the main button. At 390px and desktop. Gap: The browser journey (scripts/journeys/run.cjs, fix-lands-on-fix) runs on live data, so it checks the fix layout only in weeks Finders Keepers has a change; the eval pins Isaiah's Monangai-for-Price case on the real-league snapshot every run.
- `checked-waivers-closest` (checked in CI, `evals/waiver-hold-line.test.ts`): Playoff week, no claim fires in Europa (Shhhh777). The brief's "Checked waivers" line must say which free agent came closest to his lineup and by how much, not lead with a backup QB who has no projection, and must not tell him to keep a bench player nobody proposed cutting. Passes when: From three managers' seats on the real-league snapshot, a projected week names the free agent closest to the lineup with both numbers, never a no-projection free agent while a projected one exists, and a keep appears only as "Keep X, the would-be drop".
- `superflex-cover-not-empty` (checked in CI, `evals/superflex-cover-claims.test.ts`): 12 Man.: one healthy QB, George Pickens (WR) in the superflex, Mason Rudolph on waivers. Isaiah reads the lineup card (no change) and the claim card under it. Passes when: No claim says a QB spot is empty or that an empty spot scores 0 while a healthy RB, WR or TE holds the superflex; in a week that counts the QB add is measured against that player by Sleeper's projection and claimed only past the 2-point edge, and that player is never the drop.

**Code.** `src/lib/email/trade-desk/waivers.ts`, `src/lib/email/trade-desk/waiver-pool.ts`, `src/lib/email/game-day/lineup.ts`, `src/lib/sleeper/auto-sub.ts`, `src/app/lineup/**`, `src/components/lineup/**`

## Trade advice (`trade-advice`)

**Purpose.** Give a sendable offer: the partner, the pieces each side gives, how fair it is, by when, and why it fits this roster.

**Serves** `decision-engine`: Trades are the decisions managers most want help with and least trust themselves on.

**Owner.** trade-advisor. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Names a partner but no return, or a return the partner cannot give.
- Offers an injured piece in redraft.
- Sells to a title rival.

**Journeys.**

- `trade-sendable` (checked in CI, `evals/seller-line-offers.test.ts`): A contender asks what to get for Tyler Warren. Passes when: The answer names a partner, both sides' pieces, a fairness percent and a trade-by time.

**Code.** `src/lib/trade/**`, `src/lib/strategy/verdict/ask.ts`, `src/lib/strategy/verdict/season-phase.ts`, `src/lib/strategy/verdict/buyers.ts`, `src/lib/email/trade-desk/deadline.ts`, `src/app/api/decisions/trade/**`

## Title odds and contend-or-sell (`title-odds`)

**Purpose.** Say honestly how likely this team is to make the playoffs and win, and whether to push or sell, with one number everywhere.

**Serves** `decision-engine`: Contend or sell sets the direction for every trade and waiver call.

**Owner.** stats-steward. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Card, analyst line, /home and email print different odds (issue #255).
- Injured starters keep full credit.
- A rank word ("2nd best", "not yet the favorite") ranks raw odds while the line prints a tie (issue #531): rank on printed odds, ties shared (titleStanding).

**Journeys.**

- `odds-one-number` (partly checked, `evals/surface-parity.test.ts`): Isaiah sees 12 Man. title odds on the card, in the analyst lines, on /home and in the email. Passes when: All four print the same percent. Gap: Analyst lines are not compared (issue #255).

**Code.** `src/lib/strategy/verdict/season-sim.ts`, `src/lib/strategy/verdict/from-sleeper.ts`, `src/lib/strategy/verdict/title-race.ts`, `src/lib/strategy/verdict/compose.ts`, `src/lib/strategy/verdict/load.ts`, `src/lib/strategy/verdict/bracket-sim.ts`, `src/lib/strategy/verdict/playoff-odds.ts`

## Weekly brief email (`weekly-brief`)

**Purpose.** Every Tuesday, bring each manager back with this week's moves across all their leagues and how last week's calls did, with some fun that gets people engaged. The brief is the primary sales tool: how good it is decides how many readers come into the platform and move to paid.

**Serves** `win-the-decision`: The brief is the weekly habit and the main growth lever; it renders the engine's calls, it does not make its own.

**Owner.** product-steward. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Says something the app or Coach contradicts.
- Leads with filler instead of the move.
- Shows a league the manager left, or misses one.
- Gives a reader with one to three leagues counts instead of a read: "your 1 league", a builds map with no plan, no season plan for a redraft or best-ball team.

**Journeys.**

- `brief-one-league-season-plan` (checked in CI, `evals/season-plan.test.ts`): A manager with only one redraft or best-ball league (Isaiah's 777. test account, Dec 15) opens the Tuesday brief in the regular season and in a bracket week. Passes when: The league is named, never counted; it gets a season plan (plan name, where it stands in the title race, its strongest and thinnest room, one move or one hold) and the league page prints the same plan; no age map for a one-season reader; the content lint is clean.
- `weekly-sealed-approval` (checked in CI, `evals/sealed-weekly-send.test.ts`): A new version of the Tuesday email is deployed. Isaiah gets the preview at his own address Monday, even if no account uses that address; every other account waits. Passes when: Nobody else gets anything until he taps Approve on that exact version; after it, each reader gets it once a week, an opted-out one never; any other version, or missing player data, sends nothing.
- `brief-every-league` (partly checked, `evals/weekly-brief.test.ts`): Isaiah's Tuesday brief, all his real leagues, at 390px and 680px. Passes when: Every active league appears, each item is a move or a hold, every link opens that league, and nothing fails the content lint. Gap: Renders one user's snapshot as HTML; nobody's brief is opened in a phone-width browser in CI, and only one user is covered.
- `brief-offseason` (partly checked, `evals/offseason-brief.test.ts`): After the NFL regular season (Sleeper season_type post or off), Isaiah's Tuesday brief, all his real leagues. Passes when: The cron sends the offseason brief instead of exiting; every league prints how it finished and a move or an honest hold; dynasty leagues name the next draft's 1sts with slots by final record and who holds the user's own 1st; reset leagues invent no move; an unreadable NFL state opens an incident. Gap: Renders the snapshot with the season type set by hand: no captured offseason Sleeper state yet, and a league renewed for the next season (0-0 records) prints no result until slice 2 reads previous_league_id.
- `brief-look-back` (checked in CI, `evals/look-back.test.ts`): The brief grades last week's calls. Passes when: Only final scores are graded, and a tied call reads as a tie.

**Code.** `src/lib/email/build-brief.ts`, `src/lib/email/weekly-brief.ts`, `src/lib/email/offseason-brief.ts`, `src/lib/email/trade-desk/**`, `src/app/api/cron/weekly-brief/**`, `src/lib/email/sealed-read/**`, `sealed/**`

## Game-day email (`game-day-email`)

**Purpose.** Before kickoff, tell each manager the lineup changes worth making and nothing else.

**Serves** `win-the-decision`: Lineup moves are time-boxed; this is the one reminder that lands in the window.

**Owner.** product-steward. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- A close call reads one way in the email and another on /home or in Coach. Every surface prints the number the engine compared (a Questionable player counted at his chance to play) and the same verdict (QA 2026-12-20, 12 Man.: /home said Gordon II was ahead 10.2 to 5.5 "(60%)", hiding the 7.2 the engine weighed).

**Journeys.**

- `game-day-only-real-moves` (checked in CI, `evals/game-day.test.ts`): Saturday morning, a manager with one Out starter and one optimal lineup. Passes when: One email per person per week; the Out starter gets a named replacement; the optimal league says so in one line.

**Code.** `src/lib/email/game-day/**`, `src/app/api/cron/game-day/**`

## Email delivery (`email-delivery`)

**Purpose.** Every scheduled email reaches every eligible person exactly once, on time, without Isaiah tapping, pasting, or touching settings, and reports bounces and clicks and accepts replies so readers can give feedback.

**Serves** `weekly-brief`: A brief that does not arrive serves nobody.

**Owner.** engineer (on call). Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Sends nobody (all-or-nothing lint).
- Sends twice (dedupe keyed on template version).
- A test account's email looks like a customer's, so the owner cannot tell a test from a real send (2026-12-08).
- Two accounts that are one person (same inbox, same Sleeper user) each get a copy.
- Needs Isaiah to act to go out.
- A preview, with its Hold button, misses Isaiah's own inbox (previewRecipients always includes it, no env var; 2026-12-05).
- Bounces, clicks and replies are not reported, so nobody knows who stopped reading or what readers want changed.

**Journeys.**

- `delivery-zero-taps` (partly checked, `evals/send-claim.test.ts`): Tuesday 7 AM CT arrives with no action from Isaiah. Passes when: Every eligible person gets exactly one brief, and a ledger records each send. Gap: Send claim and lint tiers are tested; the stored per-week send decision and send ledger are not built yet (email rebuild plan, due Dec 7 and Dec 11).
- `delivery-test-vs-real` (checked in CI, `evals/email-audience.test.ts`): Tuesday 7 AM CT: Isaiah has several accounts on his own Sleeper name, plus team test accounts. Passes when: Isaiah gets one copy across all his accounts and test accounts get none; a second account on the same inbox and Sleeper user gets no copy; two inboxes on one customer's Sleeper name both get theirs; a preview or welcome to a test account starts [Test].
- `delivery-feedback-loop` (not checked): A reader's brief bounces, another clicks a trade item, a third replies with a complaint. Passes when: Each bounce, click and reply is recorded against that reader and that week's send, and shows on /admin/email. Gap: No bounce, click or reply tracking exists today; replies land in the shared inbox only.

**Code.** `src/lib/email/send-*.ts`, `src/lib/email/sender.ts`, `src/lib/email/recipient.ts`, `src/lib/email/audience*.ts`, `src/lib/email/holds.ts`, `src/lib/email/held-ledger.ts`, `src/lib/email/render-drift.ts`, `src/lib/email/lint-policy.ts`, `src/lib/email/unsubscribe.ts`, `src/lib/email/subscriptions.ts`, `src/lib/email/brief-schedule.ts`, `src/lib/email/approval-slots.ts`, `src/lib/email/mailing-address.ts`, `src/lib/email/feedback-notify.ts`, `src/lib/email/aar-notify.ts`, `src/app/api/cron/aar-notifications/**`, `src/app/api/cron/incident-watch/**`, `src/app/api/email/**`, `src/app/admin/email/**`, `scripts/ops/email-dry-run.mjs`, `.github/workflows/email-dry-run.yml`

## /home (`home`)

**Purpose.** Show a manager with many leagues, in one screen, which decision to make first and where, and characterize each of their teams at a glance.

**Serves** `win-the-decision`: Multi-league managers are the target customer; this is their front door.

**Owner.** product-steward. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Floating pills cover the first decision on a phone.
- Reads 'Week 12 ahead' on Sunday night.
- Disagrees with the email it was linked from.

**Journeys.**

- `home-first-decision` (partly checked, `evals/decision-home.test.tsx`): Isaiah taps an email link on his phone and lands on /home. Passes when: At 390px the first decision is fully visible, uncovered, and its button opens the named league. Gap: Rendered as HTML only. No browser at 390px checks layout, overlap, or tap targets.

**Code.** `src/app/home/**`, `src/components/home/**`, `src/lib/home/**`

## League page (`league-page`)

**Purpose.** Characterize one team, place it against its league and give its moves, with the reasoning one tap away. Show engaging charts, strengths and weaknesses, opponent analysis, and guide the owner on which move types fit their team's strategic options over the long run.

**Serves** `win-the-decision`: This is where a manager checks the why behind a call before acting on it.

**Owner.** product-steward. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Raw engine terms on the default view.
- Says 'nothing to trade' with no move while /home has one.
- A dynasty-only read (a rookie's dynasty trade value, future capital, a multi-year plan) on a redraft or best ball page.

**Journeys.**

- `league-page-first-move` (partly checked, `scripts/journeys/run.cjs`): A league-mate taps a league link from the email on a phone, signed out. Passes when: No sideways scroll, no error text, the lead decision is not covered by floating pills, and it names a move or a hold. Gap: Runs nightly on production and on every PR preview once the Vercel bypass secret is set. Issue #298 (a league page leading with 'Nothing to trade this week.' while /home names a move) is fixed by the shared week build (week-decisions.ts), so the journey now fails on it outright.
- `league-page-same-call` (partly checked, `evals/league-page-parity.test.ts`): After the deadline, Isaiah opens a league that /home flagged for a lineup fix. Passes when: The league page leads with the same lineup fix. Gap: Offline on the real-league snapshot (evals/league-page-parity.test.ts): every league's page moves match /home's and lead before the call (#395). Signed-in browser journey `league-page-matches-home` in scripts/journeys/run.cjs checks the same against production nightly; previews run signed out.
- `league-page-format-respected` (checked in CI, `evals/rookie-value-format.test.tsx`): A redraft or best ball manager opens their league page and reads a rookie's card. Passes when: No dynasty trade value prints there; dynasty and keeper rookies keep the block (#596).
- `league-page-one-build-name` (checked in CI, `evals/team-identity-build-name.test.ts`): Isaiah reads the brief's line for Europa ("Prime, WR-led, stars, light at RB"), then opens the Europa league page. Passes when: The Team identity card's build and headline use that same line, name no archetype, and print no shape-match percent.

**Code.** `src/app/leagues/**`, `src/components/league/**`

## Coach chat (`coach`)

**Purpose.** Let a manager argue with the call: Coach explains and debates the engine's decision with the three analysts, and answers what-ifs through the engine, never by re-deciding on its own.

**Serves** `win-the-decision`: Debate builds the trust that makes a manager act on the call.

**Owner.** coach-quality. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**How it fails users.**

- Names a different move than the email or the board.
- Changes its answer between turns.
- Recommends a trade after the deadline.
- The input box cannot be used on a phone.

**Journeys.**

- `coach-mobile-ask` (partly checked, `scripts/journeys/run.cjs`): Isaiah opens Coach on his phone, types a question, edits it, and sends. Passes when: At 390px the input is visible above the keyboard, editable, and sends; the answer renders. Gap: Signed-in journey `coach-knows-home-move` types and sends at 390px nightly on production (box visible, uncovered, 16px+, typing lands, answer within 30 s). The on-screen keyboard is not simulated.
- `coach-matches-engine` (partly checked, `evals/coach-league-identity.test.ts`): Isaiah asks Coach 'who should I drop for the TE add?' in 12 Man. Passes when: Coach's answer names the engine's add and drop, and a post-answer check flags any contradiction. Gap: Ownership contradictions are checked after the answer; move contradictions (drop, add, trade, deadline) are not.
- `coach-connection-drops` (partly checked, `scripts/journeys/run.cjs`): Isaiah sends Coach a trade question and the connection drops before the answer comes back (Dec 11, Dynasty Disasters: a red "Failed to fetch" and no reply). Passes when: At 390px and desktop the page never shows the browser's raw error. If the server saved the reply, it appears; otherwise a plain sentence says the connection dropped and the question is back in the box. Gap: The journey simulates the dropped connection in the browser (no model call); evals/fetch-error.test.ts locks the server time budget and every client fetch error. Why a given connection dropped is not visible without Vercel logs; slow turns now log [coach:slow].
- `coach-knows-home-move` (partly checked, `scripts/journeys/run.cjs`): On a phone, Isaiah asks Coach what lineup change to make in the league /home flagged. Passes when: Coach names the same start and sit /home shows, and never says lineup data is not in its context. Gap: Fixed by #392 (Dec 4: Coach opens with LeQuint Allen Jr. over Tank Bigsby). The real Coach answer is checked nightly on production only; every deployment stubs the answer, so no deployment spends model budget (Dec 15: one real question per deployment spent the whole $30 daily cap by 10 AM CT).
- `coach-budget-paused` (partly checked, `scripts/journeys/run.cjs`): Isaiah asks Coach a question after the day's model budget ran out (Dec 15: the route answered the raw code "budget_exceeded"). Passes when: At 390px and desktop the page says Coach is paused and the time it reopens, never a code, and the question is back in the box. Gap: The journey stubs the 503 in the browser (no model call); evals/budget-paused.test.ts locks that every LLM route answers through budgetPausedBody and that the cap opens one incident instead of emailing the owner.

**Code.** `src/app/api/coach/**`, `src/lib/coach/**`, `src/components/league/coach-chat.tsx`, `src/components/league/ask-coach-button.tsx`

## Marketing site (`marketing-site`)

**Purpose.** Show a visitor, with true examples, what they will get, and get them to connect a league.

**Serves** `grow`: Every ad, creator link and search lands here first.

**Owner.** marketing-lead. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**Journeys.**

- `site-visit-to-signup` (partly checked, `scripts/journeys/run.cjs`): A visitor from a Reddit ad on a phone reads the homepage and signs up. Passes when: At 390px the claim, the sample and the signup form are reachable without horizontal scroll, and submitting records a funnel event. Gap: The browser journey checks layout, that the signup field is within two screens at 390px and 1280px, and that the page sends landing_view and, on a tap of the field, signup_form_start (answered in the browser, never stored); it does not submit the form (funnel events are unit-tested in evals/funnel.test.ts).
- `signup-survives-lost-file` (partly checked, `scripts/journeys/run.cjs`): A visitor on a weak phone connection opens the homepage and one of its script files drops a second in (incident #1092, 2026-12-22). Passes when: For every script file the homepage loads, dropping it once leaves the signup form on screen, with one reload at most; a file that never loads never reloads the page more than once. Gap: Walks the homepage at 390px only; the other pages share the same error boundaries (evals/chunk-reload.test.ts).
- `ad-arm-lands` (partly checked, `scripts/journeys/run.cjs`): A manager taps one of the three homepage message-test ads on a phone (bet 1, 2026-12-08). Passes when: At 390px and 1280px each arm's URL shows that arm's headline, the signup button sits inside the first screen, there is no horizontal scroll, and the daily report counts the visit under that arm. Gap: The browser journey checks the headline, the button position, scroll, and that each arm sends landing_view and signup_form_start (answered in the browser, never stored, so journeys are never counted as visits); the per-arm count is unit-tested in evals/daily-funnel.test.ts and evals/message-test.test.tsx, not read back from production.
- `scout-ad-lands` (partly checked, `evals/league-scout.test.tsx`): A manager taps the 'Scout every team' ad on a phone, types a Sleeper username, and sees every team in their league before anyone asks for an email (issue #591, 2026-12-10). Passes when: The landing asks only for a Sleeper username; the result shows every roster with yours first, the builds map, the room grid, and per opponent only angles backed by a room rank or the plan; no title-race team reads as a seller; trade moves never read as now after the deadline; the email ask comes after the read and keeps the ad's utm tags. Gap: Checked offline on the real-league snapshot (all 8 izzydabomb leagues) and by rendered HTML; the browser journey (scripts/journeys/run.cjs, scout-ad-lands) types a username at 390px and desktop with Facebook's in-app user agent and checks the scouting line shows within 1.5 s of the tap (#758), but does not check the room grid or angles in the browser.
- `offseason-ad-lands` (partly checked, `evals/offseason-scout.test.tsx`): A dynasty manager taps a 'Win your offseason' ad after their season ends, types a Sleeper username on /offseason, and lands on their league's offseason card (2026-12-14). Passes when: /offseason asks only for a username and shows a made-up sample under the form; the result opens at the offseason card for dynasty and keeper leagues past the deadline; the top rookie 1sts match projectedDraftSlots; every age-watch veteran equals the brief's offseason drops; every seller buy is backed by your room level; no line promises an email. Gap: Checked offline on the real-league snapshot and by rendered HTML and screenshots at 390px and 1280px; no browser journey walks /offseason on production yet.
- `team-type-ad-lands` (partly checked, `evals/team-type.test.tsx`): A dynasty manager taps a 'What kind of dynasty team do you have?' ad on a phone, types a Sleeper username on /team-type, and lands on their own team's card with its build, its plan and what each means (2026-12-19). Passes when: /team-type asks only for a username, with the form inside the first screen and a labeled made-up sample under it; the page prints the nine builds and six plans from the engine; the result opens at the reader's own card, which prints the brief's build line, that build's meaning and, for dynasty and keeper leagues, the plan's meaning and job; the ad's utm tags survive; no line promises an email. Gap: Checked offline on the real-league snapshot (all 8 izzydabomb leagues) and by rendered HTML; the browser journey (scripts/journeys/run.cjs, team-type-ad-lands) checks the headline, the form position, the tap through to the reader's card and the tags at 390px and desktop, but not the wording of each line.
- `scout-form-before-script` (checked in CI, `evals/scout-go.test.tsx`): A manager on a slow phone in Facebook's or Instagram's in-app browser types a Sleeper username on a scout landing and taps before the page's script has loaded (about 2 s on Slow 4G), and still lands on their league (2026-12-20). Passes when: The scout form is a plain GET to /api/scout-go, which opens /my-league/<username> with the landing's utm tags and section, the same URL the script opens; a blank submit returns to its own landing; another site's tags and unknown sections are dropped.

**Code.** `src/app/page.tsx`, `src/components/landing/**`, `src/app/how-it-works/**`, `src/app/pricing/**`, `src/app/vs-fantasypros/**`, `src/app/changelog/**`, `src/lib/changelog/**`, `src/app/library/**`, `src/app/methodology/**`, `src/app/scoreboard/**`, `src/app/my-league/**`, `src/components/scout/**`, `src/lib/scout/league-scout.ts`, `src/lib/scout/angles.ts`, `src/lib/landing/league-scout-copy.ts`, `src/app/offseason/**`, `src/lib/scout/offseason.ts`, `src/lib/landing/offseason-copy.ts`, `src/app/team-type/**`, `src/lib/landing/team-type-copy.ts`, `src/components/landing/sample-team-type.tsx`

## Signup and first read (`signup-onboarding`)

**Purpose.** Get a new manager from Sleeper username to a true, specific read of their own team in under a minute, and capture enough about them to start the emails that convert them to paid.

**Serves** `grow`: The first read is when a visitor decides whether this is worth coming back to.

**Owner.** marketing-lead. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**Journeys.**

- `signed-in-skips-homepage` (checked in CI, `scripts/journeys/run.cjs`): Isaiah, signed in, types dynastygeneral.app and expects his own teams, not the signup page. Passes when: At 390px and 1280px a signed-in visit to / lands on /home with its utm tags, shows no signup copy, /pricing's See your teams opens /home, and signed-out visitors (ads, the homepage message test) still get the homepage.
- `signup-first-read` (partly checked, `evals/welcome-brief.test.ts`): A new manager enters a Sleeper username on a phone. Passes when: They see their own teams characterized with real facts, and get a welcome email naming a first move or none. Gap: The welcome email is tested; the signup-to-first-screen path is not walked in a browser.
- `owner-daily-stats` (partly checked, `evals/daily-funnel.test.ts`): Every morning Isaiah reads one message with yesterday's signups, conversions, visits, and email opens and clicks per email type. Passes when: Paid comes from Stripe (not the signup date), opens and clicks are split by email type and print 'not tracked' rather than 0% until tracking is verified, and no test or team account is counted. Gap: Counting is unit-tested; the live endpoint and the morning relay are checked only by the daily workflow posting to the 'Growth stats (daily)' issue.

**Code.** `src/app/connect/**`, `src/app/login/**`, `src/app/auth/**`, `src/app/api/auth/**`, `src/app/api/brief-signup/**`, `src/app/api/funnel/**`, `src/lib/auth/**`, `src/lib/growth/**`, `src/lib/email/link-source.ts`, `src/lib/email/welcome-*.ts`, `src/app/api/cron/welcome-notice/**`, `src/proxy.ts`

## Billing (`billing`)

**Purpose.** Let heavy users pay (Day Pass, Pro) and keep free users capped, never charging wrongly or locking out the weekly email. Marketing and UX seats keep analyzing and experimenting with ways to raise conversion.

**Serves** `earn`: This is the revenue.

**Owner.** product-steward. Open PRs touching this pillar: no cap (more than 2 gets an overlap note).

**Journeys.**

- `billing-cap-then-pay` (not checked): A free user hits the daily Coach cap and buys a Day Pass. Passes when: The cap message names the price, checkout completes in Stripe test mode, and the cap lifts immediately. Gap: Billing is off until the 2027 rookie draft; nothing tests the path.
- `founder-pro-one-price` (partly checked, `evals/founder-pro-price.test.ts`): A user deciding on Founder Pro sees one price everywhere and is charged exactly that. Passes when: /pricing, /account and checkout read $10 a month / $90 a year from one module; checkout refuses a Stripe price that charges anything else, a closed offer, and a 101st seat. Gap: Checked in code and on the price guard; not yet walked through Stripe test-mode checkout in a browser.
- `stripe-webhook-delivers` (partly checked, `evals/stripe-webhook-health.test.ts`): A user pays for Founder Pro and the app makes them Pro and tells Isaiah the same day, even if Stripe's webhook failed. Passes when: Our Stripe endpoint is the www URL with no redirect or auth gate in front of it; the hourly watch repairs a drifted endpoint, resends undelivered events, writes any paid subscription the webhook missed, and opens an incident if it is still unhealthy. Gap: Rules and repair checked in code; the live state is read by the hourly incident watch, not by a browser journey.

**Code.** `src/lib/billing/**`, `src/lib/stripe/**`, `src/lib/consumption/**`, `src/app/api/checkout/**`, `src/app/api/stripe/**`, `src/app/api/billing-portal/**`, `src/components/billing/**`
