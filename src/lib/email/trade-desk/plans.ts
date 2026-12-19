/**
 * "Your dynasty plans" (Isaiah, 2026-12-05): the brief section that says what
 * plan each dynasty and keeper team is on. Decided once here, before any HTML;
 * render.ts only lays it out. Every plan word, rank, verdict and hold date is
 * read from the plan canonicals (strategy/posture/plan*.ts, tradeReopens,
 * formatOdds); this file only gathers the leagues and orders them.
 */

import { playoffPath } from "@/lib/strategy/verdict/playoff-path";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { buildPlanCard, otherPlansRead, planLine, ranksLine, type OtherPlansRead, type PlanCard, type PlanClock } from "@/lib/strategy/posture/plan-card";
import { PLAN_NAME, PLAN_ORDER, isBuildPlan, mapPlacement, ordinal, planMap, planName, type PlanMapCell } from "@/lib/strategy/posture/plan";
import type { PlanRead } from "@/lib/strategy/posture/plan-read";
import { tradeReopens } from "@/lib/strategy/verdict/trade-window";
import { nextBriefDayLabel, nextBriefSend } from "@/lib/email/brief-schedule";
import { tradeByAt } from "./deadline";
import type { DeskLeague, LeagueKind, TradeCard } from "./model";
import { stakesText } from "@/lib/strategy/out-of-race/stakes";
import { printedPct } from "@/lib/strategy/verdict/format-odds";
import type { WaiverClaim } from "./waivers";
import { countNoun, joinList } from "@/lib/voice/count-noun";
import type { ClaimHold } from "@/lib/email/trade-desk/waivers";
import { buildSeasonPlan, seasonPlanHold, isOneSeasonKind, type SeasonPlanCard } from "@/lib/strategy/posture/season-plan";

/** League dot colors in the map and on each plan card, by order of appearance. */
/** One palette for the plan and build sections, so a league keeps its color (geometry.ts). */
export const PLAN_DOTS = BUILD_DOTS;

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
  /** `slots` is the plan's projected-slot line, dropped when the email is shortened to fit. */
  middles: Array<{ leagueName: string; kind: LeagueKind; line: string; slots: string | null }>;
  /**
   * One-season leagues (redraft, best ball): this season's plan for each
   * (season-plan.ts). They replaced "is a one-season league, so there is no
   * plan to track" (Isaiah, 2026-12-15: a one-league redraft reader got no
   * strategy at all).
   */
  seasons: SeasonEntry[];
  /** "Your dynasty plans", "Your season plan" or "Your plans" (both kinds). */
  kicker: string;
}

export interface SeasonEntry {
  leagueId: string;
  leagueName: string;
  kind: LeagueKind;
  card: SeasonPlanCard;
}

export const PLANS_KICKER = "Your dynasty plans";
const SEASON_KICKER = (n: number) => (n === 1 ? "Your season plan" : "Your season plans");
const MIXED_KICKER = "Your plans";

const list = (xs: string[]): string => joinList(xs);
const isPlanLeague = (l: DeskLeague): l is DeskLeague & { plan: PlanRead } => (l.kind === "dynasty" || l.kind === "keeper") && !!l.plan;

/**
 * Each plan league's dot color, by its order among the reader's plan leagues.
 * The brief's map and cards and the league page's card all read this, so a
 * league wears one color everywhere (OR9).
 */
export function planDots(leagues: DeskLeague[]): Map<string, string> {
  return new Map(leagues.filter(isPlanLeague).map((l, i) => [l.leagueId, PLAN_DOTS[i % PLAN_DOTS.length]]));
}

/** Counts by plan, then the future 1sts they hold through the last pick season. */
export function plansHeadline(plans: PlanRead[]): string {
  const build = plans.filter((p) => isBuildPlan(p.category)).length;
  const win = plans.filter((p) => p.category === "contender" || p.category === "win_now").length;
  const lead = build > win ? "You're building" : win > build ? "You're winning now" : "Your plans split";
  const counts = PLAN_ORDER.map((c) => ({ c, n: plans.filter((p) => p.category === c).length })).filter((x) => x.n > 0);
  const reads = counts.map((x, i) => (i === 0 ? `${x.n} ${x.n === 1 ? "reads" : "read"} ${planName(x.c)}` : `${x.n} ${planName(x.c)}`));
  const firsts = plans.reduce((n, p) => n + p.firsts, 0);
  const through = plans.map((p) => p.firstsThrough).filter((s): s is string => !!s).sort().at(-1);
  const hold = `${countNoun(firsts, "future 1st")}${through ? ` through ${through}` : ""}`;
  // One team reads as one team, never "of your 1 dynasty or keeper team, 1 reads" (Isaiah, 2026-12-15).
  if (plans.length === 1) return `${lead}: your team reads ${planName(plans[0].category)} and holds ${hold}.`;
  return `${lead}: of your ${plans.length} dynasty and keeper teams, ${list(reads)}. They hold ${hold}.`;
}



