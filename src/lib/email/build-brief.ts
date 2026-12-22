/**
 * Builds the weekly brief's per-league content for one Sleeper username.
 * The ONE path the send cron, the admin preview route and the offline
 * snapshot render use, so a preview shows exactly what the cron would
 * send. Every league the user is in is built; there is no league cap
 * (BUILD_SPEC PR 1: "Every league the user is in, no cap").
 */

import { getLeagueUsers, getLeaguesForUser, getRosters, getTransactions, getUserByUsername, getWinnersBracket } from "@/lib/sleeper";
import { onWaiversMap, waiverClearDays } from "@/lib/sleeper/waiver-clear";
import { playoffResult, playoffStatus, playoffStatusLine } from "@/lib/sleeper/playoff-status";
import { eliminatedFacts, eliminatedRead, offseasonDrops, playerFacts } from "@/lib/email/trade-desk/eliminated";
import type { SleeperLeague } from "@/lib/sleeper/schemas";
import { resolveDraftState } from "@/lib/sleeper/draft-state";
import { isUndraftedLeague } from "@/lib/sleeper/roster-ownership";
import { buildLeagueContext } from "@/lib/engine/league-context";
import { fetchSeasonMatchups, loadContendOrSellVerdict, loadSimPlayers, noReadNote, playoffSettings } from "@/lib/strategy/verdict/load";
import { loadPlayoffOdds, teamPlayoffOdds } from "@/lib/strategy/verdict/playoff-odds";
import { bracketSeeds } from "@/lib/strategy/verdict/bracket-sim";
import { loadLiveBrackets } from "@/lib/strategy/verdict/live-bracket";
import { lastCompletedWeek } from "@/lib/strategy/verdict/weeks";
import { buildLeagueWeek } from "@/lib/email/trade-desk/league-week";
import { buildFormatRulesFromSnapshot } from "@/lib/engine/llm-contract";
import { leagueMoveSwitches } from "@/lib/strategy/verdict/trade-window";
import type { DeskLeague, DeskOffseason, DeskPlayoff, LeagueKind } from "@/lib/email/trade-desk/model";
import { calcStanding } from "@/lib/strategy/standings";
import { draftSlotBasisFor, projectedDraftSlots, resolveRookieRounds } from "@/lib/players/future-picks";
import { isOffseasonType, seasonPhase } from "@/lib/strategy/verdict/season-phase";
import { buildLeagueCharacter, type LeagueCharacter } from "@/lib/decisions/character";
import { readChampionHistory } from "@/lib/strategy/posture/champion-history";
import { classifyRosterPosture, rosterValueRank } from "@/lib/strategy/posture/detect";
import { postureSeason } from "@/lib/strategy/posture/season";
import { buildPlanRead, type PlanRead } from "@/lib/strategy/posture/plan-read";
import { leaguePickFloor } from "@/lib/players/value-mode";
import { isBuildPlan } from "@/lib/strategy/posture/plan";
import { managerLabel } from "@/lib/coach/league-identity";
import type { TradeItem } from "@/lib/decisions/items";
import { callReceipt, checkedTradeCall, gradeGameDayCalls, lineupLookBack, scoresFinal, type GameDayCallRow } from "@/lib/email/trade-desk/look-back";
import { seasonPpg, shrinkPpg } from "@/lib/email/game-day/lineup";
import type { DeskLookBack } from "@/lib/email/trade-desk/model";
import { resolvePlayers } from "@/lib/players/cache";
import { getHardStarterReqs } from "@/lib/engine/roster-fit";
import { classifyLeagueBuilds, type TeamBuild } from "@/lib/strategy/build/classify";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import { kickoffLookup, waiverClaims, type ClaimHold, type WaiverClaim } from "@/lib/email/trade-desk/waivers";
import { loadProjectedReader, recentProductionReader } from "@/lib/players/recent-production";
import { loadWaiverPool } from "@/lib/email/trade-desk/waiver-pool";
import { fetchNflSchedule } from "@/lib/email/game-day/schedule";
import type { SleeperPlayer } from "@/lib/sleeper/schemas";
import { titleField, isOneSeasonKind, type TitleField } from "@/lib/strategy/posture/season-plan";

export function leagueKind(lg: SleeperLeague): LeagueKind {
  const s = (lg.settings ?? {}) as Record<string, unknown>;
  if (s.best_ball === 1) return "best_ball";
  return s.type === 2 ? "dynasty" : s.type === 1 ? "keeper" : "redraft";
}

