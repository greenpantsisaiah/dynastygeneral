# Design note: characterize-first welcome (welcome12)

Pillar: signup-onboarding. Parent purpose: help a new dynasty manager win the decision in front of him, then pay.

Goal: a new signup opens the welcome and sees, per dynasty team, what kind of team it is against his league, what research says that means long term, and the one move. Isaiah approved mockup v2 on 2026-12-18 ("This is perfection").

Order per league card (Isaiah's first principles, 2026-12-18):
1. Characterize: plan chip, roster value and future picks rank bars, room chips, builds map (signed PNG), plan mix of the league.
2. Research: one cited finding (RB age, WR age, WR draft round) with the reader's players placed on it. No citation, no line (`WELCOME_RESEARCH` in `src/lib/email/welcome-read.ts`).
3. Move: the scout's sell or hold line with the trade clock.

Sources: `DeskLeague.plan`, `DeskLeague.builds`, `loadLeagueScout` (offseason sells, buyers, `myRoster`), `peakWindow` / `peakPosition` (`age-curve.ts`), `slotLabel`, `planName`. No new computation of plans, builds or sells.

Email safety: tables only, no SVG, `background-color` plus `bgcolor`, map is an `<img>`.

Proof: `evals/welcome-characterize.test.ts` (real-league snapshot, every league alone and together).

## Round 2 (design-qa and claims-steward on #838)

- Size: 135 KB went to 85 KB on the real-league account (Gmail clips at about 102 KB). Each age study is now one strip, not one row per player. The rank bars and strips use cellspacing in place of per-cell styles. The lint holds anything over `MAX_HTML_BYTES`. For a big account, `WELCOME_COMPACT_STEPS` drops the second finding, then all findings, then the plan mix and 1sts. After that, only the first N teams get full cards. A 40-league case renders at 90 KB.
- Research fits the team: a past-peak study prints only at a position the team is selling (the scout's sell list). A "peak years ahead" study prints when the whole top of a room is at or before the window. The NFL round rates print for a WR-light team holding a top-4 1st, labelled as not a forecast for that pick. A card can carry 0 to 2 findings.
- The move never sells below the brief's value bar, so Dynasty Disasters now reads "Hold the core". Buyers print with their room rank.
- Layout as the mockup:
  - the map sits beside the rank bars;
  - the hero rows print each team's job;
  - cards are in buyers-first order;
  - the plan mix and the 1sts strip both show;
  - a bye or a finished season gets a "This week" line;
  - one-season leagues are one compact table;
  - the footer gives the map and peak-window footnote.
- Allowed drift from the mockup:
  - Europa sells Warren alone, the only veteran over the bar; the mockup's Adams and Meyers are under it.
  - Research lines print the full cited claim and source.
  - The close stays FOUNDER_REPLY with the brief and Game Day lines, and Founder Pro stays (Isaiah's 2026-12-15 and 2026-12-18 rulings).
- Contract: `evals/design-contracts/welcome-characterize.ts`, checked against `docs/design/approved/2026-12-19-welcome-characterize.html` and the render.

## Round 3 (design-qa second pass)

- The cards and the hero list follow the mockup: buyers, then builders and sellers, Middle last (`CARD_ORDER`).
- The subject uses words: "a Contender, two Patient builds, a Tank and a Middle team". This replaces the count-before-plan form.
- Each one-season row shows the seed and the title chance, then a short call ("Lineup already optimal", or the first sentence of a change or a check).
- The record chip carries the seed ("12-2 · seed 2").
- The 1sts strip has a legend.
- The map beside the bars is the `v=thumb` image: three large words (younger, older, stars ↑) and large dots.
- A seller with a single sell gets the job "Sell Jaylen Warren". "Sell the veterans" is used only when there are two or more sells.
- The text version's one-season button reads "Set this week's lineups", the same as the HTML.
- Founder Pro is gone from the characterize-first layout, as in the approved mockup. The older layout keeps it.
- Claims: the WR line now reads "at or before the start of the 25 to 29 peak" (claims steward). C-071 and C-072 are drafted in the register and wait for Isaiah's yes before customers get them.

## Round 4 (design-qa round 3 on #838)

- The seed prints only for a team in the bracket (alive or bye).
- A one-season row with no lineup call states the league's fact ("Season over", "Consolation game, it does not count", else "Nothing to set this week"); never "No lineup call".
- Your own 1st held by another team is shaded on the 1sts strip in a light blue-gray, with a legend entry, and the caption names its slot ("Your own 1st (1.01 by current standings) belongs to ..."). `PlanRead.ownNextFirst.slot` carries it from `projectedDraftSlots`.
- Allowed drift: Smells like jabroni spirit reads "Consolation game, it does not count" where the mockup said "Season over", because Sleeper has the team in a consolation game, not eliminated.

## Follow-up: resend to one campaign, and the engagement report

Purpose (signup-onboarding): the 10 search-ad signups (dg_search_t1) got the old welcome; 2 opened the app and 0 came back. Isaiah asked to send them this version and to report how they and new signups engage with it.

- One cohort rule (`resendCohort` in `src/lib/email/welcome-resend.ts`): landing_brief signups, not team or internal, whose `signup_utm` reads as the named campaign through `cohortChannel(parseSignupSource(...))`, the same channel rule as the daily report's signup table.
- Preview goes to Isaiah only, one rendered body per signup. Send refuses unless the version has cleared its Hold (`resolveSendMode` is broadcast) and the cohort size equals the `expect` the operator typed, so a changed cohort can never be mailed by accident.
- Dedupe per version (`welcome_resend:{version}` row, or a welcome_brief sent after this version's notice). Opt-outs, the lint, `markForAudience` and List-Unsubscribe apply as in the signup send.
- Report: counts only (accounts, got the welcome, clicked, opened the app, asked Coach, came back on 2+ days), for the resend cohort and for new signups since this version, from `product_events`.
- Run from the "Ops welcome resend" workflow, so nobody pastes a token.
