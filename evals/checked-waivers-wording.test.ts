/**
 * Issue #983 (council run 5, Dec 20): two wrong words in the checked-waivers and claim lines.
 *   1. Imaginary Football: "Jayden Daniels has 2 games for you, so his 18.4 is Sleeper's alone" about a
 *      free agent, because he played 2 games for this roster before he was dropped.
 *   2. 12 Man.: "Kyler Murray, Emanuel Wilson, Courtland Sutton and Mark Andrews ... are stashes", the word
 *      for a player held for future value, printed for anyone who is not a lineup fix.
 *
 * Runs the live builders on the committed captures and scans every claim and hold sentence on the three
 * surfaces that print them (the brief, /home, each league page), from three managers' seats. Player facts
 * (rostered here or not, age) come from the capture, never from the line's own builder.
 *
 *   npx tsx --tsconfig tsconfig.json evals/checked-waivers-wording.test.ts
 */
import { loadOr39Snapshot, loadPlayoffWeekSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { agePeakBand } from "../src/lib/players/age-curve";
import { isStash, notLineupFix, waiverWordingFindings } from "../src/lib/roster/stash-word";
import { startInputs, type StartEdge } from "../src/lib/email/trade-desk/waivers";
import { classifyLint } from "../src/lib/email/lint-policy";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  if (!ok) process.stdout.write(`  ✗ ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}\n`);
}

const SEATS: [string, string][] = [["izzydabomb", ""], ["Shhhh777", "1269133136407568384"], ["thomas798354", "1265314664598736896"]];
const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const seen = { stash: 0, depth: 0, freeAgent: 0, lines: 0, surfaces: new Set<string>() };

type P = { full_name?: string; age?: number; position?: string };
function scan(where: string, line: string, snap: RealLeagueSnapshot, mine: Set<string>) {
  seen.lines++;
  seen.surfaces.add(where.split(" · ")[0]);
  const players = snap.players as unknown as Record<string, P>;
  for (const [id, p] of Object.entries(players)) {
    if (!p.full_name || !line.includes(p.full_name)) continue;
    const n = esc(p.full_name);
    if (!mine.has(id)) {
      check(`${where}: ${p.full_name} is a free agent, so no line counts his games for the reader`, !new RegExp(`${n} has (no|\\d+) games? for you`).test(line), line);
      if (new RegExp(`${n} is a free agent`).test(line)) seen.freeAgent++;
    }
    // Only the clause that labels him: "Jaxson Dart is on IR, ..., so Kyler Murray is bench depth" labels Murray.
    const clause = line.split(/, so |; |: |\. /).find((c) => c.includes(p.full_name!) && /\b(stash(es)?|bench depth)\b/.test(c));
    const word = clause?.slice(clause.indexOf(p.full_name)).match(/\b(stash(?:es)?|bench depth)\b/)?.[1];
    const pos = p.position as "QB" | "RB" | "WR" | "TE";
    if (!word || !["QB", "RB", "WR", "TE"].includes(pos)) continue;
    const rising = p.age != null && p.age < agePeakBand(pos)[0];
    if (word.startsWith("stash")) { seen.stash++; check(`${where}: ${p.full_name} (${pos}, ${p.age}) is called a stash only while his position is rising`, rising, line); }
    else { seen.depth++; check(`${where}: ${p.full_name} (${pos}, ${p.age}) is called bench depth only past his rising years`, !rising, line); }
  }
}

