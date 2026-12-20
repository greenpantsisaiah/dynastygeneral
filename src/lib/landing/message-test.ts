/**
 * Homepage message test (bet 1, plan approved by Isaiah 2026-12-08).
 *
 * Arms A to C, one per feeling, each reached only from its own ad URL:
 *   /?utm_source=meta&utm_medium=paid&utm_campaign=msg-test-1&utm_content=arm-a
 * On A to C only the headline and the line under it change. The form, the
 * button, the sample teams and the rest of the page are identical, so a
 * difference in form starts reads as a difference in the message.
 *
 * Arm D (Isaiah's own bet, 2026-12-09) is a whole page, not two lines: the
 * founder's story and the four questions he built the product to answer,
 * each shown with the real product surface (components/landing/founder-story.tsx).
 * It keeps the same form and button, and is read in the same report table.
 *
 * Every line here is a row in docs/team/claims-register.md (C-040 arm A, C-041 arm B, C-042 arm C, C-050 arm D);
 * evals/message-test.test.tsx fails when a line and its row disagree.
 * Client-safe: no server imports.
 */
import { FUNNEL_CLEAN_SINCE } from "@/lib/growth/clean-since";

/** utm_campaign that carries the test. Each ad sets utm_content to its arm id. */
export const MESSAGE_TEST_CAMPAIGN = "msg-test-1";

export const MESSAGE_ARM_IDS = ["arm-a", "arm-b", "arm-c", "arm-d"] as const;
export type MessageArmId = (typeof MESSAGE_ARM_IDS)[number];

export type MessageArm = {
  id: MessageArmId;
  /** Short name for the report row. */
  label: string;
  /** The feeling the arm speaks to. Internal only, never rendered. */
  feeling: string;
  headline: string;
  subhead: string;
  /** "hero": only the hero's two lines change. "founder": the founder-story page (arm D). */
  kind: "hero" | "founder";
  /** A promise only the regular season keeps: the arm stands down after it (#808). */
  inSeasonOnly?: true;
  /** The headline after Sleeper's rollover, when the hero shows the team-type sample (read through `armHeadline`). */
  rolloverHeadline?: string;
  /** The subhead after the regular season, when the in-season one promises something the offseason lacks (#903). */
  offseasonSubhead?: string;
};

export const MESSAGE_ARMS: Record<MessageArmId, MessageArm> = {
  "arm-a": {
    id: "arm-a",
    kind: "hero",
    label: "A, fear of loss",
    feeling: "Fear of losing a must-win week to one wrong start (teams still alive in week 14 and the playoffs).",
    headline: "Don't let one lineup call end your season.",
    subhead: "Start and sit calls for every Sleeper lineup you set, before kickoff.",
    inSeasonOnly: true,
  },
  "arm-b": {
    id: "arm-b",
    kind: "hero",
    label: "B, where you stand",
    feeling: "Clarity and pride: knowing your leagues better than your league-mates do (everyone).",
    headline: "See where every one of your teams really stands.",
    subhead: "Your best and thinnest position group against the league, in every Sleeper league you're in.",
  },
  "arm-c": {
    id: "arm-c",
    kind: "hero",
    label: "C, next season",
    feeling: "Hope after a lost season: the itch to plan next year (dynasty teams already out).",
    headline: "Out of the playoffs? Your next season starts now.",
    // After Sleeper's rollover the leagues are next season's and the sample is a
    // team with no playoffs behind it, so the headline stops asking (#904).
    rolloverHeadline: "New season, same dynasty roster. Is it built to win?",
    subhead: "See what kind of team you built in every dynasty league, and the plan for each one.",
  },
  "arm-d": {
    id: "arm-d",
    kind: "founder",
    label: "D, founder story",
    feeling: "Trust: a real dynasty player built this to answer his own questions, and it is not a weekend project (Isaiah's bet).",
    headline: "I wanted an analyst for my fantasy teams. So I built one.",
    subhead: "Type your Sleeper username and see where each of your teams really stands, and what to do this week.",
    offseasonSubhead: "Type your Sleeper username and see where each of your teams really stands, and the plan for each dynasty team.",
  },
};

