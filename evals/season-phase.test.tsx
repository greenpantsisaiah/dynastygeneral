/**
 * Issue #264, slice 3: one read of where a league is in its year
 * (`seasonPhase` / `offseasonReadShows`, src/lib/strategy/verdict/season-phase.ts),
 * shared by the league scout's "Your offseason" card (the /offseason ad's
 * landing) and the Tuesday brief.
 *
 * Bug: the scout gated the card on the trade deadline alone. In Sleeper's
 * "off" phase the week is 0, the deadline read as not passed, and the card
 * vanished for every dynasty and keeper league from February to August. In
 * "post" the scout printed trades closed while the brief printed them open.
 *
 *   npx tsx --tsconfig tsconfig.json evals/season-phase.test.tsx
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(id: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${id}${!ok && detail ? `: ${detail}` : ""}`);
}

async function main() {
  const { seasonPhase, offseasonReadShows, isOffseasonType } = await import("../src/lib/strategy/verdict/season-phase");

  console.log("1. The phase grid");
  const dyn = { best_ball: false, trade_deadline_week: 11, league_type: "dynasty" as const };
  const red = { best_ball: false, trade_deadline_week: 11, league_type: "redraft" as const };
  const bb = { best_ball: true, trade_deadline_week: null, league_type: "dynasty" as const };
  check("regular week 6 is in season, trades open", seasonPhase({ seasonType: "regular", nflWeek: 6, rules: dyn }).phase === "in_season" && seasonPhase({ seasonType: "regular", nflWeek: 6, rules: dyn }).window.open);
  check("regular week 15 is after the deadline", seasonPhase({ seasonType: "regular", nflWeek: 15, rules: dyn }).phase === "after_deadline");
  for (const wk of [19, 1, 18, null]) {
    const p = seasonPhase({ seasonType: "post", nflWeek: wk, rules: dyn });
    check(`post/${wk}: offseason, dynasty trades open whatever the week`, p.phase === "offseason" && p.window.open);
    const r = seasonPhase({ seasonType: "post", nflWeek: wk, rules: red });
    check(`post/${wk}: redraft trades stay done`, r.phase === "offseason" && !r.window.open && /rosters reset/.test(r.window.open ? "" : r.window.label));
    check(`post/${wk}: best ball never trades`, !seasonPhase({ seasonType: "post", nflWeek: wk, rules: bb }).window.open);
  }
  const off0 = seasonPhase({ seasonType: "off", nflWeek: 0, rules: dyn });
  check("off/0: the new season's leagues, trades on their own clock", off0.phase === "new_season" && off0.window.open);
  check("off: no offseason card (last season's standings and draft order are gone)", !offseasonReadShows("new_season", "dynasty"));
  check("the brief still treats post and off as its offseason", isOffseasonType("post") && isOffseasonType("off"));
  check("pre is the season, not the offseason", !isOffseasonType("pre") && seasonPhase({ seasonType: "pre", nflWeek: 0, rules: dyn }).phase === "in_season");
  check("the card shows for dynasty and keeper after the deadline and in post", offseasonReadShows("offseason", "dynasty") && offseasonReadShows("after_deadline", "keeper"));
  check("never in season, never for redraft or best ball", !offseasonReadShows("in_season", "dynasty") && !offseasonReadShows("offseason", "redraft") && !offseasonReadShows("offseason", "best_ball"));

  console.log("2. Real-league snapshot (izzydabomb): the scout and the brief in each phase");
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const errors: string[] = [];
  console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(String).join(" ").slice(0, 200));
  console.log = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { OffseasonCard } = await import("../src/components/scout/league-scout-view");
  const { readMove } = await import("../src/lib/email/welcome-read");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  type Row = { phase: string; id: string; kind: string; card: boolean; open: boolean; when: string | null; html: string; briefOpen: boolean | null; briefOff: boolean | null; moveWhen: string | null | undefined };
  const rows: Row[] = [];
  for (const [st, wk] of [[ns.season_type, ns.week], ["post", 19], ["post", 1], ["off", 0]] as const) {
    const base = { username: "izzydabomb", season: ns.season, nflWeek: wk as number, seasonType: st as string, seasonStartDate: ns.season_start_date ?? null, now };
    const first = await loadLeagueScout(base);
    const brief = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: wk as number, seasonType: st as string, logTag: "eval-season-phase", now });
    if (!first.ok) continue;
    for (const l of first.leagues) {
      const r = await loadLeagueScout({ ...base, leagueId: l.leagueId });
      if (!r.ok || !r.scout) continue;
      const s = r.scout;
      const b = brief.leagues.find((x) => x.leagueId === s.leagueId);
      rows.push({
        phase: `${st}/${wk}`,
        id: `${s.leagueName} (${s.kind})`,
        kind: s.kind,
        card: !!s.offseason,
        open: s.trade.open,
        when: s.offseason?.when ?? null,
        html: s.offseason ? renderToStaticMarkup(<OffseasonCard read={s.offseason} />) : "",
        briefOpen: b?.tradeWindow ? b.tradeWindow.open : null,
        briefOff: b ? (b.offseason ? b.offseason.tradesOpen : null) : null,
        moveWhen: b && (s.kind === "dynasty" || s.kind === "keeper") ? (readMove(b, s)?.when ?? null) : undefined,
      });
    }
  }
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  const planLike = (k: string) => k === "dynasty" || k === "keeper";
  const post = rows.filter((r) => r.phase.startsWith("post/"));
  const rollover = rows.filter((r) => r.phase === "off/0");
  check("the snapshot replay covered every phase", new Set(rows.map((r) => r.phase)).size === 4 && post.length >= 12 && rollover.length >= 6, `${rows.length} rows`);
  for (const r of rollover) {
    check(`${r.phase} ${r.id}: after the rollover, no offseason card (same day the homepage drops it, C-078)`, !r.card);
    if (r.briefOpen != null) check(`${r.phase} ${r.id}: the brief's trade window agrees with the scout`, r.briefOpen === r.open, `brief ${r.briefOpen} scout ${r.open}`);
  }
  for (const r of post) {
    if (planLike(r.kind)) {
      check(`${r.phase} ${r.id}: the offseason card shows`, r.card);
      check(`${r.phase} ${r.id}: trades read open, the card says so`, r.open && r.when === "while trades are open", String(r.when));
      check(`${r.phase} ${r.id}: the card names no reopen date`, !/reopen/.test(r.html));
      check(`${r.phase} ${r.id}: no "check again while trades are open"`, !/check again while trades are open/.test(r.html));
      if (r.moveWhen !== undefined) check(`${r.phase} ${r.id}: the welcome's move says trades are open, never a past reopen date`, r.moveWhen === null || r.moveWhen === "Trades are open", String(r.moveWhen));
    } else {
      check(`${r.phase} ${r.id}: no offseason card`, !r.card);
      check(`${r.phase} ${r.id}: no trade reads open`, !r.open);
    }
    if (r.briefOpen != null) check(`${r.phase} ${r.id}: the brief's trade window agrees with the scout`, r.briefOpen === r.open, `brief ${r.briefOpen} scout ${r.open}`);
    if (r.briefOff != null) check(`${r.phase} ${r.id}: the offseason brief's trades agree with the scout`, r.briefOff === r.open, `brief ${r.briefOff} scout ${r.open}`);
  }
  const live = rows.filter((r) => r.phase === `${ns.season_type}/${ns.week}`);
  for (const r of live) {
    if (ns.season_type !== "regular") continue;
    const expect = offseasonReadShows(seasonPhase({ seasonType: ns.season_type, nflWeek: ns.week, rules: { best_ball: r.kind === "best_ball", trade_deadline_week: r.open ? 99 : 1 } }).phase, r.kind);
    check(`${r.phase} ${r.id}: in the snapshot's own week the card follows the phase`, r.card === (expect && !r.open), `card ${r.card} open ${r.open}`);
  }
  // The replay has no Sleeper projections for some weeks ([week-projections:empty]); only the phase paths count here.
  const phaseErrors = errors.filter((e) => /\[(league-scout|eval-season-phase)[^\]]*\]/.test(e));
  check("no scout or brief error lines on the replay", phaseErrors.length === 0, phaseErrors.slice(0, 3).join(" | "));

  console.log("3. One door");
  const scout = readFileSync(join(process.cwd(), "src/lib/scout/league-scout.ts"), "utf8");
  const brief = readFileSync(join(process.cwd(), "src/lib/email/build-brief.ts"), "utf8");
  check("the scout reads seasonPhase, not tradeWindow", scout.includes("seasonPhase({") && !/\btradeWindow\(/.test(scout) && scout.includes("offseasonReadShows(phase, kind)"));
  check("the brief's league window reads seasonPhase", /leagueTradeWindow = seasonPhase\(/.test(brief) && !/\btradeWindow\(/.test(brief));
  const ob = readFileSync(join(process.cwd(), "src/lib/email/offseason-brief.ts"), "utf8");
  const oc = readFileSync(join(process.cwd(), "src/lib/scout/offseason.ts"), "utf8");
  check("the card's hold with trades open matches the offseason brief's (no 'check again')", /args\.trade\.open\s*\?\s*`No veteran on your roster is set to lose \$\{args\.minLost\} or more value points \(of 100\) by August, so age gives you no reason to sell this offseason\.`/.test(oc) && ob.includes("so age gives you no reason to sell this offseason."));
  check("isOffseasonType has one definition", !/function isOffseasonType/.test(ob));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  process.stderr.write(String(err?.stack ?? err) + "\n");
  process.exit(1);
});
