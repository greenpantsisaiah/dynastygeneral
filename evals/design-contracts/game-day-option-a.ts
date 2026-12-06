import type { DesignContract } from "./check";

/**
 * Game Day option A, approved by Isaiah 2026-12-05 ("vastly superior").
 * Mockup: docs/design/approved/2026-12-05-game-day-option-a.html.
 * Pick watch was a "new idea, mocked" in the same file and is not part of the approval.
 */
export const GAME_DAY_OPTION_A: DesignContract = {
  name: "Game Day option A",
  mockup: "docs/design/approved/2026-12-05-game-day-option-a.html",
  sections: [
    { name: "Your moves", start: /^(Analysts agree on all \d+)?Your moves$/, required: true },
    { name: "Lineups", start: /^(①|1\.) Lineups\b/ },
    { name: "Waivers", start: /^(②|2\.) Waivers\b/ },
    { name: "Trades", start: /^(③|3\.) Trades\b/ },
    {
      name: "Root for, root against",
      start: /^Root for, root against$/i,
      // One line per player: name, team, kickoff (and a short "vs your X" when your own starter faces a defense).
      lineShapes: [/^Root (for|against)$/, /^\S.* [A-Z]{2,3} · (?:[A-Z][a-z]{2} )?\d{1,2}:\d{2} [AP]M(?: · vs your .+)?$/, /^One dot per league\./],
      forbidden: [/For you in|Against you in/, /^Mixed:/, /^and \d+ more$/, /starts (for|against) you/],
      forbiddenHtml: [/width:42px;height:26px/],
    },
    { name: "Pick watch (mocked, not approved)", start: /Pick watch$/ },
    { name: "Reply ask", start: /^What's one decision you're stuck on/, required: true },
  ],
};
