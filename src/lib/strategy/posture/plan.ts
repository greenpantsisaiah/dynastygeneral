/**
 * The plan vocabulary (Isaiah, 2026-12-05, "Your dynasty plans"): ONE place
 * that names the six postures the classifier (detect.ts) produces, defines
 * each by the classifier's own rule, says how far a team is from the next
 * plan, and decides the verdict word. The weekly brief, the league page, the
 * posture banner, /home and Coach all print what this file says.
 *
 * Plan names are what the reader sees. The internal category ids
 * (`rebuilder`, `win_now`, `balanced`) never reach a screen.
 *
 * Verdict rules (a plan's verdict is a reading of the facts, never a score):
 *   Build plans (Patient build, Teardown, Tank) expect a team that is not
 *   yet winning, so:
 *     Ahead of plan   printed playoff odds (nearest 5) are 50% or better
 *     On plan, N leaks  one or more of your own future 1sts is owned by
 *                       another team (a build runs on its own picks)
 *     Waiting on the offseason  Tank or Teardown while trades are closed,
 *                       because their moves are all trades
 *     On plan         otherwise
 *   Win plans (Contender, Win-now push) expect a title run, so:
 *     Behind plan     out of the title race in the fantasy playoffs
 *                     (eliminated or in a consolation game, #676)
 *     Ahead of plan   the printed title odds lead the league (titleRace)
 *     Behind plan     title odds under an average team's 1 in N share
 *     On plan         otherwise
 *   Middle has no plan to be on or off, so it gets no verdict.
 * The first rule that fits wins, in the order written.
 */

import type { PostureCategory } from "./types";
import { bottomThirdCount, postureFromRanks } from "./rules";
import { countNoun } from "@/lib/voice/count-noun";

export const PLAN_NAME: Record<PostureCategory, string> = {
  contender: "Contender",
  win_now: "Win-now push",
  balanced: "Middle",
  rebuilder: "Patient build",
  teardown: "Teardown",
  tank: "Tank",
};

/** Each plan defined by detect.ts's rule (postureFromRanks), as a clause after "means". */
const PLAN_DEFINITION: Record<PostureCategory, string> = {
  contender: "top 3 in roster value, top half in future picks",
  win_now: "top 3 in roster value, bottom half in future picks",
  balanced: "anywhere the other five plans do not fit, such as the top half in roster value without the top 3",
  rebuilder: "bottom half in roster value, top half in future picks",
  teardown: "a title in the last 2 seasons, bottom half in roster value, top half in future picks",
  tank: "bottom 3 in roster value with future picks in the bottom half, or the bottom third in both roster value and future picks",
};

/** What the plan asks of the manager, in one line (the "All six plans" list). */
const PLAN_JOB: Record<PostureCategory, string> = {
  contender: "Win now, keep the picks.",
  win_now: "Spend picks on the last pieces.",
  balanced: "Choose a direction before the market does.",
  rebuilder: "Grow into a window.",
  teardown: "Sell for picks.",
  tank: "Collect picks and young players.",
};

/** The reassurance under the definition: no plan is a decision to stop playing. */
const PLAN_LINEUP_NOTE: Record<PostureCategory, string> = {
  contender: "A contender protects its picks. Keep playing your best lineup every week.",
  win_now: "A win-now push can spend picks. Keep playing your best lineup every week.",
  balanced: "Middle does not ask for a sale. Keep playing your best lineup every week while you choose.",
  rebuilder: "A patient build does not mean losing on purpose. Keep playing your best lineup every week.",
  teardown: "A teardown sells for picks. Keep playing your best lineup every week.",
  tank: "Tank does not mean losing on purpose. Keep playing your best lineup every week.",
};

/**
 * The definition when a team is level in picks with others and its roster value alone set the plan (#1131):
 * the ranks definition would claim a pick rank the team does not have.
 */
const LEVEL_DEFINITION: Partial<Record<PostureCategory, string>> = {
  contender: "top 3 in roster value when future picks are level with other teams",
  balanced: "outside the top 3 in roster value when future picks are level with other teams",
};

