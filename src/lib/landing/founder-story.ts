/**
 * Founder-story page copy: homepage message test arm D (Isaiah's bet,
 * 2026-12-09). Isaiah's four reasons for building Dynasty General, each
 * written as the question he kept asking, then what the product does about
 * it today. A copy council argued each line against what ships
 * (docs/design/2026-12-09-founder-story-page.md); lines the product does not
 * deliver yet (research back to the 1960s, scenario vignettes, choosing
 * your own risk level) were cut, not softened into a promise.
 *
 * Every public sentence here is a row in docs/team/claims-register.md
 * (C-050 to C-056); evals/founder-story.test.tsx fails when a line and its
 * row disagree. Client-safe: no server imports.
 */

import { PLAN_ORDER, planName } from "@/lib/strategy/posture/plan";

/** "Contender, Win-now push, Middle, Patient build, Teardown or Tank": read from the canonical. */
export const PLAN_LIST = (() => {
  const names = PLAN_ORDER.map(planName);
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
})();

export const FOUNDER_KICKER = "Why I built Dynasty General";

/** C-051. Isaiah's background and leagues, in his voice. Facts confirmed by Isaiah before merge. */
export const FOUNDER_STORY = [
  "I'm Isaiah. I've founded and built products before, and I worked as a strategic intelligence analyst: the job was telling the person making the call what's really going on and what their options are.",
  "I play in 8 Sleeper leagues, and no app I tried could tell me what my teams actually were. So I built the analyst I wanted.",
];

export type FounderQuestion = {
  id: "plan" | "research" | "trades" | "rooting";
  /** The question as Isaiah asked it. */
  question: string;
  /** What the product does about it today (register row in `claim`). */
  answer: string;
  claim: string;
  /** Only true during the regular season (Game Day exits outside it, #808). */
  inSeasonOnly?: true;
  /**
   * The offseason answer (claims steward on #808, C-077): `card` while the
   * league scout's "Your offseason" card renders (offseasonCardShows), `brief`
   * after Sleeper's rollover, when only the Tuesday brief is left to promise.
   */
  offseasonAnswer?: { card: string; brief: string };
  /**
   * The question to print after the rollover, when the answer is the brief
   * alone and no longer says who needs the player (design-qa round 3 on #880).
   */
  offseasonBriefQuestion?: string;
};

export const FOUNDER_QUESTIONS: FounderQuestion[] = [
  {
    id: "plan",
    question: "Am I contending, rebuilding, or stuck in the middle?",
    answer: `Every dynasty team gets a plan: ${PLAN_LIST}, read from where you rank in roster value and in future picks. It tells you how far you are from the next plan, what to hold or sell, and when your trade window opens again.`,
    claim: "C-052",
  },
  {
    id: "research",
    question: "Do running backs really fall off at 28, or is that just something people say?",
    answer:
      "The aging curves are checked against published research, not hot takes. Running backs lose about a quarter of their fantasy points per game from age 28 to 29 (Northwestern Sports Analytics Group, 2020), while receivers hold until about 30. Keep-or-sell calls price that drop in.",
    claim: "C-053",
  },
  {
    id: "trades",
    question: "Who in my league actually needs what I'm selling?",
    answer:
      "When your league's trade window is open and a sale clears the bar, the Tuesday email names it: the player, the manager to ask (one who is short at that position), and what to ask for from their bench or picks.",
    claim: "C-054",
    offseasonAnswer: {
      card: "In your dynasty and keeper leagues, the Tuesday offseason brief names the veterans to shop, and the \"Your offseason\" card on your league scout shows the teams most short at each one's position and which rebuilding teams have a veteran to sell you.",
      brief: "In your dynasty and keeper leagues, the Tuesday offseason brief names the veterans to shop: the ones the age curve hits hardest by August.",
    },
    offseasonBriefQuestion: "Which of my veterans should I shop this offseason?",
  },
  {
    id: "rooting",
    question: "Who am I rooting for this weekend?",
    answer:
      "Before the games: what each game means for your playoff hopes, revenge games, and who to root for and against across all your leagues. And your dynasty plan names the teams to root against when you own their 1st.",
    claim: "C-055",
    inSeasonOnly: true,
  },
];

/** The questions the founder page shows in a season: the offseason drops the game-day one (#808). */
export function founderQuestionsFor(season: "in_season" | "offseason"): FounderQuestion[] {
  return season === "offseason" ? FOUNDER_QUESTIONS.filter((q) => !q.inSeasonOnly) : FOUNDER_QUESTIONS;
}

/** The question a section prints: after the rollover the trades question matches the brief-only answer. */
export function founderQuestionFor(q: FounderQuestion, season: "in_season" | "offseason", offseasonCard: boolean): string {
  if (season !== "offseason" || offseasonCard || !q.offseasonBriefQuestion) return q.question;
  return q.offseasonBriefQuestion;
}

/** The answer a question prints for the season and card state (offseason answers: C-077). */
export function founderAnswerFor(q: FounderQuestion, season: "in_season" | "offseason", offseasonCard: boolean): string {
  if (season !== "offseason" || !q.offseasonAnswer) return q.answer;
  return offseasonCard ? q.offseasonAnswer.card : q.offseasonAnswer.brief;
}

/** Under the plan card image (C-052 evidence: the real card, names swapped). */
/**
 * Made-up names printed inside the plan card image (rendered by
 * scripts/render-founder-story-shots.tsx from the real 12 Man. roster).
 * None of them may appear in another sample on the page: one made-up league
 * per sample, so a reader never sees one league as two different teams
 * (QA on #575: "Couch GMs Dynasty" was a 4-8 tank in Q1 and an 8-4 favorite
 * in Q4). Players named in the card are listed so the eval can check they
 * are not in another sample either.
 */
export const PLAN_CARD_NAMES = {
  league: "Hall Pass Dynasty",
  teams: ["Fourth and Long", "Waiver Hawks", "Bench Mob", "Sunday Scaries", "Pick Six Club", "Red Zone Regulars", "Hail Mary Heroes", "Flex Appeal", "Two Point Try", "Punt Return Crew", "Sleeper Cell", "Mile High Club"],
  players: ["Jayden Daniels", "George Pickens", "Carnell Tate"],
} as const;

export const PLAN_CARD_CAPTION = "A real dynasty team's plan card. League and manager names changed.";

/** Under the age chart: the curve is the engine's own (ageRetention), cited. */
export const AGE_CHART_CAPTION = "Share of peak production the engine expects, by age. Running back drop from 28 to 29 matches Northwestern Sports Analytics Group (2020).";

export const TRUST_HEADLINE = "Built like a product, not a weekend project.";

/** C-056. Each line is checked by evals/founder-story.test.tsx. */
export const TRUST_LINES = [
  "Playoff and title odds come from 5,000 simulated seasons of your league.",
  "Over 100 automated test suites run before any change ships, and dozens of them run on real league data.",
  "Every signal we add gets tested against the trade market. None has beaten it yet, so the market still carries most of the weight in a player's value.",
];

/**
 * The trust lines a season prints. In the offseason no league has odds to
 * show, so the odds line says when they run (design-qa round 2 on #808).
 */
export function trustLinesFor(season: "in_season" | "offseason"): string[] {
  if (season !== "offseason") return TRUST_LINES;
  return TRUST_LINES.map((l, i) => (i === 0 ? "During the season, the playoff and title numbers come from 5,000 simulated seasons of your league." : l));
}

export const FOUNDER_FINAL = "See your teams the way an analyst would.";
