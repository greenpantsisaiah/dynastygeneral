/**
 * Out-of-race stakes: what this week's game is worth to a team that is out of
 * the title race, in one league (issue #833 slice 3, owner rule OR38).
 *
 * ONE read. The waiver claims, the lineup call, the plan card and Coach all
 * print or act on this object, so no two surfaces decide "does this week
 * matter" on their own. It replaces the old this-week yes/no that read every
 * consolation game as "counts for nothing".
 *
 * Isaiah's rule (#833, 2026-12-19): "If they're not going to win the playoffs,
 * we probably are always recommending pick optimization." The direction comes
 * from the league's detected draft rule (`detectDraftOrderRule`), never an
 * assumption of reverse record. An unconfirmed rule recommends no result: the
 * default lineup call stands and the line says the order is not confirmed. The
 * stored goal (`league-goal.ts`) overrides the default when it conflicts, and
 * the card names both costs.
 *
 * Pure and client-safe. Callers load the rule, the goal and the trade clock.
 * Behind `league_goal_control`: with `enabled` false this returns the legacy
 * answer (`weekCounts` only) and every new field neutral, so flag off is
 * today's behavior exactly.
 *
 * Design note: docs/design/2026-12-19-out-of-race-stakes.md.
 */

import type { DraftOrderRuleResult } from "@/lib/players/draft-order-rule";
import { projectedDraftSlots, slotLabel, type ProjectedSlot } from "@/lib/players/future-picks";
import type { ReadLeagueGoal } from "@/lib/goals/league-goal";

export type StakesLeagueKind = "dynasty" | "keeper" | "redraft" | "best_ball";

/** What the week's game is worth. Never "nothing": a decided season still has a finish (OR38). */
export type StakesKind = "title" | "placement" | "pick" | "unknown";

/** Which way this week's result moves the pick the team holds. */
export type PickDirection = "loss_helps" | "win_helps" | "neutral" | "unknown";

/**
 * best: set the best lineup. no_change_needed: the lineup moves nothing that matters (no lineup call to make).
 * sit_for_pick: a loss helps the pick, so the lineup is not worth fixing. sit_for_goal: the stored goal asks for it.
 */
export type LineupDirection = "best" | "no_change_needed" | "sit_for_pick" | "sit_for_goal";

export interface OutOfRaceStakes {
  /** The flag is on and the team is out of the race: the new behavior applies. */
  active: boolean;
  inRace: boolean;
  /** The legacy yes/no (alive or unknown in a bracket week, else true): this-week comparisons still read it. */
  weekCounts: boolean;
  stakes: StakesKind;
  pickDirection: PickDirection;
  /** "detected from your 2026 draft", "by record, not confirmed", or null when no pick rides on the week. */
  ruleBasis: string | null;
  goal: ReadLeagueGoal;
  lineup: LineupDirection;
  /** this_week: points decide a cut. next_season: a drop is judged on next-season value. */
  cutBasis: "this_week" | "next_season";
  /** The sentence a claim card prints under next_season ("A loss helps your 2027 1st this week, so the drop is judged on next season."). */
  cutReason: string | null;
  /** THE one sentence every surface prints (Voice A). Null when inactive or in the race. */
  line: string | null;
  /** The other cost, when the stored goal conflicts with the default ("Do not finish last" in a reverse-record league). */
  costLine: string | null;
}

export interface StakesArgs {
  enabled: boolean;
  kind: StakesLeagueKind;
  leagueName: string;
  inRace: boolean;
  /** The legacy this-week flag (`weekCountsFromStatus`). */
  weekCounts: boolean;
  rule: DraftOrderRuleResult | null;
  goal: ReadLeagueGoal;
  /** Standings for `projectedDraftSlots`, and which roster is the reader's. */
  rosters: ReadonlyArray<{ roster_id: number; wins: number; losses: number; ties: number }>;
  myRosterId: number | null;
  /** The reader's own next 1st: its season and whether the reader still holds it (a traded pick moves nobody's pick of theirs). */
  pick: { season: string; held: boolean } | null;
  tradesOpen: boolean;
  /** "Mon Jan 4", from tradeReopens, when trades are closed. */
  reopenLabel?: string | null;
}

/** The legacy this-week rule, in one place: a bracket week counts only for a team alive or unknown. */
export function weekCountsFromStatus(kind: string | null | undefined): boolean {
  if (kind == null) return true;
  return kind === "alive" || kind === "unknown";
}

