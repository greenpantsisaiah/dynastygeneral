/**
 * Redraft and best ball league pages print no "Projected dynasty value"
 * (issue #596).
 *
 *   npx tsx --tsconfig tsconfig.json evals/rookie-value-format.test.tsx
 *
 * Why (customer seats, 2026-12-10 and 12-11, production): the rookie-debut
 * card printed "PROJECTED DYNASTY VALUE · 13 of 100 ... on the trade-value
 * scale this page uses" in Smells like jabroni spirit (redraft best ball),
 * 777. and Imaginary Football (redraft), while the top of the same page said
 * best ball has nothing to buy or sell. The block was gated on nothing but
 * years_exp 0.
 *
 * Runs the league page's own path on the committed real-league snapshot:
 * `isThisSeasonOnly` (the one format read the page passes down), then
 * `rookieValueIds`, then the `RubricProjection` block for each id.
 *  1. Redraft and best ball: no block, no "dynasty value" text, even though
 *     the old years_exp-only gate would have rendered one there.
 *  2. Dynasty and keeper: every rostered rookie still gets the block.
 *  3. The page reads the format once and the leaf never parses settings.
 */

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import {
  loadRealLeagueSnapshot,
  listRealLeagueSnapshots,
} from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const text = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/g, " ");

async function realLeagues() {
  console.log("\n1-2. real-league snapshot: the block follows the league format");
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { getLeague, getRosters, getLeagueUsers } =
    await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } =
    await import("../src/lib/engine/league-context");
  const { isThisSeasonOnly, leagueKind } =
    await import("../src/lib/email/build-brief");
  const { rookieValueIds } = await import("../src/lib/players/rookie-value");
  const { RubricProjection } =
    await import("../src/components/league/inflection-panel");
  const { evaluateForPlayer } =
    await import("../src/lib/engine/evaluation/wiring");

  const seasonOnly: string[] = [];
  const multiYear: string[] = [];
  const leaks: string[] = [];
  const oldGateHits: string[] = [];
  const missingBlock: string[] = [];
  let multiYearRendered = 0;
  try {
    for (const username of listRealLeagueSnapshots()) {
      const snap = loadRealLeagueSnapshot(username, { allowStale: true });
      const players = snap.players as Record<
        string,
        { age?: number; years_exp?: number; search_rank?: number }
      >;
      const restore = installSnapshotFetch(snap);
      try {
        for (const entry of snap.leagues) {
          const leagueId = entry.league.league_id;
          const name = entry.league.name.trim();
          const [league, rosters, users] = await Promise.all([
            getLeague(leagueId),
            getRosters(leagueId),
            getLeagueUsers(leagueId),
          ]);
          if (!league) continue;
          const draftState = await resolveDraftState(
            leagueId,
            snap.user.user_id,
          );
          const ctx = await buildLeagueContext({
            league,
            rosters,
            users,
            draftState,
            mySleeperUserId: snap.user.user_id,
          });
          const me = ctx.snapshot.rosters.find((r) => r.is_me);
          const playerIds = me?.player_ids ?? [];
          const yearsExpOf = (id: string) => players[id]?.years_exp;
          const thisSeasonOnly = isThisSeasonOnly(league);
          const label = `${name} (${leagueKind(league)})`;
          (thisSeasonOnly ? seasonOnly : multiYear).push(label);

          // The pre-#596 gate: every rostered rookie, any format.
          const oldIds = playerIds.filter((id) => yearsExpOf(id) === 0);
          const ids = rookieValueIds({ thisSeasonOnly, playerIds, yearsExpOf });

          let html = "";
          for (const id of ids) {
            const v = ctx.pricedPool.valueMap.get(id);
            if (!v) continue;
            const p = players[id] ?? {};
            const out = evaluateForPlayer({
              player_signals: null,
              team_signals: null,
              ktc_value: v.value,
              adp: null,
              search_rank:
                typeof p.search_rank === "number" ? p.search_rank : null,
              position: v.position,
              age: typeof p.age === "number" ? p.age : null,
              years_exp: typeof p.years_exp === "number" ? p.years_exp : null,
            });
            if (!out) continue;
            const one = text(
              renderToStaticMarkup(<RubricProjection out={out} />),
            );
            if (!thisSeasonOnly) {
              multiYearRendered++;
              if (!/dynasty value/i.test(one)) missingBlock.push(`${label}/${id}`);
            }
            html += one;
          }

          if (thisSeasonOnly) {
            if (oldIds.some((id) => ctx.pricedPool.valueMap.has(id)))
              oldGateHits.push(label);
            if (ids.length > 0 || /dynasty value/i.test(html))
              leaks.push(label);
          } else if (ids.length !== oldIds.length) {
            missingBlock.push(`${label}: ${ids.length} of ${oldIds.length} rookies`);
          }
        }
      } finally {
        restore();
      }
    }
  } finally {
    console.warn = origWarn;
    console.error = origError;
  }

  check(
    "the snapshot has redraft or best ball leagues to check",
    seasonOnly.length >= 3,
    seasonOnly.join(", "),
  );
  check(
    "the old years_exp-only gate printed the block in at least one of them",
    oldGateHits.length >= 1,
    oldGateHits.join(", ") || "no rostered rookie in any redraft league",
  );
  check(
    "no redraft or best ball page renders a dynasty value block",
    leaks.length === 0,
    leaks.join(", ") || undefined,
  );
  check(
    "dynasty and keeper leagues are in the snapshot",
    multiYear.length >= 3,
    multiYear.join(", "),
  );
  check(
    "dynasty and keeper rookies still get the block",
    multiYearRendered >= 1 && missingBlock.length === 0,
    missingBlock.slice(0, 5).join("; ") || `${multiYearRendered} rendered`,
  );
}

function sourceGuards() {
  console.log("\n3. the format is read once and passed down");
  const page = readFileSync("src/app/leagues/[leagueId]/page.tsx", "utf8");
  check(
    "the page reads thisSeasonOnly from isThisSeasonOnly",
    /const thisSeasonOnly = isThisSeasonOnly\(league\)/.test(page),
  );
  check(
    "the rookie rubric ids come from rookieValueIds with that read",
    /rookieValueIds\(\{\s*thisSeasonOnly,/.test(page),
  );
  check(
    "no years_exp-only rookie filter feeds the rubric block",
    !/player_ids \?\? \[\]\)\.filter\(\s*\(id\) => playersMap\.get\(id\)\?\.years_exp === 0/.test(
      page,
    ),
  );
  const panel = readFileSync(
    "src/components/league/inflection-panel.tsx",
    "utf8",
  );
  check(
    "the leaf component never parses league settings",
    !/settings|best_ball|leagueKind/.test(panel),
  );
}

async function main() {
  console.log("Rookie dynasty value follows the league format (#596)");
  await realLeagues();
  sourceGuards();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
