/**
 * Replays a committed real-league snapshot (evals/fixtures/real-leagues)
 * through the live pipeline by serving Sleeper and FantasyCalc requests
 * from the snapshot instead of the network. Cloud sessions cannot reach
 * Sleeper, so this is how a render "with real data" runs there
 * (docs/team/QUALITY_BAR.md). Unknown URLs throw, so a render can never
 * silently mix live and captured data.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RealLeagueSnapshot } from "../../evals/fixtures/real-leagues/load";

/** The committed nflverse schedule (games.csv), served for the NFL schedule fetch (byes, kickoffs). */
const GAMES_CSV = join(__dirname, "../../evals/fixtures/real-leagues/nflverse-games-2026.csv");

/** The nflverse injuries file's header row, as published for 2026. */
export const PRACTICE_REPORT_HEADER =
  "season,season_type,game_type,team,week,gsis_id,position,full_name,first_name,last_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status";

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

/** Captured rubric signal tables (capture-rubric-signals.sh), served for the Supabase reads (#738). */
export const RUBRIC_SIGNALS = join(__dirname, "../../evals/fixtures/real-leagues/signals/rubric-signals.json");
/** The host replayed Supabase reads go to. Never a real project. */
export const REPLAY_SUPABASE_URL = "http://snapshot.invalid";
const SIGNAL_TABLES = ["player_signals", "team_signals", "player_health"] as const;
let signalsCache: Record<string, Array<Record<string, unknown>>> | null | undefined;
function rubricSignals() {
  if (signalsCache === undefined) signalsCache = existsSync(RUBRIC_SIGNALS) ? JSON.parse(readFileSync(RUBRIC_SIGNALS, "utf8")) : null;
  return signalsCache;
}

/**
 * A PostgREST GET over a captured table: `select` (columns or *), `col=not.is.null`,
 * `col=eq.x`, `col=in.(a,b)`, `offset` and `limit`. Any other filter throws, so a
 * reader the replay does not understand fails loudly instead of reading wrong rows.
 */
function postgrestRows(rows: Array<Record<string, unknown>>, params: URLSearchParams): unknown[] {
  let out = rows;
  for (const [key, value] of params) {
    if (key === "select" || key === "offset" || key === "limit" || key === "order") continue;
    let m: RegExpMatchArray | null;
    if (value === "not.is.null") out = out.filter((r) => r[key] != null);
    else if (value === "is.null") out = out.filter((r) => r[key] == null);
    else if ((m = value.match(/^eq\.(.*)$/))) out = out.filter((r) => String(r[key]) === m![1]);
    else if ((m = value.match(/^in\.\((.*)\)$/))) {
      const set = new Set(m[1].split(",").map((v) => v.replace(/^"|"$/g, "")));
      out = out.filter((r) => set.has(String(r[key])));
    } else throw new Error(`snapshot-replay: filter ${key}=${value} is not replayed`);
  }
  const offset = Number(params.get("offset") ?? 0);
  const limit = params.has("limit") ? Number(params.get("limit")) : out.length;
  out = out.slice(offset, offset + limit);
  const select = params.get("select") ?? "*";
  if (select === "*") return out;
  const cols = select.split(",").map((c) => c.trim());
  return out.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
}

/** Sleeper season stats captured with the snapshot (scripts/capture-season-stats.ts). */
export const SEASON_STATS = join(__dirname, "../../evals/fixtures/real-leagues/seasons/season-stats.json");
type SeasonStatsFile = { seasons: Record<string, unknown[]> };
const seasonStatsCache = new Map<string, SeasonStatsFile | null>();
function readSeasonStats(file: string): SeasonStatsFile | null {
  if (!seasonStatsCache.has(file)) seasonStatsCache.set(file, existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as SeasonStatsFile) : null);
  return seasonStatsCache.get(file) ?? null;
}
/** One season's totals. A pinned snapshot carries its own current season (#1009); finished seasons never move. */
function seasonStats(season: string, pinnedFile?: string): unknown[] {
  return (pinnedFile ? readSeasonStats(pinnedFile)?.seasons[season] : undefined) ?? readSeasonStats(SEASON_STATS)?.seasons[season] ?? [];
}

/**
 * Prior seasons' leagues for the draft-order rule (draft-order-history/<username>.json,
 * capture-draft-order-history.ts): league, rosters, drafts and brackets per step, so
 * `loadDraftOrderRule` runs on real history in every replayed eval (#786). Null when not captured.
 */
