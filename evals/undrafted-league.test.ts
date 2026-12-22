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
import { loadRealLeagueSnapshot, type RealLeagueEntry, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { isUndraftedLeague } from "../src/lib/sleeper/roster-ownership";

const ID = "9999";
const NAME = "Never Drafted";
const SEEDS = { winners: [8, 6, 4, 9, 1, 2], losers: [10, 5, 11, 3, 12, 7] };
const bracket = ([a, b, c, d, e, f]: number[]) => [
  { r: 1, m: 1, t1: a, t2: b, w: null, l: null },
  { r: 1, m: 2, t1: c, t2: d, w: null, l: null },
  { r: 2, m: 3, t1: e, t2: null, w: null, l: null, t2_from: { w: 1 } },
  { r: 2, m: 4, t1: f, t2: null, w: null, l: null, t2_from: { w: 2 } },
  { r: 2, m: 5, p: 5, t1: null, t2: null, w: null, l: null, t1_from: { l: 1 }, t2_from: { l: 2 } },
  { r: 3, m: 6, p: 1, t1: null, t2: null, w: null, l: null, t1_from: { w: 3 }, t2_from: { w: 4 } },
  { r: 3, m: 7, p: 3, t1: null, t2: null, w: null, l: null, t1_from: { l: 3 }, t2_from: { l: 4 } },
];

/** The snapshot with the undrafted league added (or alone), the user seated on `seat`. */
export function withUndrafted(snap: RealLeagueSnapshot, seat: number, type: 0 | 2, alone: boolean): RealLeagueSnapshot {
  const out = structuredClone(snap);
  const l = structuredClone(out.leagues.find((x) => x.rosters.length === 12)!) as RealLeagueEntry;
  Object.assign(l.league, { league_id: ID, name: NAME, status: "pre_draft", draft_id: `${ID}0`, previous_league_id: null });
  l.league.settings = { ...l.league.settings, type, best_ball: 0, leg: 1, playoff_week_start: 15, playoff_teams: 6 };
  const owners = l.rosters.map((r) => r.owner_id);
  const mine = l.rosters.findIndex((r) => r.owner_id === out.user.user_id);
  const at = l.rosters.findIndex((r) => r.roster_id === seat);
  [owners[mine], owners[at]] = [owners[at], owners[mine]];
  l.rosters = l.rosters.map((r, i) => ({ roster_id: r.roster_id, league_id: ID, owner_id: owners[i], players: [], starters: Array(10).fill("0"), reserve: [], taxi: [], metadata: null, settings: { wins: 0, losses: 0, ties: 0, fpts: 0, total_moves: 0, waiver_budget_used: 0, waiver_position: i + 1 } }));
  l.matchups = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [String(i + 1), []]));
  Object.assign(l, { traded_picks: [], draft_picks: {}, drafts: [{ ...l.drafts[0], draft_id: `${ID}0`, league_id: ID, status: "pre_draft" }], winners_bracket: bracket(SEEDS.winners), losers_bracket: bracket(SEEDS.losers) });
  out.leagues = alone ? [l] : [...out.leagues, l];
  return out;
}

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 1200)}` : ""}`); }
}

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
    const scouts = { first: await scoutOf(null), asked: await scoutOf(ID) };
    return { leagues, mail, welcome, scouts, coach, errors: errors.filter((e) => e.includes(ID)) };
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

  // Seat 1 has the bye, seat 8 plays round 1, seat 12 is in the losers bracket.
  for (const [seat, type] of [[1, 0], [8, 0], [12, 0], [1, 2]] as const) {
    console.log(`\nAlone, seat ${seat}, ${type === 2 ? "dynasty" : "redraft"}`);
    const r = await render(seat, type, true);
    const text = `${r.mail.subject}\n${r.mail.text}`;
    check("no error is logged, so no incident opens", r.errors.length === 0, r.errors);
    check("the brief reads no season into it, subject included", !SEASON_WORDS.test(text), text.split("\n").filter((x) => SEASON_WORDS.test(x)));
    check("the HTML neither", !SEASON_WORDS.test(r.mail.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")));
    check("it says why, in the email", /has not drafted, so there is no team to read/.test(r.mail.text) && /has not drafted, so there is no team to read/.test(r.mail.html));
    check("the welcome says there is no team yet, and can send", /No team to read yet[\s\S]*No draft yet in Never Drafted\./.test(r.welcome.text) && r.welcome.lint.length === 0 && !SEASON_WORDS.test(r.welcome.text.split("\nQuestions,")[0]), { lint: r.welcome.lint, text: r.welcome.text.slice(0, 500) });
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
  check("the welcome names it and can send", mixed.welcome.text.includes(`No read yet for ${NAME}`) && mixed.welcome.lint.length === 0, mixed.welcome.lint);
  check("no error is logged", mixed.errors.length === 0, mixed.errors);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
