/**
 * Issue #719: in a fantasy playoff week the league page's season strip says
 * what the week is for a team outside the title race, the same line the
 * Tuesday brief prints. Customer seats, Tue Dec 15: 12 Man. (7-7, 9th),
 * Dynasty Disasters (0-14) and Smells like jabroni spirit (best ball, 7th)
 * read only "Record 7-7, 9th of 12" on the page while the brief said
 * "Consolation game this week vs Shhhh777".
 *
 * Real-league snapshot (Dec 15 capture, week 15, round 1 of the playoffs),
 * the league page's own path: loadWeekInputs (onlyLeagueId) then
 * composeWeekDecisions, rendered through SeasonStrip. The opponent is checked
 * against the raw Sleeper bracket in the capture, not our status code.
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-page-out-of-race.test.tsx
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type Entry = { r?: number; t1?: number | null; t2?: number | null };

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  // The capture's own clock. A fixed Tue Dec 15 over a Dec 19 capture read its Thursday points as a finished week 15 (#1029).
  const now = new Date(String((snap as unknown as { captured_at: string }).captured_at));
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
    const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const { SeasonStrip } = await import("../src/components/league/season-strip");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const React = await import("react");

    // The Tuesday brief, as sent.
    console.log = () => {};
    const { leagues: briefLeagues, resultsWeek } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] });
    const brief = composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username, tier: "pro", leagues: briefLeagues, resultsWeek, nflWeek: ns.week,
      seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
      unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
    });
    console.log = log;
    const briefText = brief.text.replace(/\s+/g, " ");

    let outTeams = 0;
    let consolation = 0;
    let bestBallOut = 0;
    let named = 0;
    // The page's path: loadWeekInputs then composeWeekDecisions. `onlyLeagueId` narrows only the
    // lineup panel (the brief leagues are always all of them), so one build covers every league page.
    console.log = () => {};
    const firstId = snap.leagues[0].league.league_id;
    const inputs = await loadWeekInputs({ username: "izzydabomb", season: ns.season, week: ns.week, seasonType: ns.season_type, now, logTag: "eval:page", onlyLeagueId: firstId });
    const composed = composeWeekDecisions({ inputs, ownerName: "", tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
    console.log = log;
    for (const entry of snap.leagues) {
      const leagueId = entry.league.league_id;
      const name = entry.league.name.trim();
      const p = composed.playoffs[leagueId] ?? null;
      if (!p) continue;
      const kind = p.status.kind;
      const html = renderToStaticMarkup(React.createElement(SeasonStrip, { week: ns.week, standing: { rank: 9, wins: 7, losses: 7, ties: 0 }, totalTeams: 12, verdict: null, playoff: p, planHref: "#plan" }));
      const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
      if (kind !== "consolation" && kind !== "eliminated") {
        check(`${name}: a ${kind} team gets no "Title race: Out" cell`, !/Title race Out/.test(text), text);
        continue;
      }
      outTeams++;
      const bestBall = Number((entry.league.settings as Record<string, unknown> | null | undefined)?.best_ball) === 1;
      if (bestBall) bestBallOut++;
      check(`${name}: the strip says the team is out of the title race`, /Title race Out/.test(text), text);
      check(`${name}: the strip prints the brief's line for this team ("${p.line}")`, text.includes(p.line), text);
      check(`${name}: the brief prints the same line`, briefText.includes(p.line.replace(/\.$/, "")), p.line);
      check(`${name}: the strip links the plan card`, html.includes('href="#plan"'));
      if (kind === "consolation") {
        consolation++;
        // Opponent from the raw Sleeper bracket in the capture (winners or losers, this round).
        const me = entry.rosters.find((r) => r.owner_id === snap.user.user_id || (r.co_owners ?? []).includes(snap.user.user_id))!;
        const raw = entry as unknown as { winners_bracket?: Entry[]; losers_bracket?: Entry[] };
        const games = [...(raw.winners_bracket ?? []), ...(raw.losers_bracket ?? [])].filter((g) => g.t1 === me.roster_id || g.t2 === me.roster_id);
        const oppIds = games.map((g) => (g.t1 === me.roster_id ? g.t2 : g.t1)).filter((x): x is number => x != null);
        // Every name Sleeper has for those rosters' owners (team name, handle).
        const users = (entry as unknown as { users?: Array<{ user_id: string; display_name?: string; metadata?: { team_name?: string } }> }).users ?? [];
        const oppNames = oppIds
          .map((id) => entry.rosters.find((r) => r.roster_id === id)?.owner_id)
          .map((uid) => users.find((u) => u.user_id === uid))
          .flatMap((u) => [u?.metadata?.team_name, u?.display_name])
          .filter((x): x is string => !!x && x.trim().length > 0);
        // Sleeper names a consolation opponent only once it fills the round; until then the line names nobody.
        if (/ vs /.test(p.line)) named++;
        check(`${name}: the opponent is one Sleeper's bracket names`, !/ vs /.test(p.line) || oppNames.some((o) => text.includes(o.trim())), { text, oppNames });
      }
    }
    console.log(`  (${outTeams} teams out of the title race, ${consolation} in a consolation game, ${bestBallOut} best ball)`);
    check("the capture has teams out of the title race to check", outTeams >= 3, outTeams);
    check("a capture taken before the round is over names its opponents", ns.week !== 15 || named === consolation, { named, consolation });
    check("a best ball team out of the race is covered", bestBallOut >= 1, bestBallOut);
  } finally {
    restore?.();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(e);
  process.exit(1);
});
