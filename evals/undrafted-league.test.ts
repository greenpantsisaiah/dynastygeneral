/**
 * #1059 and #1039 (Tue Dec 22 2026): a 2026 league that never drafted opened
 * two incidents, and its manager's brief read "Title still in reach", "Title
 * run", "win and you advance". Sleeper posts a playoff bracket for a league
 * with no players, no matchups and no scores, and every surface read it as a
 * season.
 *
 * The league below is that league's real shape (status, empty rosters, empty
 * matchup weeks and both brackets, read from Sleeper on Dec 22), seated in the
 * committed real-league snapshot, alone and beside the 8 real leagues.
 *
 *   npx tsx --tsconfig tsconfig.json evals/undrafted-league.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { UNDRAFTED_ID as ID, UNDRAFTED_NAME as NAME, withUndrafted } from "./fixtures/real-leagues/undrafted";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { isUndraftedLeague, noTeamYet } from "../src/lib/sleeper/roster-ownership";

(globalThis as { React?: unknown }).React = React;

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 1200)}` : ""}`); }
}

const LEAD = "No team to read yet: Never Drafted has not drafted";
/** What a manager with no team in any league should never be told about. */
const NO_TEAM_WORDS = /week \d+|no trades|odds yet|playoff chance|this week's games|no read\b|had no read|no players on this roster/i;

/** Words that read a season into a league that has none. */
const SEASON_WORDS = /title (?:run|still|chance|race)|playoff (?:team|spot|week)|win and you advance|win or go home|bracket not posted|\b0-0\b|sets your lineup/i;

