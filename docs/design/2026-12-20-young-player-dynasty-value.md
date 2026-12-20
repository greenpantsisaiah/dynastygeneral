# Design note: young players are not marked down for age on a dynasty value

Pillars: decision-engine (player values), league-page (keeper slate), coach (pricing). Issue #917.

Purpose: a dynasty manager deciding who to keep needs a young player's value to read at least what the trade market pays. Before this change the rubric applied the single-season production age curve to a dynasty value whose market prior already prices youth, so every player before his peak shelf was marked down twice (Carnell Tate, 22, WR: -7.6 pts, out of the Finders Keepers 3-keeper slate behind Lamar Jackson, 29, on IR).

Fix at the shared layer: one adapter, `dynastyAgeMultiplier` in `src/lib/players/age-curve.ts`, used by the RB, WR and TE rubrics. Before the peak shelf it returns 1.0; at and past the shelf it is the unchanged `ageMultiplier`. The QB tier curve drops its under-26 discounts for the same reason. Past-peak decline is unchanged.

Facts and their one source: peak shelves from `AGE_SHAPES` / `agePeakBand`; the value every surface reads is `playerValuesById` through the VALUE_MODE seam.

Proof: `evals/young-player-dynasty-value.test.ts` on the real-league snapshot. Tate's age row is 0, his value is within 3 pts of market, he is in the keeper slate ahead of Lamar; across every league no pre-peak player has a negative age row and past-peak players still do.

For review: stats steward and canon keeper should rule on whether a small pre-peak boost (rather than neutral) is defensible. This change is neutral on purpose: it removes a double count and adds no new claim.
