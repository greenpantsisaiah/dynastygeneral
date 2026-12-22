/**
 * Game Day follow-ups to #691 (the parts of #494 it did not carry).
 *
 *   1. A starter who can't play and whose game has kicked off is locked in by
 *      Sleeper: the slot is too late to change. It is said in words (OR20, no
 *      "Name (Out)" roll call) and the league is never "already optimal" or
 *      "set" (#293, #474: 12 Man. Sunday night, two Out QBs while /home said
 *      "every lineup is set").
 *   2. The headline count: a league with a live move counts as needing a
 *      change even when another slot is too late, and the buckets add up to
 *      every lineup (reviewer on #494: Finders' move went uncounted).
 *   3. The brief's pinned claim add: the lineup fix takes him first while he
 *      qualifies; when it passes him over, the claim card and /home say who the
 *      fix starts and why (#476).
 *
 * On the committed real-league snapshot (Dec 12 capture, week 14) with
 * Sleeper's week replayed, at Sunday 12:30 PM CT and Saturday's send.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-too-late-and-claims.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  // Named Sunday Dec 13 and Saturday clocks of week 14: this reads the regular-season pin (#724), never the live refresh.
  const snap = loadRegularSeasonSnapshot();
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  // A decided dynasty team fills a hole from its bench (OR38, evals/next-season-moves.test.ts); with every team
  // still in the race, the free-agent fill this file checks still applies.
  for (const l of snap.leagues) if (l.league.name.startsWith("Europa")) (l.league.settings as Record<string, unknown>).playoff_teams = l.rosters.length;
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const P = await import("../src/lib/email/game-day/panel");
    const { movesSummary, renderMovesText } = await import("../src/lib/email/game-day/moves");
    const { lineupStatus } = await import("../src/lib/decisions/emailed-calls");
    const { statusRecital } = await import("../src/lib/voice/tagline-rules");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const load = async (iso: string, claimAdds = new Map<string, string[]>()) => {
      console.log = () => {};
      const r = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date(iso), schedule, logTag: "eval", claimAdds });
      console.log = log;
      if ("error" in r) throw new Error(r.error);
      return r.panel;
    };

    console.log("\n1. Sunday 12:30 PM CT: Out starters locked in are too late to change");
    const sun = await load("2026-12-13T18:30:00Z");
    const locked = sun.leagues.filter((l) => (l.lockedOut ?? []).length > 0);
    check("the snapshot has a locked-in Out or IR starter", locked.length > 0, sun.leagues.map((l) => l.leagueName));
    for (const l of locked) {
      const v = P.lineupVerdict(l);
      check(`${l.leagueName}: the verdict says too late to change, never already optimal`, /Too late to change/.test(v) && !/Already optimal/.test(v), v);
      check(`${l.leagueName}: the email/home status is not optimal`, lineupStatus(l).status !== "optimal", lineupStatus(l));
    }
    const lateText = sun.leagues.filter(P.hasTooLate).map(P.missedLine).join(" ");
    check("too-late lines state the status in words, no roll call (OR20)", lateText.length > 0 && statusRecital(lateText) === null, statusRecital(lateText) ?? lateText);
    const s = movesSummary({ panel: sun } as Parameters<typeof movesSummary>[0]);
    check("the lineups summary never says every lineup is set", !/every lineup is set/.test(s.lineupSummary), s.lineupSummary);
    check("a locked league is not listed as already optimal", !locked.some((l) => s.set.includes(l.leagueName.trim().split(" ")[0])), s.set);
    const txt = String(renderMovesText({ panel: sun, lineupHref: (id: string) => `https://x/lineup/${id}` }));
    check("the email text names the locked starter under Too late to change", locked.every((l) => l.lockedOut!.every((x) => txt.includes(x.name))) && /Too late to change:/.test(txt), txt.slice(0, 600));

    console.log("\n2. The headline count");
    const mc = P.moveCountLine(sun);
    const nums = [...mc.matchAll(/(?:^|; )(\d+)(?: of \d+ lineups?)?(?: lineups?)? (?:needs?|waits?|is|are|has|have)\b/g)].map((x) => Number(x[1]));
    check("the buckets add up to every lineup", nums.reduce((a, b) => a + b, 0) === sun.leagues.length, { mc, n: sun.leagues.length });
    const changeCount = sun.leagues.filter((l) => P.lineupVerdict(l).startsWith("Make ")).length;
    check("every league with a live move is counted as a change", Number(mc.match(/^(\d+) of/)?.[1] ?? 0) === changeCount, { mc, changeCount });
    check("the snapshot has a league with both a live move and a too-late slot", sun.leagues.some((l) => P.lineupVerdict(l).startsWith("Make ") && P.hasTooLate(l)), mc);
    check("that league's too-late slot is said inside the change part", /a change \((it also has|\d+ also ha(s|ve)|each also has) a slot too late to change\)/.test(mc), mc);

    console.log("\n3. The brief's pinned claim add");
    const sat = "2026-12-12T16:00:00Z";
    const base = await load(sat);
    const faFix = base.leagues.flatMap((l) => l.fixes.filter((f) => f.freeAgent).map((f) => ({ l, f })))[0];
    check("Saturday has a hole filled by a free agent", !!faFix, base.leagues.map((l) => l.leagueName));
    if (faFix) {
      const { l, f } = faFix;
      const pinned = await load(sat, new Map([[l.leagueId, [f.freeAgent!.id]]]));
      const pf = pinned.leagues.find((x) => x.leagueId === l.leagueId)!.fixes.find((x) => x.slot === f.slot && x.starter?.name === f.starter?.name);
      check("a pinned add who qualifies is kept and marked as the brief's claim", pf?.freeAgent?.id === f.freeAgent!.id && pf.freeAgent.fromClaim === true, pf?.freeAgent);
      const fake = "999999999";
      const skipped = await load(sat, new Map([[l.leagueId, [fake]]]));
      const sf = skipped.leagues.find((x) => x.leagueId === l.leagueId)!.fixes.find((x) => x.slot === f.slot && x.starter?.name === f.starter?.name);
      check("an unknown pinned add is not the pick (the fix keeps its free agent)", sf?.freeAgent?.id === f.freeAgent!.id && !sf.freeAgent.fromClaim, sf?.freeAgent);
      const note = P.claimLineupNote({ leagueId: l.leagueId, add: { name: f.freeAgent!.name } }, base.leagues);
      check("no claim note when the fix took the claim's add", note === null, note);
      const passed = { ...l, fixes: l.fixes.map((x) => (x === f ? { ...x, claimSkip: { name: "Some Player", why: "is listed Out" } } : x)) };
      const n2 = P.claimLineupNote({ leagueId: l.leagueId, add: { name: "Some Player" } }, [passed]);
      check("a passed-over claim gets one line naming the fix's player and the reason", n2 === `This week's lineup fix starts free agent ${f.freeAgent!.name} instead: Some Player is listed Out.`, n2);
      const desk = P.buildLineupDesk({ ...base, leagues: base.leagues.map((x) => (x.leagueId === l.leagueId ? passed : x)) });
      check("/home gets the same line for that claim", desk?.claimNotes?.some((c) => c.addName === "Some Player" && c.note === n2) ?? false, desk?.claimNotes);
    }

    console.log("\n4. Saturday send: the subject counts what the email lists, the same as /home");
    {
      const r = await (async () => {
        console.log = () => {};
        const x = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date(sat), schedule, logTag: "eval" });
        console.log = log;
        return x;
      })();
      if ("error" in r) throw new Error(r.error);
      const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
      const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
      const { openClaims, openTrades } = await import("../src/lib/email/game-day/moves");
      const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
      const { lineupLeadHeadline, decisionTotal } = await import("../src/lib/decisions/home-headline");
      const nsb = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
      const briefNow = new Date(snap.captured_at);
      console.log = () => {};
      const { leagues: bl, resultsWeek } = await buildBriefLeagues({ username: "izzydabomb", season: nsb.season, nflWeek: nsb.week, seasonType: nsb.season_type, logTag: "eval", now: briefNow, lastCalls: [] });
      const brief = composeWeeklyBrief({
        ownerName: "", sleeperUsername: "izzydabomb", tier: "pro", leagues: bl, resultsWeek, nflWeek: nsb.week, seasonStartDate: nsb.season_start_date, season: nsb.season,
        appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://x", mailingAddress: "x", sendDate: briefNow, preview: true,
      } as Parameters<typeof composeWeeklyBrief>[0]);
      console.log = log;
      const trades = openTrades(brief.items.filter((i): i is import("../src/lib/decisions/items").TradeItem => i.kind === "trade" && (!i.deadline || new Date(i.deadline) > new Date(sat))), r.tradeStates);
      const claims = openClaims(brief.claims, new Map(r.rosterStates.map((x) => [x.leagueId, x])));
      const email = composeGameDayEmail({ claims, trades, tradeStates: r.tradeStates, ownerName: "izzydabomb", panel: r.panel, appUrl: "https://www.dynastygeneral.app", username: "izzydabomb", userNames: r.userNames, unsubscribeUrl: "https://x", mailingAddress: "x", sendDate: new Date(sat), preview: true });
      const lineupMoves = P.collectMoves(r.panel).length;
      const listed = decisionTotal({ lineupMoves, claims: claims.length, trades: trades.length });
      const subjectN = Number(email.subject.match(/(\d+) decisions?\b/)?.[1] ?? 0);
      check("the snapshot has an open claim at the Saturday send", claims.length > 0, brief.claims.length);
      check("the subject counts lineup moves, claims and trades the email lists", subjectN === listed, { subject: email.subject, lineupMoves, claims: claims.length, trades: trades.length });
      check("the subject never says no decisions while a claim is listed", !/No decisions/.test(email.subject), email.subject);
      const desk = P.buildLineupDesk(r.panel);
      const home = lineupLeadHeadline({ lineupMoves: desk?.count ?? 0, when: desk?.countWhen ?? "this week", claims: claims.length }) ?? "";
      const homeN = Number(home.match(/^(\d+) /)?.[1] ?? 0);
      check("/home's headline count equals the subject count (no trade card leads)", trades.length > 0 || homeN === subjectN, { home, subject: email.subject });

      console.log("\n5. The drop analysts never argue to cut a player who plays this week (OR35)");
      const { lineupVoices } = await import("../src/lib/roster/drop-voices");
      const playing = desk?.playing ?? {};
      const withVoices = claims.filter((c) => c.dropVoices);
      check("the snapshot has a claim with a drop analysts read", withVoices.length > 0, claims.map((c) => c.leagueName));
      const starters = new Map(snap.leagues.map((L) => [L.league.league_id, new Set((L.rosters.find((r) => String(r.owner_id) === String(snap.user.user_id))?.starters ?? []).map(String))]));
      for (const c of withVoices) {
        const callIds = new Set(c.dropVoices!.call.map((d) => d.id));
        const sl = starters.get(c.leagueId) ?? new Set<string>();
        const briefBad = c.dropVoices!.voices.flatMap((v) => v.drops).filter((d) => !callIds.has(d.id) && sl.has(d.id)).map((d) => d.name);
        check(`${c.leagueName}: the brief's dissents name no Sleeper starter`, briefBad.length === 0, briefBad);
        const play = new Set(playing[c.leagueId] ?? []);
        const v = lineupVoices(c.dropVoices, play)!;
        const homeBad = v.voices.flatMap((x) => x.drops).filter((d) => !callIds.has(d.id) && play.has(d.id)).map((d) => d.name);
        check(`${c.leagueName}: /home's dissents name nobody the lineup plays this week`, homeBad.length === 0, { homeBad, summary: v.summary });
        check(`${c.leagueName}: the summary matches the re-read`, v.agree ? v.summary === "All three analysts agree." : !homeBad.some((n) => v.summary.includes(n)), v.summary);
      }
      // The pinned path: today's brief saved its claims before analysts carried a cut order. Round-trip a
      // saved claim through JSON with the order stripped and a Gambler dissent on a player who plays, then
      // compose /home the way production does (composeWeekDecisions with the lineup desk).
      {
        const { composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
        const c0 = withVoices[0];
        const play0 = new Set(playing[c0.leagueId] ?? []);
        const callIds0 = new Set(c0.dropVoices!.call.map((d) => d.id));
        const starter = [...play0].find((id) => !callIds0.has(id));
        const starterName = r.panel.leagues.find((l) => l.leagueId === c0.leagueId)?.startersAtSend?.find((x) => x.id === starter)?.name ?? "Playing Starter";
        const saved = JSON.parse(JSON.stringify(c0)) as typeof c0;
        saved.dropVoices = {
          ...saved.dropVoices!,
          voices: saved.dropVoices!.voices.map(({ order: _o, ...v }) => (v.voice === "gambler" ? { ...v, drops: [{ id: starter!, name: starterName }] } : v)),
          agree: false,
          summary: `Gambler would cut ${starterName} instead of ${saved.dropVoices!.call[0].name}.`,
        };
        const composed = (live: boolean) =>
          composeWeekDecisions({
            // "No live read": today's waiver check did not run (#753: a check that ran and made no claim takes the emailed claim off).
            inputs: { leagues: live ? bl : bl.map((L) => ({ ...L, waivers: [], waiversChecked: false })), resultsWeek },
            ownerName: "izzydabomb", tier: "pro", season: nsb.season, now: new Date(sat),
            emailedClaims: { sentAt: briefNow.toISOString(), claims: [saved] }, emailedTrades: [], lineups: desk,
          }).items.find((i) => i.kind === "claim" && i.league_id === c0.leagueId);
        check("the snapshot has a starter who plays beside a claim", !!starter, [...play0]);
        for (const live of [true, false]) {
          const it = composed(live) as { drop_line?: string | null } | undefined;
          const line = it?.drop_line ?? "";
          if (process.env.SHOW) console.log("    ", line);
          check(`pinned claim (${live ? "live read available" : "no live read"}): /home never says to cut a player who plays`, !!it && !line.includes(starterName), line);
          check(`pinned claim (${live ? "live read available" : "no live read"}): a set-aside dissent never reads as all agree`, !/All three analysts agree/.test(line) || live, line);
        }
      }
      // A re-read on known inputs: the call cuts A (the list's order); the Gambler would cut B (fewest points a
      // game). With B in this week's lineup, the Gambler moves to his next player, C, and never names B.
      const { dropVoices } = await import("../src/lib/roster/drop-voices");
      const mk = (id: string, value: number, ppg: number) => ({ id, name: `Player ${id}`, position: "WR" as const, value, ppg, out: false, lost_role: false, no_return: false });
      const base = dropVoices([mk("A", 1, 10), mk("B", 2, 1), mk("C", 3, 2)], 1)!;
      check("known inputs: the Gambler dissents on B", base.voices.find((x) => x.voice === "gambler")!.drops[0].id === "B", base.summary);
      const re = lineupVoices(base, new Set(["B"]))!;
      check("with B playing, the Gambler re-picks C from his own order", re.voices.find((x) => x.voice === "gambler")!.drops[0].id === "C" && !re.summary.includes("Player B"), re.summary);
      const fromBrief = dropVoices([mk("A", 1, 10), mk("B", 2, 1), mk("C", 3, 2)], 1, { lineup: new Set(["B"]) })!;
      check("the brief's read skips a Sleeper starter the same way", !fromBrief.summary.includes("Player B"), fromBrief.summary);
    }

    console.log("\n6. Sunday 12:30 PM CT: one clause per league, one line per pair");
    {
      for (const l of sun.leagues.filter((x) => P.hasTooLate(x))) {
        const line = P.missedLine(l);
        const rest = line.slice(l.leagueName.length);
        check(`${l.leagueName}: the too-late line opens with the league`, line.startsWith(l.leagueName), line);
        check(`${l.leagueName}: every too-late fact sits in that league's one sentence`, !/\.\s+[A-Z]/.test(rest), line);
      }
      const both = sun.leagues.filter((x) => (x.missedSlots ?? []).length && (x.lockedOut ?? []).length);
      check("the snapshot has a league with an empty slot and a locked-in Out starter", both.length > 0, sun.leagues.map((x) => x.leagueName));
      const s6 = movesSummary({ panel: sun } as Parameters<typeof movesSummary>[0]);
      const held = sun.leagues.flatMap((l) => (l.roleHolds ?? []).map((h) => h.bench.name));
      check("the snapshot has a role hold (Where the analysts split)", held.length > 0, s6.holds);
      check("no role-hold pair is repeated under No clear swap", !held.some((n) => s6.noSwap.includes(n)), { holds: s6.holds, noSwap: s6.noSwap });
      for (const l of sun.leagues) check(`${l.leagueName}: the verdict never repeats a role-hold pair as a season leader`, !P.seasonLeaders(l).some((x) => (l.roleHolds ?? []).some((h) => h.bench.name === x.bench)), P.seasonLeaders(l));
    }
  } finally {
    restore();
  }

  // The live capture, the next Saturday send after it: every claim /home shows, pinned the way production
  // pins them (each analyst's order stripped, as a brief saved before this rule), never says to cut a player
  // the lineup plays (Imaginary Football, Dec 15 capture: "Gambler would cut Caleb Douglas"). A property over
  // whatever the capture holds, so a weekly refresh keeps it meaningful.
  console.log("\n7. Live capture, Saturday send: /home's claim cards never cut a player who plays");
  {
    const live = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
    const undo = installSnapshotFetch(live, { sleeperWeeks: true });
    try {
      const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
      const nl = live.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
      const cap = new Date(live.captured_at);
      const satSend = new Date(Date.UTC(cap.getUTCFullYear(), cap.getUTCMonth(), cap.getUTCDate() + ((6 - cap.getUTCDay() + 7) % 7 || 7), 16));
      console.log = () => {};
      const inputs = await loadWeekInputs({ username: "izzydabomb", season: nl.season, week: nl.week, seasonType: nl.season_type, now: satSend, logTag: "eval" });
      console.log = log;
      const saved = inputs.leagues.flatMap((l) => l.waivers ?? []).map((c) => JSON.parse(JSON.stringify({ ...c, dropVoices: c.dropVoices ? { ...c.dropVoices, voices: c.dropVoices.voices.map(({ order: _o, ...v }) => v) } : c.dropVoices })));
      const d = composeWeekDecisions({ inputs, ownerName: "izzydabomb", tier: "pro", season: nl.season, now: satSend, emailedClaims: { sentAt: live.captured_at, claims: saved }, emailedTrades: [], lineups: inputs.lineups });
      const playing = inputs.lineups?.playing ?? {};
      const names = new Map(inputs.lineups ? Object.entries(playing).map(([lid, ids]) => [lid, ids]) : []);
      const panelNames = new Map<string, string>();
      for (const l of inputs.leagues) for (const c of l.waivers ?? []) for (const v of c.dropVoices?.voices ?? []) for (const x of v.order ?? []) panelNames.set(x.id, x.name);
      for (const it of d.items.filter((i) => i.kind === "claim") as Array<{ league_id: string; league_name: string; drop_line?: string | null; claim: { drop?: { id: string } | null; extraDrops?: Array<{ id: string }> } }>) {
        const callIds = new Set([it.claim.drop?.id, ...(it.claim.extraDrops ?? []).map((x) => x.id)]);
        const bad = (names.get(it.league_id) ?? []).filter((id) => !callIds.has(id)).map((id) => panelNames.get(id)).filter((n): n is string => !!n && (it.drop_line ?? "").includes(`cut ${n}`));
        check(`${it.league_name}: the claim card never says to cut a player who plays this week`, bad.length === 0, { bad, line: it.drop_line });
      }
    } finally {
      undo();
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(e);
  process.exit(1);
});
