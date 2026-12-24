/**
 * Build a list of InflectionContexts for the user's roster players
 * directly from a LeagueSnapshot. Used by the hub server component
 * to surface bifurcations without going through assembleContext
 * (which is designed for LLM context assembly and re-fetches).
 */

import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import { humanize, nflRoomContextOrNone, type HumanPlayer } from "@/lib/players/cache";
import type { SleeperPlayer } from "@/lib/sleeper/schemas";
import type { PlayerSeasonStats } from "@/lib/players/season-stats";
import { resolveInflections } from "./index";
import { getRealisticStarterMax } from "@/lib/engine/roster-fit";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import { getPlayerSignalsMap, getTeamSignalsMap } from "@/lib/players/player-signals";
import { getPlayerHealthMap } from "@/lib/players/player-health";
import {
  resolveEnrichedPlayers,
  type EnrichedPlayerOptions,
} from "@/lib/players/enriched-player";
import type { InflectionContext } from "./types";
import {
  buildRookieSeason,
  gamesLeftThisSeason,
  weeksLeftThisSeason,
  startableLines,
  type StartableLine,
  rookieReadsInSeason,
  type SeasonClock,
} from "./rookie-season";

export async function buildInflectionsFromSnapshot(args: {
  snap: LeagueSnapshot;
  playersMap: Map<string, SleeperPlayer>;
  // Prior-season + season-before usage maps (Sleeper /stats, keyed by
  // Sleeper player_id). When supplied, the inflection model's
  // workload-trend signal fires off real carries/targets instead of
  // rendering data_missing. Optional so callers without stats (or the
  // deferred decision pipeline) degrade gracefully.
  prevSeasonStats?: Map<string, PlayerSeasonStats>;
  prevPrevSeasonStats?: Map<string, PlayerSeasonStats>;
  // Career carries + targets per Sleeper player_id (getCareerUsage).
  // Feeds the RB mileage signal + the >=1500-carry cliff trigger. When
  // absent, the mileage signal renders data_missing (graceful).
  careerUsage?: Map<string, { carries: number; targets: number }>;
  // NFL overall draft pick per Sleeper player_id, from
  // `player_signals.draft_pick_no` via the canonical `getDraftPickMap`.
  // Lights up the rookie-debut card's "Draft capital" signal (Phase 3b);
  // null entries degrade gracefully to data_missing.
  draftPickByPlayerId?: Map<string, number>;
  // This season's stats (Sleeper /stats, season to date) and the NFL clock.
  // Once the regular season is under way, rookie cards lead with what the
  // rookie has done instead of the preseason odds (issue #650).
  currentSeasonStats?: Map<string, PlayerSeasonStats>;
  seasonClock?: SeasonClock | null;
  // Redraft or best ball (isThisSeasonOnly). Once the season is under way,
  // a career aging-cliff card informs no decision in a league that resets,
  // so those windows are dropped; rookie cards (this season's read) stay
  // (issue #770, same class as #596).
  thisSeasonOnly?: boolean;
  // Optional pre-fetched canonical maps. The resolver itself short-
  // circuits to the 24h cache in production; tests pass empty Maps
  // to avoid the Supabase env-var requirement.
  playerSignalsMap?: EnrichedPlayerOptions["playerSignalsMap"];
  teamSignalsMap?: EnrichedPlayerOptions["teamSignalsMap"];
  playerHealthMap?: EnrichedPlayerOptions["playerHealthMap"];
}): Promise<InflectionContext[]> {
  const {
    snap,
    playersMap,
    prevSeasonStats,
    prevPrevSeasonStats,
    careerUsage,
    draftPickByPlayerId,
    currentSeasonStats,
    seasonClock,
    thisSeasonOnly,
    playerSignalsMap,
    teamSignalsMap,
    playerHealthMap,
  } = args;
  const scoring = scoringLabelOf(snap);
  // Rookies on any roster in this league, by position: the peer group for
  // the "rank among rookies" line.
  const rookiePeers = new Map<string, Array<{ player_id: string; stats: PlayerSeasonStats | undefined }>>();
  for (const r of snap.rosters) {
    for (const id of r.player_ids ?? []) {
      const sp = playersMap.get(id);
      if (!sp || sp.years_exp !== 0) continue;
      const pos = (sp.position ?? "").toUpperCase();
      const list = rookiePeers.get(pos) ?? [];
      list.push({ player_id: id, stats: currentSeasonStats?.get(id) });
      rookiePeers.set(pos, list);
    }
  }
  const myRoster = snap.rosters.find((r) => r.is_me);
  if (!myRoster) return [];
  // The startable line at each position: a rookie's breakout is measured
  // against a starter's output in this league, not only against rookies.
  const lines = leagueStartableLines({ snap, playersMap, statsById: currentSeasonStats, scoring });
  // His NFL team's games so far: the most games any rostered player on that
  // team has played (a rookie's share of them scales his games left).
  const teamGames = new Map<string, number>();
  for (const r of snap.rosters) {
    for (const id of r.player_ids ?? []) {
      const team = playersMap.get(id)?.team;
      const gp = currentSeasonStats?.get(id)?.games_played ?? 0;
      if (team && gp > (teamGames.get(team) ?? 0)) teamGames.set(team, gp);
    }
  }

  // League-wide rostered humans become the resolver's roster context
  // (drives same-team-same-position for successor / position-room
  // signals: a rookie RB on the same NFL team but on another fantasy
  // roster is still a successor signal).
  const allHumans: HumanPlayer[] = [];
  for (const r of snap.rosters) {
    for (const id of r.player_ids ?? []) {
      const sp = playersMap.get(id);
      if (sp) allHumans.push(humanize(sp));
    }
  }

  // Resolve the user's roster through the canonical EnrichedPlayer
  // pipeline. The resolver builds inflection_inputs with the full
  // 10-arg payload (prev-season usage + opportunity + career mileage +
  // draft capital + compounding-news), closing the audit's Leak 4.
  // When the caller did not provide a draftPickByPlayerId, default to
  // an empty map so the resolver does not fetch a second copy of the
  // canonical (the hub passes its own; tests pass empty).
  const myIds = myRoster.player_ids ?? [];
  if (myIds.length === 0) return [];
  const enrichedByPlayerId = await resolveEnrichedPlayers({
    playerIds: myIds,
    playersMap,
    prevSeasonStats,
    prevPrevSeasonStats,
    careerUsage,
    draftPickByPlayerId: draftPickByPlayerId ?? new Map(),
    rosterContext: allHumans,
    // The rookie room count reads the NFL depth chart, not this league (#797).
    nflRoomContext: await nflRoomContextOrNone(),
    // The cards read Sleeper usage first; the signal tables only refine a
    // few rows. A table that can't be read (no Supabase client in an eval
    // or a test, an outage) reads as no rows here instead of throwing the
    // whole card set away (2026-12-15: every Coach eval request shipped
    // inflections []). The priced pool keeps its own fallback.
    playerSignalsMap: playerSignalsMap ?? (await signalsOrEmpty("player_signals", getPlayerSignalsMap)),
    teamSignalsMap: teamSignalsMap ?? (await signalsOrEmpty("team_signals", getTeamSignalsMap)),
    playerHealthMap: playerHealthMap ?? (await signalsOrEmpty("player_health", getPlayerHealthMap)),
  });

  const out: InflectionContext[] = [];
  for (const id of myIds) {
    const enriched = enrichedByPlayerId.get(id);
    if (!enriched?.inflection_inputs) continue;
    let inputs = enriched.inflection_inputs;
    if (inputs.years_exp === 0) {
      const stats = currentSeasonStats?.get(id);
      if (rookieReadsInSeason(seasonClock, stats?.games_played ?? 0)) {
        inputs = {
          ...inputs,
          injury_status:
            (playersMap.get(id) as { injury_status?: string | null } | undefined)?.injury_status ?? null,
          rookie_season: buildRookieSeason({
            playerId: id,
            position: inputs.position,
            stats,
            scoring,
            peerStats: rookiePeers.get(inputs.position) ?? [],
            line: lines.get(inputs.position) ?? null,
            weeksLeft: weeksLeftThisSeason(
              seasonClock,
              stats?.games_played ?? 0,
              (playersMap.get(id) as { injury_status?: string | null } | undefined)?.injury_status ?? null,
            ),
            // On no NFL team he is expected to play none of them. Without a
            // team there was no played share, so all of them counted (2026-12-23:
            // Le'Veon Moss, unsigned with no games in week 16, read 45% breakout).
            gamesLeft: inputs.team == null
              ? 0
              : gamesLeftThisSeason(
                  seasonClock,
                  stats?.games_played ?? 0,
                  teamGames.get(inputs.team) ?? null,
                  (playersMap.get(id) as { injury_status?: string | null } | undefined)?.injury_status ?? null,
                ),
          }),
        };
      }
    }
    const resolved = keepForLeague(resolveInflections(inputs), { thisSeasonOnly, seasonClock });
    if (resolved) out.push(resolved);
  }
  return out;
}