export function planName(category: PostureCategory): string {
  return PLAN_NAME[category];
}
/**
 * The plan's definition. With the league's size, Tank prints its bottom-third cut as ranks from the rule's own
 * threshold (`bottomThirdCount`): "bottom 4 of 10", so a reader at 7th of 10 sees a definition his ranks meet
 * (#816: "the bottom third" read as 8th to 10th beside "7th of 10").
 */
export function planDefinition(category: PostureCategory, opts: { totalTeams?: number | null; picksLevel?: boolean } = {}): string {
  const n = opts.totalTeams;
  const level = opts.picksLevel ? LEVEL_DEFINITION[category] : undefined;
  if (level) return level;
  if (category === "tank" && n && n > 0) {
    return `bottom 3 in roster value with future picks in the bottom half, or bottom ${bottomThirdCount(n)} of ${n} in both roster value and future picks`;
  }
  return PLAN_DEFINITION[category];
}
/** "Tank means bottom 3 in roster value ..., or bottom 4 of 10 in both roster value and future picks." */
export function planMeans(category: PostureCategory, opts: { totalTeams?: number | null; picksLevel?: boolean } = {}): string {
  return `${planName(category)} means ${planDefinition(category, opts)}.`;
}
/**
 * What the plan means for THIS team: the ranks definition, or, when this
 * season's title odds moved the plan off its ranks read (posture
 * season_reason), why the season decides it ("Contender this season: 25% to
 * win the league, against an average team's 8%."). A flipped plan never
 * prints the ranks definition beside ranks that contradict it (#615).
 */
export function planMeansFor(posture: { category: PostureCategory; season_reason?: string | null; season_decided?: boolean; picks_level?: boolean; future_capital?: { rank_total?: number | null } }): string {
  return posture.season_reason ? `${seasonSetLine(posture.category, posture.season_reason, posture.season_decided)}.` : planMeans(posture.category, { totalTeams: posture.future_capital?.rank_total, picksLevel: posture.picks_level });
}

/**
 * THE lead for a plan this season set, no closing period. A title race:
 * "Contender this season: 25% to win the league ...". A decided season
 * (#258): "Patient build: this season is decided (out of the title bracket)
 * and you are 2nd in future picks, so the plan is next season" (design-qa on
 * #776: "Patient build this season: out of ..." read as this season's plan).
 */
export function seasonSetLine(category: PostureCategory, reason: string, decided?: boolean): string {
  return decided ? `${planName(category)}: ${reason}` : `${planName(category)} this season: ${reason}`;
}
/**
 * Another team's plan when this season set it (the scout's opponent cards), or
 * null when the ranks alone set it. Third person: the decided-season reason
 * names "you" for the reader's own team, so an opponent gets the short form.
 * Without it a card read "4th in roster value" beside "Win-now push", which the
 * plan's own definition (top 3) contradicts (QA 2026-12-19, 12 Man.).
 */
export function seasonNoteFor(posture: { category: PostureCategory; season_reason?: string | null; season_decided?: boolean }): string | null {
  if (!posture.season_reason) return null;
  return posture.season_decided
    ? `${planName(posture.category)}: this season is decided, so the plan is next season.`
    : `${seasonSetLine(posture.category, posture.season_reason)}.`;
}
export function planJob(category: PostureCategory): string {
  return PLAN_JOB[category];
}
export function planLineupNote(category: PostureCategory): string {
  return PLAN_LINEUP_NOTE[category];
}

/**
 * The job and lineup note once this season is decided (#258). The plan name
 * stays the ranks read (one vocabulary), but a team out of the title race is
 * never told Middle's "choose a direction" or Win-now's "spend picks": its
 * job is to build or sell. Build plans already say so, so only the plans that
 * claim something about now (Contender, Win-now push, Middle) are overridden.
 * The sentence carries its own reason, so the reader never meets "Win-now
 * push" beside "build for next season" unexplained. Trades open: sell what
 * will not last. Trades closed: the date they reopen, from `tradeReopens`
 * (the plan card's `reopenLabel`), never a literal.
 */
