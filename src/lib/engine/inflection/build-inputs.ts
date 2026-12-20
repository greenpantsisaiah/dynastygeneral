/**
 * Build InflectionInputs from a HumanPlayer plus roster context.
 *
 * Remaining limitations (deliberately honest, surfaced as data_missing
 * in the resolver):
 *   - prev_season / prev_prev_season carries + targets: PLUMBED
 *     (2026-05-23) from the free Sleeper /stats endpoint (rush_att /
 *     rec_tgt) via `buildInflectionsFromSnapshot`, keyed by Sleeper
 *     player_id. Lights up the workload-trend signal on the hub + Coach.
 *   - prev_season / prev_prev_season opportunity: PLUMBED (2026-05-25)
 *     from the same free /stats feed via the canonical
 *     buildOpportunityProfile (snap share, targets/game, aDOT, RZ role,
 *     drops). Lights up the aging-cliff opportunity signal
 *     (buildOpportunitySignal). Stage 1 of the "data right" on-ramp.
 *   - career_carries / career_targets: PLUMBED (2026-05-24) via
 *     getCareerUsage (a bounded multi-season sum of the same Sleeper
 *     /stats), gated on rosterHasAgingRb so only aging-RB rosters pay
 *     the fetch. Lights up the mileage signal + the 1500-carry RB cliff
 *     trigger. Phase 3 ingestion supersedes it with stored values.
 *   - draft_pick_overall: PLUMBED (2026-05-26) from
 *     `player_signals.draft_pick_no` via the canonical `getDraftPickMap`
 *     (players/draft-capital.ts), threaded by
 *     `buildInflectionsFromSnapshot`. Lights up the rookie-debut card's
 *     "Draft capital" signal that previously rendered data_missing. Data
 *     ingested by `scripts/ingest-unlock-signals.ts`, authorized after
 *     the read-only validation showed draft capital is a real marginal
 *     projection signal (residualized -0.40 for young; n=626).
 *   - compounding_news_count: only present for RBs we extracted
 *
 * The architecture is right; the data plumbing fills in over v2.
 */

import type { HumanPlayer, NflRoomPlayer } from "@/lib/players/cache";
import type { OpportunityProfile } from "@/lib/players/season-stats";
import type { Position } from "../../strategy/archetypes/schema";
import type { InflectionInputs } from "./types";

const SKILL_POSITIONS: Position[] = ["QB", "RB", "WR", "TE"];

export function buildInflectionInputsFromHumanPlayer(args: {
  player: HumanPlayer;
  // Other players on the same NFL team at the same position. Used to
  // detect successor / position-room saturation signals.
  sameTeamSamePosition: HumanPlayer[];
  /** Same team and position from the NFL depth charts (`nflRoomContext`). */
  nflRoom?: NflRoomPlayer[] | null;
  /** His own depth-chart slot on that chart (null when unlisted). */
  nflDepthOrder?: number | null;
  draftPickOverall?: number | null;
  careerCarries?: number | null;
  careerTargets?: number | null;
  prevSeasonCarries?: number | null;
  prevSeasonTargets?: number | null;
  prevPrevSeasonCarries?: number | null;
  prevPrevSeasonTargets?: number | null;
  prevSeasonOpportunity?: OpportunityProfile | null;
  prevPrevSeasonOpportunity?: OpportunityProfile | null;
  prevSeasonWrFinish?: number | null;
  prevPrevSeasonWrFinish?: number | null;
  compoundingNewsCount?: number | null;
}): InflectionInputs | null {
  const { player } = args;
  const positionRaw = (player.position ?? "").toUpperCase();
  if (!SKILL_POSITIONS.includes(positionRaw as Position)) return null;

  return {
    player_id: player.id,
    player_name: player.name,
    position: positionRaw as Position,
    age: player.age,
    years_exp: player.yearsExp,
    team: player.team,
    career_carries: args.careerCarries ?? null,
    career_targets: args.careerTargets ?? null,
    prev_season_carries: args.prevSeasonCarries ?? null,
    prev_season_targets: args.prevSeasonTargets ?? null,
    prev_prev_season_carries: args.prevPrevSeasonCarries ?? null,
    prev_prev_season_targets: args.prevPrevSeasonTargets ?? null,
    prev_season_opportunity: args.prevSeasonOpportunity ?? null,
    prev_prev_season_opportunity: args.prevPrevSeasonOpportunity ?? null,
    prev_season_wr_finish: args.prevSeasonWrFinish ?? null,
    prev_prev_season_wr_finish: args.prevPrevSeasonWrFinish ?? null,
    same_team_same_position: args.sameTeamSamePosition.map((p) => ({
      player_id: p.id,
      age: p.age,
      years_exp: p.yearsExp,
      is_rookie: p.yearsExp === 0,
    })),
    nfl_room: args.nflRoom
      ? args.nflRoom.map((p) => ({ player_id: p.id, years_exp: p.yearsExp, depth_chart_order: p.depthOrder, injury_status: p.injuryStatus, status: p.status }))
      : null,
    nfl_depth_order: args.nflDepthOrder ?? null,
    draft_pick_overall: args.draftPickOverall ?? null,
    compounding_news_count: args.compoundingNewsCount ?? null,
  };
}

/**
 * Group a roster of HumanPlayers by (team, position). Used to compute
 * sameTeamSamePosition cheaply.
 */
export function groupRosterByTeamPosition(
  allPlayers: HumanPlayer[],
): Map<string, HumanPlayer[]> {
  const out = new Map<string, HumanPlayer[]>();
  for (const p of allPlayers) {
    if (!p.team || !p.position) continue;
    const key = `${p.team}:${p.position.toUpperCase()}`;
    const existing = out.get(key);
    if (existing) existing.push(p);
    else out.set(key, [p]);
  }
  return out;
}
