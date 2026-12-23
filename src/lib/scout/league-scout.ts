/**
 * The league scout (/my-league, the "Scout every team" ad's landing; Isaiah
 * 2026-12-10). A Sleeper username in, one league out: every team's build,
 * plan and odds, and how to beat each opponent. No account, no email.
 *
 * No new math. One request runs the same canonicals the brief and /home run,
 * once, for one league:
 *   - buildLeagueContext (snapshot + priced pool, the value seam)
 *   - classifyLeagueBuilds (the builds map, room chips)
 *   - loadContendOrSellVerdict (5,000-season sim; every team's odds in one run)
 *   - classifyRosterPosture per roster, with that roster's season standing
 *     (odds in the regular season, the bracket in the playoffs) so a team in
 *     the title race never reads Tank (posture/season.ts)
 *   - tradeWindow / tradeReopens (no trade advice reads as "do it now" after
 *     the deadline)
 *   - scoutAngles (angles.ts) over the two builds and the plan
 * Failures log with a [league-scout] tag (an incident opens) and degrade to
 * the parts that loaded.
 */

import {
  getLeagueUsers,
  getLeaguesForUser,
  getRosters,
  getUserByUsername,
  type SleeperBracketEntry,
  type SleeperLeague,
} from "@/lib/sleeper";
import { resolveDraftState } from "@/lib/sleeper/draft-state";
import { isUndraftedLeague } from "@/lib/sleeper/roster-ownership";
import { playoffStatus, type PlayoffStatus } from "@/lib/sleeper/playoff-status";
import { buildLeagueContext, prewarmLeagueContext, type ContextReadTimings } from "@/lib/engine/league-context";
import { buildFormatRulesFromSnapshot } from "@/lib/engine/llm-contract";
import { fetchSeasonMatchups, loadContendOrSellVerdict, loadSimPlayers, playoffSettings } from "@/lib/strategy/verdict/load";
import { loadLiveBrackets } from "@/lib/strategy/verdict/live-bracket";
import { lastCompletedWeek } from "@/lib/strategy/verdict/weeks";
import { tradeReopens } from "@/lib/strategy/verdict/trade-window";
import { offseasonReadShows, seasonPhase } from "@/lib/strategy/verdict/season-phase";
import { loadPlayoffOdds } from "@/lib/strategy/verdict/playoff-odds";
import { classifyLeagueBuilds, type TeamBuild } from "@/lib/strategy/build/classify";
import { planJobFor, planMeansFor, seasonNoteFor } from "@/lib/strategy/posture/plan";
import { classifyRosterPosture, rosterValueRank } from "@/lib/strategy/posture/detect";
import { postureSeason, type PostureSeason } from "@/lib/strategy/posture/season";
import { readChampionHistory } from "@/lib/strategy/posture/champion-history";
import type { ChampionHistory, PostureCategory } from "@/lib/strategy/posture/types";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import { managerLabel } from "@/lib/coach/league-identity";
import { bestAngles, capPieceAngles, scoutAngles, type ScoutAngle, type ScoutRoster } from "./angles";
import { getHardStarterReqs } from "@/lib/engine/roster-fit";
import { UNAVAILABLE_STATUSES } from "@/lib/strategy/verdict/ask";
import { peakPosition } from "@/lib/players/age-curve";
import { BUILD_POSITIONS, type BuildPos } from "@/lib/strategy/build/bands";
import { offseasonDrops, playerFacts } from "@/lib/email/trade-desk/eliminated";
import { MIN_CARD_VALUE_KEPT } from "@/lib/email/trade-desk/model";
import { draftTop, offseasonRead, type OffseasonRead } from "./offseason";
import { draftSlotBasisFor, resolveRookieRounds } from "@/lib/players/future-picks";
import { leaguePickFloor } from "@/lib/players/value-mode";
import { pastPeakSells, planSells } from "@/lib/strategy/posture/plan-read";

export type ScoutLeagueKind = "dynasty" | "keeper" | "redraft" | "best_ball";

