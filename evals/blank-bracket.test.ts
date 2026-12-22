/**
 * #1029 (Tue Dec 22 2026, 2:31 AM CT): week 15 was scored and the NFL week
 * had moved to 16, but Sleeper had posted no round-1 result in any of the 8
 * leagues. The brief read eliminated teams as alive and 777. as "8 teams
 * still alive". Every surface now reads loadLiveBrackets, which settles a
 * played round from its scores and never overrides what Sleeper posted.
 *
 * Real leagues: the pinned Dec 19 capture (OR39_PIN) moved to Tue Dec 22,
 * 7 AM CT in three states: bracket filled, bracket blank, and blank with the
 * week not moved. All three must read the same.
 *
 *   npx tsx --tsconfig tsconfig.json evals/blank-bracket.test.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { playoffStatus } from "../src/lib/sleeper/playoff-status";
import { bracketSeeds } from "../src/lib/strategy/verdict/bracket-sim";
import { fillBracketFromScores } from "../src/lib/strategy/verdict/live-bracket";
import { playoffGamblerRead } from "../src/lib/email/game-day/panel";
import type { LeagueLineup } from "../src/lib/email/game-day/lineup";
import type { SleeperBracketEntry, SleeperMatchup } from "../src/lib/sleeper/schemas";

/** Final week 15 scores by roster id, from the Tue Dec 22 2026 2:31 AM CT Sleeper capture. */
const WEEK_15: Record<string, Record<number, number>> = {
  "1392780792911888384": { 1: 161.9, 2: 147.06, 3: 139.72, 4: 115.62, 5: 147.14, 6: 169.54, 7: 118.3, 8: 171.2, 9: 104.64, 10: 124.58 }, // Europa
  "1389362598062850048": { 1: 109.86, 2: 145.64, 3: 104.68, 4: 112.58, 5: 107.3, 6: 134.18, 7: 119.64, 8: 69.7, 9: 111.7, 10: 96.4 }, // Imaginary Football
  "1386493633850519552": { 1: 123.68, 2: 140.94, 3: 61.96, 4: 147, 5: 171.24, 6: 141.1, 7: 120, 8: 133.66, 9: 128.88, 10: 145.54, 11: 137.04, 12: 108.1 }, // Smells like jabroni spirit
  "1360709342365519872": { 1: 93.4, 2: 143.94, 3: 209.34, 4: 123.6, 5: 72.3, 6: 100.38, 7: 113.68, 8: 118.54, 9: 155.04, 10: 130.66, 11: 37, 12: 82.48 }, // 12 Man.
  "1360707552823750656": { 1: 90.68, 2: 83.18, 3: 162.44, 4: 183.94, 5: 70.76, 6: 185.44, 7: 158.36, 8: 136.44, 9: 181.78, 10: 136.22, 11: 120.48, 12: 140.5 }, // 777.
  "1350550831975403520": { 1: 125.14, 2: 131.76, 3: 102.9, 4: 86.54, 5: 135.68, 6: 167.26, 7: 134.88, 8: 95.72, 9: 161.36, 10: 130.9, 11: 148.48, 12: 180.46 }, // The Final Countdown
  "1344495382889000960": { 1: 178.18, 2: 220.33, 3: 163.35, 4: 157.49, 5: 225.9, 6: 206.47, 7: 152.01, 8: 133.76, 9: 121.48, 10: 152.87, 11: 147.43, 12: 207.88 }, // Finders Keepers
  "1315790476086878208": { 1: 158.3, 2: 155.02, 3: 122.9, 4: 122.14, 5: 126.4, 6: 103.92, 7: 47.78, 8: 165.22, 9: 121.56, 10: 121.82, 11: 153.52, 12: 165.66 }, // Dynasty Disasters
};
/** Round-1 winners by hand from the scores above: the rosters still alive in each league (byes included). */
const ALIVE: Record<string, number[]> = {
  "1392780792911888384": [1, 3, 8, 10],
  "1389362598062850048": [2, 6],
  "1386493633850519552": [2, 4, 8, 11],
  "1360709342365519872": [3, 8, 9, 10],
  "1360707552823750656": [3, 4, 6, 7],
  "1350550831975403520": [3, 9, 10, 12],
  "1344495382889000960": [1, 3, 6, 10],
  "1315790476086878208": [1, 2, 11, 12],
};

