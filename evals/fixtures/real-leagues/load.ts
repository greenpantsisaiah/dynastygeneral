/**
 * Loader for the committed real-league snapshot (docs/team/QUALITY_BAR.md,
 * "The real-league snapshot"). Written by scripts/capture-real-leagues.ts
 * on a machine that can reach Sleeper. Renders against a snapshot older
 * than MAX_AGE_DAYS do not count, so the loader refuses a stale file
 * unless the caller explicitly allows it (and says so in its output).
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const MAX_AGE_DAYS = 8;
const DIR = join(__dirname);

export interface RealLeagueEntry {
  league: Record<string, unknown> & { league_id: string; name: string; settings?: Record<string, unknown> };
  rosters: Array<Record<string, unknown>>;
  users: Array<Record<string, unknown>>;
  traded_picks: Array<Record<string, unknown>>;
  drafts: Array<Record<string, unknown>>;
  draft_picks: Record<string, Array<Record<string, unknown>>>;
  matchups: Record<string, Array<Record<string, unknown>>>;
  /** Playoff brackets, once Sleeper posts them (absent before the playoffs). */
  winners_bracket?: Array<Record<string, unknown>>;
  losers_bracket?: Array<Record<string, unknown>>;
}

export interface RealLeagueSnapshot {
  schema_version: number;
  captured_at: string;
  nfl_state: Record<string, unknown>;
  user: { user_id: string; username: string; display_name: string };
  leagues: RealLeagueEntry[];
  players: Record<string, Record<string, unknown>>;
  fantasycalc: Record<string, unknown>;
  /** Set only on a pinned phase snapshot: the Sleeper weeks file captured with it. */
  sleeper_weeks_file?: string;
  /** Set only on a pinned phase snapshot: the current season's Sleeper totals captured with it. */
  season_stats_file?: string;
  /** Set only by a scenario: the nflverse injuries CSV the practice read replays (#1130). Absent: nobody has a row. */
  practice_report_csv?: string;
}

export function snapshotAgeDays(capturedAt: string, now = Date.now()): number {
  return (now - Date.parse(capturedAt)) / 86_400_000;
}

export function isStale(capturedAt: string, now = Date.now()): boolean {
  const age = snapshotAgeDays(capturedAt, now);
  return !Number.isFinite(age) || age > MAX_AGE_DAYS;
}

// Season-wide companion fixtures (Sleeper weekly stats and projections,
// captured by scripts/capture-sleeper-weeks.ts) live beside the user
// snapshots but are not user snapshots.
const COMPANION_FIXTURE = /^sleeper-weeks-\d{4}\.json$/;

export function listRealLeagueSnapshots(): string[] {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && !COMPANION_FIXTURE.test(f))
    .map((f) => f.replace(/\.json$/, ""));
}

export function loadRealLeagueSnapshot(username: string, opts: { allowStale?: boolean } = {}): RealLeagueSnapshot {
  const file = join(DIR, `${username.toLowerCase()}.json`);
  if (!existsSync(file)) {
    throw new Error(`No real-league snapshot for ${username}. Run scripts/capture-real-leagues.ts on a machine that can reach Sleeper.`);
  }
  const snap = JSON.parse(readFileSync(file, "utf8")) as RealLeagueSnapshot;
  if (snap.schema_version !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(`Snapshot ${username} is schema ${snap.schema_version}, loader expects ${SNAPSHOT_SCHEMA_VERSION}. Re-capture it.`);
  }
  if (isStale(snap.captured_at) && !opts.allowStale) {
    throw new Error(
      `Snapshot ${username} was captured ${snapshotAgeDays(snap.captured_at).toFixed(1)} days ago (limit ${MAX_AGE_DAYS}). Re-capture it before rendering.`,
    );
  }
  return snap;
}

/**
 * The pinned regular-season snapshot: the last capture before the fantasy
 * playoffs (Sat Dec 12 2026, NFL week 14, every league in its regular season,
 * Dynasty Disasters' trade window still open), with the Sleeper weeks file
 * captured the same day.
 *
 * Why it exists (incident #724, Dec 15): the weekly refresh moved the live
 * snapshot into the playoffs, and every check of regular-season behavior
 * (keep-or-sell cards, season sims, trade windows, emailed trades, game lines)
 * had nothing left to exercise, while checks that pinned last week's records
 * broke on every refresh. A check of regular-season behavior, or one that
 * names a specific player, record or plan, reads this file; it never moves,
 * so it never goes stale. Checks of the current phase read the live
 * snapshot through loadRealLeagueSnapshot. Replace this pin only with
 * another regular-season capture (next season), never with a playoff or
 * offseason one, and update the named facts in the same PR.
 */
