# Keep the incident watch hourly (issue #522)

**Pillar:** email-delivery (the watch is what flags a missed send, notice or cron).

**Problem.** GitHub drops scheduled runs. The hourly incident watch ran 6 times in 72 hours (Dec 6 to 8), so "an incident opens" could mean half a day after a fault.

**Design.**
- The watch stamps its own heartbeat, `incident-watch`, at the end of every real run (POST `/api/ops/incidents`, HEALTH_TOKEN). Dry runs do not stamp.
- A Vercel cron, `/api/cron/incident-watch` at minute 37, reads the stamp. Under 45 minutes old: the hour is covered, nothing to do. Older: it dispatches the same workflow (`workflow_dispatch` on main) with `GH_WATCH_TOKEN`. The GitHub schedule at :07 stays as the backstop; the workflow's concurrency group stops two runs overlapping.
- A stamp over 2 hours old logs `[incident-watch:gap]`, which records an incident, and the watch's heartbeat table flags `incident-watch` at 2 hours, so the next run files the gap as an issue.
- Same class: `CRON_NAMES` claimed to list every cron but missed `welcome-notice`, so its 3-hour gap check never read a heartbeat. It now lists every wrapped cron plus the watch, and the eval fails when a wrapped cron is missing from `CRON_NAMES` or the watch's gap table.

**Why not port the watch to Vercel.** The watch files GitHub issues with the `gh` CLI and probes about 30 pages with 90-second timeouts; a dispatch reuses all of it with no second copy.

**Needs.** `GH_WATCH_TOKEN` in Vercel (fine-grained, this repo, Actions read and write). Without it the kick still detects the gap but cannot start the run.

**Test.** `evals/incident-watch-kick.test.ts`: 3-hour gap logs the tagged incident, dedupe, dispatch shape, tagged dispatch failure, vercel.json cron, heartbeat coverage.

**Follow-up (#944, #945, Dec 20).** The kick ran hourly from 08:37 to 13:37 UTC and never started a run: `GH_WATCH_TOKEN` was not set, and `no_token` logged nothing, so the incident said "check X and Y" and one gap opened two issues. Now the gap line carries the kick's outcome, and the watch skips its duplicate heartbeat issue when the kick ran after the gap passed 2 hours (the kick's logged line is the report). The token itself stays an owner step.
