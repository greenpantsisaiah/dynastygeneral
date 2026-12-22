/**
 * Scoreboard integrity (G03, 2026-09-15). Locks four things:
 *   1. The published CSV carries ONE row per cell key. The append-only
 *      backtest_runs table produced four rows for the 2022 v1 cell and
 *      the page rendered a stale one while the model card quoted another.
 *   2. dedupeNewest keeps the LAST row per key (the build script writes
 *      in created_at order), so a stale CSV still resolves to the newest.
 *   4. No public page claims a win the sample cannot support, and the
 *      /methodology chart prints the same cells as /scoreboard.
 *   3. headlineAverages derives the headline from the rows, includes a
 *      model only when it has every requested year, and rounds to 3.
 *
 *   npx tsx --tsconfig tsconfig.json evals/scoreboard.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  backtestMargins,
  dedupeNewest,
  duplicateKeys,
  headlineAverages,
  parseScoreboardCsv,
  spearmanMargin,
  type ScoreRow,
} from "../src/lib/scoreboard/rows";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

function row(p: Partial<ScoreRow>): ScoreRow {
  return {
    loss_function: "dynasty_v0_3yr_cumulative",
    model_version: "m@1qb",
    format: "1qb",
    prediction_year: "2022",
    spearman: "0.4",
    mar: "",
    n_pairs: "80",
    top_50_hit: "",
    top_100_hit: "",
    ktc_drift_mean: "",
    ktc_retention_pct: "",
    years_in_window: "3",
    notes: "",
    ...p,
  };
}

/** Public pages that print the backtest. */
const BACKTEST_PAGES = ["scoreboard", "scoreboard/methodology", "vs-fantasypros", "methodology"];