export const REGULAR_SEASON_PIN = {
  username: "izzydabomb",
  capturedOn: "2026-12-12",
  file: join(DIR, "../pinned/izzydabomb-2026-12-12-week14.json"),
  weeksFile: join(DIR, "../pinned/sleeper-weeks-2026-12-12.json"),
} as const;

export function loadRegularSeasonSnapshot(): RealLeagueSnapshot {
  const snap = JSON.parse(readFileSync(REGULAR_SEASON_PIN.file, "utf8")) as RealLeagueSnapshot;
  if (snap.schema_version !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(`Pinned regular-season snapshot is schema ${snap.schema_version}, loader expects ${SNAPSHOT_SCHEMA_VERSION}.`);
  }
  if ((snap.nfl_state as { season_type?: string }).season_type !== "regular") {
    throw new Error("The regular-season pin must be a regular-season capture.");
  }
  return { ...snap, sleeper_weeks_file: REGULAR_SEASON_PIN.weeksFile };
}

/**
 * The pinned fantasy-playoff snapshot: the Tue Dec 15 2026 capture (NFL week
 * 15, the first playoff week in most leagues), with the Sleeper weeks file
 * captured the same day.
 *
 * Why it exists (incident #854, Dec 19): the waiver checks for #798 and #805
 * name players from that week (Jake Ferguson and Darren Waller hurt in 777.,
 * Chig Okonkwo on waivers at 9.3, Geno Smith closest for Imaginary
 * Football's QB). The Dec 19 refresh moved Ferguson back to Questionable at
 * 8.3, so the live replay had no hurt TE left and four suites failed on
 * facts, not on code. A check of a playoff-week case that names a player,
 * projection or hold line reads this file; checks of "what does today's
 * data do" keep reading the live snapshot. Replace it only with another
 * playoff-week capture, and update the named facts in the same PR.
 */
export const PLAYOFF_WEEK_PIN = {
  username: "izzydabomb",
  capturedOn: "2026-12-15",
  file: join(DIR, "../pinned/izzydabomb-2026-12-15-week15.json"),
  weeksFile: join(DIR, "../pinned/sleeper-weeks-2026-12-15.json"),
} as const;

export function loadPlayoffWeekSnapshot(): RealLeagueSnapshot {
  const snap = JSON.parse(readFileSync(PLAYOFF_WEEK_PIN.file, "utf8")) as RealLeagueSnapshot;
  if (snap.schema_version !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(`Pinned playoff-week snapshot is schema ${snap.schema_version}, loader expects ${SNAPSHOT_SCHEMA_VERSION}.`);
  }
  const inPlayoffs = snap.leagues.some((l) => {
    const start = Number((l.league.settings as Record<string, unknown> | undefined)?.playoff_week_start ?? 0);
    return start > 0 && start <= Number((snap.nfl_state as { week?: number }).week ?? 0);
  });
  if (!inPlayoffs) throw new Error("The playoff-week pin must be a capture with at least one league in its playoffs.");
  return { ...snap, sleeper_weeks_file: PLAYOFF_WEEK_PIN.weeksFile };
}

/**
 * The pinned Sat Dec 19 2026 capture (NFL week 15, fantasy playoffs), with the Sleeper weeks file captured
 * the same day. OR39 (#861): Isaiah's Imaginary Football Game Day read "start Malik Nabers over Tyler
 * Allgeier" while Allgeier had scored 16.1 and 20.3 in his last 2 games with Jeremiyah Love on IR, and
 * nothing said the engine does not weigh that. The weekly refresh would move past that lineup, so the
 * blind-spot checks read this file. Replace it only with a capture that keeps the case, and update the
 * named facts in the same PR.
 */
export const OR39_PIN = {
  username: "izzydabomb",
  capturedOn: "2026-12-19",
  file: join(DIR, "../pinned/izzydabomb-2026-12-19-week15.json"),
  weeksFile: join(DIR, "../pinned/sleeper-weeks-2026-12-19.json"),
  seasonStatsFile: join(DIR, "../pinned/season-stats-2026-12-19.json"),
} as const;

export function loadOr39Snapshot(): RealLeagueSnapshot {
  const snap = JSON.parse(readFileSync(OR39_PIN.file, "utf8")) as RealLeagueSnapshot;
  if (snap.schema_version !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(`Pinned OR39 snapshot is schema ${snap.schema_version}, loader expects ${SNAPSHOT_SCHEMA_VERSION}.`);
  }
  return { ...snap, sleeper_weeks_file: OR39_PIN.weeksFile, season_stats_file: OR39_PIN.seasonStatsFile };
}
