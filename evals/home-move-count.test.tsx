/**
 * Issue #221 (AI3): when this week's lineups lead /home, the headline counts
 * every move rendered under it, lineup moves AND waiver claims. Real-league
 * snapshot (izzydabomb, Sun Dec 6, 9 AM CT): /home read "2 lineup decisions
 * today." with 2 claims rendered below. Same assembly as src/app/home/page.tsx.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { listRealLeagueSnapshots, loadOr39Snapshot, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { lineupLeadHeadline } from "../src/lib/decisions/home-headline";
import { heroOpensWithDecisionCount } from "../src/lib/copy/owner-rules";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  }
}

console.log("Headline wording");
check("lineups only keeps today's wording", lineupLeadHeadline({ lineupMoves: 3, when: "today", claims: 0 }) === "3 lineup decisions today.");
check("lineups and claims count both", lineupLeadHeadline({ lineupMoves: 3, when: "today", claims: 2 }) === "5 decisions: 3 lineup changes today and 2 waiver claims.");
check("one of each reads singular", lineupLeadHeadline({ lineupMoves: 1, when: "this week", claims: 1 }) === "2 decisions: 1 lineup change this week and 1 waiver claim.");
check("claims with no lineup move still count", lineupLeadHeadline({ lineupMoves: 0, when: "today", claims: 2 }) === "2 decisions this week: 2 waiver claims.");
check("nothing to count hands back to the lineup desk", lineupLeadHeadline({ lineupMoves: 0, when: "today", claims: 0 }) === null);
for (const [l, c] of [[3, 2], [1, 1], [0, 2]])
  check(`opens with the decision count (OR6), ${l} + ${c}`, heroOpensWithDecisionCount(lineupLeadHeadline({ lineupMoves: l, when: "today", claims: c }) ?? ""));

async function realLeague() {
  console.log("\nReal-league snapshot: /home on game day, the headline count equals the moves rendered");
  const ow = console.warn;
  const oe = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { DecisionHome } = await import("../src/components/home/decision-feed");
  const hrefs = {
    offer: (t: { league_id: string | null }) => `/leagues/${t.league_id}/trade`,
    coach: (t: { league_id: string | null }) => `/leagues/${t.league_id}/coach`,
    lineup: (id: string) => `/lineup/${id}`,
    league: (id: string) => `/leagues/${id}`,
    item: (i: { id: string }) => `/home?item=${encodeURIComponent(i.id)}`,
    allLeagues: "/leagues",
  };
  let pages = 0;
  let withClaims = 0;
  try {
    // Every live snapshot, plus the Dec 19 pin: a fresh capture can have no claim to count (#1009).
    const runs = [...listRealLeagueSnapshots().map((u) => loadRealLeagueSnapshot(u, { allowStale: true })), loadOr39Snapshot()];
    for (const snap of runs) {
      const username = snap.user.username;
      const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
      if (nfl.season_type !== "regular") continue;
      // With the captured projections, as production has them (a claim that cuts a set starter is withdrawn, #1036).
      const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
      try {
        // Sunday 9 AM CT of the capture's week: lineups lead, no trade card.
        const cap = new Date(snap.captured_at);
        const sunday = new Date(cap.getTime() + ((7 - cap.getUTCDay()) % 7) * 86_400_000);
        sunday.setUTCHours(15, 0, 0, 0);
        const inputs = await loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now: sunday, logTag: "home-move-count" });
        if (!inputs.lineups) {
          check(`${username}: lineup desk loads on game day`, false);
          continue;
        }
        const d = composeWeekDecisions({ inputs, ownerName: "x", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now: sunday, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
        const html = renderToStaticMarkup(<DecisionHome digest={d.digest} items={d.items} focusId={null} hrefs={hrefs as never} lineups={inputs.lineups} />);
        const h1 = (html.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1] ?? "").replace(/<[^>]+>/g, "");
        const claimCards = d.items.filter((i) => i.kind === "claim").map((i) => i.id).filter((id) => html.includes(`id="${id}"`)).length;
        const trades = d.items.some((i) => i.kind === "trade");
        if (trades) continue;
        pages++;
        if (claimCards) withClaims++;
        const lineupMoves = inputs.lineups.first ? inputs.lineups.count : 0;
        const expected = lineupMoves + claimCards;
        const shown = Number(h1.match(/^(\d+)\s/)?.[1] ?? NaN);
        if (expected === 0) check(`${username}: no moves, the lineup desk leads`, h1 === inputs.lineups.headline.replace(/'/g, "&#x27;") || !/^\d/.test(h1), h1);
        else check(`${username}: headline counts ${lineupMoves} lineup moves + ${claimCards} claims`, shown === expected, h1);
        if (claimCards) check(`${username}: headline names the claims`, /waiver claims?\b/.test(h1), h1);
      } finally {
        restore();
      }
    }
  } finally {
    console.warn = ow;
    console.error = oe;
  }
  check("rendered at least one real game-day /home", pages >= 1, `${pages}`);
  check("at least one real page with claims under the lineups (the Dec 19 pin)", withClaims >= 1, `${withClaims}`);
}

realLeague().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
