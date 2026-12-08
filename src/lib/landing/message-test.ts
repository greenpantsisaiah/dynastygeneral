/**
 * Homepage message test (bet 1, plan approved by Isaiah 2026-12-08).
 *
 * Three arms, one per feeling, each reached only from its own ad URL:
 *   /?utm_source=meta&utm_medium=paid&utm_campaign=msg-test-1&utm_content=arm-a
 * Only the headline and the line under it change. The form, the button, the
 * sample teams and the rest of the page are identical, so a difference in
 * form starts reads as a difference in the message.
 *
 * Every line here is a row in docs/team/claims-register.md (C-040 arm A, C-041 arm B, C-042 arm C);
 * evals/message-test.test.tsx fails when a line and its row disagree.
 * Client-safe: no server imports.
 */

/** utm_campaign that carries the test. Each ad sets utm_content to its arm id. */
export const MESSAGE_TEST_CAMPAIGN = "msg-test-1";

export const MESSAGE_ARM_IDS = ["arm-a", "arm-b", "arm-c"] as const;
export type MessageArmId = (typeof MESSAGE_ARM_IDS)[number];

export type MessageArm = {
  id: MessageArmId;
  /** Short name for the report row. */
  label: string;
  /** The feeling the arm speaks to. Internal only, never rendered. */
  feeling: string;
  headline: string;
  subhead: string;
};

export const MESSAGE_ARMS: Record<MessageArmId, MessageArm> = {
  "arm-a": {
    id: "arm-a",
    label: "A, fear of loss",
    feeling: "Fear of losing a must-win week to one wrong start (teams still alive in week 14 and the playoffs).",
    headline: "Don't let one lineup call end your season.",
    subhead: "Start and sit calls for every Sleeper league you're in, before kickoff.",
  },
  "arm-b": {
    id: "arm-b",
    label: "B, where you stand",
    feeling: "Clarity and pride: knowing your leagues better than your league-mates do (everyone).",
    headline: "See where every one of your teams really stands.",
    subhead: "Playoff and title odds, your best and thinnest position group, and the rival you're chasing, in every Sleeper league.",
  },
  "arm-c": {
    id: "arm-c",
    label: "C, next season",
    feeling: "Hope after a lost season: the itch to plan next year (dynasty teams already out).",
    headline: "Out of the playoffs? Your next season starts now.",
    subhead: "See what kind of team you built in every dynasty league, and the plan for each one.",
  },
};

/** The same button on every arm, so only the message differs. */
export const MESSAGE_TEST_BUTTON = "Show my teams";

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

const rate = (a: ArmReadout) => (a.visits > 0 ? a.form_starts / a.visits : 0);
const pctText = (a: ArmReadout) => `${Math.round(rate(a) * 1000) / 10}%`;

/**
 * The test's verdict against the plan's lines, in one sentence. Pure.
 * Pass: every arm has MESSAGE_TEST_MIN_VISITS and the best start rate is at
 * least MESSAGE_TEST_PASS_RATIO times the worst. Fail: every arm within
 * MESSAGE_TEST_FLAT_POINTS points. Otherwise no clear winner yet.
 */
export function messageTestVerdict(arms: ArmReadout[]): string {
  if (arms.length < MESSAGE_ARM_IDS.length) return "Not running yet: no visits on at least one arm.";
  const thinnest = Math.min(...arms.map((a) => a.visits));
  if (thinnest < MESSAGE_TEST_MIN_VISITS) {
    return `Too early: the thinnest arm has ${thinnest} of ${MESSAGE_TEST_MIN_VISITS} visits.`;
  }
  const sorted = [...arms].sort((a, b) => rate(b) - rate(a));
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (best.form_starts > 0 && rate(best) >= MESSAGE_TEST_PASS_RATIO * rate(worst)) {
    return `Pass: ${best.label} starts the form at ${pctText(best)}, at least ${MESSAGE_TEST_PASS_RATIO}x ${worst.label} at ${pctText(worst)}.`;
  }
  if ((rate(best) - rate(worst)) * 100 <= MESSAGE_TEST_FLAT_POINTS) {
    return `Fail: all three arms start the form within ${MESSAGE_TEST_FLAT_POINTS} points (${pctText(worst)} to ${pctText(best)}), so the message is not the lever.`;
  }
  return `No clear winner: ${best.label} leads at ${pctText(best)}, ${worst.label} trails at ${pctText(worst)}, short of ${MESSAGE_TEST_PASS_RATIO}x.`;
}

/** Form-start rate as printed in the report. */
export const armRateText = pctText;
