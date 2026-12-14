/**
 * #256 and #216 on the committed real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json evals/home-week-clock-last-visit.test.ts
 *
 * #256: /home on Sunday night read "Week 11 is in . Week 12 ahead" while
 * Week 12 was being played. The kicker and the week table title now read the
 * real clock (week-clock.ts).
 * #216: the last-visit fingerprint was keyed by league only, so viewing
 * another manager and then your own team printed "Since moments ago: value
 * vs ADP -65.9" (a gap between two rosters), and printed a draft metric in
 * week 13. It is keyed by league plus viewed roster, and value vs ADP never
 * prints once the draft is complete.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

async function main() {
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { weekPhase } = await import("../src/lib/decisions/week-clock");
  const { composeDigestLine, computeLastVisitDelta } = await import("../src/lib/last-visit/diff");
  const { cookieNameFor, priorForRoster } = await import("../src/lib/last-visit/cookie");
  const { DecisionHome } = await import("../src/components/home/decision-feed");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = await import("react");

  const USERNAME = "izzydabomb";
  const snap = loadRealLeagueSnapshot(USERNAME, { allowStale: true });
  const ns = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const csv = readFileSync(join(__dirname, "fixtures", "real-leagues", "nflverse-games-2026.csv"), "utf8");
  const schedule = parseNflSchedule(csv, ns.season, ns.week);
  const HOUR = 3_600_000;
  const sunNoon = new Date(Math.min(...[...schedule.byTeam.values()].filter((k) => k.day === "Sun").map((k) => k.at.getTime())));
  const SUN_NIGHT = new Date(sunNoon.getTime() + 9 * HOUR);
  const TUE = new Date(sunNoon.getTime() + 48 * HOUR);
  const SAT = new Date(sunNoon.getTime() - 26 * HOUR);

  console.log("\n1. Week clock phases (Chicago)");
  check("Sunday night is in progress", weekPhase(SUN_NIGHT) === "in_progress");
  check("Monday morning is in progress", weekPhase(new Date(sunNoon.getTime() + 24 * HOUR)) === "in_progress");
  check("Tuesday is results", weekPhase(TUE) === "results");
  check("Saturday is pregame", weekPhase(SAT) === "pregame");

  console.log("\n2. /home labels on the real-league snapshot");
  const restore = installSnapshotFetch(snap);
  try {
    const compose = async (now: Date) => {
      const inputs = await loadWeekInputs({ username: USERNAME, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "clock", withCharacter: true, now });
      const out = composeWeekDecisions({
        inputs, ownerName: USERNAME, tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null,
        now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups,
      });
      return { inputs, ...out };
    };
    const hrefs = {
      offer: () => "/x", coach: () => "/x", lineup: () => "/x", league: (id: string) => `/leagues/${id}`,
      item: (i: { id: string }) => `/home?item=${i.id}`, allLeagues: "/leagues",
    };
    const render = (c: Awaited<ReturnType<typeof compose>>) =>
      renderToStaticMarkup(React.createElement(DecisionHome, { digest: c.digest, items: c.items, focusId: null, hrefs, lineups: c.inputs.lineups } as never));

    const sun = await compose(SUN_NIGHT);
    const sunHtml = render(sun);
    check("Sunday night kicker says the week is in progress", /Week \d+ in progress/.test(sun.digest.kicker), sun.digest.kicker);
    check("Sunday night kicker never says 'ahead'", !/ahead/i.test(sun.digest.kicker), sun.digest.kicker);
    check("Sunday night kicker names the final week", /Week \d+ final/.test(sun.digest.kicker), sun.digest.kicker);
    check("Sunday night table reads 'Week N final across your leagues'", /Week \d+ final across your \d+ leagues?/.test(sunHtml));
    check("Sunday night page has no 'is in' / 'ahead' kicker", !/Week \d+ is in/.test(sunHtml) && !/Week \d+ ahead/.test(sunHtml));

    const tue = await compose(TUE);
    check("Tuesday keeps the brief wording (is in, ahead)", /Week \d+ is in · Week \d+ ahead/.test(tue.digest.kicker), tue.digest.kicker);
    const sat = await compose(SAT);
    check("Saturday keeps 'ahead' (nothing has kicked off)", /ahead/.test(sat.digest.kicker), sat.digest.kicker);
  } finally {
    restore();
  }

  console.log("\n3. Last-visit digest is keyed by the viewed roster (#216)");
  let leagues = 0;
  for (const entry of snap.leagues) {
    const rosters = entry.rosters as Array<{ roster_id: number; owner_id: string | null }>;
    if (rosters.length < 2) continue;
    leagues++;
    const leagueId = (entry.league as { league_id: string }).league_id;
    const [a, b] = [rosters[0].roster_id, rosters[1].roster_id];
    const fp = { v: 1 as const, ts: "2026-12-13T12:00:00Z", roster_id: a, total_picks_made: 300, standing_call_id: null, ev_bank_total: 12.5, my_roster_size: 25, my_position_counts: { QB: 3 }, my_league_rank: 4 };
    check(`${leagueId}: cookie name differs per viewed roster`, cookieNameFor(leagueId, a) !== cookieNameFor(leagueId, b));
    check(`${leagueId}: prior from roster A is no prior for roster B`, priorForRoster(fp, b) === null);
    check(`${leagueId}: prior for the same roster is kept`, priorForRoster(fp, a) === fp);
    const { roster_id: _drop, ...legacy } = fp;
    void _drop;
    check(`${leagueId}: legacy fingerprint (no roster id) gives no prior`, priorForRoster(legacy, a) === null);
    // The reproduction: A's fingerprint read while viewing B (-65.9 class).
    const crossed = computeLastVisitDelta({
      prior: priorForRoster(fp, b),
      now: { timestamp_ms: Date.parse("2026-12-13T12:00:20Z"), total_picks_made: 300, standing_call_id: null, ev_bank_total: -53.4, my_roster_size: 25, draft_complete: true },
    });
    check(`${leagueId}: switching manager prints no digest`, composeDigestLine(crossed) === null);
  }
  check("checked at least 4 real leagues", leagues >= 4, String(leagues));

  console.log("\n4. In-season (draft complete) the digest never names value vs ADP");
  const prior = { v: 1 as const, ts: "2026-12-13T12:00:00Z", roster_id: 1, total_picks_made: 300, standing_call_id: null, ev_bank_total: 12.5, my_roster_size: 25, my_position_counts: { RB: 5 }, my_league_rank: 4 };
  const base = { timestamp_ms: Date.parse("2026-12-13T12:05:00Z"), total_picks_made: 300, standing_call_id: null, ev_bank_total: -20, my_roster_size: 25, my_position_counts: { RB: 5 }, my_league_rank: 4 };
  check("draft complete: ev swing prints nothing", composeDigestLine(computeLastVisitDelta({ prior, now: { ...base, draft_complete: true } })) === null);
  check("draft live: ev swing still prints", /value vs ADP/.test(composeDigestLine(computeLastVisitDelta({ prior, now: { ...base, draft_complete: false } })) ?? ""));
  const d = computeLastVisitDelta({ prior, now: { ...base, draft_complete: true, my_league_rank: 2, my_position_counts: { RB: 6 } } });
  check("rank and position deltas survive for the same roster", d.league_rank_delta === -2 && d.position_count_deltas.RB === 1 && d.has_changes);

  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
