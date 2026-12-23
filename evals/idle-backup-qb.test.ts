/**
 * A backup QB nobody expects to play is a real start/sit comparison, never a skipped one (#1110).
 *
 *   npx tsx --tsconfig tsconfig.json evals/idle-backup-qb.test.ts
 *
 * Why: 12 Man. (lincolnenglish, capture 2026-12-22) set Quinn Ewers, Jacksonville's QB3, at superflex with
 * Brock Purdy on the bench, and /home named three other changes and no QB. Sleeper has no projection for a
 * QB3 and he had 2 games for that roster, so `swapEdge` had nothing to compare and skipped the pair. The same
 * gap ran the other way: a benched backup was ranked on his season rate, so Kyler Murray (a backup by then)
 * was named to start over a receiver. Every manager in every captured league is checked.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { loadOr39Snapshot, loadPlayoffWeekSnapshot, loadRealLeagueSnapshot, loadRegularSeasonSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  if (!ok) console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { fetchWeekProjections } = await import("../src/lib/players/recent-production");
  const { SLOT_ELIGIBLE, SWAP_GAP_PTS, expectedPts, swapEdge } = await import("../src/lib/email/game-day/lineup");
  const { forceRefreshPlayers } = await import("../src/lib/players/cache");
  const { lineupMoves, collectMoves } = await import("../src/lib/email/game-day/panel");
  const csv = readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8");
  const quiet = { info: console.info, warn: console.warn, error: console.error };
  const rows = new Map<string, string>();
  const whys = new Map<string, string>();
  let idleSet = 0;

  check("an idle backup is worth 0 this week, whatever he averaged as a starter", expectedPts({ ppg: { games: 8, raw: 18, shrunk: 18, var: 1 }, proj: null, idleBackup: "JAX QB3" }) === 0);
  const purdy = { pos: "QB", ppg: null, proj: 19 };
  const ewers = { pos: "QB", ppg: null, proj: null };
  check("with no projection and no games the pair still cannot be compared (a starter Sleeper has not projected yet)", swapEdge(ewers, purdy) === null);
  check("named an idle backup, the same pair clears", !!swapEdge({ ...ewers, idleBackup: "JAX QB3" }, purdy)?.clears);

  const captures: Array<[string, () => RealLeagueSnapshot]> = [
    ["Dec 12 pin", loadRegularSeasonSnapshot],
    ["Dec 15 pin", loadPlayoffWeekSnapshot],
    ["Dec 19 pin", loadOr39Snapshot],
    ["latest capture", () => loadRealLeagueSnapshot("izzydabomb", { allowStale: true })],
  ];
  // One process per capture: Sleeper's projections are cached by week, and three captures share weeks 15 and 16.
  const only = process.argv.find((a) => a.startsWith("--capture="))?.split("=")[1];
  if (!only) {
    for (const [label] of captures) {
      const run = spawnSync(process.execPath, [...process.execArgv, __filename, `--capture=${label}`], { encoding: "utf8" });
      process.stdout.write(run.stdout);
      check(`${label}`, run.status === 0, run.stderr.slice(-400));
    }
    console.log(`\nidle-backup-qb: ${passed} passed, ${failed} failed`);
    if (failed) process.exit(1);
    return;
  }
  for (const [label, load] of captures.filter(([l]) => l === only)) {
    const base = load();
    const ns = base.nfl_state as { season: string; week: number };
    const schedule = parseNflSchedule(csv, ns.season, ns.week);
    const first = Math.min(...[...schedule.byTeam.values()].map((k) => k.at.getTime()));
    const now = new Date(first - 2 * 86_400_000); // two days before the first kickoff: nothing is locked yet
    let fresh = false;
    const seats = new Map<string, string>();
    for (const l of base.leagues) for (const u of l.users as unknown as Array<{ user_id: string; display_name: string }>) seats.set(u.user_id, u.display_name);
    for (const [user_id, name] of seats) {
      const snap = { ...base, user: { ...base.user, user_id, username: name, display_name: name } } as RealLeagueSnapshot;
      snap.leagues = base.leagues.filter((l) => (l.rosters as unknown as Array<{ owner_id: string | null }>).some((r) => r.owner_id === user_id));
      if (!snap.leagues.length) continue;
      const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
      // No saved emails in a replay: answer the profile lookup at once instead of three timed retries.
      const replay = globalThis.fetch;
      globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => (String(u instanceof Request ? u.url : u).includes("/rest/v1/profiles") ? new Response("[]", { headers: { "content-type": "application/json" } }) : replay(u, init))) as typeof fetch;
      console.info = console.warn = console.error = () => {};
      try {
        if (!fresh) { await forceRefreshPlayers(); fresh = true; }
        const res = await loadLineupPanel({ username: name, season: ns.season, week: ns.week, now, schedule, logTag: "idle-backup" });
        if ("error" in res) throw new Error(`${label} ${name}: ${res.error}`);
        for (const l of res.panel.leagues) {
          const where = `${label} · ${name} · ${l.leagueName.trim()}`;
          rows.set(where, lineupMoves(l).join("; "));
          whys.set(where, collectMoves({ ...res.panel, leagues: [l] }).map((m) => m.why).join(" | "));
          // The rule read straight off the raw capture, not off the engine's own flag.
          const scoring = (base.leagues.find((x) => x.league.league_id === l.leagueId)!.league as { scoring_settings?: unknown }).scoring_settings;
          const proj = await fetchWeekProjections(ns.season, ns.week, scoring as never);
          const isIdle = (id: string | null | undefined) => {
            const p = id ? base.players[id] : undefined;
            return !!p && p.position === "QB" && !!p.team && schedule.byTeam.has(p.team as string) && !proj.has(id!) && Number(p.depth_chart_order) >= 2;
          };
          const moved = new Set([...l.swaps.map((s) => s.starter.id), ...l.fixes.filter((f) => f.kind !== "game_time" || f.startFallback).map((f) => f.starter?.id)]);
          const named = new Set([...l.swaps.map((s) => s.bench.id), ...l.fixes.map((f) => f.replacement?.id)]);
          const free = (l.benchAtSend ?? []).filter((b) => b.playable && !named.has(b.id) && (b.exp ?? 0) >= SWAP_GAP_PTS);
          for (const s of l.startersAtSend ?? []) {
            if (!isIdle(s.id)) continue;
            idleSet++;
            const better = free.find((b) => b.pos && (SLOT_ELIGIBLE[s.slot] ?? []).includes(b.pos));
            check(`${where}: ${s.name} does not stay in at ${s.slot} over a bench player who will play`, moved.has(s.id!) || !better, `${better?.name} ${better?.exp}`);
          }
          for (const sw of l.swaps) check(`${where}: ${sw.bench.name} is not a backup told to start`, !isIdle(sw.bench.id));
          for (const m of l.matchups) check(`${where}: no matchup read names a backup QB`, !isIdle(m.starter.id) && !isIdle(m.alt?.id));
          for (const f of l.fixes) {
            if (!isIdle(f.replacement?.id)) continue;
            const better = free.find((b) => b.pos && (SLOT_ELIGIBLE[f.slot] ?? []).includes(b.pos));
            check(`${where}: ${f.replacement!.name}, a backup, does not fill ${f.slot} over a bench player who will play`, !better, better?.name);
          }
        }
      } finally {
        console.info = quiet.info;
        console.warn = quiet.warn;
        console.error = quiet.error;
        restore();
      }
    }
  }
  const row = (k: string, re: RegExp) => k.startsWith(only) && check(`${k}: ${re.source}`, re.test(rows.get(k) ?? ""), rows.get(k));
  row("latest capture · lincolnenglish · 12 Man.", /start Brock Purdy over Quinn Ewers/);
  row("latest capture · goriIIabIizzardaIIiance · Finders Keepers 🏈🔐", /start Tommy DeVito over Quinn Ewers/);
  row("latest capture · bourbonbandit69 · The Final Countdown", /start Tanner McKee over Joe Milton/);
  row("Dec 12 pin · lincolnenglish · 12 Man.", /start Caleb Williams over Quinn Ewers.*start Brock Purdy over Will Howard/);
  const why = whys.get("latest capture · lincolnenglish · 12 Man.") ?? "";
  if (only === "latest capture") check("the reason is his job, never a 0.0 credited to Sleeper", why.includes("Sleeper lists Ewers as JAX's QB3 and projects no points for him; it projects Purdy for 19.0."), why);
  check("the captures hold idle backups in set lineups (else this file tests nothing)", idleSet > 0, `${idleSet}`);
  console.log(`  ${only}: ${passed} passed, ${failed} failed (${idleSet} idle backup QBs set)`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
