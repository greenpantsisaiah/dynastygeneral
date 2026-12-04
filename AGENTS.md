<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes. APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Multi-session workflow (worktrees + shipping to prod)

The founder runs several Claude sessions at once and is NOT technical. You own all git. Never ask the founder to run git commands, resolve a merge, or reason about branches. They start a session with `dg-new <name>`. The session launchers (`dg-session`, which Warp auto-runs per tab, plus `dg-new` and `dg-clean`) live in `~/.local/bin` on PATH; each hardcodes the `web/` main-worktree path (override with `DG_MAIN_WT`). They ship by saying "ship it."

## Isolation: one session, one worktree, one branch

- Each session works in its OWN git worktree on its OWN `work/<name>` branch, created off the latest `origin/main`. At the start of any code work, confirm where you are: `git rev-parse --show-toplevel` and `git branch --show-current`.
- NEVER run `git checkout` / `git switch` to change branches inside a worktree, and never inside the main checkout at `web/`. Switching branches in a shared tree yanks files out from under other live sessions (this is the exact bug that tangled sessions on 2026-05-21). If you are on `main` or in `web/` and about to write code, STOP and make your own worktree first: `git worktree add ../dg-<name> -b work/<name> origin/main`, then work there.
- NEVER commit directly to `main`. Commit to your `work/<name>` branch.

## Shipping to prod (the "ship it" flow)

Vercel deploys production on every push to `main` and builds a preview URL for every branch/PR. To ship:

1. `npm run build` clean (zero warnings) AND `npm test` all green. If not, fix before shipping; do not ship red.
2. Commit your work to your `work/<name>` branch.
3. `git push -u origin work/<name>` (a branch push, never a main push).
4. `gh pr create --fill --base main`, wait for the `ci` check (`test`) and the Vercel preview build to pass, then `gh pr merge --squash`. Intentionally omit `--delete-branch` inside a worktree; that cleanup path can print a false "`main` is already used by worktree" error even when the merge succeeded.
5. Tell the founder it is live in plain language, with the production URL (dynastygeneral.app) and the PR preview URL if a visual check helps.
6. After merge, retire the worktree with `git worktree remove <path>`. If needed, prune the remote branch from a non-worktree checkout: `git -C ../web push origin --delete work/<name>`.

After merge, the post-deploy tripwire watches production for ~10 minutes and auto-reverts on an error spike (see DEPLOYMENT.md "Safe shipping"). New or experimental behavior ships behind a flag in `src/lib/flags/registry.ts`, dark first.

NEVER run `git push origin main` directly. It bypasses this flow, races other sessions, and trips the safety classifier. Main advances only through merged PRs.

## Tell the founder when a Warp tab is safe to close

The founder now runs the product across several Warp terminal tabs (one tab per session/worktree) instead of one giant terminal thread, and wants to keep tab clutter down. Proactively tell them, in plain language, when the current tab is safe to close. Do not wait to be asked.

- Give the all-clear ONLY when the tab is genuinely done: the work is merged (or there is no work in progress), the worktree has been retired, nothing is running in the background, and there is no uncommitted or unpushed work. State it directly, e.g. "This tab is safe to close."
- Do NOT suggest closing when any of these are live: a background process you started (dev server, long-running task, a `run_in_background` job), an open PR that has not merged yet (they may want to review the preview), uncommitted or unpushed changes, or a question you are waiting on them to answer. In those cases say what is still pending and what closing would interrupt.
- If you are unsure whether something is still running, say so rather than giving a false all-clear. A wrong "safe to close" can kill an in-flight deploy or lose work.

## Never (destructive)

- Never `git push --force` / `--force-with-lease` to a shared branch or main.
- Never `git reset --hard`, `git checkout -- .`, or `git clean -fd` on work you did not create.
- Never delete a branch that has unmerged commits.
- After a PR merges, retire the worktree with `git worktree remove <path>` (only once merged).

# Purpose first (enforced in CI, 2026-12-03)

Every pillar of the product has a purpose, a parent purpose, an owner and named user journeys: `docs/purpose/PURPOSE_TREE.md` (source `evals/purpose/pillars.ts`). Before non-trivial code, write a design note from the pillar's purpose (`docs/purpose/DESIGN_NOTE_TEMPLATE.md`). Every PR that touches a pillar's code carries `Pillar:`, `Serves:`, `Journeys:` and `Design note:` lines or CI fails. Fix the system, not the symptom: if two surfaces can disagree, the fix is one source, not a patch on one surface. How and why: `docs/purpose/README.md`.