type RuleClass = "reverse" | "winner" | "points" | "unconfirmed";

function classify(rule: DraftOrderRuleResult | null): RuleClass {
  if (!rule || rule.basis !== "detected") return "unconfirmed";
  switch (rule.rule) {
    case "reverse_record":
    case "playoff_finish":
      return "reverse";
    case "toilet_bowl":
      return rule.toilet_bowl_order === "winner_first" ? "winner" : rule.toilet_bowl_order === "loser_first" ? "reverse" : "unconfirmed";
    case "max_points":
      return "points";
    default:
      return "unconfirmed";
  }
}

function basisOf(rule: DraftOrderRuleResult | null, c: RuleClass): string {
  if (c === "unconfirmed" || !rule) return "by record, not confirmed";
  const year = rule.season && /^\d{4}$/.test(rule.season) ? ` ${Number(rule.season) + 1}` : "";
  return `detected from your${year} draft`;
}

const NEUTRAL = (a: StakesArgs): OutOfRaceStakes => ({
  active: false,
  inRace: a.inRace,
  weekCounts: a.weekCounts,
  stakes: a.inRace ? "title" : "unknown",
  pickDirection: "unknown",
  ruleBasis: null,
  goal: a.goal,
  lineup: "best",
  cutBasis: "this_week",
  cutReason: null,
  line: null,
  costLine: null,
});

function slotAfter(a: StakesArgs, result: "win" | "loss"): ProjectedSlot | null {
  if (a.myRosterId == null) return null;
  const moved = a.rosters.map((r) =>
    r.roster_id === a.myRosterId ? { ...r, wins: r.wins + (result === "win" ? 1 : 0), losses: r.losses + (result === "loss" ? 1 : 0) } : r,
  );
  return projectedDraftSlots(moved)?.get(a.myRosterId) ?? null;
}

