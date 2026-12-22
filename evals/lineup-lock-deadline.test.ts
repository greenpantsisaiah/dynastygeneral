/**
 * A lineup move's deadline is never after its own starter's kickoff.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lineup-lock-deadline.test.ts
 *
 * Why: on /home (izzydabomb, 12 Man., capture 2026-12-22) the card said "start Johnson for Barkley (out) by
 * Sun 3:25 PM CT" with Philadelphia playing Thursday 7:15 PM CT, and "start Fields for Tate (out) by Mon
 * 7:15 PM CT" with Tennessee playing Sunday 3:05 PM CT. A fill for an Out starter took the replacement's
 * kickoff alone. Sleeper locks the slot when the man in it kicks off, Out or not, so a manager who trusted
 * the time lost the slot. Every manager in every captured league is checked, from the Tuesday before.
 */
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
  const { ctWhen } = await import("../src/lib/email/game-day/lineup");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { forceRefreshPlayers } = await import("../src/lib/players/cache");
  const { lineupMoves } = await import("../src/lib/email/game-day/panel");
  const csv = readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8");
  const quiet = { info: console.info, warn: console.warn, error: console.error };
  let outFills = 0;
  let starterFirst = 0;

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
        const res = await loadLineupPanel({ username: name, season: ns.season, week: ns.week, now, schedule, logTag: "lock-deadline" });
        if ("error" in res) throw new Error(`${label} ${name}: ${res.error}`);
        for (const l of res.panel.leagues) {
          const where = `${label} · ${name} · ${l.leagueName.trim()}`;
          const moves = [
            ...l.fixes.map((f) => ({ what: `${f.replacement?.name ?? f.freeAgent?.name ?? "a pickup"} for ${f.starter?.name ?? "an empty slot"}`, lock: f.lock, starter: f.starter, kicks: [f.starter?.kickoff?.at, f.replacement?.kickoff?.at], out: f.kind === "cant_play" })),
            ...l.swaps.map((s) => ({ what: `${s.bench.name} over ${s.starter.name}`, lock: s.lock, starter: s.starter, kicks: [s.starter.kickoff?.at, s.bench.kickoff?.at], out: false })),
          ];
          for (const m of moves) {
            const kick = m.kicks.filter((d): d is Date => !!d);
            if (m.out && m.starter?.kickoff) {
              outFills++;
              if (kick[1] && kick[0] < kick[1]) {
                starterFirst++;
                const line = lineupMoves(l).join("; ");
                check(`${where}: the row never prints the replacement's later kickoff as the deadline`, !line.includes(`${m.starter.name} (out) by ${ctWhen(kick[1], l.asOf)}`), line);
              }
            }
            check(`${where}: ${m.what} is due before either man kicks off`, kick.every((k) => !!m.lock && m.lock.getTime() <= k.getTime()), `due ${m.lock ? ctWhen(m.lock, l.asOf) : "never"}, kickoffs ${kick.map((k) => ctWhen(k, l.asOf)).join(" and ")}`);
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
  check("the captures hold Out starters who kick off before their fill (else this file tests nothing)", starterFirst > 0, `${starterFirst} of ${outFills} fills`);
  console.log(`\nlineup-lock-deadline: ${passed} passed, ${failed} failed (${starterFirst} of ${outFills} Out starters kick off before their fill)`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