export function planJobFor(
  category: PostureCategory,
  state: { outOfRace?: boolean; tradesClosed?: boolean; reopenLabel?: string | null } = {},
): string {
  if (!state.outOfRace || isBuildPlan(category)) return planJob(category);
  if (!state.tradesClosed) return "This season is decided, so the job is to sell what will not last and build for next season.";
  return `This season is decided, so the job is to build for next season.${state.reopenLabel ? ` Trades reopen about ${state.reopenLabel}.` : " Trades are closed."}`;
}
/** The job as a card prints it: "The job: ..." normally, the job's own sentence once the season is decided. */
export function planJobLine(category: PostureCategory, state: Parameters<typeof planJobFor>[1] = {}): string {
  const job = planJobFor(category, state);
  return state.outOfRace && !isBuildPlan(category) ? job : `The job: ${job.replace(/^./, (c) => c.toLowerCase())}`;
}
export function planLineupNoteFor(category: PostureCategory, state: { outOfRace?: boolean } = {}): string {
  if (!state.outOfRace || isBuildPlan(category)) return planLineupNote(category);
  return `${planName(category)} describes how the roster is built. Keep playing your best lineup every week.`;
}
/** The six plans, strongest read first (the "All six plans" list order). */
export const PLAN_ORDER: PostureCategory[] = ["contender", "win_now", "balanced", "rebuilder", "teardown", "tank"];

export const isBuildPlan = (c: PostureCategory) => c === "rebuilder" || c === "teardown" || c === "tank";
export const isWinPlan = (c: PostureCategory) => c === "contender" || c === "win_now";

export const ordinal = (n: number): string => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};

/**
 * THE pick rank in words, ties included (#1131): "8th", "tied 3rd to 8th", "level with all 12". `of` adds the
 * league size where the caller prints one ("8th of 12"). Follow with "in picks" or "in future picks".
 */
export function pickRankWords(first: number, last: number | null | undefined, totalTeams: number, opts: { of?: boolean } = {}): string {
  const end = last ?? first;
  if (end > first && end - first + 1 >= totalTeams) return `level with all ${totalTeams}`;
  return `${end > first ? `tied ${ordinal(first)} to ${ordinal(end)}` : ordinal(first)}${opts.of ? ` of ${totalTeams}` : ""}`;
}

// ---------------------------------------------------------------------------
// Distance to the next plan
// ---------------------------------------------------------------------------

export interface PlanStep {
  axis: "value" | "picks";
  /** The first rank (counting up from the team's own) at which the plan changes. */
  toRank: number;
  /** Spots up from today's rank. */
  spots: number;
  plan: PostureCategory;
  /** The team is tied at `toRank` and reads the plan by holding it alone (#1131). */
  breaksTie?: true;
}

export interface PlanDistance {
  current: PostureCategory;
  value: PlanStep | null;
  picks: PlanStep | null;
}

/**
 * How far this team is from reading a different plan, one axis at a time:
 * the smallest climb in roster-value rank (picks held where they are), and
 * the smallest climb in future-pick rank (value held), at which
 * `postureFromRanks` (the classifier's own rule) returns another category.
 * Replaces any confidence percent. A null step means no climb on that axis
 * changes the plan.
 */
export function distanceToNextPlan(args: {
  valueRank: number | null;
  futureRank: number | null;
  /** Last rank of a pick tie (sharedRank); absent when nobody is level. */
  futureRankLast?: number | null;
  totalTeams: number;
  recentChampion?: boolean;
  /**
   * The plan the classifier actually gave (detect.ts). When this season's
   * results overrode the ranks (a title contender with a low-value roster),
   * no rank climb changes the plan, so there is no distance to show.
   */
  category?: PostureCategory;
}): PlanDistance {
  const { valueRank, futureRank, totalTeams, recentChampion } = args;
  const read = (v: number | null, f: number | null, last: number | null = f) => postureFromRanks({ valueRank: v, futureRank: f, futureRankLast: last, totalTeams, recentChampion }).category;
  const lastRank = args.futureRankLast ?? futureRank;
  const current = read(valueRank, futureRank, lastRank);
  if (args.category && args.category !== current) return { current: args.category, value: null, picks: null };
  const climb = (axis: "value" | "picks"): PlanStep | null => {
    const from = axis === "value" ? valueRank : futureRank;
    if (from == null) return null;
    // Out of a tie, the first climb is holding its top rank alone.
    if (axis === "picks" && lastRank != null && lastRank > from && read(valueRank, from) !== current) return { axis, toRank: from, spots: 0, plan: read(valueRank, from), breaksTie: true };
    for (let r = from - 1; r >= 1; r--) {
      const plan = axis === "value" ? read(r, futureRank, lastRank) : read(valueRank, r);
      if (plan !== current) return { axis, toRank: r, spots: from - r, plan };
    }
    return null;
  };
  return { current, value: climb("value"), picks: climb("picks") };
}

