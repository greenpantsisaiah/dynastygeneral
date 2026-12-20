Requested by: <role or Isaiah>
Author: <role>
Tier: green | yellow | red (and why)
Flag: <flag name or "none">

Pillar: <ids from docs/purpose/PURPOSE_TREE.md for every pillar whose code changed>
Serves: <one sentence: how this serves that pillar's purpose>
Journeys: <journey ids run or added>
Design note: <docs/design/....md, or "not needed (<reason>)" for under 150 src lines and no new src file>
Kind: <fix | approved <where Isaiah approved it> | feature>
Approved design: <link to the mockup Isaiah approved + where he approved it, or "none (not an approved design)">

## What changed and why

<30-second plain-language summary>

## How it was verified

- [ ] `npm test` green
- [ ] Build passes (or the Vercel preview check)

## User-facing? (pages, hub cards, emails, share cards, Coach copy)

Skip if no user sees this change. Otherwise all of these, per `docs/team/QUALITY_BAR.md`:

- [ ] Lane: full | small (copy, spacing or color only inside an existing surface)
- [ ] Rendered from the real-league snapshot (capture date: ____), not only synthetic fixtures
- [ ] Full lane: cases covered: dynasty, redraft, best ball, deadline passed, no leagues, many leagues. Small lane: one screenshot of the changed area
- [ ] Screenshots (desktop and phone width) linked below, saved under `/mnt/project-files/`, committed under `baseline/<issue>/` or uploaded to a PR comment, never only a session's `/tmp/` path (ci fails it, #803)
- [ ] Deviations from the approved mockup listed
- [ ] `design-qa` scorecard posted (score: __ / 20)
- [ ] First exposure goes to Isaiah as a preview before users

Screenshots:

## Escape review (only when fixing a bug a user found first)

Per `docs/team/OPERATING_STANDARD.md` principle 5:

- Bug:
- Structural flaw (F1 to F6, or new):
- Why no existing guard caught it:
- Guard added for the whole class (test, probe, lint, tag):
- Where else the same flaw shows:
