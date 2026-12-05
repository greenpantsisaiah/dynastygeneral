# Design note: a team's build label must be true and must set it apart

- **Pillar and purpose.** `league-page` (characterize one team and place it against its league), served by `decision-engine` code (`src/lib/strategy/archetypes`, `ranking`, `team-identity`). Parent: win the decision in front of you. A build label that is false, or that every team gets, characterizes nothing and teaches the manager nothing about his long-run plan.

- **The user problem.** Dec 4 real-league snapshot: the Team Identity build on all 7 of Isaiah's teams read "QB Volume Replacement" at 100% confidence, tagline "Anchor went down. Promote depth...". 12 Man. (Jayden Daniels healthy, a patient 2028 build) and Imaginary Football had no injured QB. The game-day redesign thread found it while designing "characterize your team" for the email, which needs a true build label to stand on.

- **Designed from the purpose.** A build label is a claim ("Anchor went down", "No anchor at RB", "Young across the board"). It is true only if the roster meets that claim, and useful only if most of the league does not. So:
  1. Each archetype marks the signal that IS its claim `required`; drift is the weighted average times every required score, so a failed claim zeroes the build instead of being outvoted by signals every roster meets.
  2. "Top N at position" reads a position rank (`positionalSearchRanks`), not the global search_rank (which made "no top-6 TE" true for everyone).
  3. Hoarding, youth and age are league-relative (`user_league_rank`, must beat the league median), not fixed counts that every 30-man dynasty roster passes.
  4. The injury build reads `top_unavailable` (best player Out / IR / PUP / Suspended or on the roster's IR).
  5. `rankArchetypes` records `league_share` (share of the other rosters the build also fits) and breaks ties toward the rarer build instead of catalog order.
  6. `analyzeTeamIdentity` never names a build more than half the league shares; if nothing distinctive is left it says Well-Rounded. Its risk read is null (unknown) when inflections were not resolved, never "0 inflection windows".
  Kept: the catalog, drift scoring, openings, pivots. Replaced: body-count and global-rank signals on the archetypes that misused them.

- **One source of truth.** `rankArchetypes` stays the one archetype ranker for the hub, Coach, scout, briefings and the identity panel; the fix lives there and in the catalog, so every consumer gets it. Unavailability reuses `UNAVAILABLE_STATUSES` (`verdict/ask.ts`).

- **Failure modes.** Draft-time push_path reads archetype drift; a gated archetype now contributes 0 where it used to fire falsely. Pre-season, record-gated builds read at half strength (neutral 0.5) instead of full. The real-league fixture's player pool is trimmed, so its position ranks are slightly tighter than production's.

- **What breaks at scale.** One extra pass per request: 17 archetypes x ~12 rosters of cheap fit scoring; the position-rank map is built once per players-cache entry.

- **How we will know it works.** `evals/archetype-fit-real-league.test.ts` (journey `league-page-true-build`): every archetype has a required gate; on every roster of every real league the injury build appears only with the QB out and no named build is shared by more than half the league; Isaiah's teams get different labels.