/**
 * True when the league resets after this season (redraft or best ball), so a
 * multi-year read (posture, future capital, a dynasty trade value) has nothing
 * to act on. The one format read the league page passes down (issue #596).
 */
export function isThisSeasonOnly(lg: SleeperLeague): boolean {
  const k = leagueKind(lg);
  return k === "redraft" || k === "best_ball";
}

/** The row for a league with no team yet (isUndraftedLeague): the week table, /home and the offseason brief print it. */
export const UNDRAFTED_NOTE = "The league has not drafted, so there is no team to read.";

export interface BriefBuild {
  leagues: DeskLeague[];
  /** Latest week with final scores, the same across leagues (lastCompletedWeek). */
  resultsWeek: number;
}

export async function buildBriefLeagues(args: {
  username: string;
  season: string;
  nflWeek: number;
  seasonType: string;
  /** Tag for error logs (cron vs preview). */
  logTag: string;
  now?: Date;
  /** Also read each team's character (posture, rooms, top rival) for /home. Off for the email. */
  withCharacter?: boolean;
  /** Trades the previous brief emailed this user, checked in the look-back (loadPreviousEmailedTrades). */
  lastCalls?: TradeItem[];
  /** Game-day calls emailed last week (loadPreviousGameDayCalls), graded in the look-back. */
  lastGameDayCalls?: GameDayCallRow[];
}): Promise<BriefBuild> {
  // One clock for the whole build: the results week, the verdict and every Age watch read it (#908).
  const now = args.now ?? new Date();
  const leagues: DeskLeague[] = [];
  // Each league reads its OWN finished week (a mid-week brief can see one league's
  // week final and another's not yet); the brief's header week is the one every
  // read league has finished (#383 review: the last league's week overwrote it).
  const leagueWeeks: number[] = [];
  // NFL teams playing in a week (one schedule fetch per week): a seller line's target must play this week.
  const schedules = new Map<number, ReturnType<typeof fetchNflSchedule>>();
  const scheduleFor = (week: number) => {
    if (!schedules.has(week)) schedules.set(week, fetchNflSchedule(args.season, week));
    return schedules.get(week)!;
  };
  const playingTeamsFor = (week: number) => scheduleFor(week).then((s) => (s ? new Set(s.byTeam.keys()) : null));
  const su = await getUserByUsername(args.username);
  if (!su) return { leagues, resultsWeek: args.nflWeek - 1 };
  const all = await getLeaguesForUser(su.user_id, args.season);
  for (const lg of all) {
    const base = { leagueId: lg.league_id, leagueName: lg.name.trim(), kind: leagueKind(lg) };
    try {
      const [rosters, users, draftState, matchupsByWeek] = await Promise.all([
        getRosters(lg.league_id),
        getLeagueUsers(lg.league_id),
        resolveDraftState(lg.league_id, su.user_id),
        fetchSeasonMatchups(lg, args.seasonType === "regular" ? args.nflWeek : null),
      ]);
      // No team exists yet, so there is no week, bracket or plan to read: one honest row (#1059).
      if (isUndraftedLeague(lg, rosters)) {
        leagues.push({ ...base, verdict: null, week: null, note: UNDRAFTED_NOTE, undrafted: true });
        continue;
      }
      const resultsWeek = lastCompletedWeek({ nflWeek: args.nflWeek, matchupsByWeek, now });
      leagueWeeks.push(resultsWeek);
      // One read per league: the waiver gate and the bracket line judge the same bracket (#1029).
      let bracketsOnce: ReturnType<typeof loadLiveBrackets> | null = null;
      const liveBrackets = () => (bracketsOnce ??= loadLiveBrackets({ league: lg, nflWeek: args.nflWeek, rosters, matchupsByWeek, now }));
      const ctx = await buildLeagueContext({ league: lg, rosters, users, draftState, mySleeperUserId: su.user_id });
      // One players map for the verdict and the league week (#297): rostered
      // plus every past matchup player, so both print the page's odds.
      const players = await loadSimPlayers({ rosterPlayerIds: ctx.snapshot.rosters.flatMap((r) => r.player_ids), matchupsByWeek });
      const res = await loadContendOrSellVerdict({
        league: lg,
        snapshot: ctx.snapshot,
        nflWeek: args.nflWeek,
        seasonType: args.seasonType,
        playerValuesById: ctx.pricedPool.playerValuesById,
        playersMap: players,
        matchupsByWeek,
        resultsWeek,
        now,
      });
      const { playoffWeekStart, playoffTeams, medianGame } = playoffSettings(lg);
      // One trade window per league, read from its own rules and not from the verdict, which stands
      // down in the fantasy playoffs (#587). The week's labels and the plan card both read it.
      // After the regular season the window comes from the season type, not the week (season-phase.ts, #264).
      const leagueTradeWindow = seasonPhase({ seasonType: args.seasonType, nflWeek: args.nflWeek, rules: buildFormatRulesFromSnapshot(ctx.snapshot) }).window;
      // Count only, once per league per brief: a best-ball league with trades on is the case #410 opened (no user data).
      if (buildFormatRulesFromSnapshot(ctx.snapshot).best_ball && !leagueMoveSwitches(buildFormatRulesFromSnapshot(ctx.snapshot)).tradesOff) console.info("[trade-window] best ball with trades on", lg.league_id);
      const resultRows = matchupsByWeek[resultsWeek] ?? [];
      // Built after the plan (below), so a seller line never offers a build plan's young core (design-qa #438).
      const weekFor = async (protectedIds: Set<string>) =>
        args.seasonType === "regular" && resultsWeek >= 1 && resultsWeek < playoffWeekStart
          ? buildLeagueWeek({
              rosters: ctx.snapshot.rosters.map((r) => ({
                roster_id: r.roster_id,
                manager: managerLabel(r),
                is_me: r.is_me,
                player_ids: r.player_ids,
                starters: resultRows.find((m) => m.roster_id === r.roster_id)?.starters ?? [],
                // The lineup set for the week ahead (falling back to Sleeper's roster starters): what an offer
                // may take from the bench and what "he would start over your X" compares against (#331 review:
                // the finished week's lineup put starters on the trade block).
                lineup: [
                  (matchupsByWeek[resultsWeek + 1] ?? []).find((m) => m.roster_id === r.roster_id)?.starters,
                  rosters.find((x) => x.roster_id === r.roster_id)?.starters as string[] | undefined,
                ].find((s): s is string[] => Array.isArray(s) && s.length > 0),
              })),
              matchupsByWeek,
              resultsWeek,
              playoffWeekStart,
              playoffTeams,
              medianGame,
              bestBall: base.kind === "best_ball",
              // For-you labels only where a trade is possible (canonical window).
              tradeOpen: leagueTradeWindow.open,
              players,
              valueById: ctx.pricedPool.playerValuesById,
              leagueType: ctx.snapshot.league_type,
              protectedIds,
              playingTeams: await playingTeamsFor(resultsWeek + 1),
            })
          : null;
      let lookBack: DeskLookBack | null = null;
      try {
        const me = ctx.snapshot.rosters.find((r) => r.is_me);
        const myResultRow = me ? resultRows.find((m) => m.roster_id === me.roster_id) : undefined;
        // OR18 (#316): grade only on final scores. A league whose results week is not final yet gets no
        // look-back (never a "not final" line); the tag opens an incident so a Tuesday send never hides it.
        let finalRead: ReturnType<typeof scoresFinal> = { final: true };
        if (me && resultRows.length) {
          const teamPlayers = await resolvePlayers((myResultRow?.starters ?? []).filter((id) => id && id !== "0"));
          finalRead = scoresFinal({
            myRow: myResultRow,
            schedule: await scheduleFor(resultsWeek),
            teamOf: (id) => (teamPlayers.get(id) as { team?: string | null } | undefined)?.team ?? null,
            now,
          });
          if (!finalRead.final) console.error("[lookback:not-final]", lg.league_id, `week ${resultsWeek}`, finalRead.reason);
        }
        if (me && resultRows.length && finalRead.final) {
          // Its own map: the results week can name a player dropped since. The
          // shared map stays roster-only so the odds match the page (surface parity).
          const lbPlayers = await resolvePlayers([...new Set([...ctx.snapshot.rosters.flatMap((r) => r.player_ids), ...resultRows.flatMap((m) => m.players ?? [])])]);
          const nameOf = (id: string) => {
            const p = lbPlayers.get(id) as { full_name?: string; first_name?: string; last_name?: string } | undefined;
            return p?.full_name ?? ([p?.first_name, p?.last_name].filter(Boolean).join(" ") || id);
          };
          const lineup = lineupLookBack({
            rosterPositions: lg.roster_positions,
            rows: resultRows,
            myRosterId: me.roster_id,
            players: lbPlayers,
            bestBall: base.kind === "best_ball",
            nameOf,
            history: Object.entries(matchupsByWeek)
              .filter(([w]) => Number(w) < resultsWeek)
              .flatMap(([, rows]) => (rows ?? []).filter((r) => r.roster_id === me.roster_id)),
          });
          const myRow = resultRows.find((m) => m.roster_id === me.roster_id);
          const calls = (args.lastCalls ?? [])
            .filter((i) => i.league_id === lg.league_id)
            .map((item) => callReceipt({ item, leagueName: base.leagueName, myPlayerIds: me.player_ids, myRow, nameOf }))
            .filter((c): c is NonNullable<typeof c> => c != null);
          const gd = gradeGameDayCalls({
            rows: args.lastGameDayCalls ?? [], week: resultsWeek, leagueId: lg.league_id, leagueName: base.leagueName, myRow, lineup,
            ppgOf: (id, pos) => {
              const g = seasonPpg(matchupsByWeek as Record<number, typeof resultRows>, me.roster_id, id, resultsWeek);
              return pos ? shrinkPpg(pos, g.games, g.raw) : null;
            },
          });
          lookBack = { lineup, calls, checked: [...gd.checked, ...calls.map(checkedTradeCall)], notGraded: gd.notGraded };
        }
      } catch (err) {
        console.error(`[${args.logTag}:look-back]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
      // Waiver pickups ("Worth claiming"): skipped where the league turns adds off (best ball does not imply it, #410),
      // and a finished season has no waivers worth naming.
      let waivers: WaiverClaim[] = [];
      const waiverHolds: ClaimHold[] = [];
      let waiversChecked = false;
      const addsOff = leagueMoveSwitches(buildFormatRulesFromSnapshot(ctx.snapshot)).addsOff;
      let seasonDone = false;
      try {
        const me = ctx.snapshot.rosters.find((r) => r.is_me);
        const eliminated = res.ok && res.verdict.odds.playoff_pct < 0.02 && base.kind === "redraft";
        if (me && !addsOff && args.seasonType === "regular" && !eliminated) {
          const valueOf = (id: string): number | undefined => ctx.pricedPool.playerValuesById[id];
          const { pool, fact } = await loadWaiverPool({ available: ctx.pricedPool.available, valueOf, extraIds: me.player_ids });
          // In the fantasy playoffs, a week with no title game (bye, out, consolation) gets no this-week lineup call.
          let thisWeekCounts = true;
          let forWeek: number | null = null;
          if (resultsWeek + 1 >= playoffWeekStart) {
            const { winners, losers } = await liveBrackets();
            const roundType = Number((lg.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
            const st = playoffStatus({ playoffWeekStart, roundType, rosterId: me.roster_id, winners, losers, week: resultsWeek + 1 });
            thisWeekCounts = st.kind === "alive" || st.kind === "unknown";
            // A one-season league (redraft or best ball) out of the title race has nothing left to build: no claim,
            // not even a stash (#410 design QA: a consolation best-ball league topped the brief with an add).
            if (isOneSeasonKind(base.kind) && (st.kind === "consolation" || st.kind === "eliminated" || st.kind === "champion")) seasonDone = true;
            // A bye checks waivers for the next game's week (#818: "say the check is for week 16").
            if (st.kind === "bye" && st.next) forWeek = st.next.week;
          }
          const projectedOf = await loadProjectedReader({
            season: args.season,
            afterWeek: resultsWeek,
            rec: Number((lg.scoring_settings as Record<string, unknown> | undefined)?.rec ?? 0),
          });
          const claimsFrom = (avail: typeof pool, holds: ClaimHold[]) => waiverClaims({
            leagueId: lg.league_id,
            leagueName: base.leagueName,
            settings: lg.settings as Record<string, unknown> | undefined,
            myPlayerIds: me.player_ids,
            reserveIds: me.reserve_player_ids ?? [],
            taxiIds: me.taxi_player_ids ?? [],
            starterReqs: getHardStarterReqs(ctx.snapshot),
            startable: me.startable_counts,
            available: avail,
            facts: fact,
            valueOf,
            rosterSpots: Array.isArray(lg.roster_positions) ? lg.roster_positions.length : null,
            // The same recent weeks the seller line reads, so a veteran who lost his job is the drop.
            recentOf: recentProductionReader({ matchupsByWeek, throughWeek: resultsWeek }),
            // Sleeper's projections for the next weeks: who will not score (season-ending IR, lost job).
            projectedOf,
            // This season's rate on this roster for the week ahead: the lineup panel's read, so a claim's
            // expected points equal the lineup row's for the same player (OR39, #860).
            ppgOf: (id, pos) => {
              const g = seasonPpg(matchupsByWeek as Parameters<typeof seasonPpg>[0], me.roster_id, id, resultsWeek + 1);
              return shrinkPpg(pos, g.games, g.raw);
            },
            onHold: (h) => holds.push(h),
            lineupIds: me.starter_player_ids ?? [],
            thisWeekCounts,
            forWeek,
            rosterPositions: Array.isArray(lg.roster_positions) ? (lg.roster_positions as string[]) : null,
          });
          // A player dropped inside waiver_clear_days is still on waivers after the run (#849): read the drops of the
          // last two legs, mark each claim on him, and never make a this-week lineup claim on a player who clears after his game.
          let onWaivers = new Map<string, { at: string; label: string }>();
          const clearDays = waiverClearDays(lg.settings as Record<string, unknown> | undefined);
          if (clearDays) {
            try {
              const legs = [resultsWeek, resultsWeek + 1].filter((w) => w > 0);
              const tx = (await Promise.all(legs.map((w) => getTransactions(lg.league_id, w)))).flat();
              onWaivers = onWaiversMap({ transactions: tx, clearDays, now });
            } catch (err) {
              console.error(`[${args.logTag}:waiver-clear]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
            }
          }
          // Each add's kickoff in the week the claim is for: after the waiver run the add's by-when (#796).
          const kickoffOf = kickoffLookup(await scheduleFor(resultsWeek + 1));
          const mark = (cs: WaiverClaim[]) => cs.map((c) => ({ ...c, addKickoff: c.add.team ? kickoffOf(c.add.team) : null, onWaiversUntil: onWaivers.get(c.add.id) ?? null }));
          const lateForLineup = (c: WaiverClaim) =>
            !!c.onWaiversUntil && !!c.addKickoff && Date.parse(c.onWaiversUntil.at) > Date.parse(c.addKickoff.at) && (c.reasonKind === "empty_slot" || (c.reasonKind === "thin" && c.startsThisWeek === true));
          let holds: ClaimHold[] = [];
          // Re-run until no lineup claim names a player who clears after his game: the next free agent at the
          // emptied position can clear late too (design-qa on #956, Dynasty Disasters TE). Each pass blocks at
          // least one more player, so the loop ends; the cap is the pool size.
          // A finished one-season league (#410) gets no claims and no checked line.
          if (!seasonDone) {
            const blocked = new Set<string>();
            waivers = mark(claimsFrom(pool, holds));
            for (let pass = 0; pass < pool.length; pass++) {
              const late = waivers.filter(lateForLineup).map((c) => c.add.id).filter((id) => !blocked.has(id));
              if (!late.length) break;
              for (const id of late) blocked.add(id);
              holds = [];
              waivers = mark(claimsFrom(pool.filter((p) => !blocked.has(p.id)), holds));
            }
            waiverHolds.push(...holds);
          }
          waiversChecked = !seasonDone;
        }
      } catch (err) {
        console.error(`[${args.logTag}:waivers]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
      // Fantasy playoffs: when the week ahead is a bracket week, say where this
      // team stands in the bracket (and how its last playoff game went) in
      // place of the season odds (#238; design-qa PR #241).
      // The engine's reason goes to the log; the reader gets a plain fact (#883).
      const hasMyRoster = ctx.snapshot.rosters.some((r) => r.is_me);
      // A commissioner with no team is a normal Sleeper state: a warning, not an incident (design-qa on #895).
      if (!hasMyRoster) console.warn(`[${args.logTag}:no-roster]`, lg.league_id, "Sleeper lists the reader in this league but no roster is theirs");
      let note: string | undefined = res.ok
        ? undefined
        : (noReadNote({ hasMyRoster, totalTeams: ctx.snapshot.total_teams, nflWeek: args.nflWeek, seasonType: args.seasonType, playoffWeekStart, resultsWeek }) ?? undefined);
      let playoff: DeskPlayoff | null = null;
      let field: TitleField | null = null;
      if (args.seasonType === "regular" && resultsWeek + 1 >= playoffWeekStart) {
        const me = ctx.snapshot.rosters.find((r) => r.is_me);
        if (me) {
          const roundType = Number((lg.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
          const played = resultsWeek >= playoffWeekStart;
          const { winners, losers } = await liveBrackets();
          const rows = played ? (matchupsByWeek[resultsWeek] ?? []) : [];
          const bracket = { playoffWeekStart, roundType, rosterId: me.roster_id, winners, losers };
          const st = playoffStatus({ ...bracket, week: resultsWeek + 1 });
          const opp = st.opponentRosterId != null ? ctx.snapshot.rosters.find((r) => r.roster_id === st.opponentRosterId) : undefined;
          const oppLabel = opp ? managerLabel(opp) : null;
          let line = playoffStatusLine(st, oppLabel);
          let eliminated: DeskPlayoff["eliminated"] = null;
          if (st.kind === "eliminated") {
            // Out of the bracket: next season's read, never "nothing to set" (#265).
            // The model adds the date trades reopen (withReopenDate).
            const facts = eliminatedFacts({
              kind: base.kind,
              snap: ctx.snapshot,
              week: resultsWeek + 1,
              valueOf: (id) => ctx.pricedPool.playerValuesById[id],
              playerOf: (id) => playerFacts(players.get(id)),
              now,
            });
            const read = eliminatedRead({ ...facts, kind: base.kind, reopenLabel: null });
            line = read.line;
            eliminated = { ...facts, hold: read.hold, when: read.when };
          }
          // Title odds from the live bracket (title_odds@v3, #324): the same
          // loader every surface reads in the playoffs. A declined sim keeps
          // the bracket line alone; it never prints a guessed number.
          const po = await loadPlayoffOdds({
            league: lg,
            rosters,
            firstUnplayedWeek: resultsWeek + 1,
            track: me.roster_id,
            matchupsByWeek,
            playersMap: players,
            winners,
          });
          const odds = teamPlayoffOdds(po, { rosterId: me.roster_id, aheadWeek: resultsWeek + 1 });
          if (po.ok && odds?.alive) {
            // The title field in the bracket: every other team still alive, from the same sim run (title_odds@v3).
            field = titleField({
              myTitlePct: odds.title_pct,
              others: ctx.snapshot.rosters
                .filter((r) => r.roster_id !== me.roster_id && po.odds[r.roster_id])
                .map((r) => ({ label: managerLabel(r), title_pct: po.odds[r.roster_id].title_pct, alive: po.odds[r.roster_id].alive })),
            });
          }
          const game = st.kind === "alive" || st.kind === "bye" || st.kind === "consolation" ? { line: playoffStatusLine(st, oppLabel), win_pct: odds?.game_win_pct ?? null } : null;
          playoff = { status: st, line, game, seed: bracketSeeds(rosters)[me.roster_id] ?? null, opponent: oppLabel, result: played ? playoffResult({ ...bracket, week: resultsWeek, rows }) : null, eliminated, odds };
          note = line;
        }
      }
      let builds: TeamBuild[] = [];
      try {
        builds = classifyLeagueBuilds({
          snap: ctx.snapshot,
          valueOf: (id) => ctx.pricedPool.playerValuesById[id],
          playerOf: (id) => {
            const p = players.get(id) as { full_name?: string; first_name?: string; last_name?: string; age?: number } | undefined;
            if (!p) return null;
            return { name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "), position: playerPosition(p as Parameters<typeof playerPosition>[0]), age: typeof p.age === "number" ? p.age : null };
          },
        });
      } catch (err) {
        console.error(`[${args.logTag}:builds]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
      let character: LeagueCharacter | null = null;
      let plan: PlanRead | null = null;
      const planKind = base.kind === "dynasty" || base.kind === "keeper";
      // Dynasty and keeper teams always get a plan (the brief's "Your dynasty plans"); /home also wants the character.
      if (args.withCharacter || planKind) {
        try {
          const kind = base.kind;
          const championHistory = planKind
            ? await readChampionHistory({ leagueId: lg.league_id, userOwnerId: su.user_id }).catch((err) => {
                console.error(`[${args.logTag}:champion-history]`, lg.league_id, err instanceof Error ? err.message : err);
                return null;
              })
            : null;
          const mineRoster = ctx.snapshot.rosters.find((r) => r.is_me);
          const valueOf = (id: string) => ctx.pricedPool.playerValuesById[id];
          const valueRank = mineRoster ? rosterValueRank({ snap: ctx.snapshot, rosterId: mineRoster.roster_id, valueOf }) : null;
          const posture =
            planKind && mineRoster
              ? classifyRosterPosture({ snap: ctx.snapshot, myRosterId: mineRoster.roster_id, myCurrentValueRank: valueRank, totalTeams: ctx.snapshot.total_teams, championHistory, season: postureSeason({ verdict: res.ok ? res.verdict : null, teams: ctx.snapshot.total_teams, bracket: playoff?.status ?? null, bracketTitlePct: playoff?.odds?.title_pct ?? null }) })
              : null;
          character = buildLeagueCharacter({
            kind,
            snap: ctx.snapshot,
            ranked: ctx.ranked,
            valuesById: ctx.pricedPool.playerValuesById,
            nameOf: (id) => {
              const p = players.get(id) as { full_name?: string; first_name?: string; last_name?: string; position?: string } | undefined;
              if (!p) return null;
              return { name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "), position: p.position ?? null };
            },
            verdict: res.ok ? res.verdict : null,
            championHistory,
            bracket: playoff?.status ?? null,
            bracketTitlePct: playoff?.odds?.title_pct ?? null,
            bracketGame: playoff ? playoff.game : null,
            posture,
            build: builds.find((b) => b.isMe) ?? null,
          });
          if (posture) {
            // The sell list's floor: the cheapest pick this league can trade, on the same scale (#988).
            const pickFloor = await leaguePickFloor({
              snap: { ...ctx.snapshot, rounds: resolveRookieRounds(ctx.snapshot.draft.rounds) },
              leagueId: lg.league_id,
              scoredById: ctx.pricedPool.playerValuesById,
              logTag: args.logTag,
            });
            plan = buildPlanRead({
              snap: ctx.snapshot,
              posture,
              valueRank,
              championHistory,
              matchupsAhead: matchupsByWeek[resultsWeek + 1] ?? null,
              playerOf: (id) => {
                const p = players.get(id) as { full_name?: string; first_name?: string; last_name?: string; position?: string; age?: number } | undefined;
                if (!p) return null;
                const position = playerPosition(p as Parameters<typeof playerPosition>[0]);
                return { name: p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" "), position, age: typeof p.age === "number" ? p.age : null };
              },
              valueOf,
              rooms: character ? { strongest: character.strongest, weakest: character.weakest } : null,
              odds: res.ok ? { me: res.verdict.odds, league: res.verdict.league_odds } : null,
              pickFloor,
            });
          }
        } catch (err) {
          console.error(`[${args.logTag}:character]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        }
      }
      // After the regular season (issue #264): how the season ended and next season's facts.
      let offseason: DeskOffseason | null = null;
      if (isOffseasonType(args.seasonType)) {
        try {
          offseason = await offseasonFacts({
            kind: base.kind,
            snap: ctx.snapshot,
            rosters,
            winners: await getWinnersBracket(lg.league_id),
            tradesOpen: leagueTradeWindow.open,
            plan,
            valueOf: (id) => ctx.pricedPool.playerValuesById[id],
            playerOf: (id) => playerFacts(players.get(id)),
            now,
          });
        } catch (err) {
          console.error(`[${args.logTag}:offseason]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        }
      }
      const protectedIds = new Set(plan && isBuildPlan(plan.category) ? plan.keep.map((p) => p.id).filter((id): id is string => !!id) : []);
      const week = await weekFor(protectedIds);
      leagues.push({
        ...base,
        verdict: res.ok ? res.verdict : null,
        week,
        note,
        character: args.withCharacter ? character : null,
        plan,
        builds,
        playoffRules: planKind ? ((t) => ({ playoffWeekStart, playoffTeams, playoffRoundType: typeof t === "number" ? t : 0 }))((lg.settings as Record<string, unknown> | undefined)?.playoff_round_type) : null,
        playoff,
        tradeWindow: leagueTradeWindow,
        // Before the playoffs: the season sim's title odds (the verdict's one run, title_odds@v2).
        titleField:
          field ??
          (res.ok && !playoff
            ? ((me) =>
                me
                  ? titleField({
                      myTitlePct: res.verdict.odds.title_pct,
                      others: ctx.snapshot.rosters
                        .filter((r) => r.roster_id !== me.roster_id && res.verdict.league_odds[r.roster_id])
                        .map((r) => ({ label: managerLabel(r), title_pct: res.verdict.league_odds[r.roster_id].title_pct })),
                    })
                  : null)(ctx.snapshot.rosters.find((r) => r.is_me))
            : null),
        lookBack,
        waivers,
        waiverHolds,
        waiversChecked,
        addsOff,
        rosteredIds: ctx.snapshot.rosters.flatMap((r) => r.player_ids),
        offseason,
        playersByManager: Object.fromEntries(ctx.snapshot.rosters.map((r) => [managerLabel(r), [...r.player_ids, ...(r.reserve_player_ids ?? []), ...(r.taxi_player_ids ?? [])]])),
        myPlayerIds: ((m) => (m ? [...m.player_ids, ...(m.reserve_player_ids ?? []), ...(m.taxi_player_ids ?? [])] : undefined))(ctx.snapshot.rosters.find((r) => r.is_me)),
      });
    } catch (err) {
      console.error(`[${args.logTag}:league]`, lg.league_id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      // A league that failed to build is still explained, never silently dropped.
      leagues.push({ ...base, verdict: null, week: null, note: "Could not load this league this week." });
    }
  }
  return { leagues, resultsWeek: briefResultsWeek(leagueWeeks, args.nflWeek, args.logTag) };
}

/**
 * The brief's header week: the latest week EVERY read league has finished
 * (the minimum), so "Week N is in" is true of each league. A split logs a
 * tagged line (opens an incident) instead of silently picking one league's week.
 */
export function briefResultsWeek(leagueWeeks: number[], nflWeek: number, logTag = "brief"): number {
  if (!leagueWeeks.length) return nflWeek - 1;
  const lo = Math.min(...leagueWeeks);
  if (Math.max(...leagueWeeks) !== lo) console.error(`[${logTag}:results-week-split]`, `leagues finished different weeks: ${[...new Set(leagueWeeks)].join(", ")}; header uses week ${lo}`);
  return lo;
}

/**
 * One league's offseason facts (issue #264), every number from a canonical:
 * the record and place from the standings sort, the champion from the
 * Sleeper winners bracket (the p 1 game), the veterans to shop from
 * offseasonDrops, trades from tradeWindow with no NFL week, and the user's
 * own next 1st with its slot on the league's basis (projectedDraftSlots).
 */
export async function offseasonFacts(args: {
  kind: LeagueKind;
  snap: Awaited<ReturnType<typeof buildLeagueContext>>["snapshot"];
  rosters: Array<{ roster_id: number; settings?: Record<string, unknown> | null }>;
  winners: Array<{ p?: number | null; w?: number | null; r?: number | null }>;
  /** The league's trade window in this phase (season-phase.ts). */
  tradesOpen: boolean;
  plan: PlanRead | null;
  valueOf: (id: string) => number | undefined;
  playerOf: (id: string) => { name: string; position: string | null; age: number | null } | null;
  now: Date;
}): Promise<DeskOffseason> {
  const me = args.snap.rosters.find((r) => r.is_me) ?? null;
  const played = me != null && me.wins + me.losses + me.ties > 0;
  const standing = me && played ? calcStanding(args.rosters, me.roster_id) : null;
  const final = args.winners.filter((m) => m.p === 1 && typeof m.w === "number").sort((a, b) => (b.r ?? 0) - (a.r ?? 0))[0];
  const champRoster = final ? args.snap.rosters.find((r) => r.roster_id === final.w) : undefined;
  const slots = projectedDraftSlots(args.snap.rosters, draftSlotBasisFor(args.snap));
  const own = args.plan?.ownNextFirst ?? null;
  return {
    record: me && played ? `${me.wins}-${me.losses}${me.ties ? `-${me.ties}` : ""}` : null,
    standing: standing?.rank ?? null,
    teams: args.snap.total_teams,
    champion: champRoster ? { label: managerLabel(champRoster), isMe: champRoster.is_me } : null,
    drops: me ? offseasonDrops({ kind: args.kind, playerIds: me.player_ids, valueOf: args.valueOf, playerOf: args.playerOf, now: args.now }) : [],
    tradesOpen: args.tradesOpen,
    ownFirst: own && me ? { season: own.season, holder: own.holder, slot: slots?.get(me.roster_id) ?? null } : null,
  };
}

/** Greeting name: never anything that looks like an email address. */
export function briefOwnerName(displayName: string | null | undefined, username: string | null | undefined): string {
  return [displayName, username].find((n): n is string => !!n && !n.includes("@")) ?? "";
}
