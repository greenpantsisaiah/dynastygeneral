/**
 * Player signals + team signals reader (CANONICAL).
 *
 * Server-only loader for production `player_signals` and `team_signals`,
 * the tables the rubric (`src/lib/engine/evaluation/`) reads. Populated
 * by `scripts/ingest-unlock-signals.ts` (Tier 1 + 2 ingested 2026-05-26)
 * plus pre-existing manual-coded rows (rb_role_tier etc.).
 *
 * Tables are small (low thousands of rows) and slow-moving, so the whole
 * map is fetched once per process and cached 24h. In-flight requests
 * dedupe. Reads via the admin client (service role); the data is public
 * NFL info, and this loader is server-only.
 *
 * Use `getPlayerSignalsMap()` and `getTeamSignalsMap()` everywhere the
 * rubric needs to run; never read `from("player_signals")` inline in
 * another surface. Registered in CANONICAL_SOURCES.md.
 */

import { getAdminClient } from "@/lib/supabase/admin";
import type {
  PlayerSignalsRow,
  TeamSignalsRow,
} from "@/lib/signals/schema";

// The rubric reads more columns than the `PlayerSignalsRow` TS type
// surfaces (which is the admin-UI subset); extra columns are accessed
// through this widened shape.
// Future: regenerate `PlayerSignalsRow` from the DB schema and drop the
// widening.
type PlayerSignalsRowWide = PlayerSignalsRow & {
  snap_share_prior_year?: number | null;
  route_participation_prior_year?: number | null;
  target_share_prior_year?: number | null;
  rush_share_prior_year?: number | null;
  draft_round?: number | null;
  draft_pick_no?: number | null;
  ras?: number | null;
  weighted_opportunity_prior_year?: number | null;
  high_value_touches_prior_year?: number | null;
  yprr_prior_year?: number | null;
  adot_prior_year?: number | null;
  epa_per_play_prior_year?: number | null;
  cpoe_prior_year?: number | null;
  college_dominator?: number | null;
  breakout_age?: number | null;
};

const TTL_MS = 24 * 60 * 60 * 1000;
const PAGE = 1000;
/** Pages asked for at once. The table is ~1,900 rows, so one wave reads it all. */
const PAGES_PER_WAVE = 3;

/**
 * Every column of the row type, by name (#1018). `*` also sent
 * `source_attribution` and `confidence_per_field`, the ingest's provenance
 * notes: no reader here uses them, and they were 30% of player_signals and
 * 95% of team_signals. The `Record` makes a new type column a compile error
 * until it is listed, so no column goes missing quietly.
 */
const PLAYER_COLUMNS: Record<keyof PlayerSignalsRowWide, true> = {
  player_id: true,
  position: true,
  team: true,
  age: true,
  snap_share_prior_year: true,
  route_participation_prior_year: true,
  target_share_prior_year: true,
  rush_share_prior_year: true,
  weighted_opportunity_prior_year: true,
  high_value_touches_prior_year: true,
  yprr_prior_year: true,
  adot_prior_year: true,
  epa_per_play_prior_year: true,
  cpoe_prior_year: true,
  draft_round: true,
  draft_pick_no: true,
  ras: true,
  college_dominator: true,
  breakout_age: true,
  weight_lb: true,
  height_in: true,
  contract_years_remaining: true,
  recent_extension_flag: true,
  contract_year_flag: true,
  rb_role_tier: true,
  rb_traded_offseason_flag: true,
  rb_role_at_new_team_projected: true,
  rb_passdown_share_prior_year: true,
  compounding_news_count: true,
  last_updated: true,
  updated_by: true,
};
const TEAM_COLUMNS: Record<keyof TeamSignalsRow, true> = {
  team: true,
  ol_continuity_score: true,
  ol_grade_run: true,
  ol_grade_pass: true,
  rookie_ol_starters_count: true,
  rookie_ol_position_breakdown: true,
  hc_id: true,
  hc_first_time_flag: true,
  hc_tenure_yrs: true,
  hc_background_tag: true,
  oc_id: true,
  oc_tenure_yrs: true,
  oc_first_year_with_team_flag: true,
  scheme_tag: true,
  staff_novelty_composite: true,
  scheme_pace: true,
  pass_rate_neutral: true,
  personnel_12_rate: true,
  last_updated: true,
  updated_by: true,
};
const columns = (c: Record<string, true>) => Object.keys(c).join(",");

type PlayerCache = {
  map: Map<string, PlayerSignalsRowWide>;
  fetchedAt: number;
};
type TeamCache = {
  map: Map<string, TeamSignalsRow>;
  fetchedAt: number;
};

let playerCache: PlayerCache | null = null;
let playerInflight: Promise<Map<string, PlayerSignalsRowWide>> | null = null;
let teamCache: TeamCache | null = null;
let teamInflight: Promise<Map<string, TeamSignalsRow>> | null = null;

async function fetchPlayers(): Promise<Map<string, PlayerSignalsRowWide>> {
  const sb = getAdminClient();
  const out = new Map<string, PlayerSignalsRowWide>();
  // Pages go out together, not each after the last (#1018). Ordered by the
  // primary key: without an order Postgres may repeat or skip rows between pages.
  for (let first = 0; ; first += PAGES_PER_WAVE) {
    const pages = await Promise.all(
      Array.from({ length: PAGES_PER_WAVE }, (_, i) => {
        const from = (first + i) * PAGE;
        return sb
          .from("player_signals")
          .select(columns(PLAYER_COLUMNS))
          .order("player_id")
          .range(from, from + PAGE - 1);
      }),
    );
    for (const { data, error } of pages) {
      if (error) {
        console.error(`[player-signals] read failed: ${error.message}`);
        return new Map();
      }
      const rows = (data ?? []) as unknown as PlayerSignalsRowWide[];
      for (const r of rows) {
        if (r.player_id) out.set(r.player_id, r);
      }
      if (rows.length < PAGE) return out;
    }
  }
}

async function fetchTeams(): Promise<Map<string, TeamSignalsRow>> {
  const sb = getAdminClient();
  const out = new Map<string, TeamSignalsRow>();
  const { data, error } = await sb.from("team_signals").select(columns(TEAM_COLUMNS));
  if (error) {
    console.error(`[team-signals] read failed: ${error.message}`);
    return new Map();
  }
  for (const r of (data as unknown as TeamSignalsRow[]) ?? []) {
    if (r.team) out.set(r.team, r);
  }
  return out;
}

export async function getPlayerSignalsMap(): Promise<
  Map<string, PlayerSignalsRowWide>
> {
  if (playerCache && Date.now() - playerCache.fetchedAt < TTL_MS)
    return playerCache.map;
  if (playerInflight) return playerInflight;
  playerInflight = fetchPlayers();
  try {
    const map = await playerInflight;
    playerCache = { map, fetchedAt: Date.now() };
    return map;
  } finally {
    playerInflight = null;
  }
}

export async function getTeamSignalsMap(): Promise<Map<string, TeamSignalsRow>> {
  if (teamCache && Date.now() - teamCache.fetchedAt < TTL_MS) return teamCache.map;
  if (teamInflight) return teamInflight;
  teamInflight = fetchTeams();
  try {
    const map = await teamInflight;
    teamCache = { map, fetchedAt: Date.now() };
    return map;
  } finally {
    teamInflight = null;
  }
}

export type { PlayerSignalsRowWide };
