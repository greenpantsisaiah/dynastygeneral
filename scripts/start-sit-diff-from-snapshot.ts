/**
 * Lists every lineup call that changes when Sleeper's projections feed the
 * start/sit math (PROJ_BLEND, PR #468), on the committed real-league snapshot
 * and the captured Sleeper weeks (sleeper-weeks-<season>.json): the same
 * league, clock and stats, once with projections and once without.
 * Usage: npx tsx scripts/start-sit-diff-from-snapshot.ts <username> <games.csv> [--now=ISO] [--out=path.md]
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, csvPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!username || !csvPath) throw new Error("usage: start-sit-diff-from-snapshot.ts <username> <games.csv> [--now=ISO] [--out=path.md]");
  const snap = loadRealLeagueSnapshot(username);
  const ns = snap.nfl_state as { season: string; week: number };
  const now = new Date(process.argv.find((a) => a.startsWith("--now="))?.split("=")[1] ?? "2026-12-05T16:00:00Z");
  const outPath = process.argv.find((a) => a.startsWith("--out="))?.split("=")[1];
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { collectMoves } = await import("../src/lib/email/game-day/panel");
  const schedule = parseNflSchedule(readFileSync(csvPath, "utf8"), ns.season, ns.week);
  type Panel = Exclude<Awaited<ReturnType<typeof loadLineupPanel>>, { error: string }>["panel"];
  // One process per mode: the Sleeper week fetches are cached in-process (recent-production.ts).
  const mode = process.argv.find((a) => a.startsWith("--mode="))?.split("=")[1];
  if (mode) {
    installSnapshotFetch(snap, { sleeperWeeks: mode === "rate" ? "stats-only" : true });
    const res = await loadLineupPanel({ username, season: ns.season, week: ns.week, now, schedule, logTag: "start-sit-diff" });
    if ("error" in res) throw new Error(res.error);
    process.stdout.write("\n@@PANEL@@" + JSON.stringify(res.panel));
    return;
  }
  const run = (m: string): Panel => {
    const out = execFileSync("npx", ["tsx", "--tsconfig", "tsconfig.json", __filename, username, csvPath, `--now=${now.toISOString()}`, `--mode=${m}`], { encoding: "utf8", maxBuffer: 1 << 28 });
    const p = JSON.parse(out.slice(out.lastIndexOf("@@PANEL@@") + 9));
    // Dates come back as strings; the move rows only need them for clock labels.
    const revive = (o: unknown): unknown => Array.isArray(o) ? o.map(revive) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : revive(v)])) : o;
    return revive(p) as Panel;
  };
  const rate = run("rate");
  const proj = run("proj");
  const lines: string[] = [`Start/sit calls: rate only vs with Sleeper's projections. ${username}, week ${ns.week}, clock ${now.toISOString()}.`, ""];
  const rows = (p: Panel, leagueId: string) => new Set(collectMoves({ ...p, leagues: p.leagues.filter((l) => l.leagueId === leagueId) }).filter((m) => m.kind !== undefined).map((m) => m.row));
  let changed = 0;
  for (const l of proj.leagues) {
    const before = rows(rate, l.leagueId), after = rows(proj, l.leagueId);
    const gone = [...before].filter((r) => !after.has(r)), added = [...after].filter((r) => !before.has(r));
    lines.push(`## ${l.leagueName.trim()} (projections read: ${l.projected ? "yes" : "no"})`);
    if (!gone.length && !added.length) lines.push("- No call changes.");
    for (const r of gone) lines.push(`- Dropped: ${r}`);
    for (const r of added) lines.push(`- New: ${r}`);
    const why = collectMoves({ ...proj, leagues: [l] }).filter((m) => added.includes(m.row)).map((m) => `  - why: ${m.why}`);
    lines.push(...why);
    // Close calls the bar held: the bench player the blend favors by under SWAP_GAP_PTS.
    for (const b of l.benchAtSend ?? []) {
      if (b.proj == null || b.vs?.starterProj == null || b.vs.clears || b.proj <= b.vs.starterProj) continue;
      const out = b.injury || b.offRoster;
      lines.push(`- ${out ? `Not swapped (${b.injury ?? b.offRoster})` : "Held close"}: ${b.name} (Sleeper ${b.proj}) vs ${b.vs.starter} at ${b.vs.slot} (Sleeper ${b.vs.starterProj})`);
    }
    changed += gone.length + added.length;
    lines.push("");
  }
  for (const s of proj.skipped) lines.push(`- Skipped: ${s.leagueName} (${s.reason})`);
  lines.push("", `Total changed rows: ${changed}.`);
  const md = lines.join("\n");
  console.log(md);
  if (outPath) writeFileSync(outPath, md);
}

main().catch((e) => {
  console.error("[start-sit-diff]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
