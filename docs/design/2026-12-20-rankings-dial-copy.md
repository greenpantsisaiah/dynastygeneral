# Design note: /rankings dial counts from one source

- **Pillar and purpose.** `marketing-site`: turn a visit into a connected Sleeper account. Parent: get managers in the door. /rankings is a public page in the site footer, and a visitor who sees it contradict itself trusts the rest less.
- **The user problem.** A signed-out visitor at 390px reads "The first three move the table on this page in real time. The other five shape Coach", then sees seven dials tagged "Affects this table" and one locked. The unlock note says "no payment until calibration ships" while the nav leads to a live $10 a month Founder Pro (QA sweep, 2026-12-20).
- **Outside evidence (OR37).** Not applicable: this is a fact about our own page, not about how managers play.
- **Designed from the purpose.** Every sentence that counts dials is built from the lists the lab renders, so the page cannot describe dials it does not show. Kept: the lab layout and dials. Replaced: four typed count sentences with `RANKINGS_DIAL_COPY`. Removed: an unused landing file that still carried the retired "calibration ships" claim (most of this PR's line count).
- **One source of truth.** `RANKING_DIAL_IDS` and `ENGINE_DIAL_IDS` in `src/lib/lab/dial-types.ts` (moved from the lab component), next to `DIAL_SPECS`, which owns the dial names.
- **Failure modes.** Stale copy after a dial moves lists: closed, the copy is derived. A new dial missing from both lists: the test fails. Signed-in and league views read the same constant.
- **What breaks at scale.** Nothing: static strings computed once at module load.
- **How we will know it works.** `evals/rankings-dial-copy.test.ts` in `npm test`: every dial in exactly one list, the printed counts equal the list lengths, and no /rankings file types a count or "calibration ships".
