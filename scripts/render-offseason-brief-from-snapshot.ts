/**
 * Render the Tuesday offseason brief (#264) from the committed real-league
 * snapshot, as if Sleeper's season type were "post" (week 19) or "off" (week 0).
 * Writes brief.html and brief.txt for screenshots (design-qa).
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-offseason-brief-from-snapshot.ts <username> <outDir> [--season-type=post|off] [--week=N]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, outDir = "render-out"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const seasonType = process.argv.find((a) => a.startsWith("--season-type="))?.split("=")[1] === "off" ? "off" : "post";
  const snap = structuredClone(loadRealLeagueSnapshot(username, { allowStale: true }));
  (snap.nfl_state as Record<string, unknown>).season_type = seasonType;
  const weekArg = process.argv.find((a) => a.startsWith("--week="))?.split("=")[1];
  (snap.nfl_state as Record<string, unknown>).week = weekArg != null ? Number(weekArg) : seasonType === "off" ? 0 : 19;
  installSnapshotFetch(snap);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeOffseasonBrief } = await import("../src/lib/email/offseason-brief");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const { leagues } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render:offseason" });
  const brief = composeOffseasonBrief({
    ownerName: username,
    sleeperUsername: username,
    leagues,
    appUrl: "https://www.dynastygeneral.app",
    unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?u=render",
    mailingAddress: "123 Test St, Chicago, IL 60601",
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "brief.html"), brief.html);
  writeFileSync(join(outDir, "brief.txt"), `${brief.subject}\n\n${brief.text}`);
  console.log(`rendered ${brief.reads.length} leagues (${seasonType}) to ${outDir}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