/**
 * The headline an arm prints. After Sleeper's rollover (offseason, no
 * offseason card) an arm with a `rolloverHeadline` prints it, so the line
 * agrees with the team-type sample beside it (#904).
 */
export function armHeadline(arm: MessageArm, read: { season: "in_season" | "offseason"; offseasonCard: boolean }): string {
  return read.season === "offseason" && !read.offseasonCard && arm.rolloverHeadline ? arm.rolloverHeadline : arm.headline;
}

/**
 * The arm a visitor sees in a season. Arm A sells start and sit calls, which
 * stop with the regular season (Game Day exits outside it), so in the
 * offseason its ad's visitors get the default homepage, never that promise
 * (design-qa on #808). Its readout after week 18 is not an arm A result. An
 * arm with an `offseasonSubhead` swaps its line under the headline (#903).
 */
export function armForSeason(arm: MessageArm | null, season: "in_season" | "offseason"): MessageArm | null {
  if (!arm || season !== "offseason") return arm;
  if (arm.inSeasonOnly) return null;
  // "what to do this week" has no week after the regular season (#903).
  return arm.offseasonSubhead ? { ...arm, subhead: arm.offseasonSubhead } : arm;
}

/** The hero-only arms (A to C): the ones whose pages must match outside the two lines. */
export const HERO_ARM_IDS = MESSAGE_ARM_IDS.filter((id) => MESSAGE_ARMS[id].kind === "hero");

/** The same button on every arm, so only the message differs. */
export const MESSAGE_TEST_BUTTON = "Show my teams";

/**
 * The arm read counts from here (2026-12-11 on-call). Before it, the team's
 * own browser journeys opened all four arm URLs on every preview build and
 * nightly, at two widths, and were stored as visits with no form start: arm
 * D had 55 "visits" while Meta had delivered its ad 0 times, and the arms
 * had 308 visits against Meta's 40 landing page views. Automated beacons
 * are dropped from then on (`isAutomatedVisit` in lib/growth/funnel.ts), so
 * only rows after this time are people. Midnight Central, Sat Dec 12.
 * Since #639 it is the funnel-wide cutoff (`FUNNEL_CLEAN_SINCE`).
 */
export const MESSAGE_TEST_CLEAN_SINCE = FUNNEL_CLEAN_SINCE;

/** Visits each arm needs before the test is read (plan pass line). */
export const MESSAGE_TEST_MIN_VISITS = 60;
/** The best arm passes at this multiple of the worst arm's form-start rate. */
export const MESSAGE_TEST_PASS_RATIO = 2;
/** All arms within this many percentage points means the message is not the lever. */
export const MESSAGE_TEST_FLAT_POINTS = 3;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim().toLowerCase() : null);

/** The arm a visit asked for, or null (no test campaign, unknown arm). Pure. */
export function messageArmFor(params: {
  utm_campaign?: string | string[];
  utm_content?: string | string[];
}): MessageArm | null {
  if (one(params.utm_campaign) !== MESSAGE_TEST_CAMPAIGN) return null;
  const content = one(params.utm_content);
  return MESSAGE_ARM_IDS.find((id) => id === content) ? MESSAGE_ARMS[content as MessageArmId] : null;
}

export type ArmReadout = {
  id: MessageArmId;
  label: string;
  visits: number;
  form_starts: number;
  submits: number;
};

/**
 * Chance odds for naming a lead: a lead is named only when a gap at least
 * this large between the best and worst arm would happen by chance less
 * than 1 time in 10 if the messages worked the same (one-sided Fisher
 * exact test). 2 starts against 0 on 60 visits each comes out near 1 in 4,
 * so it is "no read yet", not a winner (design-qa block on PR #559).
 */
export const MESSAGE_TEST_MAX_CHANCE = 0.1;