export function outOfRaceStakes(a: StakesArgs): OutOfRaceStakes {
  if (!a.enabled) return NEUTRAL(a);
  if (a.inRace) return { ...NEUTRAL(a), active: true, stakes: "title" };

  const carries = a.kind === "dynasty" || a.kind === "keeper";
  const base = NEUTRAL(a);
  const league = a.leagueName.trim();

  // Redraft and best ball: no pick rides on the week. The goal still steers a consolation game.
  if (!carries) {
    const goalLine: Record<ReadLeagueGoal, string> = {
      not_set: `Placement is all that is left to play for in ${league}: set your best lineup.`,
      doesnt_matter: `You said this finish does not matter to you in ${league}. The lineup call stays the default: set your best lineup.`,
      finish_high: `You want to finish as high as you can in ${league}, so set your best lineup.`,
      avoid_last: `You do not want to finish last in ${league}, so set your best lineup.`,
      finish_last: `You chose to finish last in ${league}, so there is no lineup to chase: no change is needed.`,
    };
    const goalSaysSit = a.goal === "finish_last";
    return {
      ...base,
      active: true,
      stakes: "placement",
      pickDirection: "neutral",
      lineup: goalSaysSit ? "sit_for_goal" : "best",
      cutBasis: "this_week",
      line: goalLine[a.goal],
    };
  }

  const c = classify(a.rule);
  const ruleBasis = basisOf(a.rule, c);
  const held = !!a.pick?.held;
  const Y = a.pick?.season ?? "";
  const pickWords = Y ? `your ${Y} 1st` : "your next 1st";
  const now = a.myRosterId != null ? (projectedDraftSlots(a.rosters)?.get(a.myRosterId) ?? null) : null;
  const win = slotAfter(a, "win");
  const loss = slotAfter(a, "loss");
  const nowL = now ? slotLabel(now) : null;
  const winL = win ? slotLabel(win) : null;
  const lossL = loss ? slotLabel(loss) : null;
  const lossMoves = !!now && !!loss && (loss.lo < now.lo || loss.hi < now.hi);
  const winMoves = !!now && !!win && (win.lo !== now.lo || win.hi !== now.hi);

  // The default: the pick rule decides, in the direction the rule points.
  let pickDirection: PickDirection = "unknown";
  let stakes: StakesKind = "pick";
  let lineup: LineupDirection = "best";
  let line: string;
  let defaultCut: string;
  if (c === "unconfirmed") {
    stakes = "unknown";
    line = `The rookie draft order in ${league} is not confirmed, so no result is recommended for ${pickWords}: set your best lineup.`;
    defaultCut = `This season is decided in ${league}, so the drop is judged on next season.`;
  } else if (!held) {
    pickDirection = "neutral";
    line = `You do not hold ${pickWords}, so this week's result moves no pick of yours. Set your best lineup.`;
    defaultCut = `This week moves no pick of yours, so the drop is judged on next season.`;
  } else if (c === "reverse") {
    if (lossMoves) {
      lineup = "sit_for_pick";
      line = `A loss moves ${pickWords} from ${nowL} to ${lossL} by current standings (${ruleBasis}).`;
    } else if (winMoves && win && now && win.lo > now.lo) {
      // Already as high as a loss can put it: a win is the only result that moves it, and it moves it down.
      lineup = "sit_for_pick";
      line = `A win moves ${pickWords} from ${nowL} to ${winL}; a loss keeps it at ${nowL} by current standings (${ruleBasis}).`;
    } else {
      lineup = "no_change_needed";
      line = `${pickWords.replace(/^./, (x) => x.toUpperCase())} projects ${nowL ?? "where it is"} either way by current standings (${ruleBasis}), so this week's result does not move it.`;
    }
    pickDirection = lineup === "no_change_needed" ? "neutral" : "loss_helps";
    defaultCut = `A loss helps ${pickWords} this week, so the drop is judged on next season.`;
  } else if (c === "winner") {
    pickDirection = "win_helps";
    line = `A win in the consolation bracket helps ${pickWords}: this league gives the first pick to its winner (${ruleBasis}). Set your best lineup.`;
    defaultCut = "";
  } else {
    pickDirection = "neutral";
    lineup = "no_change_needed";
    line = a.tradesOpen
      ? `Your lineup does not move ${pickWords}: this league orders its rookie draft by max points (${ruleBasis}). The pick lever is trades: sell scorers for picks while trades are open.`
      : `Your lineup does not move ${pickWords}: this league orders its rookie draft by max points (${ruleBasis}). The pick lever is trades, which are closed${a.reopenLabel ? ` until about ${a.reopenLabel}` : " for now"}.`;
    defaultCut = `Your lineup does not move ${pickWords}, so the drop is judged on next season.`;
  }

  // The stored goal overrides the default when it conflicts; the card names both costs.
  let costLine: string | null = null;
  let weekMatters = c === "winner";
  switch (a.goal) {
    case "finish_high":
      weekMatters = true;
      stakes = "placement";
      lineup = "best";
      line = `You want to finish as high as you can, so set your best lineup.`;
      if (c === "reverse" && held && winMoves) costLine = `The cost: in this league a win moves ${pickWords} from ${nowL} to ${winL} by current standings (${ruleBasis}).`;
      break;
    case "avoid_last":
      weekMatters = true;
      stakes = "placement";
      lineup = "best";
      line = `You chose not to finish last, so set your best lineup.`;
      if (c === "reverse" && held && winMoves) costLine = `The cost: a win moves ${pickWords} from ${nowL} to ${winL} by current standings (${ruleBasis}), and finishing last is what would help it.`;
      break;
    case "finish_last":
      if (c === "reverse" && held && lineup === "sit_for_pick") {
        line = `${line} That matches your goal to finish last.`;
      } else {
        lineup = "sit_for_goal";
        line = `You chose to finish last, so there is no lineup to chase this week.`;
        if (c === "winner" && held) costLine = `The cost: a win in the consolation bracket would help ${pickWords}, and you chose to finish last.`;
        weekMatters = false;
      }
      break;
    default:
      break;
  }

  const cutBasis = weekMatters ? "this_week" : "next_season";
  const cutReason = cutBasis === "next_season" ? (a.goal === "finish_last" ? `You chose to finish last, so the drop is judged on next season.` : defaultCut) : null;
  return {
    ...base,
    active: true,
    stakes,
    pickDirection,
    ruleBasis: held || c === "unconfirmed" ? ruleBasis : null,
    lineup,
    cutBasis,
    cutReason,
    line,
    costLine,
  };
}

/** The line a surface prints: the stakes line, then the other cost when the goal conflicts. */
export function stakesText(s: OutOfRaceStakes | null | undefined): string | null {
  if (!s?.active || s.inRace || !s.line) return null;
  return s.costLine ? `${s.line} ${s.costLine}` : s.line;
}
