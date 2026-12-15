# Ceiling mockup, 2026-12-14: /home P3 (fresh, visible delta)

**Worst first.** /home scores 0 of 2 on P3 "Fresh most visits, with a visible delta" (`docs/team/principles/scores.json`, Dec 3 entry: "Nothing says what changed since the last visit."). /home is the most-used surface, and P3 is its lowest line. No Monday judge entry exists yet for Dec 14 (the judge task was scheduled after this morning's 5:23 AM slot), so this run works from the Dec 3 scores.

**What I found.** The data is not missing; the engine already computes the week's change (`digest.week_summary` and `playoffDelta` per league). On a 390px phone it renders in the `<aside>` WeekTable, which stacks under the whole feed: the summary line sits at 5,212px of 7,290px, screen 7.1 of 8.6. The week's biggest swing, 12 Man. playoffs 40% to 10% after a 59.9-102.8 loss, also sits inside "Show 5 more teams". A phone user never sees what changed.

**The change.** No new line; the page gets 50px shorter (7,290px to 7,240px at 390px).
1. The kicker "izzydabomb · Week 13 is in · Week 14 ahead" becomes "Wk 13: 4-3 · 12 Man. playoffs 40% to 10%": the record plus the largest printed playoff swing (`m.record`, `biggestSwing`).
2. Each tile's Playoffs label carries its change from `playoffDelta`: "Playoffs ▲5 wk 13" on Imaginary Football (95% to over 98%), "▼30" on 12 Man., "▼5" on Smells like jabroni spirit, "· held" on 777. and The Final Countdown, nothing on the three teams at 0%.
3. The WeekTable drops its repeated summary sentence.

Every number above comes from the engine on the committed real-league snapshot (izzydabomb, captured 2026-12-12, Sunday 9 AM CT clock, `scripts/render-home-week-from-snapshot.tsx`). The after was made by editing that rendered HTML with those values; it is a mockup, not a build.

| Before (first screen) | After (first screen) |
|---|---|
| ![before](before-fold.png) | ![after](after-fold.png) |

Full pages: [before-full.png](before-full.png), [after-full.png](after-full.png).

**What it would take to build.** One surfaces-lane PR, about half a day: a kicker builder in `src/lib/decisions/items.ts` that reuses `biggestSwing` (no new math), a `delta` field on the team tile fed by `playoffDelta`, the label change in `OddsMeter` (`src/components/home/decision-feed.tsx`), and a real-league test that the kicker's league and percentages equal the brief's "biggest swing" line. Ready issue: #657.

**What this does not fix.** P3's second half, a marker for what changed since *your* last visit (not since last week), needs a last-visit fingerprint on /home like the old hub cookie. That is the path from 1 to 2.

**Fun ideas.** Not due: the first Monday of December was Dec 7, before this routine existed. The next five are due Mon Jan 4.
