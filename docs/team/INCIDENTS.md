# Incidents: prevent, detect, resolve

Every agent owns production quality. This is the contract.

Origin (2026-11-26): Isaiah tapped a trade link in the weekly email and landed on his Europa league page under a red "ENGINE INTEGRITY ISSUE · POSITION UNKNOWN" banner. Travis Hunter is listed by Sleeper as `position: "DB"` with `fantasy_positions: ["DB", "WR"]`, and the engine read only `position`. The banner had been logging a server alarm, but nothing read the logs, no test ran the pipeline on a real roster, and no agent had proposed a watch. A user found it first. That is the failure this file exists to stop.

## 1. Prevent (before merge)

- **Real data in CI.** `evals/real-league-integrity.test.ts` runs the live hub pipeline (snapshot, priced pool, integrity suite) over every league in the committed real-league snapshot and fails on any severe integrity issue. A change that breaks a real user's league fails CI, not a user's phone.
- **Fix at the source, through a canonical.** A data-shape bug is fixed once at ingest (example: every per-player position read goes through `playerPosition`, which falls back to `fantasy_positions` for two-way players), never patched per surface.
- **No raw engine output on a default view.** Users see plain Voice A lines that say what on the page is affected (`userFacingIntegrityNote`). Engine vocabulary, evidence, and debugging hints render only under `?diagnose=1`. Honesty stays (a partial answer is never served silently); jargon goes.
- **Every new surface ships its own guard.** A new page, email, cron, or API route lands with: a test on real fixture data, its failure path logged with a `[tag]` (so it becomes an incident automatically), and, for a page, a path in the incident watch's probe list when it is reachable from an email link.

## 2. Detect (in production, automatic)

All faults land in one deduped incident log (`src/lib/ops/incidents.ts`, Upstash):

