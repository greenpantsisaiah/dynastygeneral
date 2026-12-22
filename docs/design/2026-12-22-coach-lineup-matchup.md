# Design note: Coach's lineup call carries the matchup read and the auto-sub setting

Pillar: coach. Issue #219 (owner rules OR2, OR10).

Purpose: Coach exists to answer the decision in front of the manager. During the fantasy playoffs a "start X or Y?" is a title question. Today Coach answers it without the defense read and the auto-sub fact that the Game Day email and /home print beside the same lineup, so the two surfaces can disagree.

Facts and their one source:
- `matchups`, `best_matchup`: copied from `LeagueLineup.matchups` / `bestMatchup`, which are built by `buildDefenseTable` and worded with `rankPhrase`, the email's own words. Coach computes none of this.
- `auto_sub`: `LeagueLineup.autoSub`, built from `readAutoSubPolicy`. `sub_start_time_eligibility` and `sub_lock_if_starter_active` stay out of copy.
- Best ball: unchanged. `lineup_call_skipped` is "best ball sets itself".

Guard: `findMatchupContradictions` runs after the model. It flags a reply that calls a bottom-3 matchup soft or the best matchup tough, and a reply that benches a Questionable starter "in case he sits" in an auto-sub league without naming the auto-sub. The route appends a correction and logs `[coach:lineup-matchup]`, which opens an incident. Prompt: one rule line, so the matchup is cited only when it decides the call (the pre-mortem: Coach lecturing about defenses on every answer).

Test: `evals/coach-lineup-matchup.test.ts` runs every izzydabomb league on the real-league snapshot.
