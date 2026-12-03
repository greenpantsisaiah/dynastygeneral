/**
 * What every account gets today, as listed on /pricing. Exact approved
 * claim text from docs/team/claims-register.md, keyed by row id, so
 * evals/marketing-claims.test.ts can check each line against the register.
 */
export const PRICING_INCLUDES: ReadonlyArray<{ claim: string; text: string }> = [
  {
    claim: "C-018",
    text: "Type your Sleeper username and see every league you're in on one page: playoff and title odds, your best and thinnest position group against the league, and the rival you're chasing.",
  },
  {
    claim: "C-007",
    text: "Playoff and title odds come from 5,000 simulated seasons of each league.",
  },
  {
    claim: "C-016",
    text: "Every Tuesday during the season: your odds in each league and the trades worth trying, by email.",
  },
  {
    claim: "C-009",
    text: "Three analysts (the Moneyballer, the Strategist, the Gambler) weigh in on every keep-or-sell call in the brief, each on the same numbers.",
  },
  {
    claim: "C-012",
    text: "During a draft, one call per pick with the reasoning and the odds the player is still there at your next turn.",
  },
  {
    claim: "C-002",
    text: "Reads your league format off Sleeper: superflex, TE premium, kickers and defenses where your league rosters them.",
  },
  {
    claim: "C-015",
    text: "Unsubscribe from any email, no login.",
  },
];