async function capture(label: string, snap: RealLeagueSnapshot, now: Date) {
  const log = console.log;
  const own = { ...snap.user };
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
  for (const [seat, uid] of SEATS) {
    (snap as { user: typeof own }).user = uid ? { user_id: uid, username: seat, display_name: seat } : own;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      console.log = () => {};
      const inputs = await loadWeekInputs({ username: seat, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "eval", now });
      const composed = composeWeekDecisions({ inputs, ownerName: "", tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
      const brief = composeWeeklyBrief({
        ownerName: "", sleeperUsername: seat, tier: "pro", leagues: inputs.leagues, resultsWeek: inputs.resultsWeek, nflWeek: ns.week,
        seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://www.dynastygeneral.app",
        unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", sendDate: now, preview: true,
      });
      console.log = log;
      const userId = uid || own.user_id;
      const mineOf = (leagueId: string) => {
        const e = snap.leagues.find((l) => l.league.league_id === leagueId)!;
        const r = (e.rosters as unknown as { owner_id: string | null; players: string[] | null }[]).find((x) => x.owner_id === userId);
        return new Set(r?.players ?? []);
      };
      for (const l of inputs.leagues) {
        const name = l.leagueName.trim();
        const mine = mineOf(l.leagueId);
        const all = [...(l.waivers ?? []).map((c) => c.reason), ...(l.waiverHolds ?? []).map((h) => h.line)].filter(Boolean);
        for (const line of all) {
          scan(`engine · ${label} ${seat} · ${name}`, line, snap, mine);
          if (brief.text.includes(line)) scan(`brief · ${label} ${seat} · ${name}`, line, snap, mine);
        }
        const page = leagueWeekMoves({ items: composed.items, holds: composed.holds, lineups: inputs.lineups, leagueId: l.leagueId });
        for (const h of page.holds) scan(`league page · ${label} ${seat} · ${name}`, h.line, snap, mine);
        for (const h of composed.holds.filter((x) => x.leagueId === l.leagueId)) scan(`home · ${label} ${seat} · ${name}`, h.line, snap, mine);
      }
      const wording = brief.lint.filter((x) => x.startsWith("[brief:waiver-wording]"));
      check(`${label} ${seat}: the brief lint has no waiver-wording finding`, wording.length === 0, wording);
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
      (snap as { user: typeof own }).user = own;
    }
  }
}

async function main() {
  console.warn = () => {};
  console.error = () => {};
  await capture("Dec 15", loadPlayoffWeekSnapshot(), new Date("2026-12-15T15:00:00Z"));
  await capture("Dec 19", loadOr39Snapshot(), new Date("2026-12-19T13:11:15Z"));

  // The scan is not vacuous: every surface and both words were exercised on real leagues.
  check("the brief, /home and the league page were all scanned", ["brief", "home", "league page"].every((s) => seen.surfaces.has(s)), [...seen.surfaces]);
  check("real lines name a free agent as one, and use the bench depth word", seen.freeAgent > 0 && seen.depth > 0, seen);

  // The council's own sentence, rebuilt through the builder every surface calls. No committed capture has a
  // dropped player with 1 or 2 games as the closest free agent, so his real numbers go in directly.
  const daniels: StartEdge = {
    addPts: 18.4, add: { name: "Jayden Daniels", proj: 18.4, ppg: { games: 2, shrunk: 15.1 } },
    vs: { id: "yg", name: "Bryce Young", pts: 18.7, rank: 1, proj: 19.1, ppg: { games: 9, shrunk: 17.4 } }, gap: -0.3,
  };
  const said = startInputs(daniels);
  check("a player dropped after 2 games reads as a free agent", said === "It blends Sleeper's 19.1 for Bryce Young with his season rate of 17.4 a game; Jayden Daniels is a free agent, so his 18.4 is Sleeper's alone.", said);
  const blended = startInputs({ ...daniels, add: { name: "Jayden Daniels", proj: 18.4, ppg: { games: 5, shrunk: 17 } } });
  check("a dropped player whose rate is blended says where it came from, never 'games for you'", /Jayden Daniels \(5 games on your roster earlier this season\)/.test(blended) && !/games? for you/.test(blended), blended);

  // The issue's own players, by the one measure (isStash: under the position's peak window).
  check("Murray 29, Sutton 31, Andrews 30 are bench depth; a 21-year-old WR is a stash; no age is never a stash",
    !isStash({ position: "QB", age: 29 }) && !isStash({ position: "WR", age: 31 }) && !isStash({ position: "TE", age: 30 }) && isStash({ position: "WR", age: 21 }) && !isStash({ position: "WR", age: null }));
  const mixed = notLineupFix([{ label: "Kyler Murray (12 value points)", stash: false }, { label: "Kid Wideout (9 value points)", stash: true }]);
  check("a mixed list splits the two words", mixed === "Kyler Murray (12 value points) is bench depth and Kid Wideout (9 value points) is a stash, not lineup fixes", mixed);

  // Detection: both of the council's strings hold a send; the fixed strings do not.
  const bad1 = waiverWordingFindings("It blends Sleeper's 19.1 for Bryce Young with his season rate of 17.4 a game; Jayden Daniels has 2 games for you, so his 18.4 is Sleeper's alone.", [{ name: "Jayden Daniels", stash: true }]);
  const bad2 = waiverWordingFindings("Kyler Murray (12 value points) and Mark Andrews (12 value points) are stashes, not lineup fixes", [{ name: "Kyler Murray", stash: false }, { name: "Mark Andrews", stash: false }]);
  check("the lint catches a free agent's games and holds the send", bad1.length === 1 && classifyLint(bad1).block.length === 1, bad1);
  check("the lint catches veterans called stashes and holds the send", bad2.length === 2 && classifyLint(bad2).block.length === 2, bad2);
  check("the lint passes the split line", waiverWordingFindings(mixed, [{ name: "Kyler Murray", stash: false }, { name: "Kid Wideout", stash: true }]).length === 0);

  console.log(`${JSON.stringify({ ...seen, surfaces: [...seen.surfaces] })}\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((err) => { process.stderr.write(`${err?.stack ?? err}\n`); process.exit(1); });
