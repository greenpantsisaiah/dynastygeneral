/**
 * QA 2026-12-15: in the fantasy playoffs the season sim stands down, and the
 * /home "Week 14 final" table printed "No read" in the number column for all
 * 8 of izzydabomb's leagues, including Imaginary Football, whose team tile a
 * screen above printed "30% Win it all". The table now prints the bracket
 * title chance (the same loader the tile and the brief read) for a team still
 * in the title race, and nothing in the column for a team out of it; the
 * bracket line stays under the row. Real-league snapshot (week 15, Dec 15).
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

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

async function main() {
  const { weekTableFooter } = await import("../src/components/home/decision-feed");
  console.log("Footer names what the column holds");
  check("regular season", weekTableFooter([{ title_pct: null, playoffs: 0.4 }]) === "Playoff chance, with the change since last week.");
  check("bracket only", weekTableFooter([{ title_pct: 0.3, playoffs: null }, { title_pct: null, playoffs: null }]) === "Title chance for teams still in the playoff bracket.");
  check("mixed", weekTableFooter([{ title_pct: 0.3, playoffs: null }, { title_pct: null, playoffs: 0.5 }]).startsWith("Title chance for teams in a playoff bracket; playoff chance"));

  console.log("\nReal-league snapshot: the week table in the playoffs");
  const ow = console.warn;
  const oe = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { WeekTable } = await import("../src/components/home/decision-feed");
  const { inTitleRace } = await import("../src/lib/email/trade-desk/model");
  const { fmtPct } = await import("../src/lib/email/trade-desk/league-week");
  let bracketLeagues = 0;
  try {
    for (const username of listRealLeagueSnapshots()) {
      const snap = loadRealLeagueSnapshot(username, { allowStale: true });
      const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
      if (nfl.season_type !== "regular") continue;
      const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
      try {
        const now = new Date(snap.captured_at);
        const inputs = await loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "test", withCharacter: true });
        const d = composeWeekDecisions({ inputs, ownerName: username, tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
        if (inputs.leagues.some((l) => l.playoff)) {
          // The header over a title-chance table never talks about playoff chances (merge seat on #762).
          const ws = d.digest.week_summary;
          check(`${username}: week summary is the bracket line, not "playoff chances"`, !/playoff chances/i.test(ws ?? ""), ws);
        }
        const rows = d.items.filter((i): i is Extract<typeof i, { kind: "week_row" }> => i.kind === "week_row");
        for (const l of inputs.leagues) {
          if (!l.playoff) continue;
          bracketLeagues++;
          const row = rows.find((r) => r.league_id === l.leagueId);
          if (!row) continue;
          const html = renderToStaticMarkup(<WeekTable rows={[row]} calls={[]} summary={null} week={row.week} leagueHref={(id) => `/leagues/${id}`} recHref={(id) => `/leagues/${id}`} allLeaguesHref="/leagues" />);
          check(`${l.leagueName}: no "No read" in a playoff week`, !html.includes("No read"), html.slice(0, 300));
          check(`${l.leagueName}: the bracket line stays under the row`, row.note == null || html.includes(row.note.replace(/&/g, "&amp;").replace(/'/g, "&#x27;")), row.note);
          const title = l.playoff.odds?.title_pct ?? null;
          if (inTitleRace(l) && title != null) {
            check(`${l.leagueName}: prints the tile's title chance (${fmtPct(title)})`, row.title_pct === title && html.includes(`${fmtPct(title)}<span`), { title_pct: row.title_pct, title });
          } else {
            check(`${l.leagueName}: out of the title race prints no number`, row.title_pct == null && row.playoffs == null, row);
          }
        }
      } finally {
        restore();
      }
    }
  } finally {
    console.warn = ow;
    console.error = oe;
  }
  check("the snapshot has bracket leagues to check", bracketLeagues >= 2, bracketLeagues);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
