/**
 * #977 (council run 5, Sun Dec 20, week 15): the brief subject read "2 claims
 * worth making: add Jam Miller in Dynasty Disasters" (0-14, consolation) and
 * /home led with "If Douglas is ruled out Mon 5:45 PM CT, nobody on your
 * bench in Dynasty Disasters fits ... nothing to add", while Imaginary
 * Football and 777. played round-1 playoff games.
 *
 * One lead ranking (src/lib/decisions/lead-stakes.ts) now orders the brief
 * subject and the /home headline: the bigger game first, a move before a
 * hold before a contingency with no move. Real-league snapshot: the pinned
 * Sat Dec 19 capture (OR39_PIN), the one council run 5 read.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lead-item-stakes.test.ts
 */
import { readFileSync } from "node:fs";
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { LIVE_PLAYOFF_TIER, playoffGameLeads, rankLead, stakesTier } from "../src/lib/decisions/lead-stakes";
import { classifyLint } from "../src/lib/email/lint-policy";

/**
 * Week 15 scores by roster id, from the Mon Dec 21 2026 6:16 PM CT Sleeper capture (before the
 * Monday night game). QA sweep, Dec 21: with these, Tuesday's subject read "Week 15 is in: 1-5 in
 * your playoff games". Two were playoff games (1-1), four were consolation, and 777. was alive in round 2.
 */
const WEEK_15_POINTS: Record<string, Record<number, number>> = {
  "1392780792911888384": { 1: 161.9, 2: 147.06, 3: 139.72, 4: 115.62, 5: 137.98, 6: 155.84, 7: 118.3, 8: 171.2, 9: 104.64, 10: 65.88 }, // Europa
  "1389362598062850048": { 1: 95.16, 2: 121.34, 3: 104.68, 4: 112.58, 5: 105.6, 6: 134.18, 7: 119.64, 8: 55.3, 9: 111.7, 10: 96.4 }, // Imaginary Football
  "1386493633850519552": { 1: 87.08, 2: 102.14, 3: 48.8, 4: 96.54, 5: 132.14, 6: 63.4, 7: 59.5, 8: 90.58, 9: 97.98, 10: 106.84, 11: 67.94, 12: 106.6 }, // Smells like jabroni spirit
  "1360709342365519872": { 1: 86.94, 2: 143.94, 3: 198.14, 4: 107.2, 5: 72.3, 6: 100.38, 7: 111.48, 8: 118.54, 9: 155.04, 10: 105.86, 11: 37, 12: 82.48 }, // 12 Man.
  "1360707552823750656": { 1: 90.68, 2: 83.18, 3: 162.44, 4: 169.94, 5: 61, 6: 163.94, 7: 150.36, 8: 136.44, 9: 181.78, 10: 105.52, 11: 120.48, 12: 134.5 }, // 777.
  "1350550831975403520": { 1: 111.44, 2: 131.76, 3: 98, 4: 60.14, 5: 135.68, 6: 167.26, 7: 134.88, 8: 95.72, 9: 161.36, 10: 124.44, 11: 148.48, 12: 180.46 }, // The Final Countdown
  "1344495382889000960": { 1: 163.73, 2: 220.33, 3: 163.35, 4: 148.79, 5: 217.65, 6: 179.42, 7: 152.01, 8: 127.05, 9: 121.48, 10: 152.87, 11: 147.43, 12: 188.08 }, // Finders Keepers 🏈🔐
  "1315790476086878208": { 1: 134, 2: 155.02, 3: 116.44, 4: 122.14, 5: 126.4, 6: 90.82, 7: 40.08, 8: 165.22, 9: 119.86, 10: 107.42, 11: 153.52, 12: 165.66 }, // Dynasty Disasters
};
type Entry = { m?: number | null; r?: number | null; t1?: number | null; t2?: number | null; w?: number | null; l?: number | null; t1_from?: { w?: number; l?: number } | null; t2_from?: { w?: number; l?: number } | null };
/** The capture moved to Tue Dec 22, 7 AM CT: week 15 scored, round 1 settled and round 2 filled, as Sleeper does. */
function tuesdayAfterRound1(src: ReturnType<typeof loadOr39Snapshot>): ReturnType<typeof loadOr39Snapshot> {
  const snap = structuredClone(src);
  Object.assign(snap.nfl_state as object, { week: 16, leg: 16, display_week: 16 });
  for (const l of snap.leagues) {
    const pts = WEEK_15_POINTS[String(l.league.league_id)];
    for (const row of (l.matchups as unknown as Record<string, Array<{ roster_id: number; points: number }>>)["15"]) row.points = pts[row.roster_id];
    for (const bracket of [l.winners_bracket, l.losers_bracket] as unknown as Entry[][]) {
      const byMatch = new Map(bracket.map((e) => [e.m, e]));
      for (const e of bracket) {
        if (e.r !== 1 || e.t1 == null || e.t2 == null) continue;
        [e.w, e.l] = pts[e.t1] >= pts[e.t2] ? [e.t1, e.t2] : [e.t2, e.t1];
      }
      for (const e of bracket) for (const t of ["t1", "t2"] as const) {
        const from = e[`${t}_from`];
        const feeder = from ? byMatch.get(from.w ?? from.l) : null;
        if (e[t] == null && feeder) e[t] = from!.w != null ? feeder.w : feeder.l;
      }
    }
  }
  return snap;
}

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

