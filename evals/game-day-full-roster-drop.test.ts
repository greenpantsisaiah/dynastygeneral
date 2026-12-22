/**
 * A lineup fix that adds a free agent on a full roster names the drop (#837).
 *
 * The QA sweep (2026-12-18, Saturday send clock): Europa (17 active players for
 * 17 spots) read "Replace Sione Vaki with free agent Samaje Perine" and named
 * no drop, so the manager reads "drop Vaki" in a dynasty league. The fix's
 * free agent now carries the drop from THE drop order (`dropCandidates` /
 * `compareDrops`), the brief's gate (worth less than the add, OR16), never a
 * player in this week's lineup or the hurt starter he covers. With no drop
 * that clears the gate, the bench fit stands or the slot says why.
 *
 * Real data: every izzydabomb league on the pinned week-15 capture (the one
 * the issue was found on) at the Saturday send clock, Sat Dec 19 10 AM CT.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-full-roster-drop.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { activeRosterSpots, rosterRoom } from "../src/lib/roster/roster-room";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const snap = loadPlayoffWeekSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  // Europa is out of it, and a decided dynasty team never weighs this week's pickup against a cut (OR38,
  // evals/next-season-moves.test.ts). With every team still in the race, the full-roster rule still applies.
  for (const l of snap.leagues) if (l.league.name.startsWith("Europa")) Object.assign(l.league.settings as object, { playoff_week_start: 16, playoff_teams: l.rosters.length });
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const quiet = { error: console.error, warn: console.warn };
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
    const P = await import("../src/lib/email/game-day/panel");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date("2026-12-19T16:00:00Z");
    console.error = () => {};
    console.warn = () => {};
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "full-roster" }).finally(() => Object.assign(console, quiet));
    if ("error" in res) throw new Error(res.error);
    const p = res.panel;
    const email = composeGameDayEmail({ ownerName: "izzy", panel: p, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true }) as { text?: string; html?: string };
    const text = String(email.text ?? "");
    let fullAdds = 0;
    for (const l of p.leagues) {
      const entry = snap.leagues.find((e) => e.league.league_id === l.leagueId)!;
      const mine = entry.rosters.find((r) => r.owner_id === snap.user.user_id || (r.co_owners as string[] | undefined)?.includes(snap.user.user_id))!;
      const room = rosterRoom({ myPlayerIds: (mine.players as string[]) ?? [], reserveIds: (mine.reserve as string[]) ?? [], taxiIds: (mine.taxi as string[]) ?? [], spots: activeRosterSpots(entry.league.roster_positions as string[]) });
      const adds = l.fixes.filter((f) => f.freeAgent);
      const starters = new Set(l.fixes.map((f) => f.starter?.id).filter(Boolean));
      const lineupIds = new Set<string>([...((entry as { matchups?: unknown }).matchups ? [] : []), ...l.fixes.map((f) => f.replacement?.id).filter((x): x is string => !!x)]);
      adds.forEach((f, i) => {
        const fa = f.freeAgent!;
        const needsDrop = i >= room.open;
        const who = `${l.leagueName}: ${fa.name} (${room.active}/${room.spots ?? "?"} active, ${room.open} open)`;
        if (needsDrop) fullAdds++;
        check(`${who}: ${needsDrop ? "names a drop" : "no drop while a spot is open"}`, needsDrop ? !!fa.drop : !fa.drop, fa.drop?.name ?? null);
        if (fa.drop) {
          check(`${who}: the drop is his own player, not the hurt starter he covers`, ((mine.players as string[]) ?? []).includes(fa.drop.id) && !starters.has(fa.drop.id) && !lineupIds.has(fa.drop.id), fa.drop.name);
          for (const line of P.lineupMoves(l)) if (line.includes(fa.name)) check(`${who}: the move prints the drop`, line.includes(`dropping ${fa.drop.name}`), line);
          check(`${who}: the email prints the drop`, text.includes(`dropping ${fa.drop.name}`));
          const coach = coachLineupCall(l, ns.week) as { moves?: string[]; verdict?: string };
          const said = [...(coach.moves ?? []), coach.verdict ?? ""].filter((m) => m.includes(fa.name));
          check(`${who}: Coach's lineup call prints the drop`, said.length > 0 && said.every((m) => m.includes(`dropping ${fa.drop!.name}`)), said);
        }
      });
      // Never a "Replace X with free agent Y" on a full roster with no drop named.
      for (const line of P.lineupMoves(l)) {
        const m = line.match(/free agent ([A-Z][\w.' -]+?)(?: \(|,|$)/);
        if (m && room.open === 0 && l.fixes.some((f) => f.freeAgent?.name === m[1].trim())) check(`${l.leagueName}: "${line.slice(0, 60)}..." names a drop`, /dropping /.test(line), line);
      }
    }
    // The reported case: Europa is full and Perine (value 6) is worth less than every player Europa can cut,
    // so the bench fit stands and the email says why the free agent was passed over.
    const eu = p.leagues.find((l) => l.leagueName === "Europa");
    const vaki = eu?.fixes.find((f) => f.starter?.name === "Sione Vaki");
    check("Europa: Vaki's spot goes to Rico Dowdle, not a free agent with no drop", vaki?.replacement?.name === "Rico Dowdle" && !vaki?.freeAgent, vaki?.replacement?.name ?? vaki?.freeAgent?.name);
    check("Europa: Samaje Perine is named as passed over", vaki?.faPassed?.name === "Samaje Perine", vaki?.faPassed);
    // OR39: the numbers stay in the line, both projections and both values, with the measure named.
    const passLine = text.match(/Free agent (Samaje )?Perine is projected [^\n]*?trade values\./)?.[0] ?? "";
    check("Europa: the email says the roster is full, with the numbers", /is projected 10\.6 points to (Rico )?Dowdle's 8\.4, but your roster is full and the lowest-value player you can cut, [A-Z][\w.' -]+ \(\d+\.\d\), is worth more than him \(6\.0\) by the engine's trade values\./.test(passLine), passLine || text.slice(0, 400));

    // The copy when a drop clears the gate (the same fix with Perine kept and a cheap drop named): every surface prints it.
    if (eu && vaki) {
      const fa = { id: "4147", name: "Samaje Perine", pos: "RB" as const, team: "CIN", kickoff: vaki.lock ?? now, reason: "projected 10.6 points this week", drop: { id: "x", name: "Will Howard", why: "no projected points in his next 2 weeks", value: 1, addValue: 6 } };
      const l2 = { ...eu, fixes: eu.fixes.map((f) => (f === vaki ? { ...f, replacement: null, freeAgent: fa, faPassed: null } : f)) };
      const moves = P.lineupMoves(l2 as never).filter((m) => m.includes("Perine"));
      check("with a drop: the move names it", moves.length > 0 && moves.every((m) => m.includes("dropping Will Howard")), moves);
      const coach = coachLineupCall(l2 as never, ns.week) as { moves?: string[]; verdict?: string };
      const said = [...(coach.moves ?? []), coach.verdict ?? ""].filter((m) => m.includes("Perine"));
      check("with a drop: Coach's lineup call names it", said.length > 0 && said.every((m) => m.includes("dropping Will Howard")), said);
      const em2 = composeGameDayEmail({ ownerName: "izzy", panel: { ...p, leagues: p.leagues.map((l) => (l === eu ? (l2 as never) : l)) }, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true }) as { text?: string };
      check("with a drop: the email names it with its reason", String(em2.text ?? "").includes("dropping Will Howard (no projected points in his next 2 weeks)"));
      const full = { ...vaki, replacement: null, freeAgent: null, faPassed: null, faNone: { pos: "RB", full: { name: "Samaje Perine", points: 10.6, addValue: 6.03, cheapest: { name: "Jake Ferguson", value: 16.21 } } } };
      const l3 = { ...eu, fixes: eu.fixes.map((f) => (f === vaki ? full : f)) };
      const m3 = P.lineupMoves(l3 as never).join(" || ");
      check("no bench fit and no drop: the move says the roster is full, never a bare add", /roster is full and the lowest-value player you can cut, Jake Ferguson \(16\.2\), is worth more than free agent Samaje Perine \(6\.0\)/.test(m3) && !/with free agent/.test(m3), m3);
      check("no free agent named: the parenthetical names the hurt starter, never reads as the free agent's", /\(Sione Vaki can't play\)/.test(m3) && !/\(he can't play\)/.test(m3), m3);
    }
  } finally {
    restore?.();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