/**
 * Out of the title race, for the league goal control (issue #833). The same
 * three signals the plan and posture already use, none new: eliminated or in
 * the consolation bracket (the plan card's `outOfRace`), the posture's
 * `out_of_race` on a dynasty or keeper plan, and printed playoff odds under
 * 2% (the posture rule, `detect.ts` outOfRace) for leagues with no plan.
 */
export function leagueOutOfRace(l: Pick<DeskLeague, "playoff" | "plan" | "verdict">): boolean {
  if (l.playoff?.status.kind === "eliminated" || l.playoff?.status.kind === "consolation") return true;
  if (l.plan?.outOfRace) return true;
  if (!l.playoff && l.verdict) return printedPct(l.verdict.odds.playoff_pct) < 0.02;
  return false;
}

/**
 * The plan card for one league: its clock (trade window, reopen date, playoff
 * chance). The trade window is the league's own `tradeWindow` (build-brief),
 * never the verdict's copy: the verdict stands down in the fantasy playoffs and
 * the window must not vanish with it (#587). The verdict supplies the odds and
 * whether a sale was priced. The brief and
 * the league page both call this, so the hold line, the verdict word and the
 * date cannot differ between them. `sale` is a sale this week's moves already
 * name; `named` puts the league name inside the hold sentence (the email, so
 * two leagues never print one sentence twice).
 */
export function planCardFor(
  l: Pick<DeskLeague, "leagueName" | "verdict" | "playoffRules" | "tradeWindow"> & { playoff?: DeskLeague["playoff"]; stakes?: DeskLeague["stakes"] },
  plan: PlanRead,
  seasonStartDate: string | null | undefined,
  sale: PlanClock["sale"],
  named: boolean,
  /** The send or page time (the next brief and whether trades lock first), and this week's claim in this league. */
  opts: { now?: Date | null; claim?: string | null } = {},
): PlanCard {
  const v = l.verdict;
  const tw = l.tradeWindow ?? null;
  const rules = l.playoffRules;
  const reopen = rules ? tradeReopens({ playoffWeekStart: rules.playoffWeekStart, playoffTeams: rules.playoffTeams, playoffRoundType: rules.playoffRoundType, seasonStartDate }) : null;
  const now = opts.now ?? null;
  const by = tw?.open ? tradeByAt(tw.deadline_week, seasonStartDate, now) : null;
  return buildPlanCard(plan, {
    tradeBy: by ? { label: by.label, iso: by.iso, passed: by.passed } : null,
    nextBrief: now ? { label: nextBriefDayLabel(now), iso: nextBriefSend(now).toISOString() } : null,
    claim: opts.claim ?? null,
    stakesLine: stakesText(l.stakes),
    leagueName: named ? l.leagueName : null,
    noRead: !tw,
    noSaleRead: !v,
    outOfRace: l.playoff?.status.kind === "eliminated" || l.playoff?.status.kind === "consolation",
    tradesClosed: !!tw && !tw.open,
    deadlineWeek: tw?.deadline_week ?? null,
    reopenLabel: reopen?.label ?? null,
    playoffWeekStart: rules?.playoffWeekStart ?? null,
    playoffPct: v?.odds.playoff_pct ?? null,
    inBracket: !!l.playoff,
    noGame: l.playoff?.status.kind === "bye" ? { kind: "bye", next: l.playoff.status.next ?? null } : l.playoff?.status.kind === "champion" ? { kind: "champion" } : null,
    pathLine: playoffPath(l.playoff, { numbers: !named })?.line ?? null,
    sale,
  });
}

