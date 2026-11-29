# Owner rules (Isaiah's feedback, turned into standing rules)

Every time Isaiah gives feedback in chat, every seat it touches acts on it. One fixer patching one email is not enough: the same miss comes back in the next surface. This file is the register of the general rules that came out of his feedback. Each rule names where it now lives (role file, playbook, rubric line, automated check), so anyone can see it was fanned out.

Rules here rank with `QUALITY_BAR.md`: a user-facing output that breaks one is blocked, whatever its rubric total.

## How feedback becomes a rule (the fan-out)

1. **Capture (coordinator or chief of staff, same day).** Open one issue per piece of feedback, labeled `owner-feedback`, quoting his words exactly. Fix-now work for the surface he was looking at goes to the thread or engineer already on it; the issue is for the general rule.
2. **Generalize (product lead, next daily run).** State the rule so it covers every surface, not just the one he saw (email, /home, league page, Coach, share cards, landing page). Add it below with an `OR` number, and write it into each affected role file and playbook.
3. **Make it checkable (QA).** Add an automated check where a machine can tell (a lint, a renderer assertion, a persona-suite assertion). Where it cannot, add a named line to the design-qa scorecard. Link the check in the rule's row.
4. **Design playbook (design QA, as UX).** Write the rule into `QUALITY_BAR.md` "Owner rules" with a good and a bad example.
5. **Grade it (evaluator).** Add it to `RUBRICS.md`, and count any rule Isaiah has to say twice as an escape.
6. **Close.** The issue closes only when every row cell below is filled with a link. Comment one line on the activity log.

A rule Isaiah has to restate is a team failure, counted in the scoreboard as a repeat.

## The rules

| # | Rule | From | Lives in | Check |
|---|---|---|---|---|
| OR1 ([#204](https://github.com/greenpantsisaiah/dynastygeneral/issues/204)) | **A moment that matters carries a move.** Any section that says a game, week, player or deadline is important must end in an action the user can take, or an explicit verdict that nothing needs changing ("Your lineup is already your best for this game"). If there is neither, cut the section. Stakes with nothing to do is ink, not advice. | 2026-11-28, game-day email ("a LOT OF INK spilt on how important one game is, with literally nothing I can do about it") | QUALITY_BAR owner rules; design-qa scorecard; product-steward acceptance criteria | design-qa line OR1; game-day renderer assertion (to add with the lineup email work) |
| OR2 ([#205](https://github.com/greenpantsisaiah/dynastygeneral/issues/205)) | **Lineup calls include a matchup read.** A start, sit, swap or "already optimal" call names the opponent defense or game environment it is based on, not only season points. The first analyst concludes whether the lineup is optimized for this game. | 2026-11-28, game-day email ("At least have the first analyst conclude if my lineup is best optimized or not for this key moment") | QUALITY_BAR owner rules; design-qa scorecard | design-qa line OR2; game-day renderer assertion (to add with the lineup email work) |
| OR3 ([#206](https://github.com/greenpantsisaiah/dynastygeneral/issues/206)) | **Who to root for is a picture, not a paragraph.** Root-for and root-against reads render as a visual (team chips or logos, a for/against split, a score swing bar), with at most one line of text each. | 2026-11-28, game-day email ("I miss the who to root for being more than text") | QUALITY_BAR owner rules; design-qa scorecard | design-qa line OR3 |
| OR4 ([#207](https://github.com/greenpantsisaiah/dynastygeneral/issues/207)) | **No bare verdicts, no invented confidence.** Never show a verdict ("Accept", "Decline", "Sell") on its own, and never show a confidence number ("72% confidence") unless it comes from a registered prediction type in `src/lib/predictions/registry.ts`. Show the reasoning: the competing analysts, the numbers each one used, and where they agree. | 2026-11-28, three-analyst trade check (#174 reverted, rebuilt as #179) and the standing competing-voices principle | QUALITY_BAR owner rules; design-qa scorecard; RUBRICS | `evals/owner-rules.test.ts` (no new "% confidence" render in components or email) |
