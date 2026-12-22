/**
 * Fetches everything the Sunday lineup panel reads for one Sleeper user:
 * leagues, rosters, users, this season's matchups, player meta and the
 * week's kickoffs. A league that fails to load is listed as not read,
 * never silently dropped.
 */

import { getLeagueUsers, getLeaguesForUser, getRosters, getUserByUsername } from "@/lib/sleeper";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import { playoffStatus } from "@/lib/sleeper/playoff-status";
import { loadPlayoffOdds, teamPlayoffOdds } from "@/lib/strategy/verdict/playoff-odds";
import { fetchSeasonMatchups, loadSimPlayers, playoffSettings } from "@/lib/strategy/verdict/load";
import { loadLiveBrackets } from "@/lib/strategy/verdict/live-bracket";
import { buildLeagueLineup, type FreeAgentCandidate, type LeagueLineup, type LineupPanel, type PlayoffTeamOdds } from "./lineup";
import { resolveDraftState } from "@/lib/sleeper/draft-state";
import { buildLeagueContext } from "@/lib/engine/league-context";
import { loadWaiverPool } from "@/lib/email/trade-desk/waiver-pool";
import { recOf } from "@/lib/players/league-scoring";
import { fetchWeekPoints, fetchWeekProjections, loadProjectedReader, RECENT_WEEKS, type ProjectedWeeks } from "@/lib/players/recent-production";
import { getHardStarterReqs } from "@/lib/engine/roster-fit";
import { fetchNflSchedule, type WeekSchedule } from "./schedule";
import { tradeWindow } from "@/lib/strategy/verdict/trade-window";
import { buildFormatRulesFromSnapshot } from "@/lib/engine/llm-contract";
import type { TradeState } from "./moves";
import { claimMoves, loadClaimsForUsername, type ClaimMoves } from "@/lib/decisions/emailed-claims";
import type { WaiverClaim } from "@/lib/email/trade-desk/waivers";
import { leagueUserNames } from "@/lib/email/trade-desk/lint";

/** Who rosters what in one league, so an emailed claim is shown only while it can still be made (claimStillOpen). */
export interface LeagueRosterState {
  leagueId: string;
  rosteredIds: string[];
  myPlayerIds: string[];
}

/** The page's own claims, waited for at most this long: a slow brief build must not cost the page its lineup card. */
const LIVE_CLAIMS_WAIT_MS = 10_000;

