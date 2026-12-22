/**
 * The journeys read the players in a /home lineup row the way the row prints them.
 *
 *   npx tsx --tsconfig tsconfig.json evals/journey-move-names.test.ts
 *
 * Why (#1099, 2026-12-22): the nightly production walk failed with "Coach names none of CT. Then, CT.
 * Daniels". /home prints last names when a row is long, and the reader only knew two capitalized words in a
 * row, so it compared Coach with words that are no player. The same reader skips a row it finds no name in,
 * so a real miss could pass too. Every row every manager in every captured league gets is read here.
 */
import { readFileSync } from "node:fs";
import { moveNames } from "../scripts/journeys/move-names.cjs";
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
  const { forceRefreshPlayers } = await import("../src/lib/players/cache");
  const { rowLine } = await import("../src/lib/email/game-day/panel");
  const csv = readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8");
  const quiet = { info: console.info, warn: console.warn, error: console.error };
  let rows = 0;
  let shortRows = 0;

  // The row that failed on production, word for word.
  const live = "start Johnson for Barkley (out) by Thu 7:15 PM CT. Then start Fields for Tate (out) by Sun 3:05 PM CT. Check Daniels or Hill after inactives. Auto-subs are on here, so Sleeper can swap in a bench player if he is ruled inactive.";
  const read = (row: string) => moveNames(row).join("|");
  check("the Dec 22 production row reads its four players", read(live) === "Johnson|Barkley|Fields|Tate", read(live));
  check("suffixes and St. stay readable", read("start Brian Thomas Jr. over Amon-Ra St. Brown by Sun 12:00 PM CT.") === "Thomas|St. Brown");
  check("a sentence end is not part of a name", read("start Fields over Tate. Then start J.J. McCarthy over Nix.") === "Fields|Tate|McCarthy|Nix", read("start Fields over Tate. Then start J.J. McCarthy over Nix."));
  check("a row with no player reads as none", read("fill the empty K by Sun 12:00 PM CT, but no free-agent K has a role.") === "");

  const captures: Array<[string, () => RealLeagueSnapshot]> = [
    ["Dec 12 pin", loadRegularSeasonSnapshot],
    ["Dec 15 pin", loadPlayoffWeekSnapshot],
    ["Dec 19 pin", loadOr39Snapshot],
    ["latest capture", () => loadRealLeagueSnapshot("izzydabomb", { allowStale: true })],
  ];
  for (const [label, load] of captures) {
    const base = load();
    const ns = base.nfl_state as { season: string; week: number };
    const schedule = parseNflSchedule(csv, ns.season, ns.week);
    const first = Math.min(...[...schedule.byTeam.values()].map((k) => k.at.getTime()));
    const now = new Date(first - 2 * 86_400_000); // two days before the week's first kickoff: nothing is locked yet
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
        if (!fresh) { await forceRefreshPlayers(); fresh = true; } // the player map outlives a replay: read this capture's tags
        const res = await loadLineupPanel({ username: name, season: ns.season, week: ns.week, now, schedule, logTag: "journey-names" });
        if ("error" in res) throw new Error(`${label} ${name}: ${res.error}`);
        for (const l of res.panel.leagues) {
          const m = rowLine(l).match(/Make \d+ changes?: ([^\n]+)/); // what homeMoves() reads off the page
          if (!m) continue;
          rows++;
          const names = moveNames(m[1]);
          const players = [
            ...l.fixes.filter((f) => f.kind !== "game_time" || f.startFallback).flatMap((f) => [f.starter?.name, f.replacement?.name ?? f.freeAgent?.name]),
            ...l.swaps.flatMap((x) => [x.bench.name, x.starter.name]),
            ...(l.matchups ?? []).filter((c) => c.alt).flatMap((c) => [c.alt!.name, c.starter.name]),
          ].filter((n): n is string => !!n);
          if (players.some((n) => !m[1].includes(n))) shortRows++;
          const where = `${label} · ${name} · ${l.leagueName.trim()}`;
          const missed = players.filter((n) => !names.some((x) => n.includes(x)));
          const invented = names.filter((x) => !players.some((n) => n.includes(x)));
          check(`${where}: every moved player is read`, missed.length === 0, `${missed.join(", ")} in: ${m[1]}`);
          check(`${where}: nothing else is read as a player`, invented.length === 0, `${invented.join(", ")} in: ${m[1]}`);
        }
      } finally {
        console.info = quiet.info;
        console.warn = quiet.warn;
        console.error = quiet.error;
        restore();
      }
    }
  }
  check("the captures hold rows with last names only (else this file misses the case)", shortRows > 0, `${shortRows} of ${rows} rows`);
  console.log(`\njourney-move-names: ${passed} passed, ${failed} failed (${rows} rows, ${shortRows} with last names only)`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
