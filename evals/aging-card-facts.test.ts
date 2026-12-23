/**
 * The aging cards' two career facts are true for every rostered veteran.
 *
 * The case (#1117, QA, 2026-12-23, live league pages): 12 Man. printed "1348 career
 * carries (moderate mileage)" for Saquon Barkley, who had 1,826, because only
 * six seasons were summed. Europa printed "WR41 last season, WR43 the season
 * before" for Davante Adams, who finished WR9 and WR11, because Sleeper's 32
 * team-total rows ("TEAM_ARI") were ranked as receivers. No receiver could
 * finish above WR33, so none was ever offered "Continued WR1 production".
 *
 * Runs the production readers on the committed Sleeper season stats and the
 * production card builder on every roster of every snapshot league.
 *
 *   npx tsx --tsconfig tsconfig.json evals/aging-card-facts.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { getCareerUsage, getSeasonStats } from "../src/lib/players/season-stats";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

/** Regular-season carries through 2025: nflverse to 2024, Sleeper's 2025 row. */
const CAREER_CARRIES: Array<[string, string, number]> = [
  ["4866", "Saquon Barkley", 1826],
  ["3198", "Derrick Henry", 2662],
  ["4034", "Christian McCaffrey", 1658],
  ["4035", "Alvin Kamara", 1674],
  ["5995", "Justice Hill", 268],
];

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);

  console.log("1. Career carries are the whole career");
  const usage = await getCareerUsage("2026");
  for (const [id, name, carries] of CAREER_CARRIES) {
    check(`${name}: ${carries} carries through 2025`, usage.get(id)?.carries === carries, String(usage.get(id)?.carries));
  }

  console.log("2. Season rows are players, so a receiver's finish is his own");
  const [s2025, s2024] = await Promise.all([getSeasonStats("2025"), getSeasonStats("2024")]);
  const teamRows = [...s2025.keys(), ...s2024.keys()].filter((id) => id.startsWith("TEAM_"));
  check("no team-total row is read as a player", teamRows.length === 0, `${teamRows.length} rows`);

  console.log("3. Every rostered veteran's card, every league");
  const playersMap = new Map(Object.entries(snap.players).map(([id, p]) => [id, p as unknown as SleeperPlayer]));
  const truth = JSON.parse(
    readFileSync(join(__dirname, "fixtures/inflection/wr-season-ppr-2024-2025.json"), "utf8"),
  ) as { seasons: Record<string, Array<{ id: string; pts_ppr: number }>> };
  const wr1Ids = new Set(
    Object.values(truth.seasons).flatMap((rows) => [...rows].sort((a, b) => b.pts_ppr - a.pts_ppr).slice(0, 12).map((r) => r.id)),
  );
  let rbCards = 0;
  let wrCards = 0;
  let wr1Cards = 0;
  const wrong: string[] = [];
  for (const entry of snap.leagues) {
    const everyone = entry.rosters.flatMap((r) => (r.players as string[]) ?? []);
    const cards = await buildInflectionsFromSnapshot({
      snap: { season: "2026", scoring: ["PPR"], rosters: [{ is_me: true, player_ids: everyone }] } as unknown as LeagueSnapshot,
      playersMap,
      playerSignalsMap: new Map(),
      teamSignalsMap: new Map(),
      playerHealthMap: new Map(),
      prevSeasonStats: s2025,
      prevPrevSeasonStats: s2024,
      careerUsage: usage,
    });
    for (const card of cards) {
      const id = everyone.find((p) => (playersMap.get(p) as { full_name?: string } | undefined)?.full_name === card.player_name);
      for (const r of card.resolutions) {
        if (r.window === "aging_cliff_rb" && id && usage.has(id)) {
          rbCards++;
          const said = r.signals.find((s) => s.name === "Career mileage")?.observation ?? "";
          if (!said.startsWith(`${usage.get(id)!.carries.toLocaleString("en-US")} career carries through last season`)) wrong.push(`${card.player_name}: ${said}`);
        }
        if (r.window === "aging_cliff_wr" && id) {
          wrCards++;
          const wr1 = r.story_a_label === "Continued WR1 production";
          if (wr1) wr1Cards++;
          if (wr1 !== wr1Ids.has(id)) wrong.push(`${card.player_name}: ${r.story_a_label}`);
        }
      }
    }
  }
  check("aging RB and WR cards were built", rbCards > 0 && wrCards > 0, `${rbCards} RB, ${wrCards} WR`);
  check("a receiver with a top-12 season in 2024 or 2025 is offered WR1 production", wr1Cards > 0, `${wr1Cards} cards`);
  check("no card disagrees with the record", wrong.length === 0, [...new Set(wrong)].join("; ") || undefined);
  restore();

  console.log("4. A season that cannot be read shows no total, not a short one");
  const off = installSnapshotFetch(snap, { seasonStats: false });
  const quiet = console.error;
  console.error = () => {};
  // 2027 needs 2026, which is not in the cache yet and is not served here.
  const short = await getCareerUsage("2027").then(() => "total", () => "none");
  console.error = quiet;
  off();
  check("one unread season gives no career total", short === "none", short);

  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