export function buildPlansSection(args: {
  leagues: DeskLeague[];
  cards: TradeCard[];
  seasonStartDate: string | null | undefined;
  aheadWeek: number;
  /** Send time: the hold line names the next brief, or says trades lock first. */
  now?: Date | null;
  /** The email's claims (topClaims), so a plan names its league's add instead of "nothing to do" (OR16). */
  claims?: WaiverClaim[];
  /** Claims the cross-league cap left out (rankedOutHolds), so a season plan names its league's add instead of "no claim". */
  rankedOut?: ClaimHold[];
}): PlansSection | null {
  const planLeagues = args.leagues.filter(isPlanLeague);
  const seasonLeagues = args.leagues.filter((l) => isOneSeasonKind(l.kind));
  if (planLeagues.length === 0 && seasonLeagues.length === 0) return null;
  const seasons: SeasonEntry[] = seasonLeagues.map((l) => ({
    leagueId: l.leagueId,
    leagueName: l.leagueName,
    kind: l.kind,
    card: buildSeasonPlan(l, {
      claim: args.claims?.find((c) => c.leagueId === l.leagueId) ?? null,
      hold: seasonPlanHold(l),
      rankedOut: args.rankedOut?.find((h) => h.leagueId === l.leagueId) ?? null,
      named: true,
    }),
  }));
  const kicker = planLeagues.length && seasons.length ? MIXED_KICKER : planLeagues.length ? PLANS_KICKER : SEASON_KICKER(seasons.length);
  if (planLeagues.length === 0) {
    return { week: args.aheadWeek, headline: seasonsHeadline(seasons), sub: "", map: [], entries: [], middles: [], seasons, kicker };
  }
  const n = Math.max(...planLeagues.map((l) => l.plan.totalTeams));
  const dotOf = planDots(args.leagues);

  const entries: PlansEntry[] = [];
  const middles: PlansSection["middles"] = [];
  for (const l of planLeagues) {
    const plan = l.plan;
    const tradeCard = args.cards.find((c) => c.leagueId === l.leagueId);
    const claim = args.claims?.find((c) => c.leagueId === l.leagueId)?.add.name ?? null;
    const card = planCardFor(l, plan, args.seasonStartDate, tradeCard ? { player: tradeCard.lead.player.name, buyer: tradeCard.buyer.label } : null, true, { now: args.now, claim });
    if (plan.category === "balanced") {
      // A Middle row still ends in the move or hold the page prints (design-qa #438, AI1).
      middles.push({ leagueName: l.leagueName, kind: l.kind, line: `${plan.name}: ${plan.valueRank != null ? ordinal(plan.valueRank) : "unranked"} of ${plan.totalTeams} in roster value, ${plan.futureRank != null ? ordinal(plan.futureRank) : "unranked"} in picks. ${card.move.text}`, slots: card.pickSlots });
      continue;
    }
    entries.push({ leagueId: l.leagueId, leagueName: l.leagueName, kind: l.kind, dot: dotOf.get(l.leagueId)!, plan, card });
  }

  // The map: each league sits in the cell its ranks read in (mapPlacement). A plan
  // this season's title odds decided is marked, never placed under ranks it lacks (#637).
  const cells = planMap(n);
  const placed = planLeagues.map((l) => {
    const at = mapPlacement(l.plan);
    // A league whose ranks read in no cell of this map keeps its plan's cell.
    return cells.some((c) => c.plan === at.plan) ? { l, ...at } : { l, ...mapPlacement({ ...l.plan, seasonReason: null }) };
  });
  const map: PlansMapCell[] = cells.map((cell) => ({
    ...cell,
    leagues: placed
      .filter((x) => x.plan === cell.plan)
      .map((x) => ({ name: x.l.leagueName, dot: dotOf.get(x.l.leagueId)!, note: x.note })),
  }));
  const marked = placed.filter((x) => x.l.plan.seasonReason && x.note && x.note !== PLAN_NAME.teardown);
  const seasonMarked = marked.length > 0;
  // A decided season (#258) sets the plan from the picks, not a title chance.
  const markWhy = marked.every((x) => x.l.plan.seasonDecided)
    ? "a team whose season is decided"
    : marked.some((x) => x.l.plan.seasonDecided)
      ? "a team whose title chance or decided season sets its plan"
      : "a team whose title chance this season sets its plan";

  return {
    week: args.aheadWeek,
    headline: plansHeadline(planLeagues.map((l) => l.plan)),
    sub: seasonMarked
      ? `Each team sits where its roster and its picks rank in its own league; ${markWhy} is marked in brackets:`
      : "Each team's plan comes from where its roster and its picks rank in its own league:",
    map,
    entries,
    middles,
    seasons,
    kicker,
  };
}

/** The headline when every plan is a one-season plan: the league and its plan when there is one, counts otherwise. */
export function seasonsHeadline(seasons: SeasonEntry[]): string {
  if (seasons.length === 1) {
    // A fact, never the chip repeated (design-qa on #739: "777.: title run. All in on this title.").
    return seasons[0].card.lead;
  }
  const names = [...new Set(seasons.map((s) => s.card.name))];
  return `Your ${countNoun(seasons.length, "one-season league")}: ${list(names.map((n) => `${seasons.filter((s) => s.card.name === n).length} ${n.toLowerCase()}`))}.`;
}

export { planLine, ranksLine };

/**
 * The "Your other plans" footer for one league's page (issue #572): every other
 * league of the reader's that has a plan other than Middle, as `otherPlansRead`
 * words it. The page and the tests read this one function.
 */
export function otherPlansForLeague(leagues: DeskLeague[], leagueId: string): OtherPlansRead | null {
  const others = leagues.filter((l) => l.leagueId !== leagueId && l.plan && l.plan.category !== "balanced");
  return otherPlansRead(others.map((l) => ({ leagueName: l.leagueName, planName: l.plan!.name })));
}