/** "6th in roster value reads Middle, 2 spots up" */
export function distanceLine(step: PlanStep): string {
  const axis = step.axis === "value" ? "roster value" : "picks";
  if (step.breaksTie) return `${ordinal(step.toRank)} in ${axis} outright reads ${planName(step.plan)}`;
  return `${ordinal(step.toRank)} in ${axis} reads ${planName(step.plan)}, ${countNoun(step.spots, "spot")} up`;
}

/**
 * One axis drawn as a bar (left = worst, right = best): where the team sits,
 * where the next plan starts (dashed line) and how much of the left is the
 * bottom third (the zone where both axes read Tank). A tie (`last`) sits at its middle. Percentages of the bar.
 */
export function rankBar(rank: number, totalTeams: number, step: PlanStep | null, last?: number | null): { mePct: number; tickPct: number | null; thirdPct: number } {
  const span = Math.max(1, totalTeams - 1);
  const pos = (r: number) => Math.round(((totalTeams - r) / span) * 100);
  // The bottom third is the rule's own cut (bottomThirdCount), so the first such rank is n - count + 1.
  const firstBottom = totalTeams - bottomThirdCount(totalTeams) + 1;
  return { mePct: pos((rank + (last ?? rank)) / 2), tickPct: step ? pos(step.toRank) : null, thirdPct: pos(Math.min(firstBottom, totalTeams)) };
}

// ---------------------------------------------------------------------------
// The map (roster value columns x future pick rows)
// ---------------------------------------------------------------------------

export interface PlanMapCell {
  /** Roster-value column: 0 = bottom half, 1 = middle, 2 = top 3. */
  col: 0 | 1 | 2;
  /** Pick row: 0 = top half in picks, 1 = bottom half (rows 0 and 1 of the classifier). Middle spans both. */
  rows: Array<0 | 1>;
  plan: PostureCategory;
  /** "more picks" / "fewer picks" under the plan name where the row matters. */
  rowNote: string | null;
}

/**
 * The classifier's map laid out in three columns of roster value and two rows
 * of future picks, with Middle spanning both rows of its column. Read from the
 * rules by sampling `postureFromRanks` at one representative rank per cell of
 * a league of `totalTeams`, so a threshold change redraws the map.
 */
export function planMap(totalTeams: number): PlanMapCell[] {
  const n = Math.max(6, totalTeams);
  const top = 1;
  const mid = Math.ceil(n / 2); // last top-half rank, still outside the top 3 once n >= 6
  const bottom = n;
  const cols: Array<[0 | 1 | 2, number]> = [[0, bottom], [1, mid], [2, top]];
  const rowRank = [1, n]; // row 0: best picks, row 1: worst picks
  const cells: PlanMapCell[] = [];
  for (const [col, v] of cols) {
    const r0 = postureFromRanks({ valueRank: v, futureRank: rowRank[0], totalTeams: n }).category;
    const r1 = postureFromRanks({ valueRank: v, futureRank: rowRank[1], totalTeams: n }).category;
    if (r0 === r1) {
      cells.push({ col, rows: [0, 1], plan: r0, rowNote: null });
    } else {
      cells.push({ col, rows: [0], plan: r0, rowNote: "more picks" });
      cells.push({ col, rows: [1], plan: r1, rowNote: "fewer picks" });
    }
  }
  return cells;
}

