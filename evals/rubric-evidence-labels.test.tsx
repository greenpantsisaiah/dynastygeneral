/**
 * Rubric evidence rows read as plain words (issue #194).
 *
 *   npx tsx --tsconfig tsconfig.json evals/rubric-evidence-labels.test.tsx
 *
 * Why (2026-11-28 to 2026-12-07): the customer seats found raw engine ids
 * ("MACRO personnel_12_rate +3.2", "INTRINSIC ktc_value +24.1",
 * "Point estimate 0 (range 0-13)") under every league page's rookie cards,
 * nightly for ten nights, on dynasty, redraft and best ball leagues.
 *
 * Three guards:
 *  1. Every signal id a rubric can emit (parsed from the rubric sources)
 *     has a plain-words label in the one label map, so a new signal cannot
 *     reach a page as a raw id.
 *  2. On the committed real-league snapshot, the rubric projection block
 *     rendered for every rostered player of the user's in every league has
 *     no snake_case token, carries "of 100", and prints no "+0.0" row.
 *  3. No league surface renders a raw evidence `signal` field, and the
 *     copy fixes (model-as-"we", unsourced class claim, prototype badge)
 *     stay fixed.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  loadRealLeagueSnapshot,
  listRealLeagueSnapshots,
} from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import {
  EVIDENCE_LABELS,
  evidenceLabel,
  visibleEvidence,
} from "../src/lib/engine/evaluation/evidence-labels";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

// A team row with every coaching / scheme field set, so the rubric's
// macro / situation / variance rows (personnel_12_rate, oc_first_year...)
// fire in the render pass. Values are plausible, not a real team.
const SCHEME_ROW = {
  team: "TST",
  ol_continuity_score: 0.9,
  ol_grade_run: 0.7,
  ol_grade_pass: 0.7,
  rookie_ol_starters_count: 1,
  rookie_ol_position_breakdown: {},
  hc_id: null,
  hc_first_time_flag: true,
  hc_tenure_yrs: 0,
  hc_background_tag: null,
  oc_id: null,
  oc_tenure_yrs: 0,
  oc_first_year_with_team_flag: true,
  scheme_tag: "air_raid",
  staff_novelty_composite: 0.8,
  scheme_pace: null,
  pass_rate_neutral: 0.62,
  personnel_12_rate: 0.32,
  last_updated: "2026-12-07",
  updated_by: null,
} as never;

const SNAKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/;

/** Second argument of every evidence(...) call in a source file. */
function evidenceSignalIds(src: string): string[] {
  const ids: string[] = [];
  const re = /evidence\(\s*"[a-z]+"\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 0;
    let arg = "";
    for (; i < src.length; i++) {
      const c = src[i];
      if ((c === "," || c === ")") && depth === 0) break;
      if (c === "(" || c === "{") depth++;
      if (c === ")" || c === "}") depth--;
      arg += c;
    }
    for (const lit of arg.matchAll(/"([^"]+)"/g)) ids.push(lit[1]);
    const tpl = arg.match(/`([a-z_]+):\$\{/);
    if (tpl) {
      // rb.ts: `rb_role_tier:${roleTier}` fires for the hard-gate tiers.
      for (const tier of ["committee_member", "starter_uncertain"])
        ids.push(`${tpl[1]}:${tier}`);
    }
  }
  return ids;
}

function guardLabelMap() {
  console.log("\n1. every rubric signal id has a plain-words label");
  const dir = "src/lib/engine/evaluation/rubrics";
  const files = [
    ...readdirSync(dir).map((f) => join(dir, f)),
    "src/lib/engine/evaluation/util.ts",
  ];
  const ids = new Set<string>();
  for (const f of files)
    for (const id of evidenceSignalIds(readFileSync(f, "utf8"))) ids.add(id);
  check(
    "parsed a realistic number of signal ids",
    ids.size >= 30,
    `${ids.size} ids`,
  );
  const missing = [...ids].filter((id) => evidenceLabel(id) == null);
  check(
    "no unlabelled signal id",
    missing.length === 0,
    missing.join(", ") || undefined,
  );
  const badLabels = Object.entries(EVIDENCE_LABELS).filter(
    ([, l]) => SNAKE.test(l) || l.includes("—"),
  );
  check(
    "labels are plain words",
    badLabels.length === 0,
    badLabels.map(([k]) => k).join(", ") || undefined,
  );
  const hidden = visibleEvidence([
    { signal: "made_up_signal", value: 5 },
    { signal: "ktc_value", value: 11 },
    { signal: "personnel_12_rate", value: 0.01 },
    { signal: "age_curve", value: -0.8 },
  ]);
  check(
    "unknown ids, zero rows and the market base are not adjustment rows",
    hidden.length === 1 && hidden[0].label === "Age",
    JSON.stringify(hidden.map((h) => h.label)),
  );
}

async function guardRealLeagueRender() {
  console.log(
    "\n2. real-league snapshot: rubric projection renders plain words",
  );
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { getLeague, getRosters, getLeagueUsers } =
    await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } =
    await import("../src/lib/engine/league-context");
  const { RubricProjection } =
    await import("../src/components/league/inflection-panel");
  const { evaluateForPlayer } =
    await import("../src/lib/engine/evaluation/wiring");
  let rendered = 0;
  let withRows = 0;
  const leaks: string[] = [];
  const noUnit: string[] = [];
  const zeroRows: string[] = [];
  const noBase: string[] = [];
  const baseAsRow: string[] = [];
  try {
    for (const username of listRealLeagueSnapshots()) {
      const snap = loadRealLeagueSnapshot(username, { allowStale: true });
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
          const players = snap.players as Record<
            string,
            { age?: number; years_exp?: number; search_rank?: number }
          >;
          for (const id of me?.player_ids ?? []) {
            const v = ctx.pricedPool.valueMap.get(id);
            if (!v) continue;
            const p = players[id] ?? {};
            // Offline the Supabase signals are absent (market + age, the same
            // limit as value-sanity). A second pass loads a full team-signals
            // row so the coaching / scheme rows the seats saw also render.
            for (const team_signals of [null, SCHEME_ROW]) {
              const out = evaluateForPlayer({
                player_signals: null,
                team_signals,
                ktc_value: v.value,
                adp: null,
                search_rank:
                  typeof p.search_rank === "number" ? p.search_rank : null,
                position: v.position,
                age: typeof p.age === "number" ? p.age : null,
                years_exp: typeof p.years_exp === "number" ? p.years_exp : null,
              });
              if (!out) continue;
              const html = renderToStaticMarkup(<RubricProjection out={out} />);
              const text = html
                .replace(/<[^>]+>/g, " ")
                .replace(/&[a-z#0-9]+;/g, " ");
              rendered++;
              const hit = text.match(SNAKE);
              if (hit) leaks.push(`${name}/${id}: ${hit[0]}`);
              if (!/of 100/.test(text)) noUnit.push(`${name}/${id}`);
              if (/[+-]0\.0 pts/.test(text)) zeroRows.push(`${name}/${id}`);
              if (/ pts/.test(text)) {
                withRows++;
                // design-qa #490: the rows need a base to add to.
                if (!/Starts from the market price,\s+\d+ of 100/.test(text))
                  noBase.push(`${name}/${id}`);
                if (/Trade market value/.test(text))
                  baseAsRow.push(`${name}/${id}`);
              }
            }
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
    "rendered the block for real rostered players",
    rendered >= 50,
    `${rendered} renders`,
  );
  check(
    "evidence rows rendered (not only prior-driven caveats)",
    withRows >= 10,
    `${withRows} with rows`,
  );
  check(
    "no snake_case token in the rendered block",
    leaks.length === 0,
    leaks.slice(0, 5).join("; ") || undefined,
  );
  check(
    "the value carries its unit (of 100)",
    noUnit.length === 0,
    noUnit.slice(0, 5).join("; ") || undefined,
  );
  check(
    "rows start from the market price",
    noBase.length === 0,
    noBase.slice(0, 5).join("; ") || undefined,
  );
  check(
    "the market price is the base, never an adjustment row",
    baseAsRow.length === 0,
    baseAsRow.slice(0, 5).join("; ") || undefined,
  );
  check(
    "no +0.0 rows",
    zeroRows.length === 0,
    zeroRows.slice(0, 5).join("; ") || undefined,
  );
}

function guardSources() {
  console.log("\n3. league surfaces print no raw evidence id; copy fixes hold");
  const leagueDir = "src/components/league";
  const offenders = readdirSync(leagueDir)
    .filter((f) => f.endsWith(".tsx"))
    .filter((f) =>
      /\{\s*e\.signal\s*\}/.test(readFileSync(join(leagueDir, f), "utf8")),
    );
  check(
    "no {e.signal} render in league components",
    offenders.length === 0,
    offenders.join(", ") || undefined,
  );
  const cohort = readFileSync(
    join(leagueDir, "lane-cohort-distribution.tsx"),
    "utf8",
  );
  check(
    "cohort copy drops the model-as-we",
    !/^\s*we benchmarked/m.test(cohort),
  );
  const cabinet = readFileSync(
    join(leagueDir, "future-pick-cabinet.tsx"),
    "utf8",
  );
  check(
    "pick cabinet drops the unsourced class claim",
    !cabinet.includes("widely perceived"),
  );
  const progress = readFileSync(
    join(leagueDir, "draft-progress-panel.tsx"),
    "utf8",
  );
  check(
    "no prototype badge on the draft panel",
    !/>\s*v2 prototype\s*</.test(progress),
  );
}

async function main() {
  guardLabelMap();
  await guardRealLeagueRender();
  guardSources();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