| Source | How it is captured |
|---|---|
| `server_error` | `onRequestError` in `src/instrumentation.ts` (every uncaught server error that is our fault, by route; `classifyRequestError` in `src/lib/ops/request-errors.ts` keeps framework control flow and requests naming a Server Action this deploy does not have, which are scanner POSTs or deploy skew, out of this log and out of the tripwire count, incident #654) |
| `logged_error` | Every tagged `console.error("[stage]", err)`, mirrored by the console capture installed in `register()`. Test traffic logs `console.warn` instead: a journey sign-in link spent by an overlapping journey run is tagged at mint (`journeyLinkTag` in `src/lib/auth/journey-signin.ts`) and stays out of the log; a real user's failed link still records `auth:confirm` (incident #653) |
| `integrity` | Each severe engine-integrity issue on the hub, one incident per kind |
| `cron` | `withCronIncidents` around every cron: a throw or 5xx records an incident; a clean run stamps a heartbeat |
| `client_error` | The app error boundaries post to `/api/ops/client-error` when a page crashes in the browser (same-origin only, 10 per minute per IP, route ids collapsed, at most 25 new client fingerprints per hour; the rest group under `client_error / overflow`) |
| `probe` | The hourly watch opens key pages and every real-league page signed out, the way email links do |

Deduping: one fingerprint per source + key + normalized message (ids and numbers stripped), with a running count.

**A production incident needs production code on the production site.** The browser journeys (`.github/workflows/journeys.yml`) open a "production journey failed" incident only when main's code walks the live site (the nightly run, a dispatch from main). A run against a PR preview (incident #415) or a branch's own journeys dispatched against the live site (incident #585, #588) still runs and uploads screenshots, and reports a notice instead. Locked by `evals/journeys-workflow.test.ts`. The incident log follows the same rule: a Vercel preview writes no incident and no cron heartbeat, because it shares production's store (#1018). Locked by `evals/incidents.test.ts`.

**The hourly incident watch** (`.github/workflows/incident-watch.yml`, `scripts/ops/incident-watch.mjs`) reads `/api/ops/incidents`, runs the probes, checks cron heartbeats (a cron that stops running is an incident too), and keeps exactly one GitHub issue per fingerprint, labelled `incident` plus `severity:red` or `severity:amber`. It updates counts on an open issue and reopens a closed one when the fault recurs after the fix. It also reads `/api/ops/email-approvals` and opens a red issue when a send's preview notice (the email with the Hold button) has not gone out by 20 hours before it (welcome: 2 days after a new version); see `docs/team/email/APPROVAL_CADENCE.md`.

**Keeping the watch hourly (#522).** GitHub drops scheduled runs (6 watch runs in 72 hours, Dec 6 to 8). Each real run stamps the heartbeat `incident-watch` (POST `/api/ops/incidents`). A Vercel cron, `/api/cron/incident-watch` at :37, reads it: a run in the last 45 minutes covers the hour; otherwise it dispatches the same workflow through the GitHub API (needs `GH_WATCH_TOKEN` in Vercel). The GitHub schedule at :07 stays as the backstop. A stamp older than 2 hours logs `[incident-watch:gap]` naming what the kick did (no `GH_WATCH_TOKEN`, GitHub's refusal status, or a started run), and the watch files it on the next run as one issue; the watch's own heartbeat issue for the same gap opens only when the kick did not run after the gap passed (#944, #945). Rules: `src/lib/ops/watch-kick.ts`; locked by `evals/incident-watch-kick.test.ts`.

**The owner alert (no agents, no GitHub).** The same Vercel cron emails Isaiah alone when a scheduled email fails or stops, `/`, `/login` or `/api/health` is down, or the GitHub watch has been quiet for a day. One email per fault per day, at most 3 a day; an email held on purpose is not a fault. It cannot report Vercel itself being down. Rules: `src/lib/ops/owner-alert.ts`; locked by `evals/owner-alert.test.ts`.

## 3. Resolve

- **Amber** (most incidents): the `DG on-call engineer` scheduled task runs three times a day. It takes each open `incident` issue without `fix-in-progress`, states "the bug is X because Y" with runtime evidence (INVARIANTS pre-fix checklist), writes a failing test that reproduces it (on the real-league snapshot when it is data-shaped), fixes the root cause, and opens a PR with `Fixes #<issue>`. The PR goes through the normal gate: tests, Vercel preview, the reviewer agent, design-qa for anything user-facing, never removing a feature. It labels the issue `fix-in-progress`. A fault it cannot fix in one PR gets a written diagnosis on the issue and goes to the Monday brief.
- **Red**: the issue is also labelled `interrupt` and assigned to Isaiah the moment it is filed, and the on-call engineer works it first. Red means money, trust, or every-user impact:
  - the weekly brief or Game Day cron failing or stopped,
  - wrong-team or missing-player integrity (`roster_identity_mismatch`, `pool_missing_player`, `pricing_unresolved`),
  - errors or a failing probe on the homepage, `/home`, sign-up, sign-in, or billing,
  - any fault with 50 or more occurrences in the watch window.
- An incident issue closes only with a merged fix or a written reason (for example: upstream Sleeper outage, recovered on its own). If it recurs, the watch reopens it and takes off `fix-in-progress`, `shipped` and `verified`, so the on-call engineer works it again (#821).

## Setup status

- `HEALTH_TOKEN` must be set as a GitHub secret and a Vercel env var (already required by the post-deploy tripwire). Without it the watch runs probes only.
- Upstash env vars in production (already used by rate limits and the tripwire). Without them the log is a no-op and only probes run.
- Vercel's own runtime log API is not needed: the console capture records the same tagged lines at the source.

## What every agent does by default

This is not the engineer's job alone. Any agent that builds, reviews, or plans:

1. Asks "how would we know if this broke in production?" before shipping, and makes sure the answer is "an incident would open," not "a user would tell us."
2. When it sees a fault (in a screenshot, a log, a council run, a user message), checks for an `incident` issue and files one if missing, instead of only mentioning it in chat.
3. Treats a bug a user found before the watch did as a gap in detection, and closes that gap in the same PR as the fix (a new test, probe, or tag).