/**
 * Where a team sits on the plans map. The map's columns are roster-value
 * ranks, so a team sits where its ranks put it. When this season's title odds
 * moved the plan off that read (`seasonReason`, posture `season_reason`), the
 * cell names the ranks read and the note names the plan the season decided
 * ("Contender this season"), so the map and the card under it never print two
 * answers (#637: The Final Countdown sat in the "top 3" Contender cell while
 * its card said 4th of 12). A teardown reads in the rebuilder cell.
 */
export function mapPlacement(p: {
  category: PostureCategory;
  seasonReason: string | null;
  seasonDecided?: boolean;
  valueRank: number | null;
  futureRank: number | null;
  futureRankLast?: number | null;
  totalTeams: number;
  recentChampion?: boolean;
}): { plan: PostureCategory; note: string | null } {
  const cellOf = (c: PostureCategory): PostureCategory => (c === "teardown" ? "rebuilder" : c);
  if (p.seasonReason && p.valueRank != null && p.futureRank != null) {
    const ranks = postureFromRanks({ valueRank: p.valueRank, futureRank: p.futureRank, futureRankLast: p.futureRankLast, totalTeams: p.totalTeams, recentChampion: p.recentChampion }).category;
    if (cellOf(ranks) !== cellOf(p.category)) return { plan: cellOf(ranks), note: `${planName(p.category)} ${p.seasonDecided ? "for next season" : "this season"}` };
  }
  return { plan: cellOf(p.category), note: p.category === "teardown" ? planName("teardown") : null };
}

/** What a plan is read from, printed under the plan (league page card footer). */
export function planSourceLine(seasonReason: string | null, decided?: boolean, picksLevel?: boolean): string {
  if (!seasonReason && picksLevel) return "Read from your roster value rank; your future picks are level with other teams, so they do not decide it. Recomputed weekly.";
  if (seasonReason && decided) return "This season is decided, so your future pick rank sets this plan; your roster value rank is shown for reference. Recomputed weekly.";
  return seasonReason
    ? "This season's chance to win the title sets this plan; your roster value and pick ranks are shown for reference. Recomputed weekly."
    : "Read from your roster value rank and future pick rank, recomputed weekly.";
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

export type PlanVerdictKind = "ahead" | "on_plan" | "leak" | "waiting" | "behind";

export interface PlanVerdict {
  kind: PlanVerdictKind;
  label: string;
}

export function planVerdict(args: {
  category: PostureCategory;
  tradesClosed: boolean;
  /** Printed playoff chance (0..1, already through printedPct). Null when there is no read. */
  playoffPct: number | null;
  /** titleRace(mine, best other): "lead" when the printed title odds lead the league. */
  titleRace: "lead" | "level" | "trail" | null;
  /** Title odds at or above an average team's 1 in N share (isContending). Null when unknown. */
  contending: boolean | null;
  /** Own future 1sts another team owns. */
  leaks: number;
  /** Fantasy playoffs: this team is eliminated or in a consolation game, so a win plan has no title run left (#676). */
  outOfRace?: boolean;
}): PlanVerdict | null {
  const { category } = args;
  if (category === "balanced") return null;
  if (isBuildPlan(category)) {
    if (args.playoffPct != null && args.playoffPct >= 0.5) return { kind: "ahead", label: "Ahead of plan" };
    if (args.leaks > 0) return { kind: "leak", label: `On plan, ${args.leaks === 1 ? "one leak" : `${args.leaks} leaks`}` };
    if ((category === "tank" || category === "teardown") && args.tradesClosed) return { kind: "waiting", label: "Waiting on the offseason" };
    return { kind: "on_plan", label: "On plan" };
  }
  if (args.outOfRace) return { kind: "behind", label: "Behind plan" };
  if (args.titleRace === "lead") return { kind: "ahead", label: "Ahead of plan" };
  if (args.contending === false) return { kind: "behind", label: "Behind plan" };
  return { kind: "on_plan", label: "On plan" };
}
