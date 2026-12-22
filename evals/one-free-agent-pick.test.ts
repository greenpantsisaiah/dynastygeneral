/**
 * One hole, one free agent, on every surface (#485 follow-up, #476, #491).
 *
 * The Dec 7 capture named Marcus Mariota in the Game Day lineup fix ("replace
 * Daniels with free agent Marcus Mariota") and Mason Rudolph in the waiver
 * claim ("12 Man.: Add Mason Rudolph") for the same QB hole: the claim ranked
 * the pool by dynasty value, the lineup fix by role. Both now go through
 * pickHoleFreeAgent (src/lib/roster/free-agent-pick.ts).
 *
 * On the committed real-league snapshot with Sleeper's week replayed:
 *   1. every brief empty-slot claim and the lineup's free agent for that
 *      league and position name the same player (email, /home, /lineup and
 *      Coach all read loadLineupPanel);
 *   2. 12 Man.: Jayden Daniels (Out) -> Marcus Mariota, his backup, in both;
 *   3. the brief's pinned claim add is taken first when he still qualifies;
 *   4. the order: backup, then this week's projection, then recent points.
 *
 *   npx tsx --tsconfig tsconfig.json evals/one-free-agent-pick.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};

  console.log("\n1. The ranking (pure)");
  const { rankHoleFreeAgents } = await import("../src/lib/roster/free-agent-pick");
  const mk = (id: string, team: string, depthOrder: number | null) => ({ id, name: id, position: "QB" as const, team, injury: null, status: "Active", depthOrder });
  const pool = [mk("valuable-no-role", "NYJ", null), mk("projected", "PIT", 1), mk("backup", "WAS", 2), mk("role-only", "CLE", 3), mk("hurt", "DAL", 2)];
  pool[4] = { ...pool[4], injury: "Out" } as unknown as (typeof pool)[number];
  const recent = (id: string) => (id === "role-only" ? { known: 4, scored: 3, avg: 14, perGame: 14, lastWeek: 12, last: 15, quiet: 0 } : null);
  const proj = (id: string) => ({ projected: 11.6, "role-only": 4 } as Record<string, number>)[id] ?? 0;
  const starter = { name: "Jayden Daniels", team: "WAS", pos: "QB" as const, depthOrder: 1 };
  const r1 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, week: 13 });
  check("backup first, then projection, then role; no value-only or hurt player", JSON.stringify(r1.map((x) => x.c.id)) === JSON.stringify(["backup", "projected", "role-only"]), r1.map((x) => x.c.id));
  check("the backup's reason names the starter", r1[0].reason === "Jayden Daniels's backup", r1[0].reason);
  const r3 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, prefer: ["role-only"] });
  check("a preferred add (the brief's pinned claim) that qualifies goes first", r3[0]?.c.id === "role-only" && r3[0].basis === "preferred", r3.map((x) => x.c.id));
  const r4 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, prefer: ["hurt", "valuable-no-role"] });
  check("a preferred add who no longer qualifies is passed over", r4[0]?.c.id === "backup", r4.map((x) => x.c.id));
  const r2 = rankHoleFreeAgents(pool, { positions: ["QB"], recentOf: recent, projectionOf: null, week: 13 });
  check("no projection read: role ranks ahead of a depth starter with no points", r2[0]?.c.id === "role-only", r2.map((x) => x.c.id));
  const kick = new Map([["PIT", new Date("2026-12-06T18:00:00Z")], ["WAS", new Date("2026-12-06T21:25:00Z")], ["CLE", new Date("2026-12-07T01:20:00Z")]]);
  const r5 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, kickoffOf: (t) => kick.get(t), after: new Date("2026-12-06T21:00:00Z") });
  check("a clock drops anyone whose game kicks off first, and anyone with no game", JSON.stringify(r5.map((x) => x.c.id)) === JSON.stringify(["backup", "role-only"]), r5.map((x) => x.c.id));

  console.log("\n1b. A backup stepping in for an Out starter (startsFor)");
  const stepIn = { ...mk("mariota", "WAS", 2), startsFor: { id: "daniels", name: "Jayden Daniels", injury: "Out" } };
  const projS = (id: string) => ({ daniels: 19.4, projected: 11.6 } as Record<string, number>)[id] ?? 0;
  const r6 = rankHoleFreeAgents([mk("projected", "PIT", 1), stepIn], { positions: ["QB"], recentOf: () => null, projectionOf: projS, week: 13 });
  check("he is ranked on the starter's projection, ahead of a QB projected lower", r6[0]?.c.id === "mariota" && r6[0].points === 19.4, r6.map((x) => [x.c.id, x.points]));
  check("the starter's number is labelled as his: pointsFrom names the starter, reason names his job", r6[0]?.pointsFrom === "Jayden Daniels" && r6[0].reason === "Jayden Daniels's backup", r6[0]);
  check("a player with his own row keeps his own number and no pointsFrom", r6[1]?.pointsFrom === null && r6[1].points === 11.6, r6[1]);

  console.log("\n2. Real-league snapshot: the brief's claim and the lineup fix name one player");
  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  // A decided dynasty team fills a hole from its bench (OR38, evals/next-season-moves.test.ts); with every team
  // still in the race, the free-agent pick this file checks still applies.
  for (const l of snap.leagues) if (l.league.name.startsWith("Europa")) (l.league.settings as Record<string, unknown>).playoff_teams = l.rosters.length;
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { SLOT_ELIGIBLE } = await import("../src/lib/email/game-day/lineup");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date("2026-12-12T16:00:00Z"); // the Saturday Game Day send
    console.log = () => {};
    const { leagues } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: new Date(snap.captured_at) });
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "eval", claimAdds: new Map() });
    console.log = log;
    if ("error" in res) throw new Error(res.error);
    const claims = leagues.flatMap((l) => (l.waivers ?? []).filter((w) => w.reasonKind === "empty_slot"));
    log(`    (${claims.length} brief empty-slot claims on this snapshot)`);
    let compared = 0;
    for (const c of claims) {
      const l = res.panel.leagues.find((x) => x.leagueId === c.leagueId);
      // Every hole this claim could fill, whether the fix names a free agent OR a bench player (#494 QA:
      // Finders Keepers claimed Mariota while the fix put WR Pat Bryant in that superflex spot).
      const holeFixes = (l?.fixes ?? []).filter((f) => f.kind !== "game_time" && (SLOT_ELIGIBLE[f.slot] ?? []).includes(c.position) && (f.starter ? f.starter.pos === c.position : true));
      if (!holeFixes.length) continue;
      compared++;
      check(`${c.leagueName} ${c.position}: claim and lineup fix name one player`, holeFixes.some((f) => f.freeAgent?.id === c.add.id), { claim: c.add.name, lineup: holeFixes.map((f) => f.freeAgent?.name ?? `bench ${f.replacement?.name}`) });
    }
    log(`    (${compared} holes compared across the brief and the lineup)`);

    // Where Sleeper has a ruled-out starter and his backup in the free agents, the fix and the claim name the backup.
    const stepIns = res.panel.leagues.flatMap((l) => l.fixes.filter((f) => f.freeAgent?.pointsFrom).map((f) => ({ l, f })));
    log(`    (${stepIns.length} backup step-ins on this snapshot)`);
    for (const { l, f } of stepIns) {
      const fa = f.freeAgent!;
      check(`${l.leagueName}: ${fa.name} steps into ${fa.pointsFrom}'s job and the number is labelled as the starter's`, fa.reason === `${fa.pointsFrom}'s backup` && (fa.points ?? 0) > 0);
      const { benchWhy, benchSentence } = await import("../src/lib/email/game-day/panel");
      if (fa.overBench) {
        const txt = `${benchWhy(f)} | ${benchSentence(f, true)}`;
        check(`${l.leagueName}: no line credits ${fa.pointsFrom}'s projection to ${fa.name}`, !new RegExp(`${fa.name.split(" ").pop()} is projected ${String(Math.round((fa.points ?? 0) * 10) / 10)}`).test(txt), txt);
        check(`${l.leagueName}: the free agent is projected SWAP_GAP_PTS above the bench fit he beat`, fa.overBench.faPoints - fa.overBench.points >= 2, fa.overBench);
      }
    }
    const benchOver = res.panel.leagues.flatMap((l) => l.fixes.filter((f) => f.freeAgent?.overBench));
    for (const f of benchOver) check(`an overBench fix has no replacement`, !f.replacement);
    // Europa, Dec 12: Quinshon Judkins is Out of his FLEX spot; the best free agent Sleeper projects (Pat Bryant,
    // 9.9 on his own row) beats the best healthy bench fit (Brian Thomas Jr., 3.9) by more than SWAP_GAP_PTS, so the
    // hole is his. Bryant was drafted in Europa and later dropped; before Dec 15 the pool still read the draft's pick
    // log and offered Raheim Sanders (9.2) instead.
    const europa = res.panel.leagues.find((l) => l.leagueName === "Europa")!;
    const judkins = europa.fixes.find((f) => f.starter?.name === "Quinshon Judkins");
    check("Europa: Judkins's hole goes to the free agent projected 9.9, over the bench fit projected 3.9", judkins?.freeAgent?.name === "Pat Bryant" && !judkins.replacement && judkins.freeAgent.overBench?.name === "Brian Thomas Jr." && !judkins.freeAgent.pointsFrom, judkins?.freeAgent);
    const { benchWhy: bw } = await import("../src/lib/email/game-day/panel");
    check("Europa: the move says why, each projection once with its player named", bw(judkins!) === "your best bench fit, Brian Thomas Jr., is projected 3.9" && /projected 9\.9 points this week/.test(judkins!.freeAgent!.reason), bw(judkins!));
    // A hole whose bench fit is within SWAP_GAP_PTS stays on the bench: Dynasty Disasters' empty QB.
    const dd = res.panel.leagues.find((l) => l.leagueName === "Dynasty Disasters")!;
    const emptyQb = dd.fixes.find((f) => f.kind === "empty" && f.slot === "QB");
    check("Dynasty Disasters: the empty QB keeps the bench fit when no free agent clears the swap bar", !!emptyQb?.replacement && !emptyQb.freeAgent, emptyQb && { rep: emptyQb.replacement?.name, fa: emptyQb.freeAgent?.name });
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error = console.log;
  console.log(e);
  process.exit(1);
});
