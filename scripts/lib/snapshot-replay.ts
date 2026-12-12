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

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

const weeksCache = new Map<string, { stats?: Record<string, unknown[]>; projections?: Record<string, unknown[]> } | null>();
/** The captured Sleeper weeks for a season (or a case fixture's own weeks file), or null when none were captured. */
function sleeperWeeks(season: string, file?: string) {
  const path = file ?? join(__dirname, `../../evals/fixtures/real-leagues/sleeper-weeks-${season}.json`);
  if (!weeksCache.has(path)) weeksCache.set(path, existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
  return weeksCache.get(path) ?? null;
}

/**
 * `sleeperWeeks`: serve captured ("stats-only": stats, no projections, the rate-only baseline) weekly stats + projections (sleeper-weeks-<season>.json). Off by default so
 * existing evals keep their [] baseline until they are moved over on purpose; renders turn it on
 * (or SNAPSHOT_SLEEPER_WEEKS=1).
 */
export function installSnapshotFetch(
  snap: RealLeagueSnapshot,
  /** `weeksFile`: a case fixture's own frozen weeks (caseWeeksFile), so a dated replay never reads the rolling capture. */
  opts: { sleeperWeeks?: boolean | "stats-only"; weeksFile?: string } = {},
): () => void {
  const withWeeks = opts.sleeperWeeks ?? process.env.SNAPSHOT_SLEEPER_WEEKS === "1";
  const original = globalThis.fetch;
  const leagues = new Map(snap.leagues.map((l) => [l.league.league_id, l]));
  const drafts = new Map<string, Record<string, unknown>>();
  const picks = new Map<string, unknown[]>();
  for (const l of snap.leagues) {
    for (const d of l.drafts) drafts.set(String(d.draft_id), d);
    for (const [id, p] of Object.entries(l.draft_picks)) picks.set(id, p);
  }

  const replay = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "api.sleeper.com") {
      // Weekly stats + projections from sleeper-weeks-<season>.json (capture-sleeper-weeks.ts); [] when a week was not captured.
      const m = url.pathname.match(/^\/(stats|projections)\/nfl\/([^/]+)\/(\d+)$/);
      const wk = m && withWeeks && !(withWeeks === "stats-only" && m[1] === "projections") ? sleeperWeeks(m[2], opts.weeksFile)?.[m[1] as "stats" | "projections"]?.[m[3]] : null;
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
        if (!l) return json(null);
        const rest = m[2] ?? "";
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
        if (rest.startsWith("/transactions/")) return json([]);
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
    if (url.hostname === "api.fantasycalc.com") {
      const key = `${url.searchParams.get("numQbs")}:${url.searchParams.get("ppr")}`;
      const v = (snap.fantasycalc as Record<string, unknown>)[key];
      if (v) return json(v);
    }
    if (process.env.SNAPSHOT_REPLAY_ALLOW_NETWORK === "1") return original(input, init);
    throw new Error(`snapshot-replay: no captured response for ${url.href}`);
  };
  globalThis.fetch = replay as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}
