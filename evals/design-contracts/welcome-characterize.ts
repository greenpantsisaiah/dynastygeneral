import type { DesignContract } from "./check";

/**
 * The characterize-first welcome, approved by Isaiah 2026-12-18 in the thread
 * "Make the welcome email worth opening" (mockup v2: "Now that's a killer
 * email", then "This is perfection. Build it and ship it.").
 * Mockup: docs/design/approved/2026-12-19-welcome-characterize.html.
 *
 * Passes on the mockup and on the real-league render (evals/welcome-characterize.test.ts).
 *
 * Allowed drift, each with its reason (docs/design/2026-12-19-welcome-characterize.md):
 *   - Research lines print the WELCOME_RESEARCH claim and full source (claims-steward on #838).
 *   - A team gets a sell only over the brief's value bar, so Europa sells Warren, not Adams and Meyers.
 *   - The close is FOUNDER_REPLY plus the brief and Game Day lines, and Founder Pro stays (Isaiah 2026-12-15 and 2026-12-18 rulings).
 */
export const WELCOME_CHARACTERIZE: DesignContract = {
  name: "Welcome, characterize first",
  mockup: "docs/design/approved/2026-12-19-welcome-characterize.html",
  sections: [
    {
      name: "Your dynasty teams",
      start: /^Your \d+ dynasty teams$/,
      required: true,
      mustInclude: [/value \d+ of \d+ · picks \d+ of \d+$/, /^Plan = where your roster value and future picks rank in that league\./],
      forbidden: [/^Your first call/],
    },
    {
      name: "First team card",
      start: /^.+ · (keeper · )?\d+ teams$/,
      required: true,
      mustInclude: [/^Roster value\d+(st|nd|rd|th) of \d+$/, /^Future picks\d+(st|nd|rd|th) of \d+$/, /^The league around you/, /^What the research says$/, /^Ask Coach about this teamFull league$/],
      forbidden: [/^Same study as above/, /^Shop /, /^Your first call/],
    },
    {
      name: "One-season leagues",
      start: /^This week in your one-season leagues?$/,
      // One row per league (the mockup's table), not the old tiles with odds meters and room lines.
      forbidden: [/^Playoffs$/, /^Win the league$/, /^Strongest /, /^Thinnest /],
    },
  ],
};
