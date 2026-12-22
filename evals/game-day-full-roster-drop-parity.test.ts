/**
 * A full roster's Game Day add names THE drop Coach would name, with its reason, and the
 * dropped player is never started anywhere else in the lineup (#837, design-qa round 2 on #939).
 *
 * Real data: the pinned regular-season capture (Sat Dec 12 2026, week 14) at the Saturday
 * send clock. Europa is full (17 of 17); Quinshon Judkins is out, the best bench fit is
 * projected 3.9, and free agent Pat Bryant (projected 9.9) takes the FLEX, dropping Jalen
 * McMillan. For every league whose lineup fix adds a free agent on a full roster, the drop
 * must equal the first entry of Coach's me.drop_candidates (built for "add <him>") that is
 * outside this week's lineup and worth less than the add: one drop order, two surfaces.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-full-roster-drop-parity.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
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
  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  // A decided dynasty team starts its bench instead of cutting a player for this week (OR38,
  // evals/next-season-moves.test.ts), so here every team makes the playoffs and the swap still applies.
  for (const l of snap.leagues) (l.league.settings as Record<string, unknown>).playoff_teams = l.rosters.length;
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const quiet = { error: console.error, warn: console.warn };
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
    const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
    const P = await import("../src/lib/email/game-day/panel");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date("2026-12-12T16:00:00Z");
    console.error = () => {};
    console.warn = () => {};
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "full-roster-parity" }).finally(() => Object.assign(console, quiet));
    if ("error" in res) throw new Error(res.error);
    const p = res.panel;
    const email = composeGameDayEmail({ ownerName: "izzy", panel: p, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true }) as { text?: string; html?: string };
    const text = String(email.text ?? "");

    console.log("\n1. The reported shape: Europa adds Pat Bryant and names the drop with its reason");
    const eu = p.leagues.find((l) => l.leagueName === "Europa");
    const jud = eu?.fixes.find((f) => f.starter?.name === "Quinshon Judkins");
    const fa = jud?.freeAgent;
    check("Europa: Judkins's FLEX goes to free agent Pat Bryant", fa?.name === "Pat Bryant", fa?.name ?? null);
    check("Europa: the add drops Jalen McMillan", fa?.drop?.name === "Jalen McMillan", fa?.drop ?? null);
    check("Europa: the drop reason names both players with their values", fa?.drop?.why === "the lowest trade value you can cut: McMillan 5.5, Bryant 17.6", fa?.drop?.why ?? null);
    check("Europa: no bare 'to his' after a drop (whose is it?)", !/to his/.test(fa?.drop?.why ?? ""), fa?.drop?.why ?? null);
    check("email order box: ', dropping X (reason)'", !!fa?.drop && text.includes(`dropping ${fa.drop.name} (${fa.drop.why})`));
    // The string /home and the league page print, and Coach's lineup_call.verdict (round 3 on #939: assert the rendered row).
    const row = P.rowLine(eu!);
    check("the /home row (Strategist line) prints the drop and its reason", !!fa?.drop && row.includes(`dropping ${fa.drop.name} (${fa.drop.why})`), row);
    check("the /home row keeps the add's tag", row.includes("free agent Pat Bryant (DEN WR, projected 9.9 points this week)"), row);
    check("the /home row fits the row limit", [...row].length <= P.ROW_MAX_CHARS, [...row].length);
    const coach = coachLineupCall(eu!, ns.week) as { moves?: string[]; verdict?: string };
    check("Coach's lineup_call.verdict is the /home row, drop reason and tag included", coach.verdict === row && !!fa?.drop && row.includes(`dropping ${fa.drop.name} (${fa.drop.why})`), coach.verdict);
    // The row may shorten a waiting starter to "Check X after inactives"; Coach keeps the if-out action (round 4 on #939).
    const ifOut = (coach as { if_out?: string[] }).if_out ?? [];
    const pend = P.pendingChecks({ leagues: [eu!] });
    check("Coach's lineup_call.if_out keeps every waiting starter's full move", pend.length > 0 && ifOut.length === pend.length && pend.every((c, i) => ifOut[i] === P.ifOutClause(c)), ifOut);
    check("Coach's if_out names who to start if the waiting starter is out", ifOut.some((x) => /, start [A-Z]/.test(x)), ifOut);
    console.log("\n1b. After a drop, no pronoun points at the dropped player");
    const moves = P.lineupMoves(eu!);
    const mv = moves.find((m) => m.includes("Bryant")) ?? "";
    check("the move names the hurt starter after the drop, not 'he'", mv.includes("(Quinshon Judkins can't play") && !/\(he can't play/.test(mv), mv);
    const box = text.split("\n").find((l) => l.includes("Europa") && l.includes("Bryant")) ?? "";
    const html = String(email.html ?? "");
    void html;
    const pick = P.strategistRead([eu!]).lines.filter((l) => /Pick up free agent Pat Bryant/.test(l));
    check("the Strategist card's pickup names Bryant after the drop", pick.length > 0 && pick.every((l) => /and start Pat Bryant by/.test(l)), pick);
    const pc = { starter: "Jakobi Meyers", pos: "WR", replacement: null, freeAgent: "Pat Bryant (DEN WR), dropping Jalen McMillan (x)", freeAgentName: "Pat Bryant, dropping Jalen McMillan", startWho: "Pat Bryant", faNone: null, league: "Europa", inLeague: "in Europa", by: "Sun 12:00 PM", at: 0 };
    check("an if-out pickup with a drop says 'start Pat Bryant'", P.ifOutMove(pc as Parameters<typeof P.ifOutMove>[0]).endsWith("and start Pat Bryant"), P.ifOutMove(pc as Parameters<typeof P.ifOutMove>[0]));
    check("no 'and start him' right after a drop", !/dropping [^.]*\) and start him/.test(text) && !/dropping [^.]*\), start him/.test(text), box);
    check("Coach's lineup call prints the drop and its reason", (coach.moves ?? []).some((m) => !!fa?.drop && m.includes(`dropping ${fa.drop.name} (${fa.drop.why})`)), coach.moves);

    console.log("\n2. The headline never leaves a stray comma before the clock");
    const head = P.panelHeadline(p);
    check("headline has no ', by'", !/, by /.test(head), head);
    check("headline has no ',,' or ' ,'", !/,,| ,/.test(head), head);
    // The tightest form (surname, no drop) is the one that left "Bryant, by Sun" (design-qa on #939).
    const one = { ...p, leagues: [eu!] };
    for (const w of [P.panelHeadline(one), P.panelHeadline({ ...one, leagues: [{ ...eu!, leagueName: "A league whose name is long enough to force the tight form" }] })]) {
      check(`headline "${w.slice(0, 70)}..." reads clean`, !/, by /.test(w) && !/,,| ,/.test(w), w);
    }

    console.log("\n3. A dropped player is never started");
    for (const l of p.leagues) {
      const drops = l.fixes.map((f) => f.freeAgent?.drop).filter((d): d is NonNullable<typeof d> => !!d);
      for (const d of drops) {
        const starts = [
          ...l.fixes.map((f) => f.replacement?.id),
          ...l.swaps.map((s) => s.bench.id),
          ...(l.closeCalls ?? []).map((c) => c.bench.id),
          ...l.matchups.map((m) => m.alt?.id),
        ];
        check(`${l.leagueName}: ${d.name} (dropped) is in no start, swap, close call or matchup`, !starts.includes(d.id));
        const lines = P.lineupMoves(l).join(" || ").replace(new RegExp(`dropping ${d.name}`, "g"), "");
        check(`${l.leagueName}: no move line starts ${d.name}`, !new RegExp(`(start|put) ${d.name}`).test(lines), lines);
      }
    }

    console.log("\n4. Game Day's drop is Coach's drop (me.drop_candidates), every full-roster add");
    let compared = 0;
    for (const l of p.leagues) {
      const entry = snap.leagues.find((e) => e.league.league_id === l.leagueId)!;
      const mine = entry.rosters.find((r) => r.owner_id === snap.user.user_id || (r.co_owners as string[] | undefined)?.includes(snap.user.user_id))!;
      const room = rosterRoom({ myPlayerIds: (mine.players as string[]) ?? [], reserveIds: (mine.reserve as string[]) ?? [], taxiIds: (mine.taxi as string[]) ?? [], spots: activeRosterSpots(entry.league.roster_positions as string[]) });
      if (room.open > 0) continue;
      const row = ((entry.matchups as Record<string, Array<{ roster_id: number; starters?: string[] }>>)[String(ns.week)] ?? []).find((m) => m.roster_id === mine.roster_id);
      const lineupIds = new Set<string>(row?.starters ?? (mine.starters as string[]) ?? []);
      for (const f of l.fixes) {
        const add = f.freeAgent ?? null;
        if (!add?.drop) continue;
        console.error = () => {};
        console.warn = () => {};
        const built = await buildCoachPrompt({ leagueId: l.leagueId, username: "izzydabomb", message: `add ${add.name}, who do I drop?`, activePlays: [], companionBeat: null, userId: "anonymous-dev" }).finally(() => Object.assign(console, quiet));
        if (!built.ok) { check(`${l.leagueName}: Coach prompt built`, false); continue; }
        type Cand = { name: string; value: number };
        const cands = ((built.contextPayload as { me?: { drop_candidates?: Cand[] } }).me?.drop_candidates ?? []) as Cand[];
        const keepNames = new Set([...l.fixes.map((x) => x.replacement?.name), ...l.fixes.map((x) => x.starter?.name)].filter(Boolean) as string[]);
        const nameOf = (id: string) => (snap.players as Record<string, { full_name?: string; first_name?: string; last_name?: string }>)[id];
        for (const id of lineupIds) { const m = nameOf(id); const n = m?.full_name ?? [m?.first_name, m?.last_name].filter(Boolean).join(" "); if (n) keepNames.add(n); }
        const expected = cands.find((c) => !keepNames.has(c.name) && add.drop!.addValue != null && c.value < Math.round(add.drop!.addValue * 10) / 10);
        compared++;
        check(`${l.leagueName}: add ${add.name} drops ${add.drop.name}, Coach's first eligible cut is ${expected?.name ?? "none"}`, expected?.name === add.drop.name, cands.slice(0, 4));
      }
    }
    check("at least one full-roster add was compared", compared > 0, compared);

    console.log("\n5. Every full-roster league: Game Day's drop order is Coach's me.drop_candidates");
    let leaguesCompared = 0;
    for (const l of p.leagues) {
      if (!l.dropOrder) continue;
      console.error = () => {};
      console.warn = () => {};
      const built = await buildCoachPrompt({ leagueId: l.leagueId, username: "izzydabomb", message: `add ${l.dropOrder.against.name}, who do I drop?`, activePlays: [], companionBeat: null, userId: "anonymous-dev" }).finally(() => Object.assign(console, quiet));
      if (!built.ok) { check(`${l.leagueName}: Coach prompt built`, false); continue; }
      const coachNames = (((built.contextPayload as { me?: { drop_candidates?: Array<{ name: string }> } }).me?.drop_candidates) ?? []).map((c) => c.name);
      leaguesCompared++;
      check(`${l.leagueName}: drop order against ${l.dropOrder.against.name} matches Coach's list (Coach ships the first 8; first ${l.dropOrder.names[0] ?? "none"} / ${coachNames[0] ?? "none"})`, coachNames.length > 0 && JSON.stringify(l.dropOrder.names.slice(0, coachNames.length)) === JSON.stringify(coachNames), (() => { const i = l.dropOrder!.names.findIndex((n, k) => n !== coachNames[k]); return { at: i, gameDay: l.dropOrder!.names.slice(Math.max(0, i - 1), i + 3), coach: coachNames.slice(Math.max(0, i - 1), i + 3), lens: [l.dropOrder!.names.length, coachNames.length] }; })());
    }
    check("at least one full-roster league compared", leaguesCompared > 0, leaguesCompared);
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
