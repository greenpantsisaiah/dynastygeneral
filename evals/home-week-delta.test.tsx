/**
 * /home says what changed since last week on its first screen (#657, P3).
 *
 *   npx tsx --tsconfig tsconfig.json evals/home-week-delta.test.tsx
 *
 * The week's change was computed (`digest.week_summary`, `playoffDelta`) but
 * sat in the WeekTable, which stacks under the whole feed on a phone. Now the
 * kicker is the week in one line ("Wk 13: 4-3 · 12 Man. playoffs 40% \u2192 10%")
 * and each team tile's "Playoffs" label carries its change ("+5 wk 13"; nothing when the chance did not move).
 * Real-league snapshot (izzydabomb, regular-season pin, Sun 9 AM CT), the same
 * assembly as src/app/home/page.tsx. Checks:
 *   - the kicker's league and both numbers are the brief's "The biggest swing";
 *   - every tile arrow equals `playoffDelta` for its league and sits beside the
 *     same printed chance; no arrow in a bracket league or at 0% both weeks;
 *   - the WeekTable no longer repeats the summary sentence; the kicker is one
 *     line at 390px (character budget).
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { weekSwingKicker, playoffChangeLabel, KICKER_LEAGUE_MAX } from "../src/lib/decisions/week-clock";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

/** Characters that fit one line of the 11px mono, 0.16em-tracked kicker in a 358px column (390px less padding). */
const KICKER_ONE_LINE_CHARS = 42;

async function main() {
  console.log("1. The wording");
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  check("record and swing", weekSwingKicker({ resultsWeek: 13, record: { wins: 4, losses: 3, ties: 0 }, swing: { leagueName: "12 Man.", before: 0.4, now: 0.1 }, pct }) === "Wk 13: 4-3 · 12 Man. playoffs 40% \u2192 10%");
  check("no swing keeps the clock kicker", weekSwingKicker({ resultsWeek: 13, record: { wins: 4, losses: 3, ties: 0 }, swing: null, pct }) === null);
  check("a long league name is cut at a word", (weekSwingKicker({ resultsWeek: 13, record: { wins: 1, losses: 0, ties: 0 }, swing: { leagueName: "Smells like jabroni spirit", before: 0.5, now: 0.2 }, pct }) ?? "").includes("Smells like…"));
  check("labels: the week table's + and minus", playoffChangeLabel({ delta: 5, week: 13 }) === "+5 wk 13" && playoffChangeLabel({ delta: -30, week: 13 }) === "\u221230 wk 13");
  check("no move prints nothing (no \"held\")", playoffChangeLabel({ delta: 0, week: 13 }) === null);

  console.log("\n2. izzydabomb on the regular-season snapshot");
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { buildTradeDeskModel, playoffDelta, weekSwing } = await import("../src/lib/email/trade-desk/model");
  const { biggestSwing } = await import("../src/lib/email/trade-desk/render");
  const { fmtPct } = await import("../src/lib/email/trade-desk/league-week");
  const { homeTeamTiles } = await import("../src/lib/decisions/character");
  const { DecisionHome } = await import("../src/components/home/decision-feed");
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const cap = new Date(snap.captured_at);
  const sunday = new Date(cap.getTime() + ((7 - cap.getUTCDay()) % 7) * 86_400_000);
  const now = new Date(Date.UTC(sunday.getUTCFullYear(), sunday.getUTCMonth(), sunday.getUTCDate(), 15));
  const inputs = await loadWeekInputs({ username: snap.user.username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "eval-home-delta", withCharacter: true });
  const d = composeWeekDecisions({ inputs, ownerName: snap.user.username, tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
  const model = buildTradeDeskModel({ leagues: inputs.leagues, ownerName: snap.user.username, resultsWeek: inputs.resultsWeek, tier: "pro", seasonStartDate: nfl.season_start_date ?? null, now } as never);
  const teams = homeTeamTiles(inputs.leagues, { items: d.items, firstMoves: inputs.lineups?.firstMoves, playoffChanges: d.playoffChanges });
  const body = renderToStaticMarkup(<DecisionHome digest={d.digest} items={d.items} focusId={null} hrefs={{ offer: () => "", coach: () => "", lineup: () => "", league: () => "", item: () => "", allLeagues: "" } as never} lineups={inputs.lineups} teams={teams} />);
  Object.assign(console, quiet);

  const sw = weekSwing(model);
  const brief = biggestSwing(model) ?? "";
  check("the week has a swing of 5 points or more", !!sw, brief);
  check("kicker is the week line", d.digest.kicker.startsWith(`Wk ${inputs.resultsWeek}: ${model.record.wins}-${model.record.losses}`), d.digest.kicker);
  check("kicker league and both numbers equal the brief's biggest swing", !!sw && d.digest.kicker.includes(`playoffs ${fmtPct(sw.before)} \u2192 ${fmtPct(sw.now)}`) && brief.includes(sw.league.leagueName) && brief.includes(`from ${fmtPct(sw.before)} to ${fmtPct(sw.now)}`), `${d.digest.kicker} | ${brief}`);
  check("12 Man. playoffs 40% to 10% (the issue's case)", d.digest.kicker.includes("12 Man. playoffs 40% \u2192 10%"), d.digest.kicker);
  check("kicker fits one line at 390px", d.digest.kicker.length <= KICKER_ONE_LINE_CHARS, `${d.digest.kicker.length} chars`);
  check("league name cap leaves room", KICKER_LEAGUE_MAX + "Wk 13: 4-3 ·  playoffs 40% \u2192 10%".length <= KICKER_ONE_LINE_CHARS + 8);
  check("kicker renders first on the page", body.indexOf(d.digest.kicker.replace(/&/g, "&amp;")) > -1 && body.indexOf(d.digest.kicker) < body.indexOf("<h1"));
  check("WeekTable does not repeat the summary sentence", d.digest.week_summary === null && !/last week\. Your playoff chances/.test(body));

  for (const l of model.leagues) {
    const tile = teams.find((t) => t.leagueId === l.leagueId);
    if (!tile) continue;
    const name = l.leagueName.trim();
    const want = l.playoff ? null : playoffDelta(l.week);
    const c = tile.playoffChange ?? null;
    if (l.playoff || !tile.playoff) {
      check(`${name}: no arrow (bracket or no playoff number)`, c === null);
      continue;
    }
    if (c) {
      check(`${name}: arrow equals playoffDelta (${playoffChangeLabel(c)})`, c.delta === want && c.week === inputs.resultsWeek);
      check(`${name}: arrow sits beside the same printed chance`, fmtPct(tile.playoff.pct) === fmtPct(l.week!.playoff_now!), `${tile.playoff.label} vs ${fmtPct(l.week!.playoff_now!)}`);
      check(`${name}: arrow rendered`, body.includes(playoffChangeLabel(c) ?? "\u0000"));
    } else {
      check(`${name}: no arrow only for no move, no change data, or a mismatched chance`, want === 0 || want == null || fmtPct(tile.playoff.pct) !== fmtPct(l.week!.playoff_now!), `delta ${want}`);
    }
  }
  check("no tile prints \"held\"", !/held wk/.test(body));
  const byName = (n: string) => teams.find((t) => t.leagueName.trim() === n)?.playoffChange ?? null;
  check("Imaginary Football reads +5 wk 13", byName("Imaginary Football")?.delta === 5, JSON.stringify(byName("Imaginary Football")));
  check("12 Man. reads minus 30 wk 13", byName("12 Man.")?.delta === -30, JSON.stringify(byName("12 Man.")));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
