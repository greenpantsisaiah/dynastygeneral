/**
 * A lineup with a starter who can't play is never called set, and every
 * free-agent move names the player (issues #293, #474, #460, #476), on the
 * committed real-league snapshot with Sleeper's week replayed.
 *
 * #474 (council, Sun Dec 6, 7:18 PM CT): 12 Man. had Jayden Daniels and
 * Michael Penix Jr. in both QB slots, both listed Out, games kicked off.
 * /home said "No decisions today: every lineup is set" and the league card
 * said "NO CHANGE NEEDED. Already optimal". The engine skipped any starter
 * whose game had kicked off, so a locked-in Out starter vanished from the read.
 * The snapshot was captured Thursday Dec 3, before those tags, so the test
 * sets the four 12 Man. QBs (Daniels, Penix, Tyler Shough, Shedeur Sanders)
 * to Out as the council saw them.
 *
 * #460 (Imaginary Football, Sat 10 AM): Malik Nabers and Matthew Golden both
 * Questionable with no WR on the bench; the second if-out move said "pick up
 * the best free-agent WR" because only one free agent passed the role test.
 *
 * Guards the class on every league and every moment:
 *   - a starter tagged Out / IR / suspended (or an empty slot) is never under
 *     "Already optimal", status "optimal", "no change needed", or "every lineup is set";
 *   - no lineup text says "a free agent" / "the best free-agent" without a name or the reason none is named.
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

const MAN12_QBS = ["11566", "11559", "12545", "12524"]; // Daniels, Penix Jr., Shough, Sanders
const IMAG_WRS = ["11632", "12501"]; // Malik Nabers, Matthew Golden
const CANT = new Set(["Out", "IR", "PUP", "Sus", "NA"]);
// "a free agent" / "the best free-agent WR" with no name and no reason (#460, #476).
const BARE_FA = /\ba free agent\b(?! has)|\bthe best free-agent\b|\ba free-agent (QB|RB|WR|TE|K|DEF|FLEX|player)\b/i;

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number };
  for (const id of MAN12_QBS) (snap.players as Record<string, { injury_status?: string | null }>)[id].injury_status = "Out";
  // #460 as Imaginary Football saw it Saturday: Nabers and Golden both Questionable (a fresher capture cleared Nabers).
  for (const id of IMAG_WRS) (snap.players as Record<string, { injury_status?: string | null }>)[id].injury_status = "Questionable";
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const { lineupVerdict, rowLine, panelHeadline, heroSubLine, buildLineupDesk, strategistRead } = await import("../src/lib/email/game-day/panel");
    const { movesSummary } = await import("../src/lib/email/game-day/moves");
    const { lineupStatus } = await import("../src/lib/decisions/emailed-calls");
    const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);

    const moments: Array<[string, string]> = [
      ["Sat 10:00 AM CT (Game Day send)", "2026-12-05T16:00:00Z"],
      ["Sun 1:30 PM CT (early games locked)", "2026-12-06T19:30:00Z"],
      ["Sun 7:18 PM CT (the council's read)", "2026-12-07T01:18:00Z"],
    ];
    for (const [label, iso] of moments) {
      const now = new Date(iso);
      const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "never-set" });
      if ("error" in res) throw new Error(res.error);
      const p = res.panel;
      console.log(`\n${label}`);
      const desk = buildLineupDesk(p)!;
      const email = composeGameDayEmail({
        ownerName: "izzy", panel: p, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
        unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true,
      });
      const summary = movesSummary({ panel: p, lineupHref: (id: string) => `/lineup/${id}` } as Parameters<typeof movesSummary>[0]);
      for (const l of p.leagues) {
        const hurt = (l.startersAtSend ?? []).filter((s) => !s.id || (s.injury && CANT.has(s.injury)) || s.offRoster);
        const v = lineupVerdict(l);
        const row = rowLine(l);
        if (hurt.length) {
          const who = hurt.map((s) => s.name ?? `empty ${s.slot}`).join(", ");
          check(`${l.leagueName}: a lineup with ${who} is never "Already optimal"`, !/Already optimal/.test(v) && !/Already optimal/.test(row), v);
          check(`${l.leagueName}: its status is never "optimal"`, lineupStatus(l).status !== "optimal", lineupStatus(l));
          const set = desk.settledRows?.find((r) => r.leagueId === l.leagueId);
          check(`${l.leagueName}: its card never says "no change needed"`, !set || set.when !== "no change needed", set);
          check(`${l.leagueName}: the /home settled line never lists it under "No changes needed"`, !/No changes needed:[^.]*/.exec(desk.settled ?? "")?.[0].includes(l.leagueName), desk.settled);
          check(`${l.leagueName}: the email never lists it under Already optimal`, !new RegExp(`Already optimal:[^\\n]*${l.leagueName.slice(0, 6).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(email.text), email.text.split("\n").find((x) => /Already optimal/.test(x)));
          check(`${l.leagueName}: Coach's lineup call is not "set"`, !/Already optimal/.test(coachLineupCall(l, p.week).verdict), coachLineupCall(l, p.week).verdict);
        }
        for (const t of [v, row]) check(`${l.leagueName}: every free-agent move names the player or why none`, !BARE_FA.test(t), t);
      }
      const anyHurt = p.leagues.some((l) => (l.startersAtSend ?? []).some((s) => !s.id || (s.injury && CANT.has(s.injury)) || s.offRoster));
      if (anyHurt) {
        check("/home headline never says every lineup is set", !/every lineup is (set|already your best)/.test(panelHeadline(p)), panelHeadline(p));
        check("count line never says all lineups are set", !/lineups? (are|is) set\.$|^All \d+ lineups are set/.test(heroSubLine(p)), heroSubLine(p));
        check("the email's lineup summary never says every lineup is set", summary.lineupSummary !== "every lineup is set", summary.lineupSummary);
      }
      check("email text has no bare free-agent move", !BARE_FA.test(email.text), email.text.split("\n").find((x) => BARE_FA.test(x)));
      check("the Strategist read has no bare free-agent move", !strategistRead(p.leagues).lines.some((x) => BARE_FA.test(x)), strategistRead(p.leagues).lines.find((x) => BARE_FA.test(x)));

      // The exact cases.
      const man12 = p.leagues.find((l) => l.leagueName === "12 Man.")!;
      if (iso === "2026-12-07T01:18:00Z") {
        const v = lineupVerdict(man12);
        check("#474 12 Man.: the verdict names Daniels and Penix as too late to change", /Too late to change/.test(v) && /Jayden Daniels and Michael Penix Jr\. are Out and locked in/.test(v), v);
        check("#474 12 Man.: status is too_late", lineupStatus(man12).status === "too_late", lineupStatus(man12));
      }
      if (iso === "2026-12-05T16:00:00Z") {
        const imag = p.leagues.find((l) => l.leagueName === "Imaginary Football")!;
        const wr = imag.fixes.filter((f) => f.kind === "game_time" && f.starter?.pos === "WR" && !f.replacement);
        // The Dec 7 capture added Romeo Doubs to that bench, so one WR is covered from the bench; every WR hole left names a free agent.
        check("#460 Imaginary Football: every Questionable WR with no bench fit has a named free agent", wr.length >= 1 && wr.every((f) => !!f.freeAgent), wr.map((f) => `${f.starter?.name}: ${f.freeAgent?.name ?? "none"}`));
        check("#460 the two free agents are different players", new Set(wr.map((f) => f.freeAgent?.id)).size === wr.length);
        const daniels = man12.fixes.find((f) => f.starter?.name === "Jayden Daniels");
        check("12 Man. before kickoff: Daniels (Out) is a hole with a named free agent", !!daniels && daniels.kind === "cant_play" && !!(daniels.replacement || daniels.freeAgent), daniels && { rep: daniels.replacement?.name, fa: daniels.freeAgent?.name });
      }
    }
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
