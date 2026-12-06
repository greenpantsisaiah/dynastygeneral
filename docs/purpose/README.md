# Purpose-first: how every change is checked against what it is for

Written 2026-12-03. Isaiah: "I thought by writing principles and explaining the app we'd get this right, but it's failed." He was right that documents alone did not change behavior. This folder turns purpose into checks that fail a build.

## Why written principles did not work

1. **Nothing failed when a principle was broken.** OPERATING_STANDARD, QUALITY_BAR and ACTIONABLE_INTELLIGENCE are good, but they are judged by people reading them. A busy agent at a send deadline skips judgment; a red build cannot be skipped.
2. **The same decision was made in several places.** Email, /home, the league page, game day and Coach each build their own call, so they drift (email and Coach named different drops; odds differ by surface). No rule fixes that; one engine does.
3. **Nobody opened the product the way a user does.** CI runs about 100 unit suites and no browser. The Coach box that could not be edited on a phone, pills covering decisions, and "Nothing to trade this week" with no move were all visible in a browser at 390px and invisible to every test.
4. **Too many things half-done.** About 60 open issues, 11 open PRs, most blocked. Every seat patches whatever is loudest.

## The four mechanisms

### 1. The purpose tree (`evals/purpose/pillars.ts`, readable copy `PURPOSE_TREE.md`)

Every pillar has one purpose sentence, a parent it serves (up to the mission: a fantasy advisor managers trust enough to come back to every week and pay for), one owner, the code it owns, how it fails users, and named journeys. CI checks the tree is whole: every product file belongs to a pillar, every journey points at a real test or says plainly what is not checked.

### 2. The PR purpose check (CI, `scripts/purpose/check-pr.ts`)

A PR that changes a pillar's code fails CI unless its body has:

```
Pillar: <every pillar whose code changed>
Serves: <how this change serves that pillar's purpose>
Journeys: <journeys run or added>
Design note: docs/design/<file>.md   (or "not needed (<reason>)" for a small change)
```

Non-trivial means more than 150 changed lines under `src/` or any new `src/` file; it needs a design note (`DESIGN_NOTE_TEMPLATE.md`) before the code. A pillar already at its WIP limit (2 open PRs) fails the check unless the PR is exempt or overridden. Two kinds of work are exempt automatically: a bug or correctness fix (`Kind: fix`, Isaiah's standing autonomy rule) and a change that carries out something Isaiah already approved (`Kind: approved <where he approved it>`). Anything else at the limit needs `WIP override: <reason>`. The reviewer checks the Kind or override line against the diff and decides; a false line is a block. None of this goes to Isaiah: he sets goals and approves what users get, and the team owns how it reaches them (Isaiah, 2026-12-06).

Rollout: a PR opened on or after 2026-12-05 is blocked by the check from its first run. A PR opened before then gets the same findings as warnings on the CI run until 2026-12-14, then it is blocked too. The dates live in `ENFORCE_FROM` and `GRANDFATHER_ENDS` in `check-pr.ts`.

### 3. Browser journeys (`scripts/journeys/run.cjs`, workflow `journeys.yml`)

Real Chromium at 390px and 1280px, real Sleeper data, walking what a user does: tap the league link from the email, find the signup, and next Coach on a phone. It runs on every PR's Vercel preview and nightly on production; a nightly failure opens an `incident`. Known bugs are listed as known-open with their issue number, and the run fails when a listed bug stops reproducing, so the list only shrinks. Screenshots for both widths are kept as a build artifact for the reviewer.

The real-league snapshot that the unit journeys read is now refreshed every Monday by GitHub (`capture-snapshot.yml`), not by Isaiah's Mac.

### 4. Owners and WIP

Each pillar has one accountable owner (named in the tree). The owner's job is that pillar's journeys passing, not a ticket count. At most 2 open PRs per pillar.

## What the reviewer does with it (gate item 15)

Block a PR when: the purpose check fails; the change does not actually serve the stated purpose; a fix for a user-found bug does not add or upgrade a journey that would have caught it; or the journey screenshots show something that would embarrass Isaiah in front of a league-mate.

## Changing the tree

Adding a journey, a path, or swapping an owner is a normal PR. Changing a purpose sentence or a parent is Isaiah's call, logged in `docs/team/decisions-log.md`. After editing `pillars.ts`, run `npx tsx scripts/purpose/render-tree.ts`.
