# Design note: a free agent is a free agent, and "stash" means future value (#983)

- **Pillar and purpose.** decision-engine (one claim or hold line, computed once), read by weekly-brief, home and league-page. Parent: win the decision in front of you.
- **The user problem.** Council run 5 (Dec 20), 4 seats. Imaginary Football: "Jayden Daniels has 2 games for you" about a player nobody rosters. 12 Man.: Kyler Murray, Courtland Sutton and Mark Andrews "are stashes", advice a patient build would read as wrong.
- **Cause.** (1) `startInputs` marks an add with past games on this roster as `wasYours`, not `freeAgent`; under 3 games no rate is blended, so `aloneWhy` fell to the rostered wording. (2) `holdLine` and the claim reasons printed "stash" for every add that was not a lineup fix, with no check on the player.
- **Outside evidence (OR37).** Dynasty writing uses "stash" for a young or developing player held for later value. No survey of our own readers beyond the council; thin, and low risk because the replacement word ("bench depth") is plain.
- **Designed from the purpose.** One helper owns the word: `isStash` is the canonical age curve's `isPrePeak` (QB under 27, RB under 23, WR and TE under 25). No age on file reads bench depth. Not used: a value trend, because the claim builder has no trend input and one measure is enough (OR39).
- **One source of truth.** `src/lib/roster/stash-word.ts` (`isStash`, `notLineupFix`, `keepWord`), called only by `waivers.ts`, whose lines the brief, /home and the league page print unchanged. The free-agent wording stays in `blendInputs`.
- **Failure modes.** Sleeper's age field can be a year stale (#976), so a player on his birthday edge can read either word. Claims saved in an earlier brief keep that brief's text until the next one.
- **What breaks at scale.** Pure functions; no fetches.
- **How we will know it works.** `evals/checked-waivers-wording.test.ts` scans every claim and hold line on the three surfaces for three seats on two captures (44 failures on main). Detection: the brief lint adds `[brief:waiver-wording]`, which holds that person's send.
