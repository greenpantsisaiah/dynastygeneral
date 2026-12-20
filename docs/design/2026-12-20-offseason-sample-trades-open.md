# Homepage offseason sample: trades are open while it shows

Pillar: marketing-site. Serves: an offseason visitor reads the same trade window on the homepage sample that his own league's card prints, so the sample never says something false about his league.

## Problem

The homepage hero and the founder page's trades visual show `SampleOffseason` only while `offseasonCardShows` is true. In practice that is Sleeper's "post" phase, because after the rollover ("off") the card stands down (C-078). In post, dynasty and keeper trades are open (`seasonPhase`, #907), and a real league's card prints "Shop these while trades are open." The sample hardcoded a closed window, so for the whole time it showed it said "Shop these when trades reopen after the league's last game." The claims steward ruled this false at that use site (#909, tracked under C-078). It goes live when post starts, about Jan 5.

## Design

`SampleOffseason` takes a `tradesOpen` prop, and `sampleOffseasonRead` takes `{ tradesOpen }`. It passes `{ open: true }` or the closed window into `offseasonRead`, so the line still comes from `offseasonWhen`, the real code, and not from a literal. The hero and the founder visual pass `tradesOpen`. /offseason renders in every phase and keeps the closed window until it is season-aware too. No other line changes.

## Proof

- `evals/landing-season-lead.test.tsx`: every homepage arm with the card, and the founder page with the card, says "while trades are open" and never "when trades reopen".
- `evals/offseason-scout.test.tsx`: the closed sample still waits for the reopen, the open sample says trades are open, and the hero and founder visual pass the prop.
- Against the old source, 7 checks fail.
- Renders are in `baseline/sample-open/`.

## Out of scope

- The draft block's "Projected by current standings" reads as present tense after the season ends. This is the #907 follow-up: pass `final` into `slotBasisWords`.
- /offseason's own phase awareness.