/**
 * True when a career aging-cliff read can no longer inform a decision: a
 * league that resets after this season (redraft or best ball) once the
 * regular season or playoffs are under way. Preseason, the cliff is this
 * season's draft question, so the cards stay (issue #770).
 */
export function dropsAgingCliffs(args: { thisSeasonOnly?: boolean; seasonClock?: SeasonClock | null }): boolean {
  const t = args.seasonClock?.seasonType;
  return !!args.thisSeasonOnly && (t === "regular" || t === "post");
}

/** One player's windows for this league: aging-cliff windows go when `dropsAgingCliffs`; a player left with none is dropped. */
export function keepForLeague(
  ctx: InflectionContext | null,
  args: { thisSeasonOnly?: boolean; seasonClock?: SeasonClock | null },
): InflectionContext | null {
  if (!ctx || !dropsAgingCliffs(args)) return ctx;
  const resolutions = ctx.resolutions.filter((r) => !r.window.startsWith("aging_cliff_"));
  return resolutions.length ? { ...ctx, resolutions } : null;
}

/** The league's reception scoring as the rookie card labels it. */
export function scoringLabelOf(snap: LeagueSnapshot): "PPR" | "half-PPR" | "standard" {
  return snap.scoring?.includes("PPR") ? "PPR" : snap.scoring?.includes("half-PPR") ? "half-PPR" : "standard";
}

