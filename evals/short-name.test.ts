/**
 * Short names never name two players with one word (issue #530).
 *
 * The Final Countdown, MacCheese13 ("Cam You Dig It"): Javonte Williams (RB)
 * and Jameson Williams (WR) both start. The lineup row on /home and the
 * league page read "start Mason for Williams ... If Williams is ruled out
 * ... start Kincaid": two different Williamses, one word, no way to tell
 * which to bench in Sleeper.
 *
 * Guards the class on the committed real-league snapshot:
 *   - shortNamer: a surname only when no other name in scope shares it;
 *   - MacCheese13's Final Countdown lineup: every line (row, Game Day
 *     headline, moves, reasons, email text, Coach verdict) names each
 *     Williams with his first name, and /home, the league page and Coach
 *     print the same row;
 *   - every league on izzydabomb's snapshot (Dynasty Disasters rosters two
 *     Johnsons, two Allens, two Washingtons): no rendered lineup line uses a
 *     surname another rostered player shares;
 *   - a shared surname shortens to "L. Allen Jr." when the initial tells the
 *     two apart, so the 3-line headline still fits;
 *   - a unique surname still shortens (OR7: no word-count regression).
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { bareSurname, INITIAL_GAP, shortNamer, surnameKey } from "../src/lib/players/short-name";
/** Test literals read "L. Allen Jr."; the namer joins the initial with a no-break space. */
const ini = (s: string) => s.replace(/^([A-Z])\. /, `$1.${INITIAL_GAP}`);

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

const FINAL_COUNTDOWN = "1350550831975403520";
const NOW = new Date("2026-12-05T16:00:00Z");

