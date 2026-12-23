/**
 * "If he is ruled out" lines never contradict themselves.
 *
 *   npx tsx --tsconfig tsconfig.json evals/if-out-bench-words.test.ts
 *
 * Why: /home (izzydabomb, 12 Man., capture 2026-12-22) said "if Justice Hill is ruled out by Sun 10:30 AM CT,
 * start Jonathon Brooks. Nobody on that bench fits." The note belonged to another clause, Jayden Daniels. With
 * two starters waiting on news in one league, the clause that needs a free agent says so itself.
 * Every manager in every league of the latest capture is checked, two days before the week's first kickoff.
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  if (!ok) console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
}

const NOTE = "Nobody on that bench fits.";

async function main() {
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { ifOutLines, ifOutSentence, pendingChecks } = await import("../src/lib/email/game-day/panel");
  type Check = ReturnType<typeof pendingChecks>[number];

  const mk = (starter: string, replacement: string | null, freeAgent: string | null): Check =>
    ({ starter, pos: "RB", replacement, freeAgent, league: "L", inLeague: "L", by: "Sun 10:30 AM", at: 1 }) as Check;
  const mixed = ifOutSentence([mk("A Back", null, "C Back (WAS RB)"), mk("B Back", "D Back", null)]);
  check(
    "one bench fit and one pickup: only the pickup says the bench has nobody",
    mixed === "If A Back is ruled out by Sun 10:30 AM CT, nobody on your bench fits: pick up free agent C Back (WAS RB) and start him; if B Back is ruled out by Sun 10:30 AM CT, start D Back.",
    mixed,
  );
  check("no bench fit anywhere: the note is said once, at the end", ifOutSentence([mk("A Back", null, "C Back")]).endsWith(`start him. ${NOTE}`));
  check("a bench fit for everyone: no note", !/nobody/i.test(ifOutSentence([mk("A Back", "D Back", null)])));

  const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = base.nfl_state as { season: string; week: number };
  const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
  const now = new Date(Math.min(...[...schedule.byTeam.values()].map((k) => k.at.getTime())) - 2 * 86_400_000);
  const quiet = { info: console.info, warn: console.warn, error: console.error };
  const seats = new Map<string, string>();
  for (const l of base.leagues) for (const u of l.users as unknown as Array<{ user_id: string; display_name: string }>) seats.set(u.user_id, u.display_name);
  let lineups = 0;
  let both = 0;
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
      const res = await loadLineupPanel({ username: name, season: ns.season, week: ns.week, now, schedule, logTag: "if-out-words" });
      if ("error" in res) throw new Error(`${name}: ${res.error}`);
      for (const l of res.panel.leagues) {
        lineups++;
        const cs = pendingChecks({ leagues: [l] });
        const fit = cs.some((c) => c.replacement);
        const none = cs.filter((c) => !c.replacement);
        if (!fit || !none.length) continue;
        both++;
        for (const line of [ifOutSentence(cs), ...ifOutLines(cs)]) {
          check(`${name} · ${l.leagueName.trim()}: no blanket "${NOTE}" beside a bench fit`, !line.includes(NOTE), line);
          check(`${name} · ${l.leagueName.trim()}: the clause with no bench fit says so`, line.includes("nobody on your bench fits: "), line);
        }
      }
    } finally {
      restore();
      Object.assign(console, quiet);
    }
  }
  // Refreshed captures change who is hurt, so a week with no such league is allowed; an empty sweep is not.
  check("the sweep read real lineups", lineups >= 50, `${lineups}`);
  console.log(`\nif-out-bench-words: ${passed} passed, ${failed} failed (${lineups} lineups, ${both} with both kinds)`);
  if (failed) process.exit(1);
}
main();