console.log("The ranking (lead-stakes.ts)");
check("title game > live playoff game > consolation > none", stakesTier({ kind: "alive", final: true }) > stakesTier({ kind: "alive" }) && stakesTier({ kind: "alive" }) > stakesTier({ kind: "consolation" }) && stakesTier({ kind: "consolation" }) > stakesTier(null));
check("a consolation game the stakes object (#846) marks as no stakes ranks with none", stakesTier({ kind: "consolation", consolationStakes: false }) === 0);
check("bye, out and champion have no game this week", ["bye", "eliminated", "champion", "unknown"].every((k) => stakesTier({ kind: k as "bye" }) === 0));
{
  const xs = [
    { id: "contingency-alive", tier: 2, form: "contingency" as const },
    { id: "move-consolation", tier: 1, form: "move" as const },
    { id: "hold-alive", tier: 2, form: "hold" as const },
    { id: "move-alive-late", tier: 2, form: "move" as const },
    { id: "move-alive-later", tier: 2, form: "move" as const },
  ];
  const order = rankLead(xs, (x) => ({ tier: x.tier, form: x.form })).map((x) => x.id);
  check("inside a tier: move, then hold, then contingency; ties keep the surface's order", order.join(",") === "move-alive-late,move-alive-later,hold-alive,contingency-alive,move-consolation", order);
}
check("a consolation move never leads over a live playoff game", playoffGameLeads({ tier: 1, form: "move" }, [1, LIVE_PLAYOFF_TIER, 0]));
check("a contingency in the live game itself still yields to the game", playoffGameLeads({ tier: 2, form: "contingency" }, [2]));
check("a move in the live game leads", !playoffGameLeads({ tier: 2, form: "move" }, [2, 1]));
check("regular season: nothing changes", !playoffGameLeads({ tier: 0, form: "contingency" }, [0, 0]));

console.log("\nOne function, two readers");
for (const f of ["src/lib/email/game-day/panel.ts", "src/lib/email/trade-desk/render.ts", "src/lib/email/game-day/lineup.ts"]) {
  check(`${f} ranks through lead-stakes.ts`, /from "@\/lib\/decisions\/lead-stakes"/.test(readFileSync(f, "utf8")));
}

async function realLeague() {
  const ow = console.warn;
  const oe = console.error;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadOr39Snapshot();
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { subjectLeadStakesFinding } = await import("../src/lib/email/trade-desk/lint");
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "lead-item-stakes", now, lastCalls: [] });
  const brief = (only?: string[]) =>
    composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username, tier: "free",
      leagues: only ? leagues.filter((l) => only.some((n) => l.leagueName.startsWith(n))) : leagues,
      resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?preview=1",
      mailingAddress: "1 Sample Street, Chicago, IL (sample render)", sendDate: now, preview: true,
    });

  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  // Sun Dec 20, 7:17 PM CT: council run 5's clock, after the Sunday games, Douglas's Monday game still ahead.
  const evening = new Date("2026-12-21T01:17:00Z");
  const res = await loadLineupPanel({ username: snap.user.username, season: ns.season, week: ns.week, now: evening, logTag: "lead-item-stakes" });
  const { buildLineupDesk, panelHeadline, liveLeagues } = await import("../src/lib/email/game-day/panel");
  console.warn = ow;
  console.error = oe;

  console.log("\nReal-league snapshot (Dec 19 capture, izzydabomb, 8 leagues): the brief subject");
  const b = brief();
  const live = leagues.filter((l) => l.playoff?.status.kind === "alive").map((l) => l.leagueName.trim());
  check("the capture has live playoff games (Imaginary Football, 777.)", live.includes("Imaginary Football") && live.includes("777."), live);
  check("the subject names a league with a live playoff game", live.some((n) => b.subject.includes(n)), b.subject);
  check("the subject does not lead with Dynasty Disasters (0-14, consolation)", !b.subject.includes("Dynasty Disasters"), b.subject);
  check("consolation leagues still get claims in the body", /WORTH CLAIMING 1 OF 2[^\n]*\nAdd [^\n]+, drop /.test(b.text));
  check("the subject still counts the claims below", /2 claims worth making/.test(b.subject), b.subject);
  check("no lead-stakes lint finding, and the lint stays clean", !b.lint.some((x) => x.startsWith("[brief:lead-stakes]")) && classifyLint(b.lint).block.length === 0, b.lint);
  check("lint detection: a subject naming only the consolation league is flagged", (subjectLeadStakesFinding({ leagues }, "2 claims worth making: add Jam Miller in Dynasty Disasters") ?? "").startsWith("[brief:lead-stakes]"));
  check("the detection is a WARN, so a flagged subject still sends", classifyLint(["[brief:lead-stakes] x"]).warn.length === 1);

  console.log("\nOne-league readers");
  const dd = brief(["Dynasty Disasters"]);
  check("Dynasty Disasters alone: the claim leads (no live game to outrank it)", /add Deion Burks in Dynasty Disasters/.test(dd.subject), dd.subject);
  const imf = brief(["Imaginary Football"]);
  check("Imaginary Football alone: the subject names its playoff game", /Imaginary Football/.test(imf.subject) && /playoffs/i.test(imf.subject), imf.subject);

  console.log("\n/home headline (lineup desk), Sun Dec 20 7:17 PM CT");
  if ("error" in res) throw new Error(`lineup panel: ${res.error}`);
  const panel = res.panel;
  const h = buildLineupDesk(panel)?.headline ?? "";
  check("the /home desk headline is the lineup panel headline", h === panelHeadline(panel), { h, p: panelHeadline(panel) });
  const liveHome = liveLeagues(panel.leagues).map((l) => l.leagueName.trim());
  check("the lineup desk sees the live playoff leagues", liveHome.includes("Imaginary Football") && liveHome.includes("777."), liveHome);
  check("the headline names a live playoff league", liveHome.some((n) => h.includes(n)), h);
  check("the no-move contingency in Dynasty Disasters does not lead", !h.includes("Dynasty Disasters") && !/nothing to add/.test(h), h);
  check("brief subject and /home headline name the same live league", ["Imaginary Football", "777."].some((n) => h.includes(n) && b.subject.includes(n)), { h, s: b.subject });
}