/**
 * The startable line at QB / RB / WR / TE for one league: `startableLines`
 * over every rostered player, `teams x getRealisticStarterMax` starts per
 * position (the startable tier's count in `buildPositionDepth`). Coach's
 * taxi read and the rookie cards share this one call.
 */
export function leagueStartableLines(args: {
  snap: LeagueSnapshot;
  playersMap: Map<string, SleeperPlayer>;
  statsById: Map<string, PlayerSeasonStats> | undefined;
  scoring: "PPR" | "half-PPR" | "standard";
}): Map<string, StartableLine> {
  const { snap, playersMap } = args;
  if (!snap.starter_slots) return new Map();
  const teams = snap.rosters.length;
  const slotsByPosition: Partial<Record<string, number>> = {};
  for (const pos of ["QB", "RB", "WR", "TE"] as const) {
    slotsByPosition[pos] = teams * getRealisticStarterMax(snap, pos);
  }
  return startableLines({
    rosteredIds: snap.rosters.flatMap((r) => r.player_ids ?? []),
    positionOf: (id) => {
      const sp = playersMap.get(id);
      return sp ? playerPosition(sp) : null;
    },
    statsById: args.statsById,
    scoring: args.scoring,
    slotsByPosition,
  });
}

/**
 * True when the user's roster holds an RB old enough for career mileage
 * to matter (the 28+ aging cliff, plus 26-27 bellcows who can hit the
 * secondary >=1500-carry trigger). Callers use this to gate the
 * getCareerUsage multi-season fetch: skip it entirely when no aging RB
 * is present, so non-RB-heavy rosters never pay the cold-start cost.
 */
export function rosterHasAgingRb(
  snap: LeagueSnapshot,
  playersMap: Map<string, SleeperPlayer>,
): boolean {
  const me = snap.rosters.find((r) => r.is_me);
  if (!me) return false;
  for (const id of me.player_ids ?? []) {
    const sp = playersMap.get(id);
    if (!sp) continue;
    if ((sp.position ?? "").toUpperCase() !== "RB") continue;
    if (typeof sp.age === "number" && sp.age >= 26) return true;
  }
  return false;
}

async function signalsOrEmpty<K, V>(table: string, read: () => Promise<Map<K, V>>): Promise<Map<K, V>> {
  try {
    return await read();
  } catch (err) {
    console.error(`[inflection:signals] ${table} unreadable, cards use Sleeper data only: ${(err as Error).message}`);
    return new Map();
  }
}
