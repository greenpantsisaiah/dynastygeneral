# Game Day stands down after the regular season (issue #264, slice 2)

Pillar: email-delivery, game-day-email. Serves: a manager is never sent, and the team is never alerted about, an email that has no decision in it.

## Problem

Sleeper's season type turns "post" after week 18. The Game Day cron already exits then, but three other readers did not know: the approvals check still expected a Saturday Game Day notice (a false incident every week), it expected the weekly brief notice under the in-season template version (the offseason brief uses its own), and Send now printed "refused (unknown)" for the cron's off-season note.

## Design

One season test, `gameDayRuns(nfl)`, read by the cron, `approvalSlots` (the approvals route), the incident watch (through `standing_down`) and Send now. `approvalSlots` also picks the brief template version from the same NFL state.

Out of scope here: the late-season case where every preview recipient's leagues are settled (no notice is written, so the broadcast falls to preview-only). Sending a notice with no rendered body changes the owner's preview rule, so it waits for Isaiah's call.

## Proof

`evals/game-day-stand-down.test.ts` runs the cron on the real-league snapshot at post/19 and off/0 (quiet 200, no error lines), checks the slots for post, off, regular and a missing NFL state.
