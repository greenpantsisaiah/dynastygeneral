/**
 * A league with no keep-or-sell read prints a plain fact, never the engine's
 * reason (#883).
 *
 *   npx tsx --tsconfig tsconfig.json evals/brief-no-read-note.test.ts
 *
 * Before: every such league printed "No read this week (regular season is
 * over; playoff brackets are not simulated mid-bracket yet)." That is an
 * engine string (and stale since #324 simulates the bracket), and the same
 * sentence under seven leagues held the brief's items lint. Real-league
 * capture of Dec 19 (week 15), from izzydabomb's seat and thomas798354's
 * (who has a roster only in 777.).
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { noReadNote } from "../src/lib/strategy/verdict/load";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

/** Every reason string the verdict loaders return; none may reach a reader. */
const ENGINE_REASONS = /not simulated|needs at least one finished|was not identified|roster not in this league's schedule|weekly variance|fewer than two rosters|bracket loader|\(regular season/;

async function main() {
  console.log("1. The wording");
  const base = { hasMyRoster: true, totalTeams: 12, nflWeek: 15, seasonType: "regular", playoffWeekStart: 15, resultsWeek: 14 };
  check("no roster names the roster count", noReadNote({ ...base, hasMyRoster: false }) === "No read this week because none of the 12 rosters here is yours on Sleeper.");
  check("in the bracket names the week the playoffs started", noReadNote(base) === "No read this week because the fantasy playoffs started in week 15.");
  check("week 1", noReadNote({ ...base, nflWeek: 1, playoffWeekStart: 15 }) === "No read yet because week 1 has not finished.");
  check("a declined sim names the week", noReadNote({ ...base, nflWeek: 10 }) === "No read this week because the season odds could not be set through week 14.");
  for (const n of [noReadNote({ ...base, hasMyRoster: false }), noReadNote(base), noReadNote({ ...base, nflWeek: 1 }), noReadNote({ ...base, nflWeek: 10 })]) {
    check(`"${n}" names a fact (a number), no engine reason, one colon at most once a league name leads it`, !!n && /\d/.test(n) && !ENGINE_REASONS.test(n) && !n.includes("(") && !n.includes(":"));
  }
  // design-qa on #895: "post" and "off" read "week 1 has not finished" in every league.
  for (const seasonType of ["post", "off"]) {
    check(`${seasonType}: no note (the offseason read owns the league)`, noReadNote({ ...base, seasonType, nflWeek: 18 }) === null);
    check(`${seasonType}: a league with no roster of yours still says so`, /none of the 12 rosters/.test(noReadNote({ ...base, seasonType, hasMyRoster: false }) ?? ""));
  }
  check("preseason reads week 1", noReadNote({ ...base, seasonType: "pre", nflWeek: 0 }) === "No read yet because week 1 has not finished.");

  console.log("\n2. The Dec 19 brief, two seats");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const own = { ...snap.user };
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const now = new Date(snap.captured_at);
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  for (const [seat, uid] of [["izzydabomb", ""], ["thomas798354", "1265314664598736896"]] as const) {
    (snap as { user: typeof own }).user = uid ? { user_id: uid, username: seat, display_name: seat } : own;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    console.log = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({ username: seat, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] });
    const brief = composeWeeklyBrief({ ownerName: seat, sleeperUsername: seat, tier: "pro", leagues, resultsWeek, nflWeek: ns.week, season: ns.season, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "PO Box 1", sendDate: now, preview: true });
    console.log = log;
    (restore as unknown as (() => void) | undefined)?.();
    const notes = leagues.map((l) => l.note ?? "").filter(Boolean);
    check(`${seat}: no league note prints an engine reason`, notes.every((n) => !ENGINE_REASONS.test(n)), notes.find((n) => ENGINE_REASONS.test(n)));
    check(`${seat}: the email and its text twin print no engine reason`, !ENGINE_REASONS.test(brief.html) && !ENGINE_REASONS.test(brief.text));
    check(`${seat}: the brief lint is clean`, brief.lint.length === 0, brief.lint.join(" | "));
    // design-qa on #895: the note must reach the email, with or without a week row.
    const noRead = leagues.filter((l) => !l.verdict && !l.playoff && l.note);
    const htmlText = brief.html.replace(/&#39;|&rsquo;/g, "'").replace(/&amp;/g, "&");
    check(`${seat}: every no-read league's note is in the HTML and the text twin`, noRead.every((l) => htmlText.includes(`In ${l.leagueName.trim()}, ${l.note!.charAt(0).toLowerCase()}${l.note!.slice(1)}`) && brief.text.includes(l.note!)), `${noRead.length} leagues`);
    if (seat === "thomas798354") {
      const other = leagues.filter((l) => l.leagueName !== "777.");
      check("thomas798354: each league he has no roster in says so with its own roster count", other.length === 7 && other.every((l) => /^No read this week because none of the \d+ rosters here is yours on Sleeper\.$/.test(l.note ?? "")), other.map((l) => l.note).join(" | "));
      const seven = leagues.find((l) => l.leagueName === "777.");
      check("thomas798354: 777. keeps its bracket line", !!seven?.playoff?.line && seven.note === seven.playoff.line && /^(Playoffs, round \d|.*\bgame this week\b)/.test(seven.note), `${seven?.note} | ${seven?.playoff?.line}`);
    }
  }
  (snap as { user: typeof own }).user = own;

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
