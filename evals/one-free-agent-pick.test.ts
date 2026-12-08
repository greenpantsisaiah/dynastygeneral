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
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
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
  const r2 = rankHoleFreeAgents(pool, { positions: ["QB"], recentOf: recent, projectionOf: null, week: 13 });
  check("no projection read: role ranks ahead of a depth starter with no points", r2[0]?.c.id === "role-only", r2.map((x) => x.c.id));
  const r3 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, prefer: ["role-only"] });
  check("a preferred add that qualifies goes first", r3[0]?.c.id === "role-only" && r3[0].basis === "preferred", r3.map((x) => x.c.id));
  const r4 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, prefer: ["hurt", "valuable-no-role"] });
  check("a preferred add who no longer qualifies is passed over", r4[0]?.c.id === "backup", r4.map((x) => x.c.id));
  const kick = new Map([["PIT", new Date("2026-12-06T18:00:00Z")], ["WAS", new Date("2026-12-06T21:25:00Z")], ["CLE", new Date("2026-12-07T01:20:00Z")]]);
  const r5 = rankHoleFreeAgents(pool, { positions: ["QB"], starter, recentOf: recent, projectionOf: proj, kickoffOf: (t) => kick.get(t), after: new Date("2026-12-06T21:00:00Z") });
  check("a clock drops anyone whose game kicks off first, and anyone with no game", JSON.stringify(r5.map((x) => x.c.id)) === JSON.stringify(["backup", "role-only"]), r5.map((x) => x.c.id));

  console.log("\n2. Real-league snapshot: the brief's claim and the lineup fix name one player");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { buildLineupDesk } = await import("../src/lib/email/game-day/panel");
    const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
    const { SLOT_ELIGIBLE } = await import("../src/lib/email/game-day/lineup");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date("2026-12-05T16:00:00Z"); // the Saturday Game Day send
    console.log = () => {};
    const { leagues } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: new Date(snap.captured_at) });
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "eval", claimAdds: new Map() });
    console.log = log;
    if ("error" in res) throw new Error(res.error);
    const claims = leagues.flatMap((l) => (l.waivers ?? []).filter((w) => w.reasonKind === "empty_slot"));
    check("the brief has empty-slot claims to compare", claims.length > 0, claims.length);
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
    check("at least one hole is compared across the two", compared > 0, compared);

    const man12 = res.panel.leagues.find((l) => l.leagueName === "12 Man.")!;
    const daniels = man12.fixes.find((f) => f.starter?.name === "Jayden Daniels");
    const claim12 = claims.find((c) => c.leagueName === "12 Man." && c.position === "QB");
    check("12 Man.: Daniels's hole names Mariota, his backup", daniels?.freeAgent?.name === "Marcus Mariota" && daniels.freeAgent.reason === "Jayden Daniels's backup", daniels?.freeAgent);
    check("12 Man.: the brief's QB claim is Mariota too", claim12?.add.name === "Marcus Mariota", claim12?.add.name);
    const desk = buildLineupDesk(res.panel)!;
    const row = desk.rows?.find((r) => r.leagueId === man12.leagueId);
    check("/home's 12 Man. row names the same free agent", !!row && /Mariota/.test(JSON.stringify(row)), row);
    check("Coach's 12 Man. lineup call names the same free agent", /Mariota/.test(JSON.stringify(coachLineupCall(man12, res.panel.week))), coachLineupCall(man12, res.panel.week).verdict);

    const finders = res.panel.leagues.find((l) => l.leagueName.startsWith("Finders Keepers"))!;
    const sf = finders.fixes.find((f) => f.starter?.name === "Michael Penix Jr.");
    const claimF = claims.find((c) => c.leagueId === finders.leagueId && c.position === "QB");
    check("Finders: Penix's superflex spot goes to Mariota (Daniels's backup, Daniels Out), not bench WR Pat Bryant", sf?.freeAgent?.name === "Marcus Mariota" && !sf.replacement && sf.freeAgent.overBench?.name === "Pat Bryant", sf && { fa: sf.freeAgent, rep: sf.replacement?.name });
    check("Finders: the brief's QB claim is Mariota, for the same reason", claimF?.add.name === "Marcus Mariota" && claimF.pickReason === "Jayden Daniels's backup", claimF && { add: claimF.add.name, why: claimF.pickReason });
    const { lineupMoves, benchWhy } = await import("../src/lib/email/game-day/panel");
    check("the move says why the free agent beats the bench", benchWhy(sf!) === "Sleeper projects Daniels's job for 19.4 points and has none for Mariota yet, to Pat Bryant's 8.5", benchWhy(sf!));
    check("no line credits Daniels's projection to Mariota", !/Mariota[^.;]{0,40}projected 19\.4/.test(benchWhy(sf!)), benchWhy(sf!));
    const fLines = JSON.stringify([lineupMoves(finders), buildLineupDesk(res.panel)!.rows?.find((r) => r.leagueId === finders.leagueId)]);
    check("no Finders line claims the bench has no fit", !/no bench fit|Nobody (healthy )?on (that|your) bench fits/.test(fLines), fLines.slice(0, 400));

    console.log("\n2b. The lineups line counts the inactives table's rows (#495)");
    const { movesSummary, ifOutRows } = await import("../src/lib/email/game-day/moves");
    const { pendingChecks } = await import("../src/lib/email/game-day/panel");
    const rows = ifOutRows(pendingChecks(res.panel));
    const sum = JSON.stringify(movesSummary({ panel: res.panel } as Parameters<typeof movesSummary>[0]));
    check("the inactives table has 2+ rows on this snapshot", rows.length >= 2, rows.length);
    check("the summary states the table's count, never a hardcoded 1", sum.includes(`inactives check for ${rows.length} players`) && !/1 check at/.test(sum), sum.slice(0, 300));

    console.log("\n2c. The headline count matches the moves, and the too-late lines are no roll call (reviewer on #494)");
    const { moveCountLine, missedLine, hasTooLate, lineupVerdict } = await import("../src/lib/email/game-day/panel");
    const { statusRecital } = await import("../src/lib/voice/tagline-rules");
    const withMove = res.panel.leagues.filter((l) => lineupMoves(l).length > 0);
    const mc = moveCountLine(res.panel);
    const m = mc.match(/^(\d+) of \d+ lineups? needs? a change/);
    check("every league with a live move is counted as needing a change", !!m && Number(m[1]) === res.panel.leagues.filter((l) => lineupVerdict(l).startsWith("Make ")).length && Number(m[1]) >= withMove.filter((l) => lineupVerdict(l).startsWith("Make ")).length, { mc, withMove: withMove.map((l) => l.leagueName) });
    check("Finders (a live move) is in the change count", lineupVerdict(finders).startsWith("Make ") && !!m, { verdict: lineupVerdict(finders), mc });
    const lateText = res.panel.leagues.filter(hasTooLate).map(missedLine).join(" ");
    check("too-late lines carry no status roll call (OR20)", statusRecital(lateText) === null, statusRecital(lateText) ?? lateText);

    // Sunday 12:30 PM CT: Penix is locked in Out in three leagues while live moves remain elsewhere.
    console.log = () => {};
    const sun = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date("2026-12-06T18:30:00Z"), schedule, logTag: "eval", claimAdds: new Map() });
    console.log = log;
    if ("error" in sun) throw new Error(sun.error);
    const sl = sun.panel.leagues;
    const smc = moveCountLine(sun.panel);
    const nums = [...smc.matchAll(/(?:^|; )(\d+)(?: of \d+ lineups?)? (?:needs?|waits?|is|are|has|have)\b/g)].map((x) => Number(x[1]));
    check("Sunday: the count's buckets add up to every lineup", nums.reduce((a, b) => a + b, 0) === sl.length, { smc, n: sl.length });
    check("Sunday: a league with a live move and a too-late slot counts as a change", Number(smc.match(/^(\d+) of/)?.[1]) === sl.filter((l) => lineupVerdict(l).startsWith("Make ")).length && sl.some((l) => lineupVerdict(l).startsWith("Make ") && hasTooLate(l)), smc);
    const sunLate = sl.filter(hasTooLate).map(missedLine).join(" ");
    check("Sunday: too-late lines carry no status roll call (OR20)", sunLate.length > 0 && statusRecital(sunLate) === null, statusRecital(sunLate) ?? sunLate);

    console.log("\n3. A pinned claim add that still qualifies is the lineup's pick");
    // Rudolph (PIT QB1, projected) qualifies for Daniels's hole; pinned, he goes first.
    console.log = () => {};
    const pinned = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "eval", claimAdds: new Map([[man12.leagueId, ["4972"]]]) });
    console.log = log;
    if ("error" in pinned) throw new Error(pinned.error);
    const d2 = pinned.panel.leagues.find((l) => l.leagueId === man12.leagueId)!.fixes.find((f) => f.starter?.name === "Jayden Daniels");
    check("the pinned add (Rudolph) fills Daniels's hole", d2?.freeAgent?.name === "Mason Rudolph" && d2.freeAgent.fromClaim === true, d2?.freeAgent);

    console.log("\n4. A pinned claim add who no longer qualifies: the claim card says who the fix starts and why");
    // Athan Kaliakmanis (WAS QB, listed Out) as the brief's claim for that hole.
    console.log = () => {};
    const hurt = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "eval", claimAdds: new Map([[man12.leagueId, ["13557"]]]) });
    console.log = log;
    if ("error" in hurt) throw new Error(hurt.error);
    const l3 = hurt.panel.leagues.find((l) => l.leagueId === man12.leagueId)!;
    const d3 = l3.fixes.find((f) => f.starter?.name === "Jayden Daniels");
    check("the fix keeps Mariota and records why the claim was passed over", d3?.freeAgent?.name === "Marcus Mariota" && d3.claimSkip?.why === "is listed Out", d3 && { fa: d3.freeAgent?.name, skip: d3.claimSkip });
    const { claimLineupNote } = await import("../src/lib/email/game-day/panel");
    const note = claimLineupNote({ leagueId: man12.leagueId, add: { name: "Athan Kaliakmanis" } }, hurt.panel.leagues);
    check("the claim card's line names the fix's player and the reason", note === "This week's lineup fix starts free agent Marcus Mariota instead: Athan Kaliakmanis is listed Out.", note);
    check("/home gets the same line for that claim", !!buildLineupDesk(hurt.panel)!.claimNotes?.some((n) => n.addName === "Athan Kaliakmanis" && n.note === note), buildLineupDesk(hurt.panel)!.claimNotes);
    check("no note when the fix took the claim's add", claimLineupNote({ leagueId: man12.leagueId, add: { name: "Mason Rudolph" } }, pinned.panel.leagues) === null);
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
