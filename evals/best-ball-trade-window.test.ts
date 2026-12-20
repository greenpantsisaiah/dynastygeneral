/**
 * Best ball does not close trades or waivers by itself (#410).
 *
 *   npx tsx --tsconfig tsconfig.json evals/best-ball-trade-window.test.ts
 *
 * Before: `tradeWindow` returned "Best ball league: no trades, waivers or lineup moves, so there is
 * nothing to buy or sell." on `format_rules.best_ball` alone, and the brief skipped the waiver check
 * for every best-ball league. Sleeper lets a best-ball league keep trades (`disable_trades: 0`) and
 * adds (`disable_adds: 0`) on. Real-league snapshot: "Smells like jabroni spirit" is best ball with
 * both off (reads exactly as before); a copy with both on must open the trade window and run the
 * waiver check.
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { tradeWindow, tradesOffLabel } from "../src/lib/strategy/verdict/trade-window";
import { tradeClosedGuard } from "../src/lib/coach/trade-closed";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const OLD = "Best ball league: no trades, waivers or lineup moves, so there is nothing to buy or sell.";

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}

async function main() {
  console.log("1. The canonical");
  const bbOff = { best_ball: true, trade_deadline_week: null, trades_disabled: true, adds_disabled: true };
  const off = tradeWindow(bbOff, 15);
  check("best ball with trades and adds off: closed, the old sentence word for word", !off.open && off.reason === "best_ball" && off.label === OLD && off.waivers_open === false);
  check("a caller with no settings read keeps the old reading (never opens a closed league)", !tradeWindow({ best_ball: true, trade_deadline_week: null }, 15).open);
  const bbOn = tradeWindow({ best_ball: true, trade_deadline_week: 13, trades_disabled: false, adds_disabled: false }, 10);
  check("best ball with trades on: open before the deadline", bbOn.open);
  const bbLate = tradeWindow({ best_ball: true, trade_deadline_week: 13, trades_disabled: false, adds_disabled: false, league_type: "dynasty" }, 15);
  check("best ball with trades on: closes on its deadline, not on best ball", !bbLate.open && bbLate.reason === "deadline_passed" && bbLate.waivers_open);
  const addsOnly = tradeWindow({ best_ball: true, trade_deadline_week: null, trades_disabled: true, adds_disabled: false }, 10);
  check("best ball, trades off, adds on: names only what is off", !addsOnly.open && addsOnly.reason === "best_ball" && addsOnly.waivers_open && !/waivers or/.test(addsOnly.label) && /Waiver adds are open/.test(addsOnly.label), !addsOnly.open ? addsOnly.label : "");
  const redOff = tradeWindow({ best_ball: false, trade_deadline_week: 13, trades_disabled: true, adds_disabled: false }, 5);
  check("a redraft league with trades turned off is closed (trades_off), waivers open", !redOff.open && redOff.reason === "trades_off" && redOff.waivers_open && !/Best ball/.test(redOff.label));
  const guard = (w: ReturnType<typeof tradeWindow>) => tradeClosedGuard({ season: "2026", week: 10, season_type: "regular", trade_window: w } as Parameters<typeof tradeClosedGuard>[0]);
  check("Coach guard: best ball with adds open does not say there are no waiver moves", !/no waiver/.test(guard(addsOnly)) && /waiver adds are open/.test(guard(addsOnly)));
  check("Coach guard: best ball with adds off still says so", /no waiver or lineup moves/.test(guard(off)));

  console.log("\n2. One sentence (no second best-ball 'nothing to buy or sell' string)");
  const hits = walk("src").filter((f) => readFileSync(f, "utf8").includes("no trades, waivers or lineup moves") && !f.endsWith("trade-window.ts"));
  check("the sentence lives only in trade-window.ts", hits.length === 0, hits.join(", "));
  check("tradesOffLabel is the one builder", tradesOffLabel(bbOff) === OLD);

  console.log("\n3. The brief on the real-league snapshot");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const now = new Date(snap.captured_at);
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const info = console.info;
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const run = async (s: typeof snap) => {
    const restore = installSnapshotFetch(s, { sleeperWeeks: true });
    console.log = () => {};
    console.info = () => {};
    try {
      return (await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] })).leagues;
    } finally {
      console.log = log;
      console.info = info;
      restore();
    }
  };
  const isJab = (name: string) => /jabroni/i.test(name);
  const asIs = (await run(snap)).find((l) => isJab(l.leagueName));
  const settings = (snap.leagues.find((x) => isJab(x.league.name))?.league.settings ?? {}) as Record<string, unknown>;
  check("fixture: jabroni is best ball with trades and adds off", settings.best_ball === 1 && settings.disable_trades === 1 && settings.disable_adds === 1, JSON.stringify({ b: settings.best_ball, t: settings.disable_trades, a: settings.disable_adds }));
  check("jabroni as-is: the trade window holds with the old sentence", !!asIs && !asIs.tradeWindow?.open && asIs.tradeWindow?.label === OLD, asIs?.tradeWindow && !asIs.tradeWindow.open ? asIs.tradeWindow.label : "open");
  check("jabroni as-is: no waiver check (adds are off)", !!asIs && !asIs.waiversChecked && (asIs.waivers?.length ?? 0) === 0);

  const opened = JSON.parse(JSON.stringify(snap)) as typeof snap;
  const jl = opened.leagues.find((x) => isJab(x.league.name))!;
  (jl.league.settings as Record<string, unknown>).disable_trades = 0;
  (jl.league.settings as Record<string, unknown>).disable_adds = 0;
  const on = (await run(opened)).find((l) => isJab(l.leagueName));
  const label = on?.tradeWindow && !on.tradeWindow.open ? on.tradeWindow.label : "";
  check("jabroni with trades on: no 'nothing to buy or sell' best-ball hold", !!on && !/Best ball league/.test(label), label);
  const tw = on?.tradeWindow;
  check("jabroni with trades on: the window reads its own clock (open, or closed only by its deadline or the season)", !!tw && (tw.open || tw.reason === "deadline_passed"), !tw ? "none" : tw.open ? "open" : tw.reason);
  // The waiver check runs in the regular season only; the capture's season type decides whether it can run here.
  if (ns.season_type === "regular") check("jabroni with adds on: the waiver check runs", !!on && on.waiversChecked === true);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