/** Surnames two or more names in scope share ("Williams"), each with the full names that carry it. */
function sharedSurnames(names: string[]): Map<string, string[]> {
  const by = new Map<string, Set<string>>();
  for (const n of names) {
    const k = surnameKey(n);
    by.set(k, (by.get(k) ?? new Set()).add(n));
  }
  const out = new Map<string, string[]>();
  for (const [, set] of by) if (set.size > 1) out.set(bareSurname([...set][0], { suffix: false }), [...set]);
  return out;
}
/** A bare shared surname left in the text once every full name (or a telling initial form) is taken out. */
function bareShared(text: string, shared: Map<string, string[]>): string[] {
  const hits: string[] = [];
  for (const [last, fulls] of shared) {
    let t = text;
    for (const f of [...fulls].sort((a, b) => b.length - a.length)) t = t.split(f).join(" ");
    // "L. Allen Jr." names one player when no other shares the initial.
    for (const f of fulls) if (fulls.filter((g) => g.charAt(0) === f.charAt(0)).length === 1) t = t.split(`${f.charAt(0)}.${INITIAL_GAP}${bareSurname(f)}`).join(" ").split(`${f.charAt(0)}.${INITIAL_GAP}${last}`).join(" ");
    if (new RegExp(`\\b${last.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t)) hits.push(last);
  }
  return hits;
}

async function main() {
  console.log("shortNamer");
  const nm = shortNamer(["Javonte Williams", "Jameson Williams", "Kenneth Walker III", "Brian Thomas Jr.", "Bills"]);
  check("a shared surname keeps the full name", nm("Javonte Williams") === "Javonte Williams" && nm("Jameson Williams") === "Jameson Williams");
  check("a unique surname shortens, suffix kept", nm("Brian Thomas Jr.") === "Thomas Jr.");
  check("a one-word name stays", nm("Bills") === "Bills");
  check("a name outside the scope that shares a rostered surname is never bare", nm("Mike Williams") === ini("M. Williams") && nm("Jalen Williams") === "Jalen Williams");
  check("suffix off drops it", shortNamer(["Kenneth Walker III"], { suffix: false })("Kenneth Walker III") === "Walker");
  check("a suffix does not hide a shared surname; the initial tells them apart", shortNamer(["Marvin Harrison Jr.", "Ronnie Harrison"])("Marvin Harrison Jr.") === ini("M. Harrison Jr."));
  check("a shared surname with a shared initial keeps the full name", shortNamer(["LeQuint Allen Jr.", "Josh Allen", "Logan Allen"])("LeQuint Allen Jr.") === "LeQuint Allen Jr.");
  check("Dynasty Disasters: LeQuint Allen Jr. beside Josh Allen is L. Allen Jr.", shortNamer(["LeQuint Allen Jr.", "Josh Allen"])("LeQuint Allen Jr.") === ini("L. Allen Jr."));
  check("the initial never wraps apart from the surname (no-break space)", shortNamer(["LeQuint Allen Jr.", "Josh Allen"])("LeQuint Allen Jr.").includes(`L.${INITIAL_GAP}Allen`));

  const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = base.nfl_state as { season: string; week: number };
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);

  type Panel = import("../src/lib/email/game-day/lineup").LineupPanel;
  type League = import("../src/lib/email/game-day/lineup").LeagueLineup;
  const load = async (snap: RealLeagueSnapshot, username: string, onlyLeagueId?: string) => {
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
      const res = await loadLineupPanel({ username, season: ns.season, week: ns.week, now: NOW, schedule, logTag: "short-name", onlyLeagueId });
      if ("error" in res) throw new Error(res.error);
      return res;
    } finally { restore(); }
  };
  const panel = await import("../src/lib/email/game-day/panel");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  /** Every lineup line a user reads for one league, by surface. */
  const lines = (p: Panel, l: League): Array<[string, string]> => {
    const one = { ...p, leagues: [l] };
    const out: Array<[string, string]> = [["row (/home, league page)", panel.rowLine(l)], ["Coach verdict", coachLineupCall(l, p.week).verdict], ["headline", panel.panelHeadline(one)], ["subject", panel.gameDaySubject(one)]];
    for (const m of panel.collectMoves(one)) out.push(["move", m.clause], ["move short", m.short], ["move row", m.row], ["move why", m.why]);
    for (const m of panel.lineupMoves(l)) out.push(["lineup move", m]);
    return out;
  };

  console.log("\nThe Final Countdown, MacCheese13 (two Williamses)");
  const fc = base.leagues.find((x) => x.league.league_id === FINAL_COUNTDOWN)!;
  const mac = (fc.users as Array<{ user_id: string; display_name?: string }>).find((u) => (u.display_name ?? "").toLowerCase() === "maccheese13")!;
  const macSnap: RealLeagueSnapshot = { ...base, user: { user_id: mac.user_id, username: "MacCheese13", display_name: mac.display_name ?? "MacCheese13" }, leagues: [fc] };
  const res = await load(macSnap, "MacCheese13", FINAL_COUNTDOWN);
  const l = res.panel.leagues[0];
  check("the lineup read MacCheese13's team", !!l && l.leagueId === FINAL_COUNTDOWN);
  const roster = l.rosterNames ?? [];
  check("the roster names cover starters, bench, IR and taxi", roster.includes("Javonte Williams") && roster.includes("Jameson Williams"), roster);
  const shared = sharedSurnames(roster);
  check("Williams is a shared surname on this roster", shared.has("Williams"), [...shared.keys()]);
  const all = lines(res.panel, l);
  const email = composeGameDayEmail({ ownerName: "MacCheese13", panel: res.panel, appUrl: "https://dynastygeneral.app", username: "MacCheese13", userNames: res.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: NOW, preview: true });
  all.push(["Game Day email text", email.text]);
  for (const [where, t] of all) check(`${where}: no bare shared surname`, bareShared(t, shared).length === 0, t);
  const row = panel.rowLine(l);
  console.log(`  row: ${row}`);
  check("the row names a Williams by first name", /\bJ(?:avonte|ameson) Williams\b/.test(row) || !/Williams/.test(row), row);
  const desk = panel.buildLineupDesk(res.panel);
  const deskRow = [...(desk?.rows ?? []), ...(desk?.settledRows ?? [])].find((r) => r.leagueId === FINAL_COUNTDOWN)?.verdict;
  check("/home, the league page and Coach print the same row", deskRow === row && coachLineupCall(l, res.panel.week).verdict === row, { deskRow, row });
  const unique = roster.find((n) => n.split(" ").length > 1 && !shared.has(bareSurname(n, { suffix: false })));
  check("a unique surname on this roster still shortens", !!unique && panel.namerFor(l)(unique) === bareSurname(unique), unique);

  console.log("\nDana's line replayed on this roster (Javonte Williams out, Jameson Williams a game-time call)");
  // The snapshot week has no Williams move, so the reported week-14 line is rebuilt from this roster's own
  // fix shapes: Javonte Williams can't play (Jordan Mason fills), Jameson Williams is Questionable at FLEX.
  // The fix shape comes from this roster when it has a game-time call, else from any league on izzydabomb's
  // snapshot (the names are replaced below, so only the shape is reused). The Dec 12 refresh left this roster
  // with none, which silently retired the replay; the fallback keeps it running on every refresh.
  const isGt = (f: League["fixes"][number]) => f.kind === "game_time" && !!f.starter && !!f.replacement && !!f.inactives;
  const gt = l.fixes.find(isGt) ?? (await load(base, "izzydabomb")).panel.leagues.flatMap((x) => x.fixes).find(isGt);
  check("a game-time fix shape to replay from (this roster, else izzydabomb's snapshot)", !!gt);
  if (gt) {
    const thu = new Date("2026-12-11T01:15:00Z");
    const kincaid = roster.find((n) => /Kincaid/.test(n)) ?? gt.replacement!.name;
    // Two different players: distinct ids, so a move benching Javonte never reads as benching Jameson (#681 keys that by id).
    const dana: League = {
      ...l,
      swaps: [], roleHolds: [], matchups: [],
      fixes: [
        { kind: "cant_play", slot: "RB", starter: { ...gt.starter!, id: `${gt.starter!.id}-javonte`, name: "Javonte Williams", injury: "Out", kickoff: { ...gt.starter!.kickoff!, at: thu } }, replacement: { ...gt.replacement! }, lock: thu, inactives: undefined, startFallback: undefined, earlyCall: null },
        { ...gt, slot: "FLEX", starter: { ...gt.starter!, name: "Jameson Williams" }, replacement: { ...gt.replacement!, name: kincaid } },
      ],
    };
    const dp = { ...res.panel, leagues: [dana] };
    const drow = panel.rowLine(dana);
    console.log(`  row: ${drow}`);
    check("the row names both Williamses by first name", /Javonte Williams/.test(drow) && /Jameson Williams/.test(drow), drow);
    const williams = new Map([["Williams", ["Javonte Williams", "Jameson Williams"]]]);
    for (const [where, t] of lines(dp, dana)) check(`replayed ${where}: no bare "Williams"`, bareShared(t, williams).length === 0, t);
    check("replayed: /home, the league page and Coach print the same row", coachLineupCall(dana, dp.week).verdict === drow && panel.buildLineupDesk(dp)?.rows.find((r) => r.leagueId === FINAL_COUNTDOWN)?.verdict === drow);
    check("replayed: Mason, a unique surname, still shortens when the row is tight", panel.namerFor(dana)("Jordan Mason") === "Mason");
  }

  console.log("\nEvery league on izzydabomb's snapshot");
  const iz = await load(base, "izzydabomb");
  for (const lg of iz.panel.leagues) {
    const sh = sharedSurnames(lg.rosterNames ?? []);
    if (!sh.size) continue;
    const bad = lines(iz.panel, lg).filter(([, t]) => bareShared(t, sh).length);
    check(`${lg.leagueName}: no lineup line uses a shared surname (${[...sh.keys()].join(", ")})`, bad.length === 0, bad);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