export function scoutLeagueKind(lg: SleeperLeague): ScoutLeagueKind {
  const s = (lg.settings ?? {}) as Record<string, unknown>;
  if (s.best_ball === 1) return "best_ball";
  return s.type === 2 ? "dynasty" : s.type === 1 ? "keeper" : "redraft";
}

export interface ScoutLeagueOption {
  leagueId: string;
  name: string;
  kind: ScoutLeagueKind;
  teams: number;
}

export interface ScoutTeam {
  rosterId: number;
  label: string;
  isMe: boolean;
  /** 1 = most total roster value in the league (rosterValueRank). */
  valueRank: number | null;
  plan: PostureCategory | null;
  /** Your team only: what the plan means for this team and its job now (planMeansFor + planJobFor). */
  planMeans?: string | null;
  /** An opponent only: why this season, not the ranks, set the plan (seasonNoteFor); null when the ranks set it. */
  planSeason?: string | null;
  /** The sim's odds when the regular season is live; null otherwise. */
  titlePct: number | null;
  playoffPct: number | null;
  build: TeamBuild | null;
  angles: ScoutAngle[];
}

export interface LeagueScout {
  leagueId: string;
  leagueName: string;
  kind: ScoutLeagueKind;
  totalTeams: number;
  /** Trades: open now, closed until a date, or never (best ball). */
  trade: { open: true } | { open: false; reason: "best_ball" | "trades_off" | "deadline_passed"; reopens: string | null };
  /** Me first, then opponents by roster value (strongest first). */
  teams: ScoutTeam[];
  builds: TeamBuild[];
  /** The widest room gaps in the league, one per opponent, for the line above the cards (bestAngles). */
  best: Array<{ rosterId: number; text: string }>;
  /** Dynasty and keeper only: your veterans to sell before August and who is selling (offseason.ts). */
  offseason: OffseasonRead | null;
  /** Your pieces by room, best value first, each with its peak-window read (the welcome's age strip). */
  myRoster: ScoutRoster | null;
}

export type LeagueScoutResult =
  | { ok: false; reason: "no_user" | "no_leagues" }
  | { ok: true; username: string; leagues: ScoutLeagueOption[]; picked: string; scout: LeagueScout | null; /** The picked league has not drafted, so `scout` is null and nothing failed. */ undrafted?: true; timings: ScoutTimings };

/**
 * Where a scout's time went, in ms per stage (#813): the slow log names the
 * stage, so a slow-scout incident says what to fix instead of only "3205 ms".
 */
export type ScoutTimings = Partial<Record<"user" | "sleeper" | "context" | "players" | "odds" | "bracket" | "history", number>> & {
  /** The context's shared reads, each timed from the start of the league fetch (#821). */
  reads?: ContextReadTimings;
};

/** "user 210, sleeper 640, context 1180, ..." in stage order, for the `[my-league:slow]` line. */
export function scoutTimingLine(t: ScoutTimings): string {
  const order = ["user", "sleeper", "context", "players", "odds", "bracket", "history"] as const;
  const stages = order.filter((k) => typeof t[k] === "number").map((k) => `${k} ${Math.round(t[k]!)}`).join(", ");
  // Fixed order, not finish order: the line is the incident's fingerprint.
  const readOrder = ["blob", "stats", "adp", "values", "signals"] as const;
  const reads = readOrder.filter((k) => typeof t.reads?.[k] === "number").map((k) => `${k} ${Math.round(t.reads![k]!)}`).join(", ");
  return reads ? `${stages} (reads: ${reads})` : stages;
}

/** The league shown first: a dynasty or keeper league (plans exist there), then the biggest. */
export function defaultScoutLeague(options: ScoutLeagueOption[]): ScoutLeagueOption | null {
  return scoutOrder(options)[0] ?? null;
}

function scoutOrder(options: ScoutLeagueOption[]): ScoutLeagueOption[] {
  const rank = (k: ScoutLeagueKind) => (k === "dynasty" ? 0 : k === "keeper" ? 1 : k === "redraft" ? 2 : 3);
  return [...options].sort((a, b) => rank(a.kind) - rank(b.kind) || b.teams - a.teams);
}

