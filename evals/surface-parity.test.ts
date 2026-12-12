/**
 * Surface parity: the weekly email, /home and the league page must name the
 * same trade (partner, ask, verdict, week, deadline) for the same league at
 * the same moment. Coach loads its verdict through the same loader the page
 * uses (loadContendOrSellVerdict with no resultsWeek), so the page path below
 * also stands for Coach's contend_or_sell object.
 *
 *   npx tsx --tsconfig tsconfig.json evals/surface-parity.test.ts
 *
 * Why (2026-11-26): Isaiah's email said "offer Warren to ladovina11" while the
 * app said Revolver420. Every surface already shared one item builder; the
 * inputs drifted. The email computed the results week with lastCompletedWeek
 * (Tue/Wed after Monday night counts the finished week) while the page and
 * Coach used nflWeek - 1, so the season sim started a week apart and ranked
 * buyers differently. OPERATING_STANDARD principle 2 (one truth everywhere),
 * flaw F2. This test runs both real paths on the committed real-league
 * snapshot at several clocks, offline.
 */

import { loadRealLeagueSnapshot, listRealLeagueSnapshots } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
let compared = 0;
let offers = 0;
let labelsChecked = 0;
let splitNameLeagues = 0;
let oddsCompared = 0;

/**
 * Every manager name a surface prints, as [where, label]: `manager` keys
 * (email week, /home rival, trade items) and buyer `label`s (objects that
 * carry a roster_id).
 */
function managerNames(node: unknown, where: string, out: Array<[string, string]> = []): Array<[string, string]> {
  if (Array.isArray(node)) {
    node.forEach((n, i) => managerNames(n, `${where}[${i}]`, out));
  } else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (typeof o.manager === "string") out.push([`${where}.manager`, o.manager]);
    if (typeof o.label === "string" && typeof o.roster_id === "number") out.push([`${where}.label`, o.label]);
    for (const [k, v] of Object.entries(o)) if (v && typeof v === "object") managerNames(v, `${where}.${k}`, out);
  }
  return out;
}
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Comparable = Record<string, unknown> | null;

function comparable(item: Record<string, unknown> | null | undefined): Comparable {
  if (!item) return null;
  if (item.kind === "trade") {
    return {
      kind: item.kind,
      week: item.week,
      direction: item.direction,
      manager: item.manager,
      ask: item.ask ?? null,
      verdict: item.verdict,
      deadline: item.deadline,
    };
  }
  return { kind: item.kind, week: item.week, title: item.title };
}

async function main() {
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};

  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { loadContendOrSellVerdict } = await import("../src/lib/strategy/verdict/load");
  const { leagueDecision } = await import("../src/lib/decisions/league-decision");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const { buildDecisionItems } = await import("../src/lib/decisions/items");
  const { managerIdentities, managerLabel } = await import("../src/lib/coach/league-identity");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const gamesCsv = readFileSync(join(__dirname, "fixtures", "real-leagues", "nflverse-games-2026.csv"), "utf8");

  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
    // Monday (results week = nflWeek - 1) and Tuesday (lastCompletedWeek may
    // count the week that just finished): the drift window.
    const captured = new Date(snap.captured_at);
    const captureDow = new Date(captured.getTime() - 6 * 3_600_000).getUTCDay();
    const midWeekCapture = captureDow >= 3 || captureDow === 0;
    const at = (dow: number, weeksBack: number) => {
      const d = new Date(captured);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() - dow + 7) % 7) - 7 * weeksBack);
      d.setUTCHours(18, 0, 0, 0);
      return d;
    };
    // The live week, plus a replay one week back: Sleeper reports that week
    // as current while its games are already final, which is exactly when
    // lastCompletedWeek and nflWeek - 1 disagree.
    const scenarios = [
      { nflWeek: nfl.week, now: at(1, 0) },
      // A snapshot captured mid-week (Wednesday to Sunday, Chicago) already holds that week's first scores, so a Tuesday
      // clock before it would read a half-played week as final and the leagues would disagree on the results week
      // (2026-12-04 capture: Thursday night, week 13). Replay the live week at the capture time instead; the weekly
      // Monday capture keeps the Tuesday clock.
      { nflWeek: nfl.week, now: midWeekCapture ? captured : at(2, 0) },
      { nflWeek: nfl.week - 1, now: at(1, 1) },
      { nflWeek: nfl.week - 1, now: at(2, 1) },
    ];
    // Trade cards only exist while a trade window is open. A capture taken
    // after most deadlines (2026-12-12, week 14: every league but Dynasty
    // Disasters and a no-deadline redraft is closed, and those two hold) has
    // no card to compare, so the offer and card parity checks would prove
    // nothing. Replay the Tuesday of the last week a passed deadline still
    // allowed trades, so the card paths always run on real rosters.
    const passedDeadlines = snap.leagues
      .map((e) => Number((e.league.settings as Record<string, unknown> | undefined)?.trade_deadline))
      .filter((w) => Number.isFinite(w) && w > 0 && w < nfl.week);
    const lastOpenWeek = passedDeadlines.length ? Math.max(...passedDeadlines) : null;
    if (lastOpenWeek != null && lastOpenWeek < nfl.week - 1) {
      scenarios.push({ nflWeek: lastOpenWeek, now: at(2, nfl.week - lastOpenWeek) });
    }
    const restore = installSnapshotFetch(snap);
    try {
      for (const { nflWeek, now } of scenarios) {
        const day = `${now.toISOString().slice(0, 10)} wk${nflWeek}`;
        // Game Day path (#299): the Sunday panel's "Playoffs N% now" for the
        // week about to be played, from the same players map.
        const schedule = parseNflSchedule(gamesCsv, nfl.season, nflWeek);
        const gameDay = schedule
          ? await loadLineupPanel({ username, season: nfl.season, week: nflWeek, now, schedule, logTag: "parity" })
          : null;
        const gameDayLeagues = gameDay && "panel" in gameDay ? gameDay.panel.leagues : [];
        // Email + /home path.
        const brief = await buildBriefLeagues({
          username,
          season: nfl.season,
          nflWeek,
          seasonType: nfl.season_type,
          logTag: "parity",
          now,
          withCharacter: true,
        });
        const model = buildTradeDeskModel({
          ownerName: "Parity",
          tier: "pro",
          resultsWeek: brief.resultsWeek,
          leagues: brief.leagues,
          seasonStartDate: nfl.season_start_date ?? null,
          now,
        });
        const { items } = buildDecisionItems({ model, season: nfl.season });
        // The opening offer a trade card hands the user agrees with the card:
        // same buyer, same first return the verdict names, sold player named.
        for (const t of items) {
          if (t.kind !== "trade" || !t.offer) continue;
          offers++;
          const o = t.offer;
          check(
            `${username} @ ${day}: offer to ${t.manager} matches the card`,
            o.message.includes(t.manager) && o.message.includes(o.send[0]) && t.verdict.includes(o.receive[0]) && !o.message.includes("\u2014") && !/\btheir\b/.test(o.message),
            JSON.stringify({ o, verdict: t.verdict }),
          );
        }

        for (const entry of snap.leagues) {
          const leagueId = entry.league.league_id;
          const name = `${username} / ${entry.league.name.trim()} @ ${day}`;
          try {
            const emailItem = items.find(
              (i) => i.league_id === leagueId && (i.kind === "trade" || i.kind === "league_call"),
            ) as Record<string, unknown> | undefined;

            // League page path (and Coach's verdict loader).
            const [league, rosters, users] = await Promise.all([
              getLeague(leagueId),
              getRosters(leagueId),
              getLeagueUsers(leagueId),
            ]);
            const draftState = await resolveDraftState(leagueId, snap.user.user_id);
            const ctx = await buildLeagueContext({ league, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
            const res = await loadContendOrSellVerdict({
              league,
              snapshot: ctx.snapshot,
              nflWeek,
              seasonType: nfl.season_type,
              playerValuesById: ctx.pricedPool.playerValuesById,
              now,
            });
            const pageItem = res.ok
              ? leagueDecision({
                  league,
                  verdict: res.verdict,
                  season: nfl.season,
                  resultsWeek: res.resultsWeek,
                  tier: "pro",
                  seasonStartDate: nfl.season_start_date ?? null,
                  now,
                })
              : null;

            // One manager label everywhere (#187): every manager name the
            // email week, the /home rival, the trade items and the page
            // verdict print is that roster's identity display, the same
            // string Coach's opponent block carries.
            const ids = managerIdentities(ctx.snapshot.rosters);
            const displays = new Set(ids.map((i) => i.display));
            for (const r of ctx.snapshot.rosters) {
              const id = ids.find((i) => i.roster_id === r.roster_id);
              check(`${name}: roster ${r.roster_id} label is the identity display`, managerLabel(r) === id?.display, `${managerLabel(r)} vs ${id?.display}`);
              const squash = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
              if (r.team_name && r.manager_name && squash(r.team_name) !== squash(r.manager_name)) {
                check(`${name}: roster ${r.roster_id} label carries team and handle`, managerLabel(r) === `${r.team_name.trim()} (${r.manager_name.trim()})`, managerLabel(r));
              }
              if (r.manager_name) check(`${name}: roster ${r.roster_id} never reads "Roster N" with a handle`, !/^Roster \d+$/.test(managerLabel(r)));
            }
            if (nflWeek === nfl.week && now.getUTCDay() === 1 && ids.some((i) => i.team_name && i.manager && i.display.includes("("))) splitNameLeagues++;
            const briefLeague = brief.leagues.find((l) => l.leagueId === leagueId);
            const named = [
              ...managerNames(briefLeague?.week ?? null, "email.week"),
              ...managerNames(briefLeague?.character ?? null, "home.character"),
              ...managerNames(items.filter((i) => i.league_id === leagueId), "items"),
              ...managerNames(res.ok ? res.verdict : null, "page.verdict"),
            ];
            for (const [where, label] of named) {
              labelsChecked++;
              if (!displays.has(label)) check(`${name}: ${where} "${label}" is a roster's identity display`, false, [...displays].join(" | "));
            }

            // One playoff number per fact (#297): the email / home league week
            // and the page verdict run the simulator on the same players map
            // (loadSimPlayers), so they print the same odds for this roster.
            const weekPct = briefLeague?.week?.playoff_now ?? null;
            if (res.ok && weekPct != null && res.resultsWeek === briefLeague?.week?.results_week) {
              oddsCompared++;
              check(
                `${name}: email and page print the same playoff odds`,
                weekPct === res.verdict.odds.playoff_pct,
                `email ${weekPct} vs page ${res.verdict.odds.playoff_pct}`,
              );
            }

            const gd = gameDayLeagues.find((l) => l.leagueId === leagueId)?.swing ?? null;
            if (res.ok && gd && res.resultsWeek + 1 === nflWeek) {
              oddsCompared++;
              check(
                `${name}: Game Day and page print the same playoff odds`,
                gd.playoff_now === res.verdict.odds.playoff_pct,
                `game day ${gd.playoff_now} vs page ${res.verdict.odds.playoff_pct}`,
              );
            }

            const a = comparable(emailItem);
            const b = comparable(pageItem as unknown as Record<string, unknown> | null);
            // The email caps the number of trade cards (MAX_CARDS); a league
            // the email skipped may still carry a call on its page. Parity is
            // required wherever both surfaces show one.
            if (a == null || b == null) continue;
            compared++;
            const same = JSON.stringify(a) === JSON.stringify(b);
            check(`${name}: email and page name the same call`, same, same ? undefined : `email ${JSON.stringify(a)} vs page ${JSON.stringify(b)}`);
          } catch (err) {
            check(`${name}: both paths run`, false, err instanceof Error ? `${err.message}\n${err.stack}` : String(err));
          }
        }
      }
    } finally {
      restore();
    }
  }

  console.warn = origWarn;
  console.error = origError;
  // A parity test that compares nothing proves nothing.
  check(`compared at least 8 email/page call pairs (got ${compared})`, compared >= 8);
  check(`compared playoff odds between the email and the page (got ${oddsCompared})`, oddsCompared >= 8);
  check(`real leagues produced at least one opening offer (got ${offers})`, offers >= 1);
  // A label check that sees no split names (team differs from handle) proves nothing.
  check(`checked manager labels on every surface (got ${labelsChecked})`, labelsChecked >= 20);
  check(`at least one real league has a team name that differs from the handle (got ${splitNameLeagues})`, splitNameLeagues >= 1);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
