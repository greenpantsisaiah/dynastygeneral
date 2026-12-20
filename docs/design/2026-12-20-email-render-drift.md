# Design note: email render drift between notice and broadcast (#696)

Pillars: weekly-brief, game-day (email delivery).

Purpose: the preview Isaiah approves should be what customers get. When it is not, the team hears first, and the send still goes on schedule.

Fact and its one source: the build fingerprints the code each guarded email renders with (`scripts/lib/render-fingerprint.cjs`, the import closure of its cron route, stamped by `next.config.ts`). The notice run stores the stamp beside each admin's preview. The broadcast compares (`checkRenderDrift`).

Why code, not the rendered HTML: Monday night's game, odds and waivers change between notice and send, so an HTML hash would drift every week and the incident would be noise. The fingerprint moves only when a merged PR changes something the email imports.

Behavior: drift logs `[email:render-drift]` (an incident) with the version, both stamps and the GitHub compare page listing the PRs in between. The send report carries `render_drift`. No new hold (product lead, 2026-12-15: auto-send unless Isaiah holds).

Not in scope: blocking on drift, and the welcome email (one per signup, previewed per version).

Failure modes checked: same stamp (quiet), new stamp (incident, still sends), two admins on different builds, no stamp stored, a build with no stamp in production (`[email:render-stamp]`), a corrupt stamp row.
