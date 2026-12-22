/**
 * The scout's wait (/my-league, the paid ad's landing; incident #813): reads
 * that need nothing from the league snapshot start beside the league fetch,
 * not after the context and the season sim, and a slow scout names where its
 * time went.
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-scout-speed.test.ts
 *
 * Replays the committed real-league snapshot (izzydabomb) with a fixed delay
 * on every Sleeper request, then checks when the champion-history walk (the
 * dynasty plan's read, up to four Sleeper round trips) started against the
 * league's own roster fetch. Before #813 it started after the whole pipeline.
 *
 * #821 recurred because the fix sped up one group of reads and left the rest
 * of the cold context in a chain (season stats and ADP, then the ~5MB players
 * blob, then FantasyCalc). So this locks the class: on a cold instance every
 * shared read starts beside the roster fetch, once.
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DELAY_MS = 40;

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const replay = globalThis.fetch;
  const starts: { path: string; at: number }[] = [];
  const t0 = Date.now();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    starts.push({ path: url.hostname === "api.sleeper.app" ? url.pathname.replace(/^\/v1/, "") : url.hostname + url.pathname, at: Date.now() - t0 });
    if (url.hostname === "api.sleeper.app") {
      await new Promise((r) => setTimeout(r, DELAY_MS));
    }
    return replay(input, init);
  }) as typeof fetch;

  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  const { loadLeagueScout, scoutTimingLine } = await import("../src/lib/scout/league-scout");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const res = await loadLeagueScout({
    username: "izzydabomb",
    season: ns.season,
    nflWeek: ns.week,
    seasonType: ns.season_type,
    seasonStartDate: ns.season_start_date ?? null,
    now: new Date(snap.captured_at),
  });
  Object.assign(console, quiet);

  console.log("1. Independent reads start with the league fetch");
  check("the scout loaded a dynasty or keeper league", res.ok && !!res.scout && (res.scout.kind === "dynasty" || res.scout.kind === "keeper"), res.ok ? res.scout?.kind : "not ok");
  if (!res.ok || !res.scout) throw new Error("scout did not load");
  const id = res.picked;
  const rosters = starts.find((s) => s.path === `/league/${id}/rosters`);
  // getLeague(id) is read twice: by the draft state (early on main too) and by the
  // champion-history walk. The last one is the walk's.
  const history = starts.filter((s) => s.path === `/league/${id}`).at(-1);
  check("the roster fetch ran", !!rosters);
  check("the champion-history walk ran", !!history);
  if (rosters && history) {
    check(
      `the champion-history walk starts within one round trip of the roster fetch (${DELAY_MS} ms per Sleeper call)`,
      history.at - rosters.at < DELAY_MS,
      `rosters at ${rosters.at} ms, history at ${history.at} ms`,
    );
  }

  console.log("1b. A cold context's shared reads start with the league fetch (#821)");
  const prev = String(Number(ns.season) - 1);
  const shared: Record<string, string> = {
    "players blob": "/players/nfl",
    "FantasyCalc values": "api.fantasycalc.com/values/current",
    "last season's stats": `api.sleeper.com/stats/nfl/${prev}`,
    ADP: `api.sleeper.com/projections/nfl/${ns.season}`,
  };
  for (const [name, path] of Object.entries(shared)) {
    const hits = starts.filter((s) => s.path === path);
    check(`${name}: fetched once`, hits.length === 1, `${hits.length} fetches`);
    if (rosters && hits[0]) check(`${name}: starts within one round trip of the roster fetch`, hits[0].at - rosters.at < DELAY_MS, `rosters at ${rosters.at} ms, read at ${hits[0].at} ms`);
  }

  console.log("2. A slow scout names where its time went");
  const line = scoutTimingLine(res.timings);
  for (const k of ["user", "sleeper", "context", "players", "odds", "history"]) {
    check(`stage "${k}" is timed`, typeof res.timings[k as keyof typeof res.timings] === "number", line);
  }
  check("the line reads stage then ms, in pipeline order", scoutTimingLine({ context: 1180.4, user: 210 }) === "user 210, context 1180");
  check("the line names each shared read, so a slow context says which one", /reads: blob \d+, stats \d+, adp \d+, values \d+, signals \d+/.test(line), line);
  check("no em dash in the line", !line.includes("\u2014"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
