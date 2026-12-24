/**
 * The facts behind one team's plan, read once from the snapshot (Isaiah,
 * 2026-12-05). `buildPlanRead` is the ONLY place that turns a roster, its
 * picks and the league into plan facts; the weekly brief, the league page
 * card and Coach read the object it returns.
 *
 * Reads, never re-derives: the category and ranks come from
 * `classifyRosterPosture` (detect.ts), pick ownership from
 * `computeOwnedFuturePicks` / `ownedPicksWithOrigin` (future-picks.ts),
 * manager names from `managerLabel`, age bands from `peakPosition`.
 */

import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import type { RosterPosture, PostureCategory } from "./types";
import { hasRecentTitle } from "./rules";
import type { ChampionHistory } from "./types";
import { computeOwnedFuturePicks, draftSlotBasisFor, maxPointsWords, ownedPicksWithOrigin, projectedDraftSlots, resolveRookieRounds, type DraftSlotBasis, type ProjectedSlot } from "@/lib/players/future-picks";
import { managerLabel } from "@/lib/coach/league-identity";
import { peakPosition } from "@/lib/players/age-curve";
import { distanceToNextPlan, isBuildPlan, planDefinition, planName, type PlanDistance } from "./plan";
import { titleStanding } from "@/lib/strategy/verdict/title-race";

export interface PlanPlayer {
  /** Sleeper id, on the keep and sell lists (league shifts never offer a build's young core: design-qa #438). */
  id?: string;
  name: string;
  position: string | null;
  age: number | null;
  /** Scoring value today (0 to 100 value points), on the sell list only. */
  value?: number;
}

export interface PlanRead {
  category: PostureCategory;
  name: string;
  definition: string;
  /** Why this season moved the plan off its ranks read (posture season_reason), else null (#615). */
  seasonReason: string | null;
  /** seasonReason is a decided season (posture season_decided, #258), not a title race. */
  seasonDecided?: boolean;
  /** Out of the race this season (posture out_of_race): the plan's job is build or sell (planJobFor). */
  outOfRace?: "playoff" | "title" | null;
  valueRank: number | null;
  futureRank: number | null;
  /** Last rank of a pick tie (posture future_capital.league_rank_last, #1131); absent when nobody is level. Print through pickRankWords. */
  futureRankLast?: number | null;
  /** Level in picks with others, so roster value alone set the plan (posture picks_level). */
  picksLevel?: boolean;
  totalTeams: number;
  /** The year the title window opens (the classifier's contender window), null for a team with none in view. */
  windowYear: number | null;
  record: { wins: number; losses: number; ties: number };
  firsts: number;
  /** True only when no other team holds as many future 1sts (a tie for the most is not "the most"). */
  mostFirsts: boolean;
  firstsThrough: string | null;
  /** Your next draft's 1st: the season, and who holds it when it is not you. */
  /** `slot`: where the original pick projects on `slotBasis` (projectedDraftSlots), when it is the next draft's. */
  ownNextFirst: { season: string; holder: string | null; slot: ProjectedSlot | null } | null;
  /** Own future 1sts another team owns. */
  leaks: Array<{ season: string; holder: string }>;
  /** 1sts of other teams you own. */
  heldFirsts: Array<{ season: string; from: string; fromRosterId: number }>;
  /**
   * The next draft's 1sts this team holds, with the slot each projects to on
   * `slotBasis` (`projectedDraftSlots`). `from` is null for the team's own
   * pick. `standing` is the original owner's standing on that basis: a record
   * ("4-10") or max points ("1,956.3 max points"). Empty before any game.
   */
  nextFirsts: Array<{ season: string; from: string | null; standing: string; slot: ProjectedSlot }>;
  /** What the projected slots are ordered by (`draftSlotBasisFor`, #786); label with `slotBasisWords`. */
  slotBasis: DraftSlotBasis;
  /** Managers to root against this week: you hold their next 1st and they do not play you or each other. */
  rootAgainst: string[];
  /** Young core (at or before the position's peak window), best value first. */
  keep: PlanPlayer[];
  /**
   * Past the position's peak window, best value first: the trade currency.
   * Only players priced at or above the league's cheapest tradable pick
   * (`cheapestFuturePick`), so "sell X for picks" can always be executed (#988).
   */
  sell: PlanPlayer[];
  /** The floor `sell` was cut at, null when picks were unpriced (no line may then say "above your cheapest pick"). */
  pickFloor: number | null;
  strongest: { position: string; rank: number; total: number } | null;
  weakest: { position: string; rank: number; total: number } | null;
  /** Title picture, when the season simulator has run. */
  /** Rank and ties on PRINTED odds (titleStanding, #531): two teams at a printed 30% share 1st. */
  title: { pct: number; rank: number; tied: number; rival: { manager: string; pct: number } | null } | null;
  distance: PlanDistance;
  recentChampion: boolean;
}