async function tuesdayAfterRoundOne() {
  console.log("\nTue Dec 22, 7 AM CT: round 1 is in, 777. is alive in round 2");
  const [ow, oe] = [console.warn, console.error];
  console.warn = () => {};
  console.error = () => {};
  const snap = tuesdayAfterRound1(loadOr39Snapshot());
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { subjectLeadStakesFinding } = await import("../src/lib/email/trade-desk/lint");
  const { startWords } = await import("../src/lib/email/trade-desk/waivers");
  const now = new Date("2026-12-22T13:00:00Z");
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: "2026", nflWeek: 16, seasonType: "regular", logTag: "lead-item-stakes", now, lastCalls: [] });
  restore();
  console.warn = ow;
  console.error = oe;
  const brief = (keep: (n: string) => boolean = () => true) =>
    composeWeeklyBrief({
      ownerName: "izzydabomb", sleeperUsername: snap.user.username, tier: "free", leagues: leagues.filter((l) => keep(l.leagueName.trim())),
      resultsWeek, nflWeek: 16, seasonStartDate: "2026-09-09", season: "2026",
      appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?preview=1",
      mailingAddress: "1 Sample Street, Chicago, IL (sample render)", sendDate: now, preview: true,
    });
  const b = brief();
  check("the brief reads week 15 as final", resultsWeek === 15, resultsWeek);
  check("a brief that points to Saturday says Thursday and Friday starters lock first (week 16 has games on Thu Dec 24 and Fri Dec 25)", b.text.includes("Saturday's game-day email sets the lineups. A starter who plays before Saturday locks at kickoff, so check those on the home page first."), b.text.match(/.*game-day email sets the lineups.*/)?.[0]);
  check("the subject leads with round 2, naming 777.", /^Week 16 playoffs: round 2 in .*777\./.test(b.subject), b.subject);
  check("the table counts playoff and consolation games apart", b.text.includes("1-1 in playoff games and 0-4 in consolation games last week."), b.text.match(/.*last week\..*/)?.[0]);
  check("nothing calls the six games playoff games", !/1-5 in (your )?playoff games/.test(`${b.subject}\n${b.text}\n${b.html}`));
  const out = brief((n) => n === "Imaginary Football" || n === "Europa");
  check("no live game left: the results lead, counted apart", out.subject === "Week 15 is in: 0-1 in your playoff game and 0-1 in your consolation game", out.subject);
  const cons = brief((n) => n === "Europa");
  check("consolation only: never called a playoff game", !/playoff game/.test(cons.subject), cons.subject);
  check("lint detection: a results recap over a live playoff game is flagged", (subjectLeadStakesFinding({ leagues }, "Week 15 is in: 1-5 in your playoff games") ?? "").startsWith("[brief:lead-stakes]"));
  // The same Tuesday with Sleeper's brackets still blank: Dynasty Disasters' claim names a 2nd QB projected for
  // zero, and "Jalon Daniels (0.0)" held this reader's whole email.
  const zero = startWords({ addPts: 12.4, gap: 12.4, vs: { name: "Jalon Daniels", pts: 0, rank: 2 } } as Parameters<typeof startWords>[0], "QB");
  check("a player expected to score zero prints 0, never the 0.0 that holds the email", zero.includes("Jalon Daniels (0)") && !zero.includes("0.0"), zero);
  check("the new subject passes the detection", subjectLeadStakesFinding({ leagues }, b.subject) === null);
}

realLeague()
  .then(tuesdayAfterRoundOne)
  .catch((e) => { failed++; console.log(`  FAIL real-league run threw: ${e instanceof Error ? e.stack : e}`); })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });
