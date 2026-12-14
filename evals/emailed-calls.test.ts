/**
 * Every call an email made is saved (issue #294), on the committed real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json evals/emailed-calls.test.ts
 *
 * Builds the game-day panel and the weekly brief for each real-league user,
 * turns them into emailed_decision_items rows, and checks shape, stable ids,
 * preview send_mode, and that a non-trade row never reaches the trade readers.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const origWarn = console.warn;
  const origLog = console.log;
  const origError = console.error;
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { briefItemRows, gameDayRows, gameLineOf, lineupStatus, splitGameLines, GAME_LINE_PREDICTION } = await import("../src/lib/decisions/emailed-calls");
  const { stakesLine, renderGamesText } = await import("../src/lib/email/game-day/games");
  const { pctOf } = await import("../src/lib/email/game-day/panel");
  const { printedPct } = await import("../src/lib/strategy/verdict/format-odds");
  let sawLines = 0;
  const { emailedTradeRows, loadEmailedTrades, overlayEmailedTrades, saveEmailedTrades } = await import("../src/lib/decisions/emailed");
  const gamesCsv = readFileSync(join(__dirname, "fixtures", "real-leagues", "nflverse-games-2026.csv"), "utf8");
  const KINDS = new Set(["lineup_verdict", "lineup_swap", "lineup_fallback", "matchup_forecast"]);
  let sawGd = 0;
  let sawBrief = 0;

  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const restore = installSnapshotFetch(snap);
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    console.log(`\n${username}`);
    console.warn = () => {};
    console.error = () => {};
    console.log = () => {};
    const schedule = parseNflSchedule(gamesCsv, ns.season, ns.week);
    const res = schedule ? await loadLineupPanel({ username, season: ns.season, week: ns.week, now, schedule, logTag: "eval" }) : { error: "no schedule" };
    const { leagues, resultsWeek } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const brief = composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username,
      tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)",
      sendDate: now, preview: true,
    });
    console.warn = origWarn;
    console.error = origError;
    console.log = origLog;

    // ---- game day ----
    if ("error" in res) {
      check("game-day panel loads", false, res.error);
    } else {
      const rows = gameDayRows({ userId: "u", panel: res.panel, season: ns.season, templateVersion: "eval", sendMode: "preview", sentAt: now });
      sawGd += rows.length;
      const ids = rows.map((r) => r.item_id);
      check("game-day: one verdict row per league", rows.filter((r) => r.kind === "lineup_verdict").length === res.panel.leagues.length, `${res.panel.leagues.length} leagues`);
      check("game-day: item ids are unique and stable-shaped", new Set(ids).size === ids.length && ids.every((i) => i.startsWith(`gd:${ns.season}:${res.panel.week}:`)));
      check("game-day: ids rebuild identically", JSON.stringify(gameDayRows({ userId: "u", panel: res.panel, season: ns.season, templateVersion: "eval", sendMode: "preview", sentAt: now }).map((r) => r.item_id)) === JSON.stringify(ids));
      check("game-day: kinds are the new kinds only", rows.every((r) => KINDS.has(r.kind)));
      check("game-day: preview send_mode is kept", rows.every((r) => r.send_mode === "preview"));
      for (const l of res.panel.leagues) {
        const v = rows.find((r) => r.kind === "lineup_verdict" && r.league_id === l.leagueId)!;
        const it = v.item as { verdict: string; status: string; starters: unknown[] };
        check(`${l.leagueName}: verdict text and starters at send saved`, it.verdict.length > 0 && Array.isArray(it.starters) && it.starters.length > 0 && !/—/.test(it.verdict), it.status);
        check(`${l.leagueName}: status matches the verdict`, lineupStatus(l).status !== "optimal" || it.verdict.startsWith("Already optimal") || it.verdict.startsWith("No clear swap"), it.status);
        if (l.game && l.game.win_pct != null) {
          const f = rows.find((r) => r.kind === "matchup_forecast" && r.league_id === l.leagueId);
          check(`${l.leagueName}: the win % shown is saved`, !!f && (f.item as { win_pct: number }).win_pct === l.game.win_pct);
          // #536: the printed game line is a scoreable matchup_win_odds row, equal to what the email shows.
          const line = f ? gameLineOf(f) : null;
          sawLines += line ? 1 : 0;
          const shown = pctOf(l.game.win_pct);
          const gamesText = renderGamesText({ leagues: res.panel.leagues, lineupHref: () => "https://dynastygeneral.app/lineup" });
          check(`${l.leagueName}: game line logged with the printed and model chance`,
            !!line && line.prediction_type === GAME_LINE_PREDICTION && line.printed === shown && line.printed_pct === printedPct(l.game.win_pct) && line.model_pct === l.game.win_pct,
            line ? `${line.printed} printed, ${line.model_pct.toFixed(3)} model` : "no line");
          check(`${l.leagueName}: the logged line is the one the email prints`, stakesLine(l.game).startsWith(`${shown} to win`) && gamesText.includes(`${shown} to win`), shown);
          check(`${l.leagueName}: the line names both rosters from Sleeper's pairing`,
            !!line && line.roster_id === l.game.rosterId && line.opponent_roster_id === l.game.oppRosterId && line.roster_id !== line.opponent_roster_id && line.week === res.panel.week && line.league_id === l.leagueId,
            line ? `${line.roster_id} vs ${line.opponent_roster_id}, wk ${line.week}` : "");
        } else {
          const f = rows.find((r) => r.kind === "matchup_forecast" && r.league_id === l.leagueId);
          check(`${l.leagueName}: no printed chance, no scoreable line`, !f || gameLineOf(f) === null, l.game ? "sim declined or playoff week" : "no game");
        }
        check(`${l.leagueName}: one fallback row per fix, one swap row per swap`, rows.filter((r) => r.kind === "lineup_fallback" && r.league_id === l.leagueId).length === l.fixes.length && rows.filter((r) => r.kind === "lineup_swap" && r.league_id === l.leagueId && (r.item as { source: string }).source === "moneyball").length === l.swaps.length);
      }
      // A second render writes nothing new: the upsert key (user_id, item_id) repeats exactly.
      const store = new Map<string, unknown>();
      const fakeDb = { from: () => ({ upsert: async (rs: Array<{ user_id: string; item_id: string }>) => { for (const r of rs) store.set(`${r.user_id}|${r.item_id}`, r); return { error: null }; } }) };
      const again = gameDayRows({ userId: "u", panel: res.panel, season: ns.season, templateVersion: "eval", sendMode: "preview", sentAt: now });
      await saveEmailedTrades(fakeDb, splitGameLines(rows).lines, "[predictions:game-line]");
      const afterFirst = store.size;
      await saveEmailedTrades(fakeDb, splitGameLines(again).lines, "[predictions:game-line]");
      check("game-day: a second render logs no new game line", store.size === afterFirst, `${afterFirst} line(s)`);
      const split = splitGameLines(rows);
      check("game-day: split keeps every row once", split.lines.length + split.calls.length === rows.length && split.lines.every((r) => r.kind === "matchup_forecast") && split.calls.every((r) => r.kind !== "matchup_forecast"));
      // A non-trade row never surfaces as a trade.
      const stored = rows.map((r) => ({ item: r.item, sent_at: r.sent_at, kind: r.kind }));
      const db = { from: () => ({ select: () => ({ eq: () => ({ gt: () => ({ order: async () => ({ data: stored, error: null }) }) }) }) }) };
      check("loadEmailedTrades ignores game-day rows", (await loadEmailedTrades(db, "u", now)).length === 0);
    }

    // ---- weekly brief ----
    const bRows = briefItemRows({ userId: "u", items: brief.items, templateVersion: "eval", sendMode: "preview", sentAt: now });
    const tRows = emailedTradeRows({ userId: "u", items: brief.items, templateVersion: "eval", sendMode: "preview", sentAt: now });
    sawBrief += bRows.length;
    const all = [...tRows, ...bRows];
    check("brief: every emailed non-trade item has a row", bRows.length === brief.items.filter((i) => i.kind !== "trade" && i.delivery.emailed).length, `${bRows.length}`);
    check("brief: item ids unique across trade and brief rows", new Set(all.map((r) => r.item_id)).size === all.length);
    check("brief: brief_item rows keep the id, league and the original kind", bRows.every((r) => r.kind === "brief_item" && (r.item as { decision_kind: string }).decision_kind !== "trade" && r.item_id === (r.item as { id: string }).id));
    check("brief: preview send_mode is kept", all.every((r) => r.send_mode === "preview"));
    const stored = all.map((r) => ({ item: r.item, sent_at: r.sent_at, kind: r.kind }));
    const db = { from: () => ({ select: () => ({ eq: () => ({ gt: () => ({ order: async () => ({ data: stored, error: null }) }) }) }) }) };
    const loaded = await loadEmailedTrades(db, "u", now);
    check("loadEmailedTrades returns only the trade rows", loaded.length === tRows.length && loaded.every((t) => t.kind === "trade"));
    const o = overlayEmailedTrades({ items: brief.items, digest: brief.digest, emailed: loaded, now });
    check("overlay never adds a non-trade row", o.items.every((i) => i.kind !== ("brief_item" as string)));
    restore();
  }
  check("game-day rows were built for at least one league", sawGd > 0, `${sawGd}`);
  check("game lines were logged for at least one league", sawLines > 0, `${sawLines}`);
  // A row saved before #536 (no roster ids, no prediction type) is not scoreable, rather than guessed.
  check("a pre-#536 forecast row reads as no line", gameLineOf({ kind: "matchup_forecast", item: { opponent: "x", win_pct: 0.6 }, send_mode: "broadcast", sent_at: "2026-12-05T15:00:00Z" }) === null);
  check("a broadcast row keeps its send mode", gameLineOf({ kind: "matchup_forecast", item: { prediction_type: GAME_LINE_PREDICTION, season: "2026", week: 14, league_id: "1", roster_id: 3, opponent_roster_id: 7, printed: "55%", printed_pct: 0.55, win_pct: 0.553 }, send_mode: "broadcast", sent_at: "2026-12-12T16:00:00Z" })?.send_mode === "broadcast");
  check("brief rows were built for at least one user", sawBrief > 0, `${sawBrief}`);

  // Saves are fire-and-forget: a failing insert logs [emailed-items] and never throws.
  const logged: string[] = [];
  console.error = (...a: unknown[]) => logged.push(a.join(" "));
  const bad = { from: () => ({ upsert: async () => { throw new Error("relation emailed_decision_items does not exist"); } }) };
  let threw = false;
  try {
    await saveEmailedTrades(bad, [{ user_id: "u", item_id: "gd:x", kind: "lineup_verdict", league_id: "1", deadline: null, item: {}, template_version: "t", send_mode: "preview", sent_at: new Date().toISOString() }]);
  } catch {
    threw = true;
  }
  const errDb = { from: () => ({ upsert: async () => ({ error: { message: "missing table" } }) }) };
  await saveEmailedTrades(errDb, [{ user_id: "u", item_id: "gd:x", kind: "lineup_verdict", league_id: "1", deadline: null, item: {}, template_version: "t", send_mode: "preview", sent_at: new Date().toISOString() }]);
  await saveEmailedTrades(errDb, [{ user_id: "u", item_id: "gd:x:forecast", kind: "matchup_forecast", league_id: "1", deadline: null, item: {}, template_version: "t", send_mode: "broadcast", sent_at: new Date().toISOString() }], "[predictions:game-line]");
  console.error = origError;
  check("a failed game-line save logs [predictions:game-line] (opens an incident)", logged.length === 3 && logged[2].startsWith("[predictions:game-line]"), logged[2]?.slice(0, 60));
  logged.pop();
  check("a failed save never throws", !threw);
  check("a failed save logs [emailed-items] with the message and stack", logged.length === 2 && logged.every((l) => l.startsWith("[emailed-items")) && /does not exist[\s\S]*at /.test(logged[0]), logged[0]?.slice(0, 80));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
