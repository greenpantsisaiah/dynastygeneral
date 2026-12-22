# Design note: public backtest pages claim only what the sample supports

PR #1005. Fixes #1002.

- **Pillar and purpose.** Marketing site (`marketing-site`): show a visitor, with true examples, what they will get, and get them to connect a league. Parent: "Get managers in the door".
- **The user problem.** A careful manager opens /methodology from the top bar and reads "We beat KeepTradeCut on every horizon" over a chart whose 2022 score (0.393) differs from the scoreboard's (0.4415), with margins less than half their real width. He stops trusting the rest.
- **Outside evidence (OR37).** Not a change to how we treat managers. The margin uses a published standard error (Bonett and Wright, 2000).
- **Designed from the purpose.** Every backtest number and margin on a public page is computed from the published CSV, and the sentence beside it says what the sample can support. Kept: the four pages, the CSV, the headline averages. Replaced: typed chart values, typed margins, and the explanations `MODEL_CARD.md` 9.7 had already ruled out.
- **One source of truth.** `src/lib/scoreboard/rows.ts`: `readScoreboard` (rows), `headlineAverages`, and new `spearmanMargin` / `backtestMargins`. Sample-card comparators match `src/lib/engine/inflection/comparators.ts`.
- **Failure modes.** Contradictory: two pages printing one cell differently, now impossible for the chart. Wrong: a win claim the sample does not support, now a failing test. Broken: a missing CSV logs `[scoreboard:read]`. These pages are public and hold no league data, so league type does not matter.
- **What breaks at scale.** Nothing: the pages are static and read one small file at build.
- **How we will know it works.** `evals/scoreboard.test.ts` renders the chart against the CSV, pins the margins, and bans win claims on all four pages. No journey covers these static pages.
