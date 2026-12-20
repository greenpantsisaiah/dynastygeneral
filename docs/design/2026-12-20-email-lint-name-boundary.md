# Email lint: names blanked on word boundaries (issue #632)

Pillar: weekly-brief, game-day-email. Serves: every email reaches the reader without our own copy hiding a banned phrase.

## Problem
`withoutNames` in `src/lib/email/trade-desk/lint.ts` blanked every substring that matched a league, manager or player name before the banned-phrase lint ran. A short name ("EV", "Push") also blanked the same letters inside our own copy, so a banned word we wrote could pass the lint silently.

## Change
- A name is blanked only as a whole word (no letter or digit on either side), longest first.
- A name made only of a banned word (for example a team called "EV") is blanked only where it reads as a name: `vs X`, `(X)`, `X (` and `X's`. Elsewhere the word still counts.

## Trade-off
A false block is loud (the send fails a test or opens an incident); a missed lint is silent. When unsure we keep the word in view.

## Proof
`evals/email-lint-name-boundary.test.ts` (real-league snapshot names plus a planted team named "EV" and a planted "EV" in our copy). It fails 2 cases on the old code.
