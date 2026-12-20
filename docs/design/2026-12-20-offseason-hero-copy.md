# Offseason homepage: hero subheads and page description (issue #903)

Pillar: marketing-site. Serves: a dynasty player landing after the regular season reads only promises the offseason product keeps.

## Problem

After Sleeper flips to post, the hero subheads, arm D's line and the page description (meta, Open Graph, JSON-LD) still sold "your chances to win the title", "title odds from 5,000 simulated seasons", "picks, trades and lineups" and "what to do this week". None of that runs in the offseason. EXP-M2 stops Dec 31, so the default page is what every visitor sees.

## Design

One table per line in `src/lib/landing/season-lead.ts` (`HERO_SUBHEAD`, `HERO_SUBHEAD_SHORT`, `PAGE_DESCRIPTION`), keyed by the landing season `loadLandingSeason` already reads. The offseason lines name only what the league scout and the offseason brief carry in every offseason state: each team's build, each opponent's build, and the plan for each dynasty team. The in-season lines are unchanged word for word. `page.tsx` moves to `generateMetadata`. Arm D gets an `offseasonSubhead`, which `armForSeason` swaps in. New strings are registered as C-079, pending the claims steward.

## Proof

`evals/landing-season-lead.test.tsx` bans odds, lineup, this-week and "chances to win the title" wording on every offseason page (before and after the rollover), in the description and in both subheads, and checks that the in-season lines are kept. Renders are in baseline/903.