# Production quality is every agent's job (prevent, detect, resolve)

Founder standard (2026-11-26): "Automated testing and resolving errors isn't rocket science. We have to succeed and prevent issues and detect them." A user should never be the first to find a fault. Every agent, whether building, reviewing, or planning as product manager, owns this by default and proposes the guard without being asked. Work senior: name the structural flaw behind a symptom, guard the whole class, and look for where else it already shows. The standard (six principles, the flaw catalog, per-role questions): `docs/team/OPERATING_STANDARD.md`. Detect-and-resolve machinery: `docs/team/INCIDENTS.md`.

- **Prevent.** Every change that touches data or a user surface ships a test on the committed real-league snapshot (`evals/real-league-integrity.test.ts` is the pattern). Fix data-shape bugs once at ingest through a canonical. Never show raw engine output (integrity kinds, evidence, "?diagnose=1") on a default view; say in plain Voice A what on the page is affected.
- **Detect.** Every failure path logs with a `[tag]` (it becomes an incident automatically), every cron is wrapped in `withCronIncidents`, and every page reachable from an email link is in the hourly incident watch's probes. Before shipping, answer "how would we know if this broke?" with "an incident opens," never "a user tells us."
- **Resolve.** New `incident` issues are fixed by the on-call engineer routine through the normal PR gate. When a user reports a bug the watch missed, the fix PR also closes the detection gap (a test, a probe, or a tag).

# Project invariants and workflow

Read these before fixing bugs, adding surfaces, or touching the strategy engine. They capture root-quality lessons that survive compaction.

@INVARIANTS.md

# Canonical computation sources

Before writing any helper that returns a number, label, or boolean used in user-facing copy or scoring, check the canonical-sources index. Re-implementing a domain that already has a canonical is the bug class we keep paying for. CI enforces a subset via `evals/anti-patterns.test.ts`.

@CANONICAL_SOURCES.md

# Redesign intentions (locked)

Before making any structural UI / layout / IA decision, read the redesign intentions. This is the canonical record of principles, voice, IA, stage adaptation, and audit of what's shipped vs. drifted vs. parked. Survives compression.

@REDESIGN_INTENTIONS.md

# Brand voice (locked)

Voice A is the brand. Voice C is rejected. No em dashes. No hedging openers. No linkbait. Numbers always have units and reachable provenance.

@BRAND_VOICE.md

# Team onboarding (collaborators)

The shared orientation for anyone joining the Green Pants Studio work on this repo (the founder + collaborators). Carries the positioning, the marketing-relevant product story, the brand voice in brief, and the git flow. This is co-owned: update it in the repo as the shared knowledge grows, rather than letting it live only in a single machine's local memory.

@ONBOARDING.md

# Model Live Plan (the orchestration plan; auto-load)

The multi-session orchestration plan to get our model live across the whole product with no fallbacks. It coordinates ARCHITECTURE_UNIFICATION_PLAN.md, FORWARD_EV_PLAN.md, DATA_ACQUISITION_PHASE3.md, MODEL_CARD.md, VALIDATION_PLAN.md, BUILD_PLAN.md. Read it before any data-acquisition, rubric-wiring, or decision-engine work. Companion: TRUTH_AUDIT_2026_05_26.md (the Phase A coverage matrix + rubric-read map that sets Phase B priorities).

@MODEL_LIVE_PLAN.md

# User-facing outputs: definition of done

Anything a user sees (pages, hub cards, emails, share cards, Coach copy) is done only when it has been rendered from the committed real-league snapshot across league types (copy-only edits: one screenshot, the small-change lane), screenshotted into the PR, scored by the `design-qa` agent against `docs/team/QUALITY_BAR.md`, and previewed by the founder before first exposure. Green tests and a merged PR are not "done." A missing or stale snapshot is a blocker to report, not a reason to ship unseen. Background: `docs/team/postmortems/2026-11-25-weekly-brief.md`.

# Agent team (scheduled roles)

The founder runs a standing team of role agents (chief of staff, growth, product, Coach quality, trade advisor, stats steward, claims steward, design QA, engineers, reviewer). Their charter, permission ladder, merge gate, and schedule live in `docs/team/` (start with `docs/team/CHARTER.md`); role definitions are in `.claude/agents/`. Any session doing work for one of those roles follows that charter. Agent PRs merge only through the `reviewer` agent, never by their author.