type HistoryStep = { league_id: string; league: unknown; rosters: unknown[]; drafts: unknown[]; winners_bracket?: unknown[]; losers_bracket?: unknown[] };
function draftOrderHistory(username: string): Map<string, HistoryStep> {
  const path = join(__dirname, `../../evals/fixtures/real-leagues/draft-order-history/${username.toLowerCase()}.json`);
  if (!existsSync(path)) return new Map();
  const file = JSON.parse(readFileSync(path, "utf8")) as { steps?: HistoryStep[] };
  return new Map((file.steps ?? []).map((st) => [String(st.league_id), st]));
}

const weeksCache = new Map<string, { stats?: Record<string, unknown[]>; projections?: Record<string, unknown[]> } | null>();
/**
 * The captured Sleeper weeks for a season, or null when none were captured. A pinned
 * snapshot (loadRegularSeasonSnapshot) names its own weeks file, captured with it.
 */
function sleeperWeeks(season: string, pinnedPath?: string) {
  const path = pinnedPath ?? join(__dirname, `../../evals/fixtures/real-leagues/sleeper-weeks-${season}.json`);
  if (!weeksCache.has(path)) weeksCache.set(path, existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
  return weeksCache.get(path) ?? null;
}

/**
 * `sleeperWeeks`: serve captured ("stats-only": stats, no projections, the rate-only baseline) weekly stats + projections (sleeper-weeks-<season>.json). Off by default so
 * existing evals keep their [] baseline until they are moved over on purpose; renders turn it on
 * (or SNAPSHOT_SLEEPER_WEEKS=1).
 */
/**
 * `rubricSignals` (default on when rubric-signals.json is committed): point the Supabase
 * admin client at the replay host and serve the captured player_signals, team_signals and
 * player_health rows, so the priced pool and Coach price players with the rubric the way
 * production does instead of falling back to market values (#738). Other tables still throw.
 * `seasonStats` (default on when seasons/season-stats.json is committed): serve Sleeper season
 * stats, so Coach's aging and rookie cards carry the usage production prints.
 */
export function installSnapshotFetch(snap: RealLeagueSnapshot, opts: { sleeperWeeks?: boolean | "stats-only"; rubricSignals?: boolean; seasonStats?: boolean } = {}): () => void {
  const withWeeks = opts.sleeperWeeks ?? process.env.SNAPSHOT_SLEEPER_WEEKS === "1";
  const signals = opts.rubricSignals === false ? null : rubricSignals();
  if (signals) {
    process.env.NEXT_PUBLIC_SUPABASE_URL ??= REPLAY_SUPABASE_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY ??= "snapshot";
  }
  const seasonStatsOn = opts.seasonStats !== false;
  const original = globalThis.fetch;
  const leagues = new Map(snap.leagues.map((l) => [l.league.league_id, l]));
  const history = draftOrderHistory(snap.user.username);
  const drafts = new Map<string, Record<string, unknown>>();
  const picks = new Map<string, unknown[]>();
  for (const l of snap.leagues) {
    for (const d of l.drafts) drafts.set(String(d.draft_id), d);
    for (const [id, p] of Object.entries(l.draft_picks)) picks.set(id, p);
  }

  const replay = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "api.sleeper.com") {
      // Season stats from seasons/season-stats.json (capture-season-stats.ts): the aging and rookie
      // cards' workload, snap share, WR finish, career mileage and this season's rookie line.
      const sm = url.pathname.match(/^\/stats\/nfl\/(\d{4})$/);
      if (sm) return json(seasonStatsOn ? seasonStats(sm[1], snap.season_stats_file) : []);
      // Weekly stats + projections from sleeper-weeks-<season>.json (capture-sleeper-weeks.ts); [] when a week was not captured.
      const m = url.pathname.match(/^\/(stats|projections)\/nfl\/([^/]+)\/(\d+)$/);
      const wk = m && withWeeks && !(withWeeks === "stats-only" && m[1] === "projections") ? sleeperWeeks(m[2], snap.sleeper_weeks_file)?.[m[1] as "stats" | "projections"]?.[m[3]] : null;
      return json(wk ?? []);
    }
    if (url.hostname === "api.sleeper.app") {
      const p = url.pathname.replace(/^\/v1/, "");
      let m: RegExpMatchArray | null;
      if (p === "/state/nfl") return json(snap.nfl_state);
      if (p === "/players/nfl") return json(snap.players);
      if ((m = p.match(/^\/user\/([^/]+)$/))) {
        const id = decodeURIComponent(m[1]).toLowerCase();
        return json(id === snap.user.username.toLowerCase() || id === snap.user.user_id ? snap.user : null);
      }
      if ((m = p.match(/^\/user\/([^/]+)\/leagues\/nfl\/[^/]+$/))) return json(snap.leagues.map((l) => l.league));
      if ((m = p.match(/^\/league\/([^/]+)(\/.*)?$/))) {
        const l = leagues.get(decodeURIComponent(m[1]));
        const rest = m[2] ?? "";
        if (!l) {
          const h = history.get(decodeURIComponent(m[1]));
          if (!h) return json(null);
          if (rest === "") return json(h.league);
          // The capture keeps only what the rule reads; Sleeper always sends league_id on a roster.
          if (rest === "/rosters") return json((h.rosters ?? []).map((r) => ({ league_id: String(h.league_id), ...(r as object) })));
          if (rest === "/drafts") return json(h.drafts);
          if (rest === "/winners_bracket") return json(h.winners_bracket ?? []);
          if (rest === "/losers_bracket") return json(h.losers_bracket ?? []);
          return json(null);
        }
        if (rest === "") return json(l.league);
        if (rest === "/rosters") return json(l.rosters);
        if (rest === "/users") return json(l.users);
        if (rest === "/traded_picks") return json(l.traded_picks);
        if (rest === "/drafts") return json(l.drafts);
        if (rest.startsWith("/matchups/")) {
          const wk = rest.split("/")[2];
          // A missing week must fail loudly: an empty schedule silently
          // shrinks the remaining season and inflates every playoff chance.
          if (!(wk in l.matchups)) throw new Error(`snapshot-replay: week ${wk} matchups not captured for ${l.league.name}; re-capture`);
          return json(l.matchups[wk]);
        }
        // Transactions are not captured; a scenario can set them on the entry by leg (#849).
        if (rest.startsWith("/transactions/")) return json((l as { transactions?: Record<string, unknown[]> }).transactions?.[rest.split("/")[2]] ?? []);
        // Brackets are not captured before the playoffs; a scenario can set them on the entry.
        if (rest === "/winners_bracket") return json((l as { winners_bracket?: unknown[] }).winners_bracket ?? []);
        if (rest === "/losers_bracket") return json((l as { losers_bracket?: unknown[] }).losers_bracket ?? []);
      }
      if ((m = p.match(/^\/draft\/([^/]+)\/picks$/))) return json(picks.get(m[1]) ?? []);
      if ((m = p.match(/^\/draft\/([^/]+)$/))) return json(drafts.get(m[1]) ?? null);
      if (p.startsWith("/stats/") || p.startsWith("/projections/")) return json([]);
    }
    if (url.hostname === "raw.githubusercontent.com" && url.pathname.endsWith("/nflverse/nfldata/master/data/games.csv") && existsSync(GAMES_CSV)) {
      return new Response(readFileSync(GAMES_CSV, "utf8"), { status: 200, headers: { "content-type": "text/csv" } });
    }
    // The nightly practice report (practice-report.ts): not captured, so nobody has a row unless a scenario sets one (#1130).
    if (url.href.startsWith("https://github.com/nflverse/nflverse-data/releases/download/injuries/")) {
      return new Response(snap.practice_report_csv ?? PRACTICE_REPORT_HEADER, { status: 200, headers: { "content-type": "text/csv" } });
    }
    if (url.hostname === "api.fantasycalc.com") {
      // Dynasty sets are keyed "numQbs:ppr"; this-season sets "redraft:numQbs:ppr" (valueSetKey, #965).
      // A capture from before #965 (the pins) has no redraft set: it replays the dynasty market in its
      // place, scored as market with no rubric, so a pin's one-season numbers are a stand-in, not
      // production's. The live snapshot must carry the redraft set (evals/redraft-value-set.test.ts).
      const base = `${url.searchParams.get("numQbs")}:${url.searchParams.get("ppr")}`;
      const fc = snap.fantasycalc as Record<string, unknown>;
      const v = url.searchParams.get("isDynasty") === "false" ? fc[`redraft:${base}`] ?? fc[base] : fc[base];
      if (v) return json(v);
    }
    if (signals && url.origin === REPLAY_SUPABASE_URL && (init?.method ?? "GET").toUpperCase() === "GET") {
      const table = url.pathname.replace(/^\/rest\/v1\//, "");
      if ((SIGNAL_TABLES as readonly string[]).includes(table)) return json(postgrestRows(signals[table] ?? [], url.searchParams));
    }
    if (process.env.SNAPSHOT_REPLAY_ALLOW_NETWORK === "1") return original(input, init);
    throw new Error(`snapshot-replay: no captured response for ${url.href}`);
  };
  globalThis.fetch = replay as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}