const rate = (a: ArmReadout) => (a.visits > 0 ? a.form_starts / a.visits : 0);
const pctText = (a: ArmReadout) => `${Math.round(rate(a) * 1000) / 10}%`;
const countText = (a: ArmReadout) => `${a.label} ${a.form_starts} of ${a.visits} visits (${pctText(a)})`;

function logFact(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}
const logChoose = (n: number, k: number) => logFact(n) - logFact(k) - logFact(n - k);

/**
 * One-sided Fisher exact test: the chance that the first arm gets at least
 * `a` of the combined starts if both arms convert at the same rate. Pure.
 */
export function chanceOfGap(a: number, n1: number, c: number, n2: number): number {
  const k = a + c;
  const total = n1 + n2;
  if (k === 0) return 1;
  const denom = logChoose(total, k);
  let p = 0;
  for (let x = a; x <= Math.min(k, n1); x++) {
    if (k - x > n2) continue;
    p += Math.exp(logChoose(n1, x) + logChoose(n2, k - x) - denom);
  }
  return Math.min(1, p);
}

/** "about 1 in 4" from a probability. */
function oneIn(p: number): string {
  if (p <= 0.01) return "under 1 in 100";
  return `about 1 in ${Math.max(1, Math.round(1 / p))}`;
}

/**
 * The test's verdict in one or two sentences, with the counts behind it. Pure.
 * - Arms with no visits sit out and are named ("Not running yet").
 * - Too early: fewer than two arms running, or any running arm under
 *   MESSAGE_TEST_MIN_VISITS visits.
 * - Lead: the best arm starts the form at MESSAGE_TEST_PASS_RATIO times the
 *   worst or more AND that gap would be chance less than
 *   MESSAGE_TEST_MAX_CHANCE of the time. Still a lead, not proof.
 * - Flat: all arms within MESSAGE_TEST_FLAT_POINTS points.
 * - Otherwise no read yet, with the counts and how likely chance is.
 */
export function messageTestVerdict(all: ArmReadout[]): string {
  // An arm with no visits has no ad pointing at it yet (arm D started a day
  // after A to C). It sits out of the read and is named, so the arms that
  // are running still get a verdict.
  const arms = all.filter((a) => a.visits > 0);
  const idle = MESSAGE_ARM_IDS.filter((id) => !arms.some((a) => a.id === id)).map((id) => MESSAGE_ARMS[id].label);
  const note = idle.length > 0 ? ` Not running yet: ${idle.join(", ")}.` : "";
  return verdictFor(arms) + note;
}

function verdictFor(arms: ArmReadout[]): string {
  if (arms.length < 2) return "No read yet: fewer than two arms have visits.";
  const thinnest = Math.min(...arms.map((a) => a.visits));
  if (thinnest < MESSAGE_TEST_MIN_VISITS) {
    return `No read yet: the thinnest arm has ${thinnest} of ${MESSAGE_TEST_MIN_VISITS} visits.`;
  }
  const sorted = [...arms].sort((a, b) => rate(b) - rate(a));
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  const counts = `${countText(best)} vs ${countText(worst)}`;
  if ((rate(best) - rate(worst)) * 100 <= MESSAGE_TEST_FLAT_POINTS) {
    return `Flat: all arms start the form within ${MESSAGE_TEST_FLAT_POINTS} points (${counts}), so the message is not the lever.`;
  }
  const chance = chanceOfGap(best.form_starts, best.visits, worst.form_starts, worst.visits);
  const big = rate(best) >= MESSAGE_TEST_PASS_RATIO * rate(worst);
  if (big && chance < MESSAGE_TEST_MAX_CHANCE) {
    return `Lead: ${counts}. A gap this size would be chance ${oneIn(chance)} times. A lead to carry into bet 2, not proof.`;
  }
  return `No read yet: ${counts}. A gap this size would be chance ${oneIn(chance)} times, too often to call.`;
}

/** Form-start rate as printed in the report. */
export const armRateText = pctText;
