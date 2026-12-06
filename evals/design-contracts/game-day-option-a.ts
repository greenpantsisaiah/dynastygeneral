import type { DesignContract } from "./check";

/**
 * Game Day option A, approved by Isaiah 2026-12-05 ("vastly superior").
 * Mockup: docs/design/approved/2026-12-05-game-day-option-a.html.
 * Pick watch was a "new idea, mocked" in the same file and is not part of the approval.
 *
 * Every section of the email is here, in the approved order. Each section
 * names its approved line shapes, the old layout it must not fall back to,
 * and the lines that must be there. The contract passes on the mockup itself
 * and on the real-league render (evals/game-day.test.ts).
 *
 * Allowed drift, each with its reason (docs/design/2026-12-05-design-contracts.md):
 *   - "Already optimal:" where the mockup prints "Set:" (owner rule OR5, Isaiah 2026-11-28, twice).
 *   - Opponents print as "Team (handle)" (managerLabel, the one manager label).
 */
const ODDS = String.raw`(\d{1,2}%|<2%|>98%)`;
export const GAME_DAY_OPTION_A: DesignContract = {
  name: "Game Day option A",
  mockup: "docs/design/approved/2026-12-05-game-day-option-a.html",
  sections: [
    {
      name: "Header and headline",
      start: /^DYNASTY GENERAL · GAME DAY$/,
      required: true,
      // Kicker "izzydabomb · Week 13 · Sun Dec 6", the headline (count, first clock, the playoff game), one subline.
      lineShapes: [
        /^\S.* · Week \d+ · [A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}$/,
        /^\d+ lineup moves?(, the first)? by .+\.( .+ is your playoff game\.)?$/,
        /^(No|If|Keep|Sleeper) .+\.$/,
        /^(Then one|One|Also open|Open) .+\.$/,
        /^.+\.$/,
      ],
      forbidden: [/BETA/, / game day · \d+ lineups?$/i, /^WEEK \d+ · /],
    },
    {
      name: "This weekend (forecast)",
      start: /^About \d+(\.\d)? wins from \d+ gamesThis weekend$/,
      lineShapes: [
        new RegExp(String.raw`^.+ vs .+${ODDS}$`),
        /^(Playoffs .+|Win and you're in\. .+|In\. Playing for seeding|Out of the race|Out\. A win is your first|Too few games .+|Title game.+|Playoff round .+|.+ game: .+|Consolation game.+)( · (Revenge|Rematch): .+)?$/,
        /^Win chance per game, from [\d,]+ simulated seasons of each league\. Biggest playoff swing first\.$/,
      ],
      forbidden: [/Weekend forecast/i, /Each bar is the share/],
      mustInclude: [/^Win chance per game/],
    },
    {
      name: "Your moves",
      start: /^(Analysts (agree|split) on .+)?Your moves$/,
      required: true,
      lineShapes: [/^Lineups, waivers and trades, in that order, every week\.$/],
    },
    {
      name: "Lineups",
      start: /^① Lineups · .+/,
      required: true,
      forbidden: [/ lineup →$/, /^Check .+ lineup →$/, /^No changes needed\./, /act only if/, /^Add the .+ check to Google Calendar$/, /\([A-Z]{2,3} (QB|RB|WR|TE), [^)]*backup\)/],
      forbiddenHtml: [/font:700 17px/, /border-top:2px solid/],
    },
    { name: "Waivers", start: /^② Waivers · .+/, required: true, forbidden: [/Ask Coach about this claim/], mustInclude: [/Free agents lock at each player's kickoff\./] },
    { name: "Trades", start: /^③ Trades · .+/, required: true, mustInclude: [/(worth trying|past (the|its) deadline|Every league is past)|^Talk it through with Coach →$/] },
    {
      name: "Root for, root against",
      start: /^Root for, root against$/i,
      // One line per player: name, team, kickoff.
      lineShapes: [/^Root (for|against)$/, /^\S.* [A-Z]{2,3} · (?:[A-Z][a-z]{2} )?\d{1,2}:\d{2} [AP]M$/, /^One dot per league\./],
      forbidden: [/For you in|Against you in/, /^Mixed:/, /^and \d+ more$/, /starts (for|against) you/],
      forbiddenHtml: [/width:42px;height:26px/],
    },
    { name: "Pick watch (mocked, not approved)", start: /Pick watch$/ },
    {
      name: "Reply ask and footer",
      start: /^What's one decision you're stuck on/,
      required: true,
      lineShapes: [/^Hit reply and I'll read it, or ask Coach now for an answer in a minute\.$/, /^Ask Coach →$/, /^Isaiah, founder$/, /Unsubscribe$/, /^Dynasty General · .+/],
      forbidden: [/^Ask Coach about /, /You get this because/],
      mustInclude: [/^Ask Coach →$/],
    },
  ],
};
