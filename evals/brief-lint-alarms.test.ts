/**
 * The Tue Dec 22 2026 weekly brief send opened eight incidents (#1063 to
 * #1070) from its first few emails. Three were false: "15.0 points a game"
 * read as a zero, and a rival's team name with a "!" read as our copy. The
 * others were real: the repeat repair cut a true line from a second league's
 * section. Its plan lost "No waiver claim clears the bar" or "The next check
 * is the brief on Tue Dec 29.", and the plain-text copy lost the opening words
 * of its quoted call.
 *
 * Built on the latest committed real-league capture, read through the same
 * loaders as the send. The two-league cases repeat a real league under a new
 * id, as in honest-repeats.test.ts.
 *
 *   npx tsx --tsconfig tsconfig.json evals/brief-lint-alarms.test.ts
 */
import { loadOr39Snapshot, loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { DeskLeague } from "../src/lib/email/trade-desk/model";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 700)}` : ""}`); }
}
const times = (hay: string, needle: string) => hay.split(needle).length - 1;

async function load(snap: RealLeagueSnapshot) {
  const { loadWeekInputs } = await import("../src/lib/decisions/week-decisions");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const [oe, ow] = [console.error, console.warn];
  console.error = () => {};
  console.warn = () => {};
  try {
    const inputs = await loadWeekInputs({ username: snap.user.username, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const compose = (leagues: DeskLeague[]) =>
      composeWeeklyBrief({ ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek: inputs.resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date ?? null, season: ns.season, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://example.test/u", mailingAddress: "1 Sample Street", sendDate: now });
    return { leagues: inputs.leagues, compose };
  } finally {
    [console.error, console.warn] = [oe, ow];
    restore();
  }
}
/** The same league under a second id and name. */
const twin = (l: DeskLeague): DeskLeague => ({ ...(JSON.parse(JSON.stringify(l).split(l.leagueId).join(`${l.leagueId}9`)) as DeskLeague), leagueName: `${l.leagueName.trim()} Two` });

(async () => {
  const { visibleText, repeatedSentences } = await import("../src/lib/email/trade-desk/lint");
  const lint = (await import("../src/lib/email/trade-desk/lint")) as unknown as { zeroValueLine?: (s: string) => string | null };
  const latest = () => loadRealLeagueSnapshot("izzydabomb", { allowStale: true });

  console.log("1. A zero is a zero, never the end of 15.0 (#1063, #1065, #1066)");
  const zero = lint.zeroValueLine ?? (() => "missing");
  for (const s of ["Cooper Jr. averages 15.0 points a game to Warren's 11.2.", "He is projected for 13.0 points a week over the next 2 weeks.", "It is worth 0.7 value points.", "about 0.5 points a week"]) check(`passes: ${s}`, zero(s) === null, zero(s));
  for (const s of ["He is worth 0 on the 0-100 value scale.", "Selling now keeps 0 value points.", "You gain 0 points.", "It keeps about 0."]) check(`still caught: ${s}`, zero(s) !== null);

  const base = await load(latest());

  console.log("2. Two leagues whose waiver check found nothing (#1067, #1068)");
  const bar = /No waiver claim clears the bar this week[^.]*\./;
  const plain = base.compose(base.leagues);
  const redraft = base.leagues.find((l) => l.kind === "redraft" && bar.test(visibleText(base.compose([l]).html)))!;
  check("a real league reads the line", !!redraft);
  const line = visibleText(base.compose([redraft]).html).match(bar)![0];
  // A second league with its own opponent, so the plans are two different reads that share this one line.
  const other = twin(redraft);
  if (other.playoff) other.playoff = { ...other.playoff, opponent: "GrogansHeroes" };
  const two = base.compose([redraft, other]);
  check("both leagues print it", times(visibleText(two.html), line) === 2, times(visibleText(two.html), line));
  check("the plain text prints it twice too", times(two.text, line) === 2);
  check("the repair does not cut it", !two.repaired.includes(line), two.repaired);

  console.log("3. Two Middle teams with trades open (#1064)");
  const dynasty = base.leagues.filter((l) => l.plan).slice(0, 2).map((l) => ({
    ...l, verdict: null, tradeWindow: { ...l.tradeWindow!, open: true, deadline_week: null }, plan: { ...l.plan!, category: "balanced" as const, name: "Middle" as const },
  })) as DeskLeague[];
  const mids = base.compose(dynasty);
  const next = visibleText(mids.html).match(/The next check is the brief on [^.]*\./)?.[0] ?? "";
  check("the case is real: a Middle row names the next check", !!next, visibleText(mids.html).match(/reads Middle[^\n]*/g));
  check("both rows keep it", !!next && times(visibleText(mids.html), next) === 2 && !mids.repaired.includes(next), mids.repaired);

  console.log("4. The same kind of call graded in two leagues (#1064, #1069, #1070)");
  const opening = "No clear swap: no starter still to play is on bye or carries an injury tag in Sleeper.";
  const quoteOf = (tail: string) => `${opening} ${tail}`;
  const tails = ["Cooper Jr. averages 15.0 points a game to Warren's 11.2, under the bar for a swap.", "Mason averages 12.0 points a game to Waddle's 10.4, under the bar for a swap."];
  const graded = base.leagues.map((l, i) => (i > 1 ? l : {
    ...l,
    lookBack: { lineup: l.lookBack?.lineup ?? null, calls: [], notGraded: [], checked: [{ leagueId: l.leagueId, leagueName: l.leagueName, source: "Game-day email", quote: quoteOf(tails[i]), did: "You left it as it was.", grade: "wrong" as const, sub: "-4.1 pts", why: `The bench outscored him by ${4 + i}.1.` }] },
  }));
  const g = base.compose(graded);
  for (const t of tails) {
    check(`the quote prints whole: ${t.slice(0, 24)}`, visibleText(g.html).includes(`"${quoteOf(t)}"`) && g.text.includes(`"${quoteOf(t)}"`));
  }
  check("nothing is repaired and nothing is flagged", g.repaired.length === plain.repaired.length && g.lint.length === 0, [g.repaired, g.lint]);

  console.log("5. The repeat rule still works");
  const facts = new Map([[line, new Set(["a", "b"])]]);
  check("the line printed a third time is still a repeat", repeatedSentences(`${line}\n${line}\n${line}`, facts).length === 1);

  console.log('6. A rival\'s team name with a "!" in the playoffs (#1067)');
  for (const [name, snap] of [["Dec 19 capture", loadOr39Snapshot()], ["latest capture", latest()]] as const) {
    for (const lg of snap.leagues) for (const u of lg.users as Array<{ display_name?: string; metadata?: Record<string, unknown> | null }>) u.metadata = { ...(u.metadata ?? {}), team_name: `Mud ${u.display_name ?? "Team"}!` };
    const loud = await load(snap);
    const b = loud.compose(loud.leagues);
    check(`${name}: the brief prints one (the case is exercised)`, /Mud [^\n]*!/.test(visibleText(b.html)));
    check(`${name}: the lint does not flag it`, b.lint.length === 0, b.lint);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
