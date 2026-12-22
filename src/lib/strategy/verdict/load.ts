/**
 * Server loader for the contend-or-sell verdict. The ONE door the hub,
 * Coach and the weekly email call, so all three read the same object
 * built from the same inputs (object-parity rule).
 *
 * Inputs come from canonicals the caller already ran: the snapshot from
 * buildLeagueContext (startable depth annotated), the scoring values from
 * buildPricedPool (`playerValuesById`, the VALUE_MODE seam). This module
 * only adds the Sleeper matchups fetch.
 *
 * Week handling: weeks before nfl_state.week are treated as final; the
 * current week and later are simulated. Between Monday night and Sleeper's
 * week rollover the just-finished week is re-simulated rather than read,
 * which is conservative (it adds variance, never invents a result).
 */

import { getMatchups } from "@/lib/sleeper/client";
import type { SleeperLeague, SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import { resolvePlayers } from "@/lib/players/cache";
import { bestBallWeekPoints, matchupPlayerIds } from "@/lib/sleeper/best-ball-points";
import { getRealisticStarterMax } from "@/lib/engine/roster-fit";
import { buildFormatRulesFromSnapshot } from "@/lib/engine/llm-contract";
import { tradeWindow } from "./trade-window";
import { lastCompletedWeek } from "./weeks";
import { inactiveRosterIds } from "@/lib/sleeper/manager-activity";
import { normalizePosition, playerPosition, type Position } from "../archetypes/schema";
import type { LeagueSnapshot } from "../league-state/snapshot";
import { buildContendOrSellVerdict, type VerdictPlayer, type VerdictResult } from "./compose";
import { buildSimInputFromSleeper, leagueBenchLevels, replacementPpg, scoredRegularWeeks, simPlayerIds, startedPoints } from "./from-sleeper";
import type { BuyerInput, BuyerRead } from "./buyers";
import { buildAskLadder, type AskRung } from "./ask";
import { FUTURE_PICK_HORIZON, draftSlotBasisFor, ownedPicksWithOrigin, resolveRookieRounds } from "@/lib/players/future-picks";
import { askablePicks, yourPicksHeldByOthers, type HolderStake } from "@/lib/players/pick-stakes";
import type { TeamOdds } from "./season-sim";
import { futurePickKey, type PickTier } from "@/lib/players/values";
import { futurePickPriceList, scoredFuturePickValues } from "@/lib/players/value-mode";
import { managerLabel } from "@/lib/coach/league-identity";

const SKILL: Position[] = ["QB", "RB", "WR", "TE"];
/** Sleeper's default when a league does not set playoff_week_start. */
const DEFAULT_PLAYOFF_WEEK_START = 15;
/** Sleeper's default playoff field. */
const DEFAULT_PLAYOFF_TEAMS = 6;

export function playoffSettings(league: SleeperLeague): {
  playoffWeekStart: number;
  playoffTeams: number;
  medianGame: boolean;
} {
  const settings = (league.settings ?? {}) as Record<string, unknown>;
  return {
    // Sleeper league_average_match: a second weekly game against the league median.
    medianGame: settings.league_average_match === 1,
    playoffWeekStart:
      typeof settings.playoff_week_start === "number" && settings.playoff_week_start > 1
        ? settings.playoff_week_start
        : DEFAULT_PLAYOFF_WEEK_START,
    playoffTeams:
      typeof settings.playoff_teams === "number" && settings.playoff_teams > 0
        ? settings.playoff_teams
        : DEFAULT_PLAYOFF_TEAMS,
  };
}

/** The last NFL regular-season week. */
const LAST_NFL_WEEK = 18;

/**
 * Every regular-season week's matchups plus, in the fantasy playoffs, each
 * playoff week through `nflWeek`, one fetch per week. It stopped at the
 * regular season until #1029, so lastCompletedWeek never saw a playoff
 * week's scores. `nflWeek` null: regular season only.
 */
export async function fetchSeasonMatchups(league: SleeperLeague, nflWeek: number | null): Promise<Record<number, SleeperMatchup[]>> {
  return fetchWeeks(league, 1, Math.max(playoffSettings(league).playoffWeekStart - 1, Math.min(nflWeek ?? 0, LAST_NFL_WEEK)));
}

/** The playoff weeks alone through `nflWeek`, for a caller that needs only the bracket's scores. */
export async function fetchPlayoffWeeks(league: SleeperLeague, nflWeek: number): Promise<Record<number, SleeperMatchup[]>> {
  return fetchWeeks(league, playoffSettings(league).playoffWeekStart, Math.min(nflWeek, LAST_NFL_WEEK));
}

async function fetchWeeks(league: SleeperLeague, first: number, last: number): Promise<Record<number, SleeperMatchup[]>> {
  const weeks = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
  const out: Record<number, SleeperMatchup[]> = {};
  await Promise.all(
    weeks.map(async (w) => {
      out[w] = await getMatchups(league.league_id, w);
    }),
  );
  // Best ball: Sleeper's `points` is the set lineup until it finalizes the
  // week; score every row on its best lineup so no surface reads a 6.0 that
  // Sleeper will settle at 49.9 (best-ball-points.ts).
  if (league.settings?.best_ball === 1) {
    const players = await resolvePlayers(matchupPlayerIds(out));
    for (const w of weeks) {
      if (out[w]?.length) out[w] = bestBallWeekPoints({ rows: out[w], rosterPositions: league.roster_positions, players });
    }
  }
  return out;
}

/**
 * The ONE players map for the season simulator: every rostered player plus
 * every player in the season's matchup rows (simPlayerIds), resolved once.
 * The verdict, the weekly email's league week, /home and Game Day all pass
 * this map, so their playoff and title odds are the same number (#297).
 * Ids Sleeper's player blob no longer carries stay missing and are logged
 * by computeKnownAbsences as [sim:players-missing].
 */
export async function loadSimPlayers(args: {
  rosterPlayerIds: Iterable<string>;
  matchupsByWeek: Record<number, SleeperMatchup[]>;
}): Promise<Map<string, SleeperPlayer>> {
  return resolvePlayers(simPlayerIds(args));
}

/** A verdict plus the results week it was built on, so every surface labels the same week. */
export type LoadedVerdict = (VerdictResult & { ok: false }) | (VerdictResult & { ok: true; resultsWeek: number });

/**
 * The sentence a reader sees when a league has no keep-or-sell read (#883).
 * The verdict's `reason` is an engine string for logs; it never prints. Each
 * line names a fact (a week, a roster count), so two leagues that share the
 * cause print honest facts, not a template repeat.
 */
export function noReadNote(args: {
  hasMyRoster: boolean;
  totalTeams: number;
  nflWeek: number;
  seasonType: string;
  playoffWeekStart: number;
  resultsWeek: number;
}): string | null {
  if (!args.hasMyRoster) return `No read this week because none of the ${args.totalTeams} rosters here is yours on Sleeper.`;
  // After the NFL regular season the offseason read owns the league (offseasonLeagueRead): no keep-or-sell note (design-qa on #895).
  if (args.seasonType === "post" || args.seasonType === "off") return null;
  if (args.seasonType === "regular" && args.nflWeek >= args.playoffWeekStart) return `No read this week because the fantasy playoffs started in week ${args.playoffWeekStart}.`;
  if (args.seasonType !== "regular" || args.nflWeek < 2) return "No read yet because week 1 has not finished.";
  return `No read this week because the season odds could not be set through week ${args.resultsWeek}.`;
}

export async function loadContendOrSellVerdict(args: {
  league: SleeperLeague;
  snapshot: LeagueSnapshot;
  nflWeek: number | null | undefined;
  seasonType: string | null | undefined;
  playerValuesById: Record<string, number>;
  /** Pass loadSimPlayers' map when the caller already built it; built here when absent. */
  playersMap?: Map<string, SleeperPlayer>;
  titleWorth?: number;
  /** Pre-fetched season matchups (fetchSeasonMatchups); fetched here when absent. */
  matchupsByWeek?: Record<number, SleeperMatchup[]>;
  /** Latest week with final scores. Defaults to lastCompletedWeek over the matchups. */
  resultsWeek?: number;
  /** Today. Resolved once here (defaults to the current time) and read by both lastCompletedWeek and the
   *  composer's offseason decay, so one verdict never runs on two clocks (#908). */
  now?: Date;
}): Promise<LoadedVerdict> {
  const now = args.now ?? new Date();
  if (args.seasonType !== "regular" || !args.nflWeek || args.nflWeek < 2) {
    return { ok: false, reason: "needs at least one finished regular-season week" };
  }
  const { playoffWeekStart, playoffTeams, medianGame } = playoffSettings(args.league);
  if (args.nflWeek >= playoffWeekStart) {
    return { ok: false, reason: "the fantasy playoffs have started; the bracket loader (loadPlayoffOdds) owns title odds" };
  }
  const me = args.snapshot.rosters.find((r) => r.is_me);
  if (!me) return { ok: false, reason: "your roster was not identified in this league" };

  const matchupsByWeek = args.matchupsByWeek ?? (await fetchSeasonMatchups(args.league, args.nflWeek));
  // One rule for "which week just finished", shared with the email
  // (buildBriefLeagues), the league page and Coach. Before 2026-11-27 the page
  // and Coach used nflWeek - 1 while the email used lastCompletedWeek, so on a
  // Tuesday or Wednesday the sim started a week apart and could name a
  // different trade partner (Warren: email ladovina11, app Revolver420).
  const resultsWeek = args.resultsWeek ?? lastCompletedWeek({ nflWeek: args.nflWeek, matchupsByWeek, now });
  const firstUnplayedWeek = resultsWeek + 1;
  // Every roster's players plus every past matchup player (loadSimPlayers):
  // injury status feeds the known-absence correction for all teams, and the
  // league bench level reads every bench week, including players cut since.
  const playersMap =
    args.playersMap ??
    (await loadSimPlayers({ rosterPlayerIds: args.snapshot.rosters.flatMap((r) => r.player_ids), matchupsByWeek }));
  const sim = buildSimInputFromSleeper({
    rosterIds: args.snapshot.rosters.map((r) => r.roster_id),
    matchupsByWeek,
    firstUnplayedWeek,
    playoffWeekStart,
    playoffTeams,
    medianGame,
    players: playersMap,
  });

  const meta = me.player_ids.map((id) => {
    const p = playersMap.get(id);
    return {
      id,
      name: p?.full_name || [p?.first_name, p?.last_name].filter(Boolean).join(" ") || id,
      position: playerPosition(p),
      age: typeof p?.age === "number" ? p.age : null,
    };
  });
  const players: VerdictPlayer[] = [];
  // Same shrinkage as the absence math: a 3-game fill-in's hot average is
  // pulled toward the league bench level before it stands in for a sold
  // starter (#383 review), so the sell package never reads "no loss" off a fluke.
  const benchLevel = leagueBenchLevels(matchupsByWeek, scoredRegularWeeks(matchupsByWeek, firstUnplayedWeek, playoffWeekStart), (id) => playerPosition(playersMap.get(id)));
  // The player who takes a sold starter's slot comes off the bench: a teammate who also starts keeps his own
  // slot, so he is never the replacement (#196: 12 Man. Saquon Barkley read "costs your lineup almost nothing"
  // because another starting RB stood in for him). Starters are the last finished week's lineup.
  const lastMine = (matchupsByWeek[firstUnplayedWeek - 1] ?? []).find((r) => r.roster_id === me.roster_id);
  const myStarters = new Set<string>(lastMine?.starters ?? []);
  for (const m of meta) {
    if (!m.position || !SKILL.includes(m.position)) continue;
    const value = args.playerValuesById[m.id];
    if (typeof value !== "number" || value <= 0) continue;
    const started = startedPoints(matchupsByWeek, me.roster_id, m.id, firstUnplayedWeek);
    const others = meta.filter((o) => o.id !== m.id && o.position === m.position && !myStarters.has(o.id)).map((o) => o.id);
    const repl = replacementPpg(matchupsByWeek, me.roster_id, others, firstUnplayedWeek, benchLevel(m.position));
    players.push({
      player_id: m.id,
      name: m.name,
      position: m.position,
      age: m.age,
      value,
      ppg_started: started.ppg_started,
      weeks_started: started.weeks_started,
      replacement_ppg: repl.ppg,
    });
  }

  const inactive = inactiveRosterIds(matchupsByWeek, resultsWeek);
  // Teams whose next-draft 1st the seller holds: arming them costs the seller
  // that pick, so they are never named as buyers (#196 design QA, OR28).
  const heldFirsts = new Set(
    ownedPicksWithOrigin({
      rosterId: me.roster_id,
      rosterIds: args.snapshot.rosters.map((r) => r.roster_id),
      tradedPicks: args.snapshot.draft.traded_picks,
      season: String(Number(args.snapshot.season) + 1),
      rounds: 1,
    })
      .map((p) => p.original_owner)
      .filter((rid) => rid !== me.roster_id),
  );
  const buyers = (position: string): BuyerInput[] => {
    const pos = normalizePosition(position);
    if (!pos) return [];
    return args.snapshot.rosters.map((r) => ({
      roster_id: r.roster_id,
      label: managerLabel(r),
      title_pct: 0,
      playoff_pct: 0,
      startable_at_pos: r.startable_counts?.[pos] ?? r.position_counts[pos] ?? 0,
      starters_at_pos: getRealisticStarterMax(args.snapshot, pos),
      inactive: inactive.has(r.roster_id),
      seller_holds_pick: heldFirsts.has(r.roster_id),
    }));
  };

  const result = buildContendOrSellVerdict({
    sim,
    rosterId: me.roster_id,
    players,
    buyers,
    titleWorth: args.titleWorth,
    leagueType: args.snapshot.league_type,
    tradeWindow: tradeWindow(buildFormatRulesFromSnapshot(args.snapshot), args.nflWeek),
    now,
  });
  if (result.ok && result.verdict.candidates.length > 0) {
    // One line per league: who was named and who was passed over, so a missing buyer is traceable (#196).
    console.info(
      "[buyers]",
      args.snapshot.league_id,
      result.verdict.candidates
        .map((c) => {
          const p = c.buyers_passed;
          return `${c.player.position} ${c.player.name}: ${c.buyers.length} named${p ? `, passed rivals ${p.rivals} inactive ${p.inactive} holds_pick ${p.holds_pick}` : ""}`;
        })
        .join("; "),
    );
    // Last finished week's lineups: a contender's starters are not on the table.
    const lastRows = matchupsByWeek[firstUnplayedWeek - 1] ?? [];
    const starters = new Set(lastRows.flatMap((m) => m.starters ?? []));
    await attachAskLadders(result.verdict.candidates, args.snapshot, args.playerValuesById, playersMap, starters, result.verdict.league_odds);
  }
  return result.ok ? { ...result, resultsWeek } : result;
}

/**
 * Puts an acceptable-to-great ask on every ranked buyer: real players from
 * that buyer's roster, priced on the same scoring values as the player sold.
 */
async function attachAskLadders(
  candidates: { player: VerdictPlayer; buyers: BuyerRead[] }[],
  snapshot: LeagueSnapshot,
  values: Record<string, number>,
  known: Map<string, SleeperPlayer>,
  starters: Set<string>,
  leagueOdds: Record<number, TeamOdds>,
): Promise<void> {
  const buyerIds = new Set(candidates.flatMap((c) => c.buyers.map((b) => b.roster_id)));
  const rosters = snapshot.rosters.filter((r) => buyerIds.has(r.roster_id));
  const ids = rosters.flatMap((r) => r.player_ids).filter((id) => !known.has(id));
  const fetched = ids.length > 0 ? await resolvePlayers(ids) : new Map<string, SleeperPlayer>();
  const meta = (id: string) => known.get(id) ?? fetched.get(id);
  // The buyer's own future rookie picks are a return too (Isaiah,
  // 2026-11-27: "what would I trade Warren for?"). Redraft leagues have none.
  // Priced on the same scoring scale as the players (alignPicksToScoring),
  // so "about even" means the same thing for a pick as for a player.
  const pickValues =
    snapshot.league_type === "redraft"
      ? new Map<string, number>()
      : await scoredFuturePickValues({
          isSuperflex: snapshot.format === "superflex" || snapshot.format === "2qb",
          isPpr: snapshot.scoring.includes("PPR"),
          isHalfPpr: snapshot.scoring.includes("half-PPR"),
          scoredById: values,
        });
  const rosterIds = snapshot.rosters.map((r) => r.roster_id);
  const rounds = resolveRookieRounds(snapshot.draft.rounds);
  // The next draft's slot follows the ORIGINAL owner's finish, so a
  // contender's 1st is priced as a late 1st (design QA 2026-11-27: a 9-2
  // team's generic "2027 1st" overstated the return). Projected finish is
  // the simulator's mean wins; thirds map to FantasyCalc's Late / Mid /
  // Early. INTERNAL_HEURISTIC: equal thirds, not the league's real lottery.
  const nextSeason = String(Number(snapshot.season) + 1);
  const finish = Object.values(leagueOdds).sort((a, b) => b.mean_wins - a.mean_wins || b.title_pct - a.title_pct || a.roster_id - b.roster_id);
  const tierOf = (rid: number): PickTier | undefined => {
    const i = finish.findIndex((o) => o.roster_id === rid);
    if (i < 0 || finish.length < 3) return undefined;
    return i < finish.length / 3 ? "late" : i >= (2 * finish.length) / 3 ? "early" : "mid";
  };
  // The seller's own picks are never asked for (#612): the buyer holding
  // one gains when the seller loses, so it is part of their motive, not a return.
  const seller = snapshot.rosters.find((r) => r.is_me)?.roster_id ?? null;
  const askSeasons = Array.from({ length: FUTURE_PICK_HORIZON }, (_, i) => String(Number(snapshot.season) + 1 + i));
  const picksFor = (rosterId: number): AskRung[] => {
    if (pickValues.size === 0) return [];
    const out: AskRung[] = [];
    const seen = new Map<string, number>();
    const owned = seller == null
      ? askSeasons.flatMap((season) => ownedPicksWithOrigin({ rosterId, rosterIds, tradedPicks: snapshot.draft.traded_picks, season, rounds }))
      : askablePicks({ buyerRosterId: rosterId, sellerRosterId: seller, rosterIds, tradedPicks: snapshot.draft.traded_picks, seasons: askSeasons, rounds });
    for (const p of owned) {
      const tier = p.season === nextSeason ? tierOf(p.original_owner) : undefined;
      const value = (tier ? pickValues.get(futurePickKey(p.season, p.round, tier)) : undefined) ?? pickValues.get(futurePickKey(p.season, p.round));
      if (typeof value !== "number" || value <= 0) continue;
      const priced = tier && pickValues.has(futurePickKey(p.season, p.round, tier)) ? tier : undefined;
      const k = `${p.season}:${p.round}`;
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      out.push({
        player_id: `pick:${p.season}:${p.round}:${n}`,
        kind: "pick",
        // Rendered "their late 2027 1st" / "Revolver420's 2028 2nd" (render.ts).
        name: `${priced ? `${priced} ` : ""}${p.season} ${ordinal(p.round)}`,
        position: "PICK",
        value,
        age: null,
        starter: false,
        from: p.original_owner,
      });
    }
    return out;
  };
  const offersFor = (rosterId: number): AskRung[] => {
    const r = rosters.find((x) => x.roster_id === rosterId);
    if (!r) return [];
    const out: AskRung[] = [];
    for (const id of r.player_ids) {
      const p = meta(id);
      const position = playerPosition(p);
      const value = values[id];
      if (!p || !position || typeof value !== "number") continue;
      // Never ask a seller to take back a hurt player (design QA, 2026-11-26).
      if (p.injury_status) continue;
      const name = p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" ");
      if (!name) continue;
      out.push({ player_id: id, name, position, value, age: typeof p.age === "number" ? p.age : null, starter: starters.has(id) });
    }
    return [...out, ...picksFor(rosterId)];
  };
  const stakes =
    seller == null || pickValues.size === 0
      ? new Map<number, HolderStake>()
      : yourPicksHeldByOthers({
          myRosterId: seller,
          rosters: snapshot.rosters,
          basis: draftSlotBasisFor(snapshot),
          tradedPicks: snapshot.draft.traded_picks,
          season: snapshot.season,
          rounds,
          prices: futurePickPriceList(pickValues, snapshot.season),
        });
  for (const c of candidates) {
    for (const b of c.buyers) {
      b.stake = stakes.get(b.roster_id) ?? null;
      b.ask = buildAskLadder({ targetValue: c.player.value, offers: offersFor(b.roster_id), excludePosition: c.player.position, soldAge: c.player.age });
    }
  }
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}
