# Founder page question 1 in the offseason: a live plan, not an old screenshot

Pillar: marketing-site. Serves: an offseason visitor to the founder page sees what a plan looks like now, not a regular-season capture that reads as stale.

## Problem

Q1's visual is a fixed image of a real plan card, captured in season: "Trades closed after week 12 ... This week: root for Fourth and Long to lose." Design-qa on #880 (round 3) flagged that it reads as an old screenshot once the season ends. This had to be fixed before any offseason traffic reaches the founder page (issue #905).

## Design

In the offseason, with the card showing or after the rollover, Q1 shows `SampleTeamType`. That is the made-up Couch GMs team the homepage hero shows after the rollover. Its build and plan are printed by the real code (C-073 to C-075), with no week, odds or trade clock, so it stays true all offseason. The founder page shows no other team-type sample, so the made-up league appears only once on the page.

I did not re-render the image from an offseason snapshot. The committed snapshot is regular-season, and it would still be a capture of one moment. The question and answer text do not change. In season, the image stays. Claims register row C-081 is pending the claims steward.

## Proof

- `evals/landing-season-lead.test.tsx` checks Q1 in the offseason, both with the card and after the rollover. Each must have no plan-card image, no "Trades closed after week" text, the sample with its plan, and no odds, lineup or trade clock. In season, the image must stay.
- These checks fail 4 times against the old source.
- Renders are in `baseline/905/`.
