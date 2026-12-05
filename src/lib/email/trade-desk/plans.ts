/**
 * "Your dynasty plans" (Isaiah, 2026-12-05): the brief section that says what
 * plan each dynasty and keeper team is on. Decided once here, before any HTML;
 * render.ts only lays it out. Every plan word, rank, verdict and hold date is
 * read from the plan canonicals (strategy/posture/plan*.ts, tradeReopens,
 * formatOdds); this file only gathers the leagues and orders them.
 */

import { buildPlanCard, planLine, ranksLine, type PlanCard, type PlanClock } from "@/lib/strategy/posture/plan-card";
import { PLAN_NAME, PLAN_ORDER, isBuildPlan, ordinal, planMap, planName, type PlanMapCell } from "@/lib/strategy/posture/plan";
import type { PlanRead } from "@/lib/strategy/posture/plan-read";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { tradeReopens } from "@/lib/strategy/verdict/trade-window";
import type { DeskLeague, LeagueKind, TradeCard } from "./model";

/** League dot colors in the map and on each plan card, by order of appearance. */
export const PLAN_DOTS = ["#B91C1C", "#047857", "#A16207", "#0E7490", "#C2410C", "#6D28D9", "#2A5BA3", "#7C5CC4"];

export interface PlansEntry {
  leagueId: string;
  leagueName: string;
  kind: LeagueKind;
  dot: string;
  plan: PlanRead;
  card: PlanCard;
}

export interface PlansMapCell extends PlanMapCell {
  /** Leagues whose plan reads in this cell (a teardown reads in the rebuilder cell). */
  leagues: Array<{ name: string; dot: string; note: string | null }>;
}

export interface PlansSection {
  week: number;
  /** The summary line: how many teams read each plan, and the 1sts they hold. */
  headline: string;
  sub: string;
  map: PlansMapCell[];
  /** Plans with a verdict to track (everything but Middle). */
  entries: PlansEntry[];
  /** Middle teams: no plan to be on or off, so one line each. */
  middles: Array<{ leagueName: string; kind: LeagueKind; line: string }>;
  /** "777., Imaginary Football and Smells like jabroni spirit are one-season leagues, so there is no plan to track." */
  oneSeasonLine: string | null;
}

export const PLANS_KICKER = "Your dynasty plans";