async function render(seat: number, type: 0 | 2, alone: boolean) {
  const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const snap = withUndrafted(base, seat, type, alone);
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const [oe, ow] = [console.error, console.warn];
  const errors: string[] = [];
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
  console.warn = () => {};
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const { loadBracketKind } = await import("../src/lib/coach/bracket-kind");
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    const username = snap.user.username;
    const { leagues, resultsWeek } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true });
    const mail = composeWeeklyBrief({ ownerName: username, sleeperUsername: username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date ?? null, season: ns.season, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://example.test/u", mailingAddress: "1 Sample Street", sendDate: now });
    const league = snap.leagues.find((l) => l.league.league_id === ID)!.league;
    const coach = await loadBracketKind({ league: league as never, sleeperUserId: snap.user.user_id, nflWeek: Math.max(15, ns.week) });
    const { buildWelcomeBrief } = await import("../src/lib/email/welcome-send");
    const welcome = await buildWelcomeBrief({ username, displayName: username, tier: "pro", appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://example.test/u", mailingAddress: "1 Sample Street", logTag: "eval", now });
    if ("error" in welcome) throw new Error(welcome.error);
    const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
    const scoutOf = (leagueId: string | null) => loadLeagueScout({ username, leagueId, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now });
    const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
    const { DecisionHome } = await import("../src/components/home/decision-feed");
    const inputs = await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, now, logTag: "eval" });
    const d = composeWeekDecisions({ inputs, ownerName: username, tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
    const link = () => "/x";
    const homeHtml = renderToStaticMarkup(createElement(DecisionHome, { digest: d.digest, items: d.items, focusId: null, hrefs: { offer: link, coach: link, lineup: link, league: link, item: link, allLeagues: "/leagues" } as never, lineups: inputs.lineups, teams: [] }));
    const home = homeHtml.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "\n").replace(/&#x27;/g, "'");
    const scouts = { first: await scoutOf(null), asked: await scoutOf(ID) };
    return { leagues, mail, welcome, home, scouts, coach, errors: errors.filter((e) => e.includes(ID)) };
  } finally {
    [console.error, console.warn] = [oe, ow];
    restore();
  }
}

(async () => {
  console.log("Which leagues count as undrafted");
  const real = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  check("none of the real leagues", real.leagues.every((l) => !isUndraftedLeague(l.league as never, l.rosters as never)));
  check("a renewed dynasty league (pre_draft, full rosters) is not", real.leagues.every((l) => !isUndraftedLeague({ status: "pre_draft" }, l.rosters as never)));
  check("empty rosters in a league that is under way are not: that may be a failed read", !isUndraftedLeague({ status: "in_season" }, [{ players: [] }]));
  check("no rosters read at all is not", !isUndraftedLeague({ status: "pre_draft" }, []));

  const two = [{ leagueName: "777.", undrafted: true as const }, { leagueName: "Europa", undrafted: true as const }];
  check("two undrafted leagues are both named", noTeamYet(two)?.sub.startsWith("777. and Europa have not drafted. ") === true && noTeamYet(two)?.subject === "No team to read yet: your 2 leagues have not drafted", noTeamYet(two));
  check("one league with a team, or one that failed to load, is not this", noTeamYet([two[0], { leagueName: "Europa" }]) === null && noTeamYet([]) === null);

  // Seat 1 has the bye, seat 8 plays round 1, seat 12 is in the losers bracket.
  for (const [seat, type] of [[1, 0], [8, 0], [12, 0], [1, 2]] as const) {
    console.log(`\nAlone, seat ${seat}, ${type === 2 ? "dynasty" : "redraft"}`);
    const r = await render(seat, type, true);
    const text = `${r.mail.subject}\n${r.mail.text}`;
    check("no error is logged, so no incident opens", r.errors.length === 0, r.errors);
    check("the brief reads no season into it, subject included", !SEASON_WORDS.test(text), text.split("\n").filter((x) => SEASON_WORDS.test(x)));
    check("the HTML neither", !SEASON_WORDS.test(r.mail.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")));
    check("the brief leads with it, and can send", r.mail.subject === LEAD && /No team to read yet\.\nNever Drafted has not drafted\./.test(r.mail.text) && r.mail.html.includes("Never Drafted has not drafted.") && r.mail.lint.length === 0, [r.mail.subject, r.mail.lint, r.mail.text.slice(0, 400)]);
    check("the brief talks about no week, trade, lineup or odds", !NO_TEAM_WORDS.test(text), text.match(NO_TEAM_WORDS)?.[0]);
    check("/home leads with it too", /No team to read yet\.\s+Never Drafted has not drafted\./.test(r.home), r.home.replace(/\n+/g, " | ").slice(0, 600));
    check("/home talks about no week, trade or odds, and offers no lineup to set", !NO_TEAM_WORDS.test(r.home) && r.home.includes("There is no lineup to set until the draft."), r.home.match(NO_TEAM_WORDS)?.[0] ?? r.home.replace(/\n+/g, " | "));
    check("the welcome's subject says the same, with no method for a chance it does not show", r.welcome.subject === LEAD && !/simulated seasons/.test(r.welcome.text + r.welcome.html), r.welcome.subject);
    check("the welcome says there is no team yet, and can send", /No team to read yet[\s\S]*Never Drafted has not drafted\./.test(r.welcome.text) && r.welcome.lint.length === 0 && !SEASON_WORDS.test(r.welcome.text.split("\nQuestions,")[0]), { lint: r.welcome.lint, text: r.welcome.text.slice(0, 500) });
    const s = r.scouts.first;
    check("the scout page ranks no empty rosters", s.ok && s.undrafted === true && s.scout === null, s);
    check("Coach reads no place in a bracket", r.coach === "unknown", r.coach);
  }

  console.log("\nBeside the 8 real leagues");
  const mixed = await render(1, 0, false);
  const lines = mixed.mail.text.split("\n").filter((x) => x.includes(NAME));
  check("one row, and nothing else names it", lines.length === 1 && /has not drafted/.test(lines[0]), lines);
  check("the subject does not name it", !mixed.mail.subject.includes(NAME), mixed.mail.subject);
  check("the other leagues still read", mixed.leagues.filter((l) => l.leagueId !== ID && (l.playoff || l.verdict || l.week)).length === 8);
  const first = mixed.scouts.first;
  const asked = mixed.scouts.asked;
  check("the scout page opens on a league with teams in it", first.ok && first.picked !== ID && !first.undrafted && (first.scout?.teams.length ?? 0) > 0, first.ok && first.picked);
  check("asked for by link, it says the league has not drafted", asked.ok && asked.picked === ID && asked.undrafted === true);
  check("the brief counts it as undrafted, not as a failed read", mixed.mail.text.includes("1 league has not drafted.") && !/had no read this week|no odds yet/.test(lines.join() + mixed.mail.text), mixed.mail.text.split("\n").slice(2, 6));
  check("/home gives the same reason and never blames the roster", mixed.home.includes(`${NAME} (has not drafted)`) && !/no players on this roster/.test(mixed.home), mixed.home.split("\n").filter((x) => x.includes(NAME)));
  check("the welcome names it and can send", mixed.welcome.text.includes(`${NAME} has not drafted.`) && mixed.welcome.lint.length === 0, mixed.welcome.lint);
  check("no error is logged", mixed.errors.length === 0, mixed.errors);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
