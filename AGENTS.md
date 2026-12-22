@docs/purpose/PURPOSE_CARD.md

# Core instructions (always loaded)

This file and the purpose card above load in every session. Everything else loads only when a task needs it (see "Where knowledge lives"). Keep this file under 200 lines; `evals/context-budget.test.ts` enforces it.

This is NOT the Next.js you know: APIs and conventions differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code, and heed deprecation notices.

## Where knowledge lives

Read the file when the trigger applies, and only the part you need (grep its headings). Never load these whole "just in case".

| Trigger | Read |
| --- | --- |
| Any helper that returns a number, label or boolean a user sees | `CANONICAL_SOURCES.md` (15K index), then the one entry in `docs/canonical/<domain>.md` |
| Fixing a bug, touching Sleeper data, the engine or Coach context | `INVARIANTS.md` (5K index), then the one part in `docs/invariants/` |
| Structural UI, layout or information architecture | `REDESIGN_INTENTIONS.md` |
| Writing copy users or the public see | `BRAND_VOICE.md` |
| Model, rubric, value seam, backtests, data ingest | `MODEL_LIVE_PLAN.md` |
| Non-trivial code in a pillar | `docs/purpose/PURPOSE_TREE.md` and `docs/purpose/DESIGN_NOTE_TEMPLATE.md` |
| Working as a team seat | `docs/team/CHARTER.md` and your file in `.claude/agents/` |
| Deploy, security, cost, privacy | `DEPLOYMENT.md`, `SECURITY.md` |
| New collaborator orientation | `ONBOARDING.md` |

Path-scoped rules in `.claude/rules/` load on their own when you open matching files (engine code, user-facing code, team docs).

## Hard rules (every session)

- No em dashes (U+2014) anywhere: code, copy, docs, commits. `npm run check:em-dashes` enforces it.
- Voice A: plain, decisive, evidence-cited. No hedging openers ("it depends", "honestly"), no exclamation points in product chrome, numbers carry units.
- Never show raw engine output (integrity kinds, evidence ids, `?diagnose=1`) on a default view.
- One canonical per computation. Import it; never re-derive a number a canonical already produces.
- Every failure path logs with a `[tag]` (it opens an incident); every cron is wrapped in `withCronIncidents`.
- A change that touches data or a user surface ships a test on the committed real-league snapshot (`evals/real-league-integrity.test.ts` is the pattern).
- New or experimental behavior ships behind a flag in `src/lib/flags/registry.ts`, dark first.

## Purpose first (enforced in CI)

Every PR that touches a pillar's code carries `Pillar:`, `Serves:`, `Journeys:` and `Design note:` lines, or CI fails (`npm run check:purpose`). Fix the system, not the symptom: if two surfaces can disagree, the fix is one source, not a patch on one surface. How: `docs/purpose/README.md`.

## Production quality

A user should never be the first to find a fault. Prevent (a test on real-league data), detect (an incident opens, never "a user tells us"), resolve (the on-call routine fixes `incident` issues through the normal PR gate; a fix for a bug the watch missed also closes the detection gap). Standard: `docs/team/OPERATING_STANDARD.md`. Incidents: `docs/team/INCIDENTS.md`.

User-facing work is done only when it is rendered from the committed real-league snapshot across league types, screenshotted (390px and desktop) into the PR, and scored by the `design-qa` agent against `docs/team/QUALITY_BAR.md`. A missing or stale snapshot is a blocker to report.

## Git and shipping

Isaiah is not technical. You own all git; never ask him to run git, resolve a merge or reason about branches.

- One session, one worktree, one branch. Local sessions (`dg-new <name>`): work in `../dg-<name>` on `work/<name>` off the latest `origin/main`. Cloud sessions: the branch the session names. Confirm with `git rev-parse --show-toplevel` and `git branch --show-current` before writing code.
- Never `git checkout` / `git switch` inside a shared worktree or in the main checkout at `web/`. Never commit to `main`. Never `git push origin main`.
- "Ship it" means: `npm run build` clean with zero warnings and `npm test` green; commit; push the branch; open a PR against `main`. Then hand it to the merge seat.
- Only the merge seat merges (`.claude/agents/reviewer.md`, gate 15 and the one-merge-seat rule). An author never merges its own PR, even when the checks are green.
- Vercel deploys production on every merge to `main` and builds a preview per PR. After merge, the post-deploy tripwire watches for about 10 minutes and auto-reverts on an error spike (`DEPLOYMENT.md`).
- After merge, retire a local worktree with `git worktree remove <path>`.
- Never `git push --force` to a shared branch, never `git reset --hard` / `git clean -fd` on work you did not create, never delete a branch with unmerged commits.
- Tell Isaiah in plain words when it is live, with the production URL (dynastygeneral.app) and the PR preview URL if a visual check helps.

### Warp tabs (local sessions)

Isaiah runs one Warp tab per session. Tell him "This tab is safe to close" only when the work is merged or there is none, the worktree is retired, nothing runs in the background, and nothing is uncommitted or unpushed. Otherwise say what is still pending. If unsure, say so.

## Agent team

A standing team of role agents runs on schedules. Charter, permission ladder and schedule: `docs/team/` (start with `CHARTER.md`); role definitions: `.claude/agents/`. A session doing work for a role follows that charter.

## Keeping instructions small

This team runs "thin core, load on demand, enforce in code" (Isaiah, 2026-12-15).

- A lesson edits the one rule that owns it, in the file that loads when it applies. Never append a dated rule.
- A rule that must hold every time becomes a test, lint or hook; its prose then shrinks to one line.
- Two rules that disagree: delete the loser in the same change.
- Size ceilings in `evals/context-budget.test.ts` only go down.