/** How many players the keep and sell lists name. */
const NAMED_PLAYERS = 3;

/**
 * A roster's past-peak players worth at least the league's cheapest tradable
 * pick, best value first. `buildPlanRead` fills `PlanRead.sell` from it, and
 * the league scout (one league, no brief) calls it with the same inputs, so
 * no surface ranks its own sell list (#995).
 */
export function pastPeakSells(args: {
  playerIds: string[];
  playerOf: (id: string) => PlanPlayer | null;
  valueOf: (id: string) => number | undefined;
  pickFloor: number | null;
}): PlanPlayer[] {
  return args.playerIds
    .map((id) => ({ id, p: args.playerOf(id), v: args.valueOf(id) ?? 0 }))
    .filter((x): x is { id: string; p: PlanPlayer; v: number } => x.p != null && !!x.p.position)
    .filter((x) => peakPosition(x.p.position as string, x.p.age) === "past" && (args.pickFloor == null || x.v >= args.pickFloor))
    .sort((a, b) => b.v - a.v)
    .slice(0, NAMED_PLAYERS)
    .map((x) => ({ ...x.p, id: x.id, value: x.v }));
}

/**
 * Who this team sells: the ONE answer the brief's plan, the league page plan
 * card, the welcome and the league scout print (#995). A build plan (Patient
 * build, Teardown, Tank) sells its past-peak players. A team built to win
 * sells the same list once its season's trades are done ("Win the title
 * first. Then sell ...", the welcome Isaiah approved 2026-12-18), never while
 * trades are open in season (`inSeason`). A Middle team that has not picked a
 * direction sells nobody.
 */
export function planSells(p: Pick<PlanRead, "category" | "sell">, opts: { inSeason?: boolean } = {}): PlanPlayer[] {
  if (p.category === "balanced") return [];
  return isBuildPlan(p.category) || !opts.inSeason ? p.sell : [];
}

/**
 * What follows the names in a sell line. "for picks" only when the list was
 * cut at a known pick floor; unpriced, the line says it was not checked
 * (claims steward on #1011). One clause, so two leagues never repeat a sentence.
 */
export function sellFor(pickFloor: number | null | undefined): string {
  return pickFloor != null ? " for picks" : " (pick prices did not load, so check each is worth one)";
}

/**
 * Why a plan with no sale holds, and what flips it: the sentence the welcome
 * and the scout card print when `planSells` is empty. `priced` is whether the
 * pick floor was known; without it no line compares a player to a pick.
 */
export function noSaleReason(category: PostureCategory, priced: boolean, opts: { inSeason?: boolean } = {}): string {
  if (category === "balanced") return "A Middle team has nobody to sell until it picks a direction.";
  if (!isBuildPlan(category) && opts.inSeason) return `A ${planName(category)} is built to win now, so nobody is for sale until the season is over.`;
  return priced
    ? "No player past his peak here is worth your league's cheapest pick. The day one is, sell him."
    : "No player here is past his peak.";
}