async function run() {
  console.log("\n── scoreboard integrity ──");

  const csv = readFileSync(
    resolve(process.cwd(), "data/scoreboard/scoreboard_v1.csv"),
    "utf8",
  );
  const rows = parseScoreboardCsv(csv);
  check("published CSV parses to rows", rows.length > 0, `${rows.length} rows`);
  const dupes = duplicateKeys(rows);
  check(
    "published CSV has one row per cell key (no superseded runs)",
    dupes.length === 0,
    dupes.length ? dupes.join("; ") : "clean",
  );
  const v1_2022 = rows.find(
    (r) =>
      r.model_version === "dynasty_general_v0_signals@1qb" &&
      r.prediction_year === "2022" &&
      r.loss_function === "dynasty_v0_3yr_cumulative",
  );
  check(
    "2022 v1 cell is the full-coverage run the model card quotes (0.4415)",
    v1_2022?.spearman === "0.4415",
    v1_2022?.spearman,
  );

  // dedupeNewest: last row per key wins.
  const stale = [
    row({ spearman: "0.3756" }),
    row({ spearman: "0.3778" }),
    row({ spearman: "0.4415" }),
    row({ model_version: "other@1qb", spearman: "0.1" }),
  ];
  const deduped = dedupeNewest(stale);
  check(
    "dedupeNewest keeps the last row per key",
    deduped.length === 2 &&
      deduped.find((r) => r.model_version === "m@1qb")?.spearman === "0.4415",
  );
  check("duplicateKeys names the repeated key", duplicateKeys(stale).length === 1);

  // headlineAverages: derived, complete-years-only, rounded.
  const three = [
    row({ model_version: "a@1qb", prediction_year: "2022", spearman: "0.4415", loss_function: "dynasty_v0_3yr_cumulative" }),
    row({ model_version: "a@1qb", prediction_year: "2023", spearman: "0.4744", loss_function: "dynasty_v0_2yr_cumulative" }),
    row({ model_version: "a@1qb", prediction_year: "2024", spearman: "0.3464", loss_function: "dynasty_v0_1yr_cumulative" }),
    row({ model_version: "b@1qb", prediction_year: "2022", spearman: "0.9" }),
    row({ model_version: "c@sf", prediction_year: "2022", spearman: "0.9" }),
    row({ model_version: "c@sf", prediction_year: "2023", spearman: "0.9", loss_function: "dynasty_v0_2yr_cumulative" }),
    row({ model_version: "c@sf", prediction_year: "2024", spearman: "0.9", loss_function: "dynasty_v0_1yr_cumulative", format: "sf" }),
  ];
  const avgs = headlineAverages(three, { format: "1qb", years: [2022, 2023, 2024] });
  check(
    "headlineAverages averages the three years and rounds to 3 places",
    avgs.length === 1 && avgs[0].model_version === "a@1qb" && avgs[0].spearman_avg === 0.421,
    avgs.map((a) => `${a.model_version}=${a.spearman_avg}`).join(","),
  );
  check(
    "a model missing a year is excluded rather than averaged on fewer cells",
    !avgs.some((a) => a.model_version === "b@1qb"),
  );

  const live = headlineAverages(rows, { format: "1qb", years: [2022, 2023, 2024] });
  const dgv1 = live.find((a) => a.model_version === "dynasty_general_v0_signals@1qb");
  check(
    "live CSV headline for DG v1 matches MODEL_CARD 9.7 (0.421)",
    dgv1?.spearman_avg === 0.421,
    String(dgv1?.spearman_avg),
  );

  // 4. Margins and claims (QA sweep 2026-12-21). The pages typed "0.05 to
  // 0.10", called the average win "real", and /methodology said "We beat
  // KeepTradeCut on every horizon" beside a stale 0.393 for the 0.4415 cell.
  const m = backtestMargins(rows, [2022, 2023, 2024]);
  check("one Spearman of 0.42 on 70 players carries about ±0.2", Math.abs(spearmanMargin(0.42, 70) - 0.2) < 0.02, spearmanMargin(0.42, 70).toFixed(3));
  check("cell margins span 0.17 to 0.24, averages 0.13", m.cellMin.toFixed(2) === "0.17" && m.cellMax.toFixed(2) === "0.24" && m.average.toFixed(2) === "0.13", JSON.stringify(m));
  const ecr = live.find((a) => a.model_version === "fantasypros_ecr@1qb");
  const lead = (dgv1?.spearman_avg ?? 0) - (ecr?.spearman_avg ?? 0);
  const ns = rows.filter((r) => r.loss_function.startsWith("dynasty_v0_") && r.format === "1qb" && live.some((l) => l.model_version === r.model_version) && !r.model_version.includes("top20draft")).map((r) => Number(r.n_pairs));
  check("pages say 62 to 91 players per cell", Math.min(...ns) === 62 && Math.max(...ns) === 91, `${Math.min(...ns)} to ${Math.max(...ns)}`);
  check("the average lead is inside its margin, so no page may call it a win", lead < m.average, `${lead.toFixed(3)} < ${m.average.toFixed(3)}`);

  (globalThis as { React?: unknown }).React = React;
  const { SpearmanChart } = await import("../src/components/methodology/spearman-chart");
  const chart = renderToStaticMarkup(React.createElement(SpearmanChart)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const published = rows.filter((r) => r.loss_function.startsWith("dynasty_v0_") && r.format === "1qb" && live.some((l) => l.model_version === r.model_version) && r.model_version !== "dynasty_general_v0_nosignals@1qb");
  for (const r of published) {
    if (r.model_version.includes("top20draft")) continue;
    check(`/methodology chart prints the published ${r.model_version} ${r.prediction_year} cell`, chart.includes(Number(r.spearman).toFixed(3)), Number(r.spearman).toFixed(3));
  }
  check("chart places v1 first, second, third", /1st of 4.*2nd of 4.*3rd of 4/.test(chart));

  const BANNED: Array<[RegExp, string]> = [
    [/\b(we|dg|dynasty general|engine v\d)\s+(beats?|wins?|dominate[sd]?|outperforms?)\b/i, "a win over a named source needs level 3 evidence (claims register)"],
    [/\bv\d\s+(beats?|wins?|dominate[sd]?)\b/i, "a version win needs level 3 evidence too"],
    [/wins and losses/i, "R-003: every cell, not wins and losses"],
    [/\bbeat (it|us|v\d) by\b/i, "say scored higher: the sample cannot rank sources"],
    [/win is real|win convincingly/i, "the lead is inside its margin"],
    [/0\.05 to\s+±?0\.10/, "typed margin; use backtestMargins"],
    [/injury-driven busts|correctly downgrading/i, "MODEL_CARD 9.7: our engine shared those misses"],
    [/the field does not/i, "R-005: uniqueness claim"],
  ];
  const files = [...BACKTEST_PAGES.map((p) => `src/app/${p}/page.tsx`), "src/components/methodology/spearman-chart.tsx", "src/components/methodology/comparison-table.tsx"];
  for (const file of files) {
    const src = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ").replace(/\s+/g, " ");
    for (const [re, why] of BANNED) check(`${file} has no ${re.source}`, !re.test(src), why);
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

void run();