const list = (xs: string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const isPlanLeague = (l: DeskLeague): l is DeskLeague & { plan: PlanRead } => (l.kind === "dynasty" || l.kind === "keeper") && !!l.plan;

/** Counts by plan, then the future 1sts they hold through the last pick season. */
export function plansHeadline(plans: PlanRead[]): string {
  const build = plans.filter((p) => isBuildPlan(p.category)).length;
  const win = plans.filter((p) => p.category === "contender" || p.category === "win_now").length;
  const lead = build > win ? "You're building" : win > build ? "You're winning now" : "Your plans split";
  const counts = PLAN_ORDER.map((c) => ({ c, n: plans.filter((p) => p.category === c).length })).filter((x) => x.n > 0);
  const reads = counts.map((x, i) => (i === 0 ? `${x.n} read${x.n === 1 ? "s" : ""} ${planName(x.c)}` : `${x.n} ${planName(x.c)}`));
  const firsts = plans.reduce((n, p) => n + p.firsts, 0);
  const through = plans.map((p) => p.firstsThrough).filter((s): s is string => !!s).sort().at(-1);
  const noun = plans.length === 1 ? "dynasty or keeper team" : "dynasty and keeper teams";
  return `${lead}: of your ${plans.length} ${noun}, ${list(reads)}. They hold ${firsts} future 1st${firsts === 1 ? "" : "s"}${through ? ` through ${through}` : ""}.`;
}


/**
 * The plan card for one league: its clock (trade window, reopen date, playoff
 * chance) read from the league's own verdict and playoff rules. The brief and
 * the league page both call this, so the hold line, the verdict word and the
 * date cannot differ between them. `sale` is a sale this week's moves already
 * name; `named` puts the league name inside the hold sentence (the email, so
 * two leagues never print one sentence twice).
 */
export function planCardFor(
  l: Pick<DeskLeague, "leagueName" | "verdict" | "playoffRules"> & { playoff?: DeskLeague["playoff"] },
  plan: PlanRead,
  seasonStartDate: string | null | undefined,
  sale: PlanClock["sale"],
  named: boolean,
): PlanCard {
  const v = l.verdict;
  const tw = v?.trade_window;
  const rules = l.playoffRules;
  const reopen = rules ? tradeReopens({ playoffWeekStart: rules.playoffWeekStart, playoffTeams: rules.playoffTeams, playoffRoundType: rules.playoffRoundType, seasonStartDate }) : null;
  return buildPlanCard(plan, {
    leagueName: named ? l.leagueName : null,
    noRead: !v,
    tradesClosed: !!tw && !tw.open,
    deadlineWeek: tw?.deadline_week ?? null,
    reopenLabel: reopen?.label ?? null,
    playoffWeekStart: rules?.playoffWeekStart ?? null,
    playoffPct: v?.odds.playoff_pct ?? null,
    inBracket: !!l.playoff,
    sale,
  });
}

export function buildPlansSection(args: {
  leagues: DeskLeague[];
  cards: TradeCard[];
  seasonStartDate: string | null | undefined;
  aheadWeek: number;
}): PlansSection | null {
  const planLeagues = args.leagues.filter(isPlanLeague);
  if (planLeagues.length === 0) return null;
  const n = Math.max(...planLeagues.map((l) => l.plan.totalTeams));
  const dotOf = new Map(planLeagues.map((l, i) => [l.leagueId, PLAN_DOTS[i % PLAN_DOTS.length]]));

  const entries: PlansEntry[] = [];
  const middles: PlansSection["middles"] = [];
  for (const l of planLeagues) {
    const plan = l.plan;
    if (plan.category === "balanced") {
      middles.push({ leagueName: l.leagueName, kind: l.kind, line: `${plan.name}: ${plan.valueRank != null ? ordinal(plan.valueRank) : "unranked"} of ${plan.totalTeams} in roster value, ${plan.futureRank != null ? ordinal(plan.futureRank) : "unranked"} in picks.` });
      continue;
    }
    const tradeCard = args.cards.find((c) => c.leagueId === l.leagueId);
    const card = planCardFor(l, plan, args.seasonStartDate, tradeCard ? { player: tradeCard.lead.player.name, buyer: tradeCard.buyer.label } : null, true);
    entries.push({ leagueId: l.leagueId, leagueName: l.leagueName, kind: l.kind, dot: dotOf.get(l.leagueId)!, plan, card });
  }

  // The map: each league sits in the cell its plan reads in (teardown reads in the rebuilder cell).
  const cellPlan = (c: PostureCategory): PostureCategory => (c === "teardown" ? "rebuilder" : c);
  const map: PlansMapCell[] = planMap(n).map((cell) => ({
    ...cell,
    leagues: planLeagues
      .filter((l) => cellPlan(l.plan.category) === cell.plan)
      .map((l) => ({ name: l.leagueName, dot: dotOf.get(l.leagueId)!, note: l.plan.category === "teardown" ? PLAN_NAME.teardown : null })),
  }));

  const oneSeason = args.leagues.filter((l) => l.kind === "redraft" || l.kind === "best_ball").map((l) => l.leagueName);
  return {
    week: args.aheadWeek,
    headline: plansHeadline(planLeagues.map((l) => l.plan)),
    sub: "Each team's plan comes from where its roster and its picks rank in its own league:",
    map,
    entries,
    middles,
    oneSeasonLine: oneSeason.length ? `${list(oneSeason)} ${oneSeason.length === 1 ? "is a one-season league" : "are one-season leagues"}, so there is no plan to track.` : null,
  };
}

export { planLine, ranksLine };
