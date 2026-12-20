/**
 * /how-it-works copy (issue #379). Every body line is the exact text of an
 * approved row in docs/team/claims-register.md, named by `claim`, and
 * evals/how-it-works.test.tsx fails CI if a line drifts from its row or the
 * row stops being approved. Titles and kickers are navigation, not claims:
 * they name a step, never a number or a promise.
 *
 * Season (issue #912): from Sleeper's "post" season type to August no
 * offseason reader gets title odds, a game-day email or a Tuesday trade card,
 * so `howItWorksFor("offseason")` drops those promises. Its lines reuse the
 * wording the claims steward already approved for the offseason homepage
 * (C-079) and founder page and offseason brief section (C-077); a line that
 * quotes a piece of a row cites that row. The season read is the homepage's
 * own `loadLandingSeason`.
 */
import type { LandingSeason } from "@/lib/landing/season-lead";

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

/** C-079, the offseason homepage hero line: no odds, no lineup, no this-week promise. */
export const HOW_IT_WORKS_INTRO_OFFSEASON =
  "Every dynasty league you're in, on one page: how each opponent is building, what kind of team you built, and the plan for each of your dynasty teams.";

function step(id: HowStep["id"]): HowStep {
  const s = HOW_IT_WORKS_STEPS.find((x) => x.id === id);
  if (!s) throw new Error(`how-it-works step ${id} missing`);
  return s;
}

/**
 * The offseason page. Game Day stops outside the regular season, so its step
 * goes; the Tuesday step is the offseason brief (C-077, the homepage section
 * word for word); the teams step and the numbers step drop title odds.
 */
export const HOW_IT_WORKS_STEPS_OFFSEASON: HowStep[] = [
  {
    ...step("teams"),
    lines: [
      { claim: "C-079", text: "Type your Sleeper username and see where each of your teams really stands, and the plan for each dynasty team." },
      ...step("teams").lines.filter((l) => l.claim === "C-002"),
    ],
  },
  step("plan"),
  {
    id: "tuesday",
    kicker: "The Tuesday email",
    title: "Your offseason brief",
    lines: [
      { claim: "C-077", text: "How the season ended. Your final record and place in each league, and who won it." },
      { claim: "C-077", text: "Your next 1st. Where your own next rookie 1st projects by final standings, and the 1sts you hold from other teams. Your league sets the real order." },
      { claim: "C-077", text: "Age watch. The veterans on your roster the age curve hits hardest by August: the ones to shop this offseason." },
      { claim: "C-077", text: "The plan. Your plan in each dynasty and keeper league, and the move or hold it calls for. If all your leagues are redraft or best ball, you get one wrap when the season ends." },
    ],
  },
  step("draft"),
  {
    ...step("numbers"),
    lines: [{ claim: "C-077", text: "During the season, the playoff and title numbers come from 5,000 simulated seasons of your league." }],
  },
];

/** The page's intro and steps for the season `loadLandingSeason` reads. */
export function howItWorksFor(season: LandingSeason): { intro: string; steps: HowStep[] } {
  return season === "offseason"
    ? { intro: HOW_IT_WORKS_INTRO_OFFSEASON, steps: HOW_IT_WORKS_STEPS_OFFSEASON }
    : { intro: HOW_IT_WORKS_INTRO, steps: HOW_IT_WORKS_STEPS };
}