type Snap = ReturnType<typeof loadOr39Snapshot>;
type State = "filled" | "blank" | "week not moved";
function tuesday(state: State): Snap {
  const snap = structuredClone(loadOr39Snapshot());
  if (state !== "week not moved") Object.assign(snap.nfl_state as object, { week: 16, leg: 16, display_week: 16 });
  for (const l of snap.leagues) {
    const pts = WEEK_15[String(l.league.league_id)];
    for (const row of (l.matchups as unknown as Record<string, SleeperMatchup[]>)["15"]) row.points = pts[row.roster_id];
    if (state !== "filled") continue;
    // What Sleeper posts later: results on both brackets and the linked slots.
    for (const bracket of [l.winners_bracket, l.losers_bracket] as unknown as SleeperBracketEntry[][]) {
      const byM = new Map(bracket.map((e) => [e.m, e]));
      for (const e of bracket) if (e.r === 1) [e.w, e.l] = pts[e.t1!] >= pts[e.t2!] ? [e.t1, e.t2] : [e.t2, e.t1];
      for (const e of bracket) for (const t of ["t1", "t2"] as const) {
        const f = (e as unknown as Record<string, { w?: number; l?: number } | undefined>)[`${t}_from`];
        if (e[t] == null && f) e[t] = f.w != null ? byM.get(f.w)!.w : byM.get(f.l)!.l;
      }
    }
  }
  return snap;
}

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ""}`); }
}
const sorted = (xs: Array<number | null | undefined>) => [...xs].map(Number).sort((a, b) => a - b).join(",");

console.log("Every roster in 8 real leagues, bracket blank");
for (const l of tuesday("blank").leagues) {
  const id = String(l.league.league_id);
  const winners = l.winners_bracket as unknown as SleeperBracketEntry[];
  const losers = l.losers_bracket as unknown as SleeperBracketEntry[];
  const matchupsByWeek = l.matchups as unknown as Record<number, SleeperMatchup[]>;
  const args = { winners, matchupsByWeek, playoffWeekStart: 15, seeds: bracketSeeds(l.rosters as never) };
  const filled = fillBracketFromScores({ ...args, resultsWeek: 15 });
  const at = (rosterId: number) => playoffStatus({ week: 16, playoffWeekStart: 15, rosterId, winners: filled.winners, losers });
  const ids = (l.rosters as unknown as Array<{ roster_id: number }>).map((r) => r.roster_id);
  const alive = ids.filter((r) => at(r).kind === "alive");
  check(`${l.league.name}: the teams alive are the round-1 winners and the byes`, sorted(alive) === sorted(ALIVE[id]), alive);
  check(`${l.league.name}: every alive team has a named opponent who is alive and names it back`, alive.every((r) => { const o = at(r).opponentRosterId; return o != null && alive.includes(o) && at(o).opponentRosterId === r; }));
  check(`${l.league.name}: nobody reads "not posted"`, ids.every((r) => at(r).kind !== "unknown"), ids.map((r) => at(r).kind));
  check(`${l.league.name}: nothing fills before the week is final`, JSON.stringify(fillBracketFromScores({ ...args, resultsWeek: 14 }).winners) === JSON.stringify(winners));
}

console.log("\nWhat Sleeper posted wins, and nothing is guessed");
{
  const row = (roster_id: number, points: number) => ({ roster_id, points }) as SleeperMatchup;
  const semi = (over: object = {}): SleeperBracketEntry[] => [
    { r: 1, m: 1, t1: 1, t2: 2, w: null, l: null, ...over },
    { r: 1, m: 2, t1: 3, t2: 4, w: null, l: null },
    { r: 2, m: 3, p: 1, t1: null, t2: null, w: null, l: null, t1_from: { w: 1 }, t2_from: { w: 2 } },
  ] as SleeperBracketEntry[];
  const wk = { 15: [row(1, 100), row(2, 90), row(3, 80), row(4, 80)] };
  const posted = fillBracketFromScores({ winners: semi({ w: 2, l: 1 }), matchupsByWeek: wk, resultsWeek: 15, playoffWeekStart: 15 });
  check("a result Sleeper posted is kept over the scores (a commissioner's override)", posted.winners[0].w === 2 && posted.winners[2].t1 === 2, posted);
  check("a tie stays open and is reported", posted.winners[1].w == null && posted.winners[2].t2 == null && posted.open.join() === "2");
  const missing = fillBracketFromScores({ winners: semi(), matchupsByWeek: {}, resultsWeek: 15, playoffWeekStart: 15 });
  check("no scores: every match stays open and is reported", missing.fromScores.length === 0 && missing.open.join() === "1,2");
  const two = { 15: [row(1, 100), row(2, 90), row(3, 80), row(4, 70)], 16: [row(1, 50), row(2, 70), row(3, 80), row(4, 70)] };
  const mid = fillBracketFromScores({ winners: semi(), matchupsByWeek: two, resultsWeek: 15, playoffWeekStart: 15, roundType: 2 });
  check("a two-week round halfway through is not settled", mid.fromScores.length === 0 && mid.open.length === 0);
  const done = fillBracketFromScores({ winners: semi(), matchupsByWeek: two, resultsWeek: 16, playoffWeekStart: 15, roundType: 2 });
  check("a two-week round adds both weeks", done.winners[0].w === 2 && done.winners[1].w === 3 && done.winners[2].w == null);
}

console.log("\nGame Day, consolation game with no opponent named");
{
  const league = (kind: string) => ({ leagueName: "Imaginary Football", game: null, playoffWeek: { kind, round: 2, opponentRosterId: null, final: false } }) as unknown as LeagueLineup;
  check("the Gambler says no title is on the line, not that the bracket is missing", playoffGamblerRead([league("consolation")]).title === "No title on the line", playoffGamblerRead([league("consolation")]));
  check("an unknown bracket still says so", playoffGamblerRead([league("unknown")]).title === "Bracket not posted");
}

console.log("\nOne reader of this season's bracket");
{
  // Prior seasons are finished, and the offseason card reads a finished bracket; the rest go through loadLiveBrackets.
  const allowed = new Set(["src/lib/sleeper/client.ts", "src/lib/strategy/verdict/live-bracket.ts", "src/lib/players/draft-order-rule.ts", "src/lib/strategy/posture/champion-history.ts", "src/lib/email/build-brief.ts"]);
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
  const direct = files("src").filter((f) => /get(Winners|Losers)Bracket\(/.test(readFileSync(f, "utf8")) && !allowed.has(f));
  check("no surface reads Sleeper's bracket directly", direct.length === 0, direct);
  check("the brief reads it directly once, for the offseason card", (readFileSync("src/lib/email/build-brief.ts", "utf8").match(/get(Winners|Losers)Bracket\(/g) ?? []).length === 1);
}

async function render(state: State) {
  const snap = tuesday(state);
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const [ow, oe] = [console.warn, console.error];
  const warns: string[] = [];
  console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
  console.error = () => {};
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date("2026-12-22T13:00:00Z");
    const username = "izzydabomb";
    const { leagues, resultsWeek } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const mail = composeWeeklyBrief({ ownerName: username, sleeperUsername: username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date ?? null, season: ns.season, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://example.test/u", mailingAddress: "1 Sample Street", sendDate: now });
    const { loadBracketKind } = await import("../src/lib/coach/bracket-kind");
    const coach: Record<string, string | null> = {};
    // Coach's clock is the current week, so it is compared only once the week has moved.
    if (ns.week === 16) for (const l of snap.leagues) coach[String(l.league.league_id)] = await loadBracketKind({ league: l.league as never, sleeperUserId: snap.user.user_id, nflWeek: 16 });
    return { leagues, resultsWeek, mail, warns, coach };
  } finally {
    [console.warn, console.error] = [ow, oe];
    restore();
  }
}

(async () => {
  console.log("\nThe brief, Tue Dec 22 7 AM CT: three states, one read");
  const read = (r: Awaited<ReturnType<typeof render>>) =>
    r.leagues.map((l) => ({ id: l.leagueId, kind: l.playoff?.status.kind, line: l.playoff?.status.kind === "consolation" && !l.playoff.status.placement ? "consolation" : l.playoff?.line, result: l.playoff?.result, title: l.playoff?.odds?.title_pct, field: l.titleField, plan: l.plan?.category }));
  const filled = await render("filled");
  const blank = await render("blank");
  const notMoved = await render("week not moved");
  // Sleeper leaves a reseeding league's round-2 slot to its own pass, so the filled state compares the seven linked leagues.
  const linked = (r: Awaited<ReturnType<typeof render>>) => JSON.stringify(read(r).filter((x) => x.id !== "1350550831975403520"));
  check("blank reads the same as filled", linked(blank) === linked(filled), { blank: read(blank), filled: read(filled) });
  check("week not moved reads week 15 as final", notMoved.resultsWeek === 15, notMoved.resultsWeek);
  check("week not moved reads the same as blank", JSON.stringify(read(notMoved)) === JSON.stringify(read(blank)), { notMoved: read(notMoved), blank: read(blank) });
  const t = blank.mail.text;
  check("777.: 4 teams still alive, not 8", /Of the 4 teams still alive/.test(t) && !/8 teams still alive/.test(t));
  check("the headline counts the 2 leagues still alive", /Title still in reach in 2 of your 8 leagues/.test(t));
  const imaginary = blank.leagues.find((l) => l.leagueId === "1389362598062850048");
  check("Imaginary Football (lost round 1): out of the title race in the row and the plan", imaginary?.playoff?.status.kind === "consolation" && imaginary.playoff.odds?.alive !== true && /Out of the title race in Imaginary Football/.test(t), imaginary?.playoff);
  check("nothing says the bracket is not posted", !/not posted this bracket/.test(t));
  check("Coach reads the same standing as the brief", blank.leagues.every((l) => blank.coach[l.leagueId] === l.playoff?.status.kind), blank.coach);
  check("a played round Sleeper left blank logs [bracket:from-scores]", blank.warns.some((w) => w.startsWith("[bracket:from-scores]")) && !filled.warns.some((w) => w.startsWith("[bracket:from-scores]")));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
