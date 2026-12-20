# Design note: /how-it-works in the offseason

Pillars: marketing-site. Issue #912, same class as #903.

Purpose: a visitor reading /how-it-works between Sleeper's "post" season type and August should see only what an offseason signup actually gets. The page still promised title odds, a Game Day email and a Tuesday trade card, none of which go out in the offseason.

Facts and their one source:
- Season: the homepage's own read, `loadLandingSeason` (flag `landing_season_lead`, Sleeper's season type through `isOffseasonType`). Sleeper unreadable or flag off reads in-season, which is today's page.
- Copy: `howItWorksFor(season)` in `src/lib/landing/how-it-works.ts`. In season it returns the existing page unchanged. In the offseason it uses wording the claims steward already approved: the intro and teams line from C-079 (the offseason homepage), the Tuesday lines from C-077 (the homepage offseason brief section) and the numbers line from C-077 (the founder page's trust line). C-002, C-052, C-053 and C-012 carry over.
- Visuals: the teams step shows `SampleTeamType`, the homepage's offseason hero sample. The Tuesday step shows no trade card. The Game Day step is dropped.

Step 2 in the offseason shows no plan-card image (the re-shot renders show it gone), so nothing in-season is left on the page. Not in scope: new claim wording. Because this is a new use site for C-077 and C-079, the claims steward signs off. Follow-up for the claims steward: C-052 carries over to the offseason page, so its 2027-01-04 review re-checks it on /how-it-works too.

Failure modes checked: `evals/how-it-works.test.tsx` section 6 checks that in-season output equals today's page, that every offseason line is a quoted piece of an approved row, and that the offseason copy contains no title or playoff odds, lineup or kickoff promise, trade card or rival framing. `landing-season-lead`, `marketing-claims` and the other marketing evals pass. Renders (dev server with Sleeper's state set to post, week 18): renders/how-it-works-offseason/offseason-390.png and offseason-1280.png.