async function liveClaimsInTime(p: Promise<WaiverClaim[]> | undefined, logTag: string): Promise<WaiverClaim[]> {
  if (!p) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<WaiverClaim[]>((resolve) => {
    timer = setTimeout(() => {
      console.error(`[${logTag}:live-claims] not ready in`, LIVE_CLAIMS_WAIT_MS, "ms; the lineup reads the saved claims only");
      resolve([]);
    }, LIVE_CLAIMS_WAIT_MS);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

export async function loadLineupPanel(args: {
  username: string;
  season: string;
  week: number;
  now: Date;
  /** Pre-loaded kickoffs (offline renders); fetched from nflverse when absent. */
  schedule?: WeekSchedule | null;
  logTag: string;
  /** Read only this league (the per-league lineup page); the user must be in it. */
  onlyLeagueId?: string;
  /** The last brief's claim adds by league; read from the send ledger when absent (loadClaimsForUsername). */
  claimAdds?: Map<string, string[]>;
  /** Next-season claims the page beside this panel makes, for a league the ledger has none for (/home, league page). */
  liveClaims?: Promise<WaiverClaim[]>;
}): Promise<{ panel: LineupPanel; userNames: string[]; tradeStates: TradeState[]; rosterStates: LeagueRosterState[] } | { error: string }> {
  const su = await getUserByUsername(args.username);
  if (!su) return { error: "Sleeper user not found" };
  const [schedule, ledger] = await Promise.all([
    args.schedule ? Promise.resolve(args.schedule) : fetchNflSchedule(args.season, args.week),
    args.claimAdds ? new Map<string, ClaimMoves>([...args.claimAdds].map(([id, adds]) => [id, { adds, drops: [] }])) : loadClaimsForUsername(args.username, args.now),
  ]);
  if (!schedule) return { error: "NFL schedule unavailable" };
  let claims: Map<string, ClaimMoves> | null = null;
  const leagues: LeagueLineup[] = [];
  const skipped: LineupPanel["skipped"] = [];
  const userNames = new Set<string>();
  const tradeStates: TradeState[] = [];
  const rosterStates: LeagueRosterState[] = [];
  for (const lg of await getLeaguesForUser(su.user_id, args.season)) {
    if (args.onlyLeagueId && lg.league_id !== args.onlyLeagueId) continue;
    const name = lg.name.trim();
    userNames.add(name);
    try {
      const [rosters, users, matchupsByWeek] = await Promise.all([getRosters(lg.league_id), getLeagueUsers(lg.league_id), fetchSeasonMatchups(lg, args.week)]);
      for (const n of leagueUserNames(users)) userNames.add(n);
      const myRoster = rosters.find((r) => isRosterOwnedBy(r, su.user_id));
      rosterStates.push({
        leagueId: lg.league_id,
        rosteredIds: rosters.flatMap((r) => (r.players as string[] | undefined) ?? []),
        myPlayerIds: (myRoster?.players as string[] | undefined) ?? [],
      });
      // The simulator's one players map (#297): rostered plus every past
      // matchup player, so points allowed counts players since dropped and
      // the swing odds match the email, /home and the league page.
      const players = await loadSimPlayers({
        rosterPlayerIds: rosters.flatMap((r) => (r.players as string[] | undefined) ?? []),
        matchupsByWeek,
      });
      for (const p of players.values()) {
        const n = (p as Record<string, unknown>).full_name;
        if (typeof n === "string" && n) userNames.add(n);
      }
      const ps = playoffSettings(lg);
      // Fantasy playoff weeks: who is still playing comes from the bracket.
      let playoff = null;
      let playoffOdds: PlayoffTeamOdds | null = null;
      if (args.week >= ps.playoffWeekStart) {
        const mine = rosters.find((r) => isRosterOwnedBy(r, su.user_id));
        const { winners, losers } = await loadLiveBrackets({ league: lg, nflWeek: args.week, rosters, matchupsByWeek, now: args.now });
        playoff = mine
          ? playoffStatus({
              week: args.week,
              playoffWeekStart: ps.playoffWeekStart,
              roundType: Number((lg.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0),
              rosterId: mine.roster_id,
              winners,
              losers,
            })
          : null;
        // Title and game odds off the live bracket: the brief's loader and inputs (#324), so the two print the same numbers.
        if (mine && (playoff?.kind === "alive" || playoff?.kind === "bye")) {
          const po = await loadPlayoffOdds({ league: lg, rosters, firstUnplayedWeek: args.week, track: mine.roster_id, matchupsByWeek, playersMap: players, winners });
          playoffOdds = teamPlayoffOdds(po, { rosterId: mine.roster_id, aheadWeek: args.week });
        }
      }
      // The free agent a hole with no bench fit names: the brief's waiver
      // pool, so the email and the lineup page agree on the pickup. A failed
      // read names no free agent; the move still says "a free agent".
      let freeAgents: FreeAgentCandidate[] | undefined;
      // The scoring value seam, so a full roster's add names the brief's drop (#837).
      let playerValue: ((id: string) => number | undefined) | undefined;
      let starterReqs: ReturnType<typeof getHardStarterReqs> | undefined;
      let projectedOf: ((id: string) => ProjectedWeeks | null) | undefined;
      // Free agents' recent production (Sleeper weekly stats, scored with this league's scoring): only a player
      // with a role is named (design-qa on #332). A failed fetch is an unknown week, not a zero.
      // One scale with the season rate (league matchup points): Sleeper's lines scored with this league's
      // own scoring_settings (leagueStatPoints), not a default points field (Isaiah, 777., 2026-12-20).
      const scoring = lg.scoring_settings as Record<string, unknown> | undefined;
      // The drop gate's "will he play" read keeps reception points only (a 1-point threshold, scale-free).
      const rec = recOf(scoring);
      const statsByWeek = new Map<number, Map<string, number>>();
      for (let w = args.week - 1; w >= Math.max(1, args.week - RECENT_WEEKS); w--) statsByWeek.set(w, await fetchWeekPoints(args.season, w, scoring));
      // Sleeper's projection for this week feeds the start/sit math (PROJ_BLEND, backtest PR #467). An empty
      // or short map leaves the season rate alone; fetchWeekProjections logs the failed read.
      const projections = await fetchWeekProjections(args.season, args.week, scoring);
      try {
        const draftState = await resolveDraftState(lg.league_id, su.user_id);
        const ctx = await buildLeagueContext({ league: lg, rosters, users, draftState, mySleeperUserId: su.user_id });
        const tw = tradeWindow(buildFormatRulesFromSnapshot(ctx.snapshot), args.week);
        tradeStates.push({ leagueId: lg.league_id, leagueName: name, open: tw.open, deadlineWeek: tw.deadline_week });
        playerValue = (id) => ctx.pricedPool.playerValuesById[id];
        // The drop order's other inputs, read the way Coach reads them for me.drop_candidates (build-prompt.ts),
        // so Game Day's cut and Coach's agree (#837 design-qa).
        starterReqs = getHardStarterReqs(ctx.snapshot);
        projectedOf = await loadProjectedReader({ season: args.season, afterWeek: args.week - 1, rec }).catch((err) => {
          console.error(`[${args.logTag}:projections]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
          return undefined;
        });
        freeAgents = (await loadWaiverPool({ available: ctx.pricedPool.available, valueOf: playerValue })).pool;
      } catch (err) {
        console.error(`[${args.logTag}:free-agents]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
      claims ??= new Map([...claimMoves(await liveClaimsInTime(args.liveClaims, args.logTag)), ...ledger]);
      const res = buildLeagueLineup({
        freeAgents,
        playerValue,
        starterReqs,
        projectedOf,
        claimAdds: claims.get(lg.league_id)?.adds ?? [],
        claimDrops: claims.get(lg.league_id)?.drops ?? [],
        statsByWeek,
        projections,
        playoff,
        playoffOdds,
        input: { league: lg, rosters, users, matchupsByWeek },
        sleeperUserId: su.user_id,
        week: args.week,
        schedule,
        players,
        now: args.now,
        ...ps,
      });
      if ("skip" in res) skipped.push({ leagueName: name, reason: res.skip, settled: res.settled });
      else leagues.push(res);
    } catch (err) {
      console.error(`[${args.logTag}:league]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      skipped.push({ leagueName: name, reason: "could not load" });
    }
  }
  return { panel: { week: args.week, leagues, skipped }, userNames: [...userNames], tradeStates, rosterStates };
}
