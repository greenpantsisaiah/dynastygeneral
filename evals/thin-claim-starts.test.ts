/**
 * A "thin" waiver claim (startable depth below need, nobody hurt) is a lineup
 * upgrade only when the add would start this week. Otherwise it is a value
 * stash, and a stash never costs a player Sleeper projects to score (Isaiah,
 * Dec 3). QA 2026-12-15: the Week 15 brief told izzydabomb "add Baker
 * Mayfield, drop Raheim Sanders" in Imaginary Football, a redraft team in a
 * playoff game, while Sleeper projected Mayfield 17.3 under Bryce Young's 19.1
 * and Sanders started at FLEX.
 *
 * On the committed real-league snapshot (Dec 15 capture, week 15) with
 * Sleeper's projections replayed, at the Tuesday send.
 *
 *   npx tsx --tsconfig tsconfig.json evals/thin-claim-starts.test.ts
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
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    console.log = () => {};
    const { leagues } = await buildBriefLeagues({
      username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
      now: new Date("2026-12-15T15:00:00Z"), lastCalls: [],
    });
    console.log = log;

    // Week-15 projections straight from the replayed Sleeper capture, not from our code.
    const weeks = JSON.parse(readFileSync("evals/fixtures/real-leagues/sleeper-weeks-2026.json", "utf8")) as {
      projections: Record<string, Array<{ player_id: string; stats?: Record<string, number> }>>;
    };
    const proj = new Map((weeks.projections[String(ns.week)] ?? []).map((e) => [e.player_id, e.stats?.pts_ppr ?? 0]));
    const P = snap.players as Record<string, { position?: string }>;

    console.log("\n1. Every thin claim's add projects above a starter at his position this week");
    let thin = 0;
    for (const l of leagues) {
      const lg = snap.leagues.find((x) => x.league.league_id === l.leagueId)!;
      const me = lg.rosters.find((r) => r.owner_id === snap.user.user_id)!;
      for (const c of l.waivers ?? []) {
        if (c.reasonKind !== "thin") continue;
        thin++;
        const starters = ((me as { starters?: string[] }).starters ?? []).filter((id: string) => P[id]?.position === c.position);
        const addP = proj.get(c.add.id) ?? 0;
        check(`${l.leagueName}: ${c.add.name} (${addP}) would start over someone`, starters.some((id: string) => (proj.get(id) ?? 0) < addP), starters.map((id: string) => [id, proj.get(id)]));
      }
    }
    console.log(`  (${thin} thin claims checked)`);

    console.log("\n2. Imaginary Football: no Baker Mayfield claim, and the hold says why");
    const imag = leagues.find((l) => l.leagueName.startsWith("Imaginary"))!;
    check("no claim adds Baker Mayfield", !(imag.waivers ?? []).some((c) => c.add.name === "Baker Mayfield"), (imag.waivers ?? []).map((c) => c.add.name));
    check("no claim drops Raheim Sanders", !(imag.waivers ?? []).some((c) => c.drop?.name === "Raheim Sanders"));
    // Production's rubric values (#742) put Bryce Young among the league's
    // startable QBs, so the QB spot is no longer thin and Baker is not the
    // best unrostered player at all. Either way the league says what it checked:
    // a hold that names Baker says he would not start, and otherwise the
    // league's own line says no starting spot is empty, hurt or thin, or (with
    // Sleeper's projections) names the closest free agent and both projections.
    const holds = imag.waiverHolds ?? [];
    const bakerHold = holds.find((h) => h.add.name === "Baker Mayfield");
    check(
      "the league says why there is no claim (Baker would not start, or no spot is empty, hurt or thin, or the closest free agent's projection)",
      bakerHold
        ? /your (\d+\w\w-)?best QB by Sleeper's projection, .* so he would not start for you/.test(bakerHold.line)
        : holds.some((h) => (/is no lineup fix/.test(h.line) && /no starting spot is empty, hurt or thin/.test(h.line)) || /against this week's projections; the closest to your lineup, .* projects \d+\.\d Sleeper points this week, .* your (\d+\w\w-)?best \w+ by Sleeper's projection, .* \(\d+\.\d\)/.test(h.line)),
      holds.map((h) => h.line),
    );

    console.log("\n3. Hold lines end on one period (a name ending in Jr. keeps its own)");
    const lines = leagues.flatMap((l) => (l.waiverHolds ?? []).map((h) => h.line));
    check("no hold line ends in '..'", lines.every((s) => !/\.\.$/.test(s)), lines.filter((s) => /\.\.$/.test(s)));
  } finally {
    restore?.();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(e);
  process.exit(1);
});
