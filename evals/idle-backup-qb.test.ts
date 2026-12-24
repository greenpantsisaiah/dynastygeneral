/**
 * A backup QB nobody expects to play is a real start/sit comparison, never a skipped one (#1110).
 *
 *   npx tsx --tsconfig tsconfig.json evals/idle-backup-qb.test.ts
 *
 * Why: 12 Man. (lincolnenglish, capture 2026-12-12) set Quinn Ewers, then Jacksonville's QB3 behind a healthy
 * Trevor Lawrence, at superflex with Caleb Williams on the bench, and the page said nothing about him. Sleeper has
 * no projection for a QB3 and he had 1 game for that roster, so `swapEdge` had nothing to compare and skipped the
 * pair. The same gap ran the other way: a benched backup was ranked on his season rate, so Kyler Murray, behind a
 * healthy Kirk Cousins, was named to start over a receiver. Every manager in every captured league is checked.
 *
 * The exception (design-qa on #1122): a backup whose starter is Out, Doubtful or Questionable may be the starter,
 * and Sleeper has no row for him either. He is never counted at 0: Marcus Mariota behind Jayden Daniels.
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
  const { SLOT_ELIGIBLE, SWAP_GAP_PTS, expectedPts, healthyQbAhead, swapEdge } = await import("../src/lib/email/game-day/lineup");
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
            return !!p && p.position === "QB" && !!p.team && schedule.byTeam.has(p.team as string) && !proj.has(id!) && Object.values(base.players).some((q) =>
              q.position === "QB" && q.team === p.team && !q.injury_status && q.status === "Active" && Number(q.depth_chart_order) >= 1 && Number(q.depth_chart_order) < Number(p.depth_chart_order) && (proj.get(q.player_id as string) ?? 0) > 0);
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
  row("latest capture · bourbonbandit69 · The Final Countdown", /start Tanner McKee over Joe Milton/);
  row("Dec 12 pin · lincolnenglish · 12 Man.", /start Caleb Williams over Quinn Ewers.*start Brock Purdy over Will Howard/);
  const why = whys.get("latest capture · bourbonbandit69 · The Final Countdown") ?? "";
  if (only === "latest capture") check("the reason is his job, never a 0.0 credited to Sleeper", why.includes("Milton is Questionable and Sleeper projects no points for him; it projects McKee for 11.0 points. If Milton is named the starter, start him."), why);
  if (only === "latest capture") {
    row("latest capture · dbell0971 · Dynasty Disasters", /start (?!Joe Flacco)[\w .']+ for Kedon Slovis \(out\)/);
    row("latest capture · joeboch · Finders Keepers 🏈🔐", /start Omarion Hampton for Kedon Slovis \(out\)/);
    row("latest capture · ladovina11 · Europa", /replace Trevor Lawrence with free agent Spencer Rattler/);
    const added = ["dbell0971 · Dynasty Disasters", "joeboch · Finders Keepers 🏈🔐"].map((k) => `${rows.get(`latest capture · ${k}`)} ${whys.get(`latest capture · ${k}`)}`).join(" ");
    check("an idle backup's spot goes to the bench, never to a new pickup or an argument about one", !/free agent/i.test(added), added);
  }

  // Every backup who becomes the starter, on every team in the capture: tag everyone ahead of him and he is not idle.
  {
    const base = captures.find(([l]) => l === only)![1]();
    const ns = base.nfl_state as { season: string; week: number };
    const restore = installSnapshotFetch(base, { sleeperWeeks: true });
    const proj = await fetchWeekProjections(ns.season, ns.week, 1);
    restore();
    const all = Object.entries(base.players) as Array<[string, Record<string, unknown>]>;
    const read = (tag: string | null) => (id: string, p: Record<string, unknown>) =>
      healthyQbAhead(id, p.team as string, Number(p.depth_chart_order), new Map(all.map(([k, q]) => [k, q.position === "QB" && q.team === p.team && k !== id && Number(q.depth_chart_order) < Number(p.depth_chart_order) ? { ...q, status: "Active", injury_status: tag ?? q.injury_status } : q])) as never, proj);
    const backups = all.filter(([id, p]) => p.position === "QB" && p.team && Number(p.depth_chart_order) >= 2 && !proj.has(id));
    const idleNow = backups.filter(([id, p]) => read(null)(id, p));
    check("the capture holds backups behind a healthy starter", idleNow.length > 10, `${idleNow.length}`);
    for (const tag of ["Out", "IR", "Doubtful", "Questionable"])
      for (const [id, p] of backups) check(`${only}: ${p.full_name} (${p.team} QB${p.depth_chart_order}) is not idle when every QB ahead of him is ${tag}`, !read(tag)(id, p));
  }

  // The two real cases, through the live loader on the latest capture.
  if (only === "latest capture") {
    const seat = async (name: string, tags: Record<string, string>, now: Date) => {
      const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
      const ns = base.nfl_state as { season: string; week: number };
      const user_id = (base.leagues.flatMap((l) => l.users) as unknown as Array<{ user_id: string; display_name: string }>).find((u) => u.display_name === name)!.user_id;
      const players = Object.fromEntries(Object.entries(base.players).map(([k, p]) => [k, tags[p.full_name as string] ? { ...p, injury_status: tags[p.full_name as string] } : p]));
      const snap = { ...base, players, user: { ...base.user, user_id, username: name, display_name: name }, leagues: base.leagues.filter((l) => (l.rosters as unknown as Array<{ owner_id: string | null }>).some((r) => r.owner_id === user_id)) } as RealLeagueSnapshot;
      const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
      const replay = globalThis.fetch;
      globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => (String(u instanceof Request ? u.url : u).includes("/rest/v1/profiles") ? new Response("[]", { headers: { "content-type": "application/json" } }) : replay(u, init))) as typeof fetch;
      console.info = console.warn = console.error = () => {};
      try {
        await forceRefreshPlayers();
        const res = await loadLineupPanel({ username: name, season: ns.season, week: ns.week, now, schedule: parseNflSchedule(csv, ns.season, ns.week), logTag: "idle-backup" });
        if ("error" in res) throw new Error(res.error);
        return res.panel.leagues;
      } finally {
        Object.assign(console, quiet);
        restore();
      }
    };
    const inactives = new Date("2026-12-27T16:35:00Z"); // Sun 10:35 AM CT, five minutes after the inactives
    const dd = (await seat("jeremy_sampley", { "Jayden Daniels": "Out" }, inactives)).find((l) => l.leagueName.trim() === "Dynasty Disasters")!;
    const ddRow = lineupMoves(dd).join("; ");
    check("Daniels ruled out: his backup Mariota, on the bench, starts for him", /start Marcus Mariota for Jayden Daniels \(out\)/.test(ddRow), ddRow);
    check("Daniels ruled out: nobody is cut for a free agent QB", !/Will Howard|projected 0\b/.test(ddRow), ddRow);
    const jax = (await seat("lincolnenglish", { "Trevor Lawrence": "Out" }, new Date("2026-12-23T20:30:00Z"))).find((l) => l.leagueName.trim() === "12 Man.")!;
    const jaxText = JSON.stringify([lineupMoves(jax), collectMoves({ week: 16, leagues: [jax], skipped: [] }).map((m) => m.why)]);
    check("Lawrence out: Ewers, next in line, is never called a QB3 with no points coming", !/Sleeper lists Ewers/.test(jaxText), jaxText);
  }
  check("the captures hold idle backups in set lineups (else this file tests nothing)", idleSet > 0 || only !== "latest capture", `${idleSet}`);
  console.log(`  ${only}: ${passed} passed, ${failed} failed (${idleSet} idle backup QBs set)`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
