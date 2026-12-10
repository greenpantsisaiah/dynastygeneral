/**
 * /how-it-works copy (issue #379). Every body line is the exact text of an
 * approved row in docs/team/claims-register.md, named by `claim`, and
 * evals/how-it-works.test.tsx fails CI if a line drifts from its row or the
 * row stops being approved. Titles and kickers are navigation, not claims:
 * they name a step, never a number or a promise.
 */
export type HowLine = { claim: string; text: string };
export type HowStep = {
  id: "teams" | "plan" | "tuesday" | "gameday" | "draft" | "numbers";
  kicker: string;
  title: string;
  lines: HowLine[];
};

/** C-020 (Isaiah's own wording). */
export const HOW_IT_WORKS_INTRO =
  "Advice on picks, trades and lineups across every dynasty league you're in. See how each opponent is building, what kind of team you built, and your chances to win the title.";

export const HOW_IT_WORKS_STEPS: HowStep[] = [
  {
    id: "teams",
    kicker: "Your teams page",
    title: "Every league on one page",
    lines: [
      {
        claim: "C-018",
        text: "Type your Sleeper username and see every league you're in on one page: playoff and title odds, your best and thinnest position group against the league, and the rival you're chasing.",
      },
      {
        claim: "C-002",
        text: "Reads your league format off Sleeper: superflex, TE premium, kickers and defenses where your league rosters them.",
      },
    ],
  },
  {
    id: "plan",
    kicker: "Dynasty and keeper leagues",
    title: "A plan for each dynasty team",
    lines: [
      {
        claim: "C-052",
        text: "Every dynasty team gets a plan: Contender, Win-now push, Middle, Patient build, Teardown or Tank, read from where you rank in roster value and in future picks. It tells you how far you are from the next plan, what to hold or sell, and when your trade window opens again.",
      },
      {
        claim: "C-053",
        text: "The aging curves are checked against published research, not hot takes. Running backs lose about a quarter of their fantasy points per game from age 28 to 29 (Northwestern Sports Analytics Group, 2020), while receivers hold until about 30. Keep-or-sell calls price that drop in.",
      },
    ],
  },
  {
    id: "tuesday",
    kicker: "The Tuesday email",
    title: "Your odds and the trades worth trying",
    lines: [
      { claim: "C-016", text: "Every Tuesday during the season: your odds in each league and the trades worth trying, by email." },
      { claim: "C-011", text: "Last week's result and your playoff chance in each league, with the change since last Tuesday." },
      {
        claim: "C-054",
        text: "When your league's trade window is open and a sale clears the bar, the Tuesday email names it: the player, the manager to ask (one who is short at that position), and what to ask for from their bench or picks.",
      },
      {
        claim: "C-009",
        text: "Three analysts (the Moneyballer, the Strategist, the Gambler) weigh in on every keep-or-sell call in the brief, each on the same numbers.",
      },
    ],
  },
  {
    id: "gameday",
    kicker: "Before kickoff",
    title: "What this weekend means",
    lines: [
      {
        claim: "C-055",
        text: "Before the games: what each game means for your playoff hopes, revenge games, and who to root for and against across all your leagues. And your dynasty plan names the teams to root against when you own their 1st.",
      },
    ],
  },
  {
    id: "draft",
    kicker: "Draft day",
    title: "One call per pick",
    lines: [
      {
        claim: "C-012",
        text: "During a draft, one call per pick with the reasoning and the odds the player is still there at your next turn.",
      },
    ],
  },
  {
    id: "numbers",
    kicker: "Where the numbers come from",
    title: "How it's built",
    lines: [
      {
        claim: "C-056",
        text: "Playoff and title odds come from 5,000 simulated seasons of your league. Over 100 automated test suites run before any change ships, and dozens of them run on real league data. Every signal we add gets tested against the trade market. None has beaten it yet, so the market still carries most of the weight in a player's value.",
      },
    ],
  },
];
