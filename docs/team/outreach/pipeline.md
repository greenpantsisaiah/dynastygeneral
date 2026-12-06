# Outreach pipeline

Every pitch is red tier: drafted here, approved by Isaiah in an `Approve pitch: <show>` decision issue, sent by Isaiah himself (no send tool connected).

## Send gate

Do not send until both are true: the signed-in launch gate is green (target Mon Dec 7) and Founder Pro checkout is open, so "free Pro" names a real tier. A creator who clicks today lands in the same journey the ads gate is protecting.

## Attribution (signups per creator)

The funnel groups signups by `utm_source` (`channelOf` in `src/lib/growth/funnel.ts`). A shared `utm_source=podcast` would merge every creator into one row, so each creator gets its own source:

`https://dynastygeneral.app/?utm_source=pod_<slug>&utm_medium=podcast&utm_campaign=t3`

Signups per creator then read straight off `/admin/growth` and the weekly funnel issue, no code change.

## Status

| Show | Slug | Drafted | Decision issue | Sent | Reply | Outcome |
|---|---|---|---|---|---|---|
| Dynasty Compass | pod_compass | 2026-12-04 | see activity log | no | | |
| Dynasty DNA | pod_dna | 2026-12-04 | see activity log | no | | |
| The Dynasty Pulse | pod_pulse | 2026-12-04 | see activity log | no | | |
| The Dynasty Front Office | pod_dynfo | 2026-12-04 | see activity log | no | | |

Follow-up: one nudge on day 4 after sending, then stop. A creator reply is an interrupt issue.