/** One roster's view of the shared champion chain (readChampionHistory reads it for one owner). */
function historyFor(h: ChampionHistory | null, ownerId: string | null): ChampionHistory | null {
  if (!h || !ownerId) return null;
  const seasons = h.seasons.map((s) => ({ ...s, was_me: s.champion_owner_id === ownerId }));
  return { seasons, last_championship_season: seasons.find((s) => s.was_me)?.season ?? null };
}

export async function loadLeagueScout(args: {
  username: string;
  leagueId?: string | null;
  season: string;
  nflWeek: number | null;
  seasonType: string | null;
  seasonStartDate: string | null;
  now?: Date;
}): Promise<LeagueScoutResult> {
  // One clock for the page: the results week, the verdict and the Age watch read it (#908).
  const now = args.now ?? new Date();
  const timings: ScoutTimings = {};
  const t0 = Date.now();
  const su = await getUserByUsername(args.username);
  if (!su) return { ok: false, reason: "no_user" };
  const all = await getLeaguesForUser(su.user_id, args.season);
  timings.user = Date.now() - t0;
  if (!all.length) return { ok: false, reason: "no_leagues" };
  const leagues: ScoutLeagueOption[] = all.map((lg) => ({
    leagueId: lg.league_id,
    name: lg.name.trim(),
    kind: scoutLeagueKind(lg),
    teams: lg.total_rosters ?? 0,
  }));
  const leagueOf = (o: ScoutLeagueOption) => all.find((l) => l.league_id === o.leagueId)!;
  // Only a `pre_draft` league costs this roster read. A failed one falls through to scoutOneLeague, which logs its own.
  const undrafted = async (o: ScoutLeagueOption) => leagueOf(o).status === "pre_draft" && isUndraftedLeague(leagueOf(o), await getRosters(o.leagueId).catch(() => []));
  const asked = leagues.find((l) => l.leagueId === args.leagueId);
  let picked = asked ?? defaultScoutLeague(leagues)!;
  let noTeam = await undrafted(picked);
  // A visitor who named no league sees one with teams in it: an undrafted league ranked 12 empty rosters by value (#1059).
  if (noTeam && !asked) {
    for (const o of scoutOrder(leagues).slice(1)) {
      if (await undrafted(o)) continue;
      picked = o;
      noTeam = false;
      break;
    }
  }
  if (noTeam) return { ok: true, username: su.username ?? su.display_name ?? args.username, leagues, picked: picked.leagueId, scout: null, undrafted: true, timings };
  const lg = leagueOf(picked);
  let scout: LeagueScout | null = null;
  try {
    scout = await scoutOneLeague({ ...args, now, lg, userId: su.user_id, kind: picked.kind, timings });
  } catch (err) {
    console.error("[league-scout]", lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
  return { ok: true, username: su.username ?? su.display_name ?? args.username, leagues, picked: picked.leagueId, scout, timings };
}

async function scoutOneLeague(args: {
  lg: SleeperLeague;
  userId: string;
  kind: ScoutLeagueKind;
  nflWeek: number | null;
  seasonType: string | null;
  seasonStartDate: string | null;
  /** loadLeagueScout's one clock (#908). */
  now: Date;
  timings: ScoutTimings;
}): Promise<LeagueScout> {
  const now = args.now;
  const { lg, kind, timings } = args;
  const since = (start: number) => Date.now() - start;
  let t = Date.now();
  // The context's cold reads (players blob, values, season stats, ADP, signal
  // tables) need only the league's settings: run them beside the roster fetch (#821).
  timings.reads = {};
  prewarmLeagueContext(lg, timings.reads);
  // Reads that need nothing from the snapshot start now, beside the league fetch,
  // instead of after the context and the sim (#813: the champion chain is up to
  // four Sleeper round trips; serial it was the tail of every dynasty scout).
  const { playoffWeekStart, playoffTeams } = playoffSettings(lg);
  const planKind = kind === "dynasty" || kind === "keeper";
  const historyStart = Date.now();
  const championsP: Promise<ChampionHistory | null> = planKind
    ? readChampionHistory({ leagueId: lg.league_id, userOwnerId: args.userId })
        .catch((err) => {
          console.error("[league-scout:champion-history]", lg.league_id, err instanceof Error ? err.message : err);
          return null;
        })
        .finally(() => {
          timings.history = since(historyStart);
        })
    : Promise.resolve(null);
  const inBracket = args.seasonType === "regular" && args.nflWeek != null && args.nflWeek >= playoffWeekStart;
  const seasonP = fetchSeasonMatchups(lg, args.seasonType === "regular" ? args.nflWeek : null);
  const rostersP = getRosters(lg.league_id);
  const bracketsP: Promise<{ winners: SleeperBracketEntry[]; losers: SleeperBracketEntry[] } | null> = inBracket
    ? Promise.all([rostersP, seasonP]).then(([r, matchupsByWeek]) => loadLiveBrackets({ league: lg, nflWeek: args.nflWeek!, rosters: r, matchupsByWeek, now })).catch((err) => {
        console.error("[league-scout:bracket]", lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        return null;
      })
    : Promise.resolve(null);
  const [rosters, users, draftState, matchupsByWeek] = await Promise.all([
    rostersP,
    getLeagueUsers(lg.league_id),
    resolveDraftState(lg.league_id, args.userId),
    seasonP,
  ]);
  timings.sleeper = since(t);
  t = Date.now();
  const ctx = await buildLeagueContext({ league: lg, rosters, users, draftState, mySleeperUserId: args.userId });
  timings.context = since(t);
  t = Date.now();
  const snap = ctx.snapshot;
  const valueOf = (id: string): number | undefined => ctx.pricedPool.playerValuesById[id];
  const totalTeams = snap.total_teams;
  // The plan's sell list is cut at the league's cheapest pick (the brief's floor, #995); read beside the sim, not after it.
  const pickFloorP: Promise<number | null> = planKind
    ? leaguePickFloor({ snap: { ...snap, rounds: resolveRookieRounds(snap.draft.rounds) }, leagueId: lg.league_id, scoredById: ctx.pricedPool.playerValuesById, logTag: "league-scout" })
    : Promise.resolve(null);
  const players = await loadSimPlayers({ rosterPlayerIds: snap.rosters.flatMap((r) => r.player_ids), matchupsByWeek });
  timings.players = since(t);

  // Builds (the map and the room chips).
  let builds: TeamBuild[] = [];
  try {
    builds = classifyLeagueBuilds({
      snap,
      valueOf,
      playerOf: (id) => {
        const p = players.get(id) as { full_name?: string; first_name?: string; last_name?: string; age?: number } | undefined;
        if (!p) return null;
        return {
          name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "),
          position: playerPosition(p as Parameters<typeof playerPosition>[0]),
          age: typeof p.age === "number" ? p.age : null,
        };
      },
    });
  } catch (err) {
    console.error("[league-scout:builds]", lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }

  // Odds: one sim run covers every team (the verdict's league_odds).
  let leagueOdds: Record<number, { title_pct: number; playoff_pct: number }> | null = null;
  t = Date.now();
  try {
    const resultsWeek = lastCompletedWeek({ nflWeek: args.nflWeek ?? 0, matchupsByWeek, now });
    const res = await loadContendOrSellVerdict({
      league: lg,
      snapshot: snap,
      nflWeek: args.nflWeek,
      seasonType: args.seasonType,
      playerValuesById: ctx.pricedPool.playerValuesById,
      playersMap: players,
      matchupsByWeek,
      resultsWeek,
      now,
    });
    if (res.ok) leagueOdds = res.verdict.league_odds;
  } catch (err) {
    console.error("[league-scout:odds]", lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
  timings.odds = since(t);

  // Fantasy playoffs: the bracket is the season fact (the sim declines mid-bracket).
  const roundType = Number((lg.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
  let bracketOf: ((rosterId: number) => PlayoffStatus) | null = null;
  // Live-bracket title odds per roster (title_odds@v3): "contending" in the
  // bracket is the regular season's test, not "still alive" (#615).
  let bracketTitle: Record<number, number> | null = null;
  if (!leagueOdds && inBracket) {
    t = Date.now();
    // A failed bracket read was already logged where it was fetched.
    const brackets = await bracketsP;
    if (brackets) try {
      const { winners, losers } = brackets;
      bracketOf = (rosterId) => playoffStatus({ week: args.nflWeek!, playoffWeekStart, roundType, rosterId, winners, losers });
      const firstUnplayedWeek = lastCompletedWeek({ nflWeek: args.nflWeek!, matchupsByWeek, now }) + 1;
      const po = await loadPlayoffOdds({ league: lg, rosters, firstUnplayedWeek, matchupsByWeek, playersMap: players, winners });
      if (po.ok) bracketTitle = Object.fromEntries(Object.entries(po.odds).map(([rid, o]) => [Number(rid), o.title_pct]));
    } catch (err) {
      console.error("[league-scout:bracket]", lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    }
    timings.bracket = since(t);
  }

  // Plans: dynasty and keeper only (the plan reads future picks). Started at the top.
  const champions = await championsP;

  const rules = buildFormatRulesFromSnapshot(snap);
  // One read of the league's year (season-phase.ts): the brief and the scout agree on trades and the offseason card.
  const { phase, window: win } = seasonPhase({ seasonType: args.seasonType, nflWeek: args.nflWeek, rules });
  const trade: LeagueScout["trade"] = win.open
    ? { open: true }
    : {
        open: false,
        reason: win.reason,
        reopens:
          win.reason === "deadline_passed" && planKind && phase === "after_deadline"
            ? tradeReopens({ playoffWeekStart, playoffTeams, playoffRoundType: roundType, seasonStartDate: args.seasonStartDate })?.label ?? null
            : null,
      };
  // A closed redraft window does not reopen for these rosters; best ball never trades.
  const tradesPossible = win.open || (win.reason === "deadline_passed" && planKind);

  const buildOf = new Map(builds.map((b) => [b.rosterId, b]));
  // Named pieces per roster (the angle lines name a player, never a room alone when one fits).
  const reqs = getHardStarterReqs(snap);
  const rosterOf = (playerIds: string[]): ScoutRoster => {
    const rooms = Object.fromEntries(BUILD_POSITIONS.map((p) => [p, [] as ScoutRoster["rooms"][BuildPos]])) as ScoutRoster["rooms"];
    for (const id of playerIds) {
      const raw = players.get(id) as { full_name?: string; first_name?: string; last_name?: string; age?: number; injury_status?: string | null } | undefined;
      const v = valueOf(id);
      if (!raw || typeof v !== "number" || v <= 0) continue;
      const pos = playerPosition(raw as Parameters<typeof playerPosition>[0]);
      if (!pos || !(BUILD_POSITIONS as readonly string[]).includes(pos)) continue;
      const age = typeof raw.age === "number" ? raw.age : null;
      rooms[pos as BuildPos].push({
        name: raw.full_name ?? [raw.first_name, raw.last_name].filter(Boolean).join(" "),
        pos: pos as BuildPos,
        age,
        value: v,
        pastPeak: peakPosition(pos, age) === "past",
        available: !raw.injury_status || !UNAVAILABLE_STATUSES.has(raw.injury_status),
      });
    }
    for (const p of BUILD_POSITIONS) rooms[p].sort((a, b) => b.value - a.value);
    return { rooms, starters: Object.fromEntries(BUILD_POSITIONS.map((p) => [p, reqs[p] ?? 1])) as ScoutRoster["starters"] };
  };
  const meRoster = snap.rosters.find((r) => r.is_me) ?? null;
  const myBuild = meRoster ? buildOf.get(meRoster.roster_id) ?? null : null;
  const myRoster = meRoster ? rosterOf(meRoster.player_ids) : null;
  const scouted: ScoutTeam[] = snap.rosters.map((r) => {
    const valueRank = rosterValueRank({ snap, rosterId: r.roster_id, valueOf });
    const odds = leagueOdds?.[r.roster_id] ?? null;
    let plan: PostureCategory | null = null;
    let planMeans: string | null = null;
    let planSeason: string | null = null;
    if (planKind) {
      try {
        const season: PostureSeason | null = odds
          ? { title_pct: odds.title_pct, teams: totalTeams, playoff_pct: odds.playoff_pct }
          : bracketOf
            ? postureSeason({ verdict: null, teams: totalTeams, bracket: bracketOf(r.roster_id), bracketTitlePct: bracketTitle?.[r.roster_id] ?? null })
            : null;
        const posture = classifyRosterPosture({
          snap,
          myRosterId: r.roster_id,
          myCurrentValueRank: valueRank,
          totalTeams,
          championHistory: historyFor(champions, r.owner_id ?? null),
          season,
        });
        plan = posture.category;
        if (r.is_me) {
          planMeans = `${planMeansFor(posture)} ${planJobFor(plan, { outOfRace: !!posture.out_of_race, tradesClosed: !trade.open, reopenLabel: trade.open ? null : trade.reopens })}`;
        } else {
          planSeason = seasonNoteFor(posture);
        }
      } catch (err) {
        console.error("[league-scout:plan]", lg.league_id, r.roster_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
    }
    const build = buildOf.get(r.roster_id) ?? null;
    return {
      rosterId: r.roster_id,
      label: managerLabel(r),
      isMe: !!r.is_me,
      valueRank,
      plan,
      planMeans,
      planSeason,
      titlePct: odds?.title_pct ?? null,
      playoffPct: odds?.playoff_pct ?? null,
      build,
      angles: r.is_me ? [] : scoutAngles({ me: myBuild, them: build, plan, totalTeams, tradesPossible, myRoster, theirRoster: rosterOf(r.player_ids) }),
    };
  });
  // One pitch per piece across the page (#867), before the best-angles line reads the cards.
  const teams = capPieceAngles(scouted, myBuild);
  teams.sort((a, b) => Number(b.isMe) - Number(a.isMe) || (a.valueRank ?? 99) - (b.valueRank ?? 99));
  const best = bestAngles(teams.filter((t) => !t.isMe), myBuild);

  // The offseason read: the brief's offseasonDrops for your roster, plus who is short and who is selling.
  // Only once the season's trades are done (after the deadline, or the NFL postseason): while trades are
  // open in season, the keep-or-sell call owns the move, and a contender told to "shop" its RB1 here would
  // contradict the league page.
  let offseason: OffseasonRead | null = null;
  if (meRoster && offseasonReadShows(phase, kind)) {
    try {
      const drops = offseasonDrops({
        kind,
        playerIds: meRoster.player_ids,
        valueOf,
        playerOf: (id) => playerFacts(players.get(id)),
        now,
      });
      const teamOf = (r: (typeof snap.rosters)[number]) => {
        const t = teams.find((x) => x.rosterId === r.roster_id)!;
        return { rosterId: r.roster_id, label: t.label, plan: t.plan, build: t.build, roster: rosterOf(r.player_ids) };
      };
      const myPlan = teams.find((t) => t.isMe)?.plan ?? null;
      const pickFloor = await pickFloorP;
      // Who this team sells is the plan's list (planSells), the one the brief and the league page print; the drops are facts beside it.
      const sells = myPlan
        ? planSells({ category: myPlan, sell: pastPeakSells({ playerIds: meRoster.player_ids, playerOf: (id) => playerFacts(players.get(id)), valueOf, pickFloor }) })
        : null;
      offseason = offseasonRead({
        kind,
        planSells: sells,
        pickFloor,
        trade: trade.open ? { open: true } : { open: false, reopens: trade.reopens },
        me: teamOf(meRoster),
        opponents: snap.rosters.filter((r) => !r.is_me).map(teamOf),
        drops,
        totalTeams,
        minLost: MIN_CARD_VALUE_KEPT,
        draft: draftTop({
          rosters: snap.rosters.map((r) => ({ roster_id: r.roster_id, wins: r.wins, losses: r.losses, ties: r.ties, max_points: r.max_points, label: managerLabel(r), isMe: !!r.is_me })),
          basis: draftSlotBasisFor(snap),
          tradedPicks: snap.draft.traded_picks,
          season: String(snap.season),
          rounds: resolveRookieRounds(snap.draft.rounds),
        }),
      });
    } catch (err) {
      console.error("[league-scout:offseason]", lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    }
  }
  return { leagueId: lg.league_id, leagueName: lg.name.trim(), kind, totalTeams, trade, teams, builds, best, offseason, myRoster };
}