export function buildPlanRead(args: {
  snap: LeagueSnapshot;
  posture: RosterPosture;
  valueRank: number | null;
  championHistory?: ChampionHistory | null;
  /** The week ahead's matchup rows (Sleeper), for the "root against" line. Null once that week is a fantasy playoff week: records are final. */
  matchupsAhead?: Array<{ roster_id: number; matchup_id: number | null }> | null;
  /** Player meta and scoring value, by Sleeper id. */
  playerOf: (id: string) => PlanPlayer | null;
  valueOf: (id: string) => number | undefined;
  rooms?: { strongest: PlanRead["strongest"]; weakest: PlanRead["weakest"] } | null;
  /** The contend-or-sell verdict's odds (me and the league), when it ran. */
  odds?: { me: { title_pct: number }; league: Record<number, { roster_id: number; title_pct: number }> } | null;
  /**
   * The league's cheapest tradable future pick on the `valueOf` scale
   * (`cheapestFuturePick`). A past-peak player below it is a cut or a
   * throw-in, never a sell-for-picks name (#988). Null when picks are unpriced.
   */
  pickFloor?: number | null;
}): PlanRead | null {
  const { snap, posture } = args;
  const mine = snap.rosters.find((r) => r.is_me);
  if (!mine) return null;
  const rosterIds = snap.rosters.map((r) => r.roster_id);
  const rounds = resolveRookieRounds(snap.draft.rounds);
  const label = new Map(snap.rosters.map((r) => [r.roster_id, managerLabel(r)]));
  const season = parseInt(snap.season, 10);
  const seasons = Object.keys(posture.future_capital.by_season).sort();

  // Future 1sts per roster, for "the most in the league".
  const firstsOf = (rid: number) =>
    computeOwnedFuturePicks({ rosterId: rid, rosterIds, tradedPicks: snap.draft.traded_picks, leagueSeason: snap.season, rounds })
      .filter((p) => p.round === 1)
      .reduce((n, p) => n + p.count, 0);
  const counts = rosterIds.map(firstsOf);
  const firsts = firstsOf(mine.roster_id);
  const mostFirsts = rosterIds.every((rid, i) => rid === mine.roster_id || counts[i] < firsts);

  // Own 1sts held by others, and others' 1sts held by me (horizon seasons).
  const leaks: PlanRead["leaks"] = [];
  const heldFirsts: PlanRead["heldFirsts"] = [];
  for (const sn of seasons) {
    for (const rid of rosterIds) {
      const owned = ownedPicksWithOrigin({ rosterId: rid, rosterIds, tradedPicks: snap.draft.traded_picks, season: sn, rounds });
      for (const p of owned) {
        if (p.round !== 1) continue;
        if (rid !== mine.roster_id && p.original_owner === mine.roster_id) leaks.push({ season: sn, holder: label.get(rid) ?? `Roster ${rid}` });
        if (rid === mine.roster_id && p.original_owner !== mine.roster_id) {
          heldFirsts.push({ season: sn, from: label.get(p.original_owner) ?? `Roster ${p.original_owner}`, fromRosterId: p.original_owner });
        }
      }
    }
  }

  // Root against: managers whose NEXT draft's 1st you hold and who play this
  // week, excluding your own opponent and two such teams who play each other
  // (one of them must win, so there is nothing to root for).
  const nextSeason = Number.isFinite(season) ? String(season + 1) : seasons[0];
  const targets = heldFirsts.filter((h) => h.season === nextSeason);
  const rootAgainst: string[] = [];
  const rows = args.matchupsAhead ?? [];
  if (targets.length && rows.length) {
    const myRow = rows.find((r) => r.roster_id === mine.roster_id);
    const targetIds = new Set(targets.map((t) => t.fromRosterId));
    for (const t of targets) {
      const row = rows.find((r) => r.roster_id === t.fromRosterId);
      if (!row || row.matchup_id == null) continue;
      if (myRow?.matchup_id != null && row.matchup_id === myRow.matchup_id) continue;
      const opponents = rows.filter((r) => r.matchup_id === row.matchup_id && r.roster_id !== t.fromRosterId);
      if (opponents.some((o) => targetIds.has(o.roster_id))) continue;
      if (!rootAgainst.includes(t.from)) rootAgainst.push(t.from);
    }
  }

  // The next draft's 1sts I hold, each at the slot its original owner projects to on the league's basis.
  const slotBasis = draftSlotBasisFor(snap);
  const slots = projectedDraftSlots(snap.rosters, slotBasis);
  const standingOf = (rid: number) => {
    const r = snap.rosters.find((x) => x.roster_id === rid);
    if (!r) return "";
    if (slotBasis === "max_points" && typeof r.max_points === "number") return `${maxPointsWords(r.max_points)} max points`;
    return `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;
  };
  const nextFirsts: PlanRead["nextFirsts"] = slots
    ? ownedPicksWithOrigin({ rosterId: mine.roster_id, rosterIds, tradedPicks: snap.draft.traded_picks, season: nextSeason, rounds })
        .filter((p) => p.round === 1 && slots.has(p.original_owner))
        .map((p) => ({
          season: p.season,
          from: p.original_owner === mine.roster_id ? null : (label.get(p.original_owner) ?? `Roster ${p.original_owner}`),
          standing: standingOf(p.original_owner),
          slot: slots.get(p.original_owner)!,
        }))
        .sort((a, b) => a.slot.lo - b.slot.lo || a.slot.hi - b.slot.hi)
    : [];

  // Keep (young core) and sell (past peak) lists from the position's own peak window.
  const owned = mine.player_ids
    .map((id) => ({ id, p: args.playerOf(id), v: args.valueOf(id) ?? 0 }))
    .filter((x): x is { id: string; p: PlanPlayer; v: number } => x.p != null && !!x.p.position);
  const byValue = (a: { v: number }, b: { v: number }) => b.v - a.v;
  const keep = owned.filter((x) => peakPosition(x.p.position as string, x.p.age) === "early").sort(byValue).slice(0, NAMED_PLAYERS).map((x) => ({ ...x.p, id: x.id }));
  const floor = args.pickFloor ?? null;
  const sell = pastPeakSells({ playerIds: mine.player_ids, playerOf: args.playerOf, valueOf: args.valueOf, pickFloor: floor });

  let title: PlanRead["title"] = null;
  if (args.odds) {
    const others = Object.values(args.odds.league).filter((o) => o.roster_id !== mine.roster_id);
    const best = others.sort((a, b) => b.title_pct - a.title_pct)[0];
    const rival = best ? { manager: label.get(best.roster_id) ?? `Roster ${best.roster_id}`, pct: best.title_pct } : null;
    title = { pct: args.odds.me.title_pct, ...titleStanding(args.odds.me.title_pct, others.map((o) => o.title_pct)), rival };
  }

  const ownNextFirst = seasons[0]
    ? { season: seasons[0], holder: leaks.find((l) => l.season === seasons[0])?.holder ?? null, slot: seasons[0] === nextSeason ? (slots?.get(mine.roster_id) ?? null) : null }
    : null;
  const recentChampion = hasRecentTitle(args.championHistory, snap.season);
  const futureRank = posture.future_capital.league_rank;
  return {
    category: posture.category,
    name: planName(posture.category),
    definition: planDefinition(posture.category, { totalTeams: snap.total_teams, picksLevel: posture.picks_level }),
    seasonReason: posture.season_reason ?? null,
    seasonDecided: !!posture.season_decided,
    outOfRace: posture.out_of_race ?? null,
    valueRank: args.valueRank,
    futureRank,
    futureRankLast: posture.future_capital.league_rank_last ?? futureRank,
    picksLevel: !!posture.picks_level,
    totalTeams: snap.total_teams,
    windowYear: posture.category === "rebuilder" || posture.category === "teardown" ? posture.contender_window.peak_year : null,
    record: { wins: mine.wins, losses: mine.losses, ties: mine.ties },
    firsts,
    mostFirsts,
    firstsThrough: seasons.at(-1) ?? null,
    ownNextFirst,
    leaks,
    heldFirsts,
    nextFirsts,
    slotBasis,
    rootAgainst,
    keep,
    sell,
    pickFloor: floor,
    strongest: args.rooms?.strongest ?? null,
    weakest: args.rooms?.weakest ?? null,
    title,
    distance: distanceToNextPlan({ valueRank: args.valueRank, futureRank, futureRankLast: posture.future_capital.league_rank_last, totalTeams: snap.total_teams, recentChampion, category: args.posture.category }),
    recentChampion,
  };
}
