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
/**
 * The test suite's limit (#623). The capture refreshes weekly (capture-snapshot.yml,
 * Monday) and lands through a PR that must pass every test on the new data. If the
 * suite refused at MAX_AGE_DAYS, main went red on a timer the day after a missed
 * refresh (Sat Dec 12: 8.4 days, no engineer run until Monday), blocking every PR,
 * the refresh included. Tests (DG_EVAL_RUN, set by scripts/run-evals.mjs) keep
 * running for one more weekly cycle and print a warning; renders shown to a person
 * keep the 8-day limit. Past TEST_MAX_AGE_DAYS the suite fails: two missed refreshes
 * is a real gap, not a timer.
 */
export const TEST_MAX_AGE_DAYS = MAX_AGE_DAYS + 7;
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
  const age = snapshotAgeDays(snap.captured_at);
  if (isStale(snap.captured_at) && !opts.allowStale && process.env.DG_EVAL_RUN === "1" && age <= TEST_MAX_AGE_DAYS) {
    console.warn(`[snapshot:stale] ${username} was captured ${age.toFixed(1)} days ago (render limit ${MAX_AGE_DAYS}, test limit ${TEST_MAX_AGE_DAYS}). Merge the weekly refresh PR.`);
    return snap;
  }
  if (isStale(snap.captured_at) && !opts.allowStale) {
    throw new Error(
      `Snapshot ${username} was captured ${snapshotAgeDays(snap.captured_at).toFixed(1)} days ago (limit ${MAX_AGE_DAYS}). Re-capture it before rendering.`,
    );
  }
  return snap;
}

/**
 * Dated case fixtures (#623). A test that replays one reported incident ("Isaiah's
 * Finders Keepers call on Sat Dec 5") reads a frozen copy of the snapshot from that
 * week, never the rolling weekly capture: the rolling file moves on (Price heals,
 * Daniels returns, the bracket posts) and the replay stops describing the case.
 * Invariant checks ("every league...", "no surface prints...") keep reading the
 * rolling capture through loadRealLeagueSnapshot. A case never goes stale; it is a
 * record of a day. Each case may carry its own Sleeper weeks file beside it.
 */
const CASES = join(DIR, "cases");

export function loadCaseSnapshot(name: string): RealLeagueSnapshot {
  const file = join(CASES, `${name}.json`);
  if (!existsSync(file)) throw new Error(`No case fixture ${name} in evals/fixtures/real-leagues/cases.`);
  const snap = JSON.parse(readFileSync(file, "utf8")) as RealLeagueSnapshot;
  if (snap.schema_version !== SNAPSHOT_SCHEMA_VERSION) throw new Error(`Case ${name} is schema ${snap.schema_version}, loader expects ${SNAPSHOT_SCHEMA_VERSION}.`);
  return snap;
}

/** The case's own frozen Sleeper weeks file (stats + projections as of that day), for installSnapshotFetch's weeksFile. */
export function caseWeeksFile(name: string): string | undefined {
  const file = join(CASES, `${name}.sleeper-weeks.json`);
  return existsSync(file) ? file : undefined;
}

/** The Dec 4 2026 capture: week 13, the Finders Keepers early call (Price / Bryant / Monangai) and its game-day replays. */
export const CASE_WEEK13 = "izzydabomb-2026-12-04";
