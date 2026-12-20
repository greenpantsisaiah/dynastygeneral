/**
 * The printed playoff game chance names its basis, and the lineup read sees
 * what the season strength cannot (#861 slice 3, OR39).
 *
 * The game chance every surface prints (matchup_win_odds@v2, the bracket sim)
 * is each team's season scoring mean. It cannot see a starter projected for 0
 * points this week. On the live real-league snapshot (Dec 19 capture, week 15,
 * Saturday's Game Day send) for every izzydabomb title-path game:
 *   1. the printed sentence says "by season strength";
 *   2. Game Day carries the lineup read (matchup_win_odds@v3, registered, not
 *      printed): both sides summed from Sleeper's week-15 projections;
 *   3. benching an opponent starter to a 0 projection with no bench cover moves
 *      the v3 chance toward us and names him in the blind-spot line, while the
 *      printed v2 chance does not move (the exact case it cannot see);
 *   4. a 0-projected starter with a healthy bench player at his position is
 *      read as covered: the expected points use the bench player.
 *
 *   npx tsx --tsconfig tsconfig.json evals/playoff-game-chance-lineups.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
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
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { stakesLine, lineupBlindSpot, countedOutLine } = await import("../src/lib/email/game-day/games");
    const { lineupGameRead, LINEUP_GAME_TYPE } = await import("../src/lib/strategy/verdict/lineup-game");
    const { GAME_CHANCE_BASIS } = await import("../src/lib/strategy/verdict/format-odds");
    const { predictionType } = await import("../src/lib/predictions/registry");

    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    console.log = () => {};
    const r = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date("2026-12-19T16:00:00Z"), schedule, logTag: "eval", claimAdds: new Map() });
    console.log = log;
    if ("error" in r) throw new Error(r.error);

    log("\n0. Registry");
    const reg = predictionType(LINEUP_GAME_TYPE);
    check("matchup_win_odds@v3 is registered as a hypothesis", reg?.status === "hypothesis", reg);

    const games = r.panel.leagues.filter((l) => l.game?.playoff?.kind === "alive" && l.game.playoff.odds?.game_win_pct != null);
    log(`\n1. Week ${ns.week}: ${games.length} title-path games with a printed chance`);
    check("the snapshot has a title-path game", games.length > 0);
    for (const l of games) {
      const g = l.game!;
      const line = stakesLine(g);
      check(`${l.leagueName}: the printed game chance names its basis`, line.includes(`to win this game ${GAME_CHANCE_BASIS}`) || line.includes(`this game and the title, ${GAME_CHANCE_BASIS}`), line);
      const lu = g.playoff!.lineups;
      check(`${l.leagueName}: Game Day carries the lineup read`, !!lu && lu.prediction_type === LINEUP_GAME_TYPE, lu);
      check(`${l.leagueName}: both lineups read from projections`, !!lu && lu.mine.expected > 40 && lu.theirs.expected > 40, lu && { mine: lu.mine.expected, theirs: lu.theirs.expected });
      check(`${l.leagueName}: the lineup chance is a probability`, lu?.win_pct != null && lu.win_pct > 0 && lu.win_pct < 1, lu?.win_pct);
      const blind = lineupBlindSpot(g);
      const expectLine = !!lu && !l.autoSub && (lu.uncounted.length > 0 || lu.uncounted_empty > 0) && lu.mine_uncounted === 0;
      check(`${l.leagueName}: the caveat appears only for a 0 the chance does not count, outside auto-sub, with our lineup clean`, (blind != null) === expectLine, { blind, autoSub: l.autoSub, zeros: lu?.theirs.zeros, mine_uncounted: lu?.mine_uncounted });
      for (const z of lu?.theirs.zeros ?? []) {
        if (z.reason === "out") check(`${l.leagueName}: ${z.name} (${z.status}) is already counted by the season model, never in the lineup caveat`, !(blind ?? "").includes(z.name), blind);
      }
      const outs = [...(lu?.theirs.zeros ?? []), ...(lu?.mine.zeros ?? [])].filter((z) => z.reason === "out");
      const said = countedOutLine(g);
      check(`${l.leagueName}: a counted-out starter on either lineup is named as already in the chance`, outs.length ? !!said && outs.every((z) => said.includes(z.name)) && line.includes(said) : said == null, { said, outs });
      check(`${l.leagueName}: the basis is said once`, line.split(GAME_CHANCE_BASIS).length === 2 && !line.includes("That chance"), line);
      if (lu && l.autoSub) check(`${l.leagueName}: auto-sub league lists no uncounted 0`, lu.uncounted.length === 0 && lu.uncounted_empty === 0, lu.uncounted);
      if (blind) {
        check(`${l.leagueName}: the caveat rides in the game line`, line.includes(blind), line);
        const lead = lu!.theirs.as_set > lu!.mine.as_set ? `${g.opponent} leads ${lu!.theirs.as_set.toFixed(1)} to ${lu!.mine.as_set.toFixed(1)}` : lu!.mine.as_set > lu!.theirs.as_set ? `you lead ${lu!.mine.as_set.toFixed(1)} to ${lu!.theirs.as_set.toFixed(1)}` : "level";
        check(`${l.leagueName}: the caveat says which way the lineups as set lean, with both numbers`, blind.includes(lead), blind);
      }
    }

    // Isaiah's case (merge-seat review on #915): Bucky Irving is Out and in yardmaster9000's lineup.
    const imag = games.find((x) => x.leagueName === "Imaginary Football");
    if (imag) {
      const sl = stakesLine(imag.game!);
      check("Imaginary Football: the line says the chance already has Bucky Irving off yardmaster9000's lineup", sl.includes("The game chance already has Bucky Irving (Out) off yardmaster9000's lineup."), sl);
    }

    log("\n1b. The saved game row carries v2 and v3");
    const { gameDayRows } = await import("../src/lib/decisions/emailed-calls");
    const rows0 = gameDayRows({ userId: "eval", panel: r.panel, season: ns.season, templateVersion: "eval", sendMode: "preview", sentAt: new Date("2026-12-19T16:00:00Z") } as Parameters<typeof gameDayRows>[0]);
    for (const l of games) {
      const row = rows0.find((x) => x.kind === "matchup_forecast" && (x as { league_id?: string }).league_id === l.leagueId);
      const pg = (row?.item as { playoff_game?: { v2?: { prediction_type: string; win_pct: number } | null; v3?: { prediction_type: string; win_pct: number | null } | null } } | undefined)?.playoff_game;
      check(`${l.leagueName}: saved row has the printed v2 chance`, pg?.v2?.prediction_type === "matchup_win_odds@v2" && pg.v2.win_pct === l.game!.playoff!.odds!.game_win_pct, pg?.v2 ?? row);
      check(`${l.leagueName}: saved row has the v3 lineup read`, pg?.v3?.prediction_type === "matchup_win_odds@v3" && pg.v3.win_pct === l.game!.playoff!.lineups!.win_pct, pg?.v3);
    }

    // 3 and 4: replay one real game with the opponent's top projected starter at 0.
    const l = games[0];
    const g = l.game!;
    const lu = g.playoff!.lineups!;
    const myId = g.rosterId!;
    const oppId = g.oppRosterId!;
    const leagueEntry = snap.leagues.find((e) => (e.league as { league_id: string }).league_id === l.leagueId)!;
    const rosters = leagueEntry.rosters as Array<{ roster_id: number; players?: string[]; reserve?: string[] | null; taxi?: string[] | null }>;
    const weeks = JSON.parse(readFileSync("evals/fixtures/real-leagues/sleeper-weeks-2026.json", "utf8")) as { projections: Record<string, Array<{ player_id: string; stats: Record<string, number> }>> };
    const proj = new Map(weeks.projections[String(ns.week)].map((e) => [e.player_id, e.stats.pts_ppr ?? 0]));
    const players = new Map(Object.entries(snap.players as Record<string, { position?: string; full_name?: string; first_name?: string; last_name?: string }>));
    const matchups = (leagueEntry as unknown as { matchups?: Record<string, Array<{ roster_id: number; starters: string[] }>> }).matchups ?? {};
    const rows = matchups[String(ns.week)] ?? [];
    const myRow = rows.find((x) => x.roster_id === myId);
    const oppRow = rows.find((x) => x.roster_id === oppId);
    log(`\n2. ${l.leagueName}: the case season strength cannot see`);
    check("the week's matchup rows are in the snapshot", !!myRow && !!oppRow);
    if (myRow && oppRow) {
      const benchOf = (rid: number, set: string[]) => {
        const r = rosters.find((x) => x.roster_id === rid)!;
        const out = new Set([...(r.reserve ?? []), ...(r.taxi ?? [])]);
        return (r.players ?? []).filter((id) => !set.includes(id) && !out.has(id));
      };
      const positionOf = (id: string) => players.get(id)?.position ?? (/^[A-Z]{2,3}$/.test(id) ? "DST" : null);
      const nameOf = (id: string) => { const p = players.get(id); return p?.full_name ?? ([p?.first_name, p?.last_name].filter(Boolean).join(" ") || id); };
      const sd = 25;
      // Everyone else keeps his live Sleeper status (Bucky Irving is Out on the snapshot).
      const realStatus = (id: string) => ((players.get(id) as { injury_status?: string | null } | undefined)?.injury_status ?? null);
      // Our own 0s go to the lineup fixes and silence the caveat, so the
      // scenarios read our starters as projected (at least 1 point).
      const mineSet = new Set(myRow.starters);
      const base = (o: { projectionOf: (id: string) => number | null; theirBench: string[]; statusOf?: (id: string) => string | null; byeOf?: (id: string) => boolean; autoSub?: boolean }) =>
        lineupGameRead({
          mine: { starters: myRow.starters, bench: benchOf(myId, myRow.starters) },
          theirs: { starters: oppRow.starters, bench: o.theirBench },
          projectionOf: (id) => (mineSet.has(id) ? Math.max(1, o.projectionOf(id) ?? 0) : o.projectionOf(id)),
          positionOf, nameOf, weeklySd: sd,
          statusOf: (id) => (o.statusOf?.(id) ?? realStatus(id)), byeOf: o.byeOf, autoSub: o.autoSub,
        });
      const real = (id: string) => proj.get(id) ?? null;
      const asIs = base({ projectionOf: real, theirBench: benchOf(oppId, oppRow.starters) });
      const top = oppRow.starters.filter((id) => id && id !== "0").sort((a, b) => (proj.get(b) ?? 0) - (proj.get(a) ?? 0))[0];
      const name = nameOf(top);
      const zeroProj = (id: string) => (id === top ? 0 : real(id));
      const show = (lu: ReturnType<typeof lineupGameRead>) => stakesLine({ ...g, playoff: { ...g.playoff!, lineups: lu } });

      const zeroed = base({ projectionOf: zeroProj, theirBench: [], statusOf: (id) => (id === top ? "Questionable" : null) });
      check(`zeroing ${name} with no bench cover lowers their expected points`, zeroed.theirs.expected < asIs.theirs.expected, { asIs: asIs.theirs.expected, zeroed: zeroed.theirs.expected });
      check("and moves the lineup chance toward us", (zeroed.win_pct ?? 0) > (asIs.win_pct ?? 1), { asIs: asIs.win_pct, zeroed: zeroed.win_pct });

      log(`\n3. ${l.leagueName}: a 0 the chance does not count (${name}, Questionable)`);
      const q = show(zeroed);
      check("the caveat names him with his reason", q.includes(`${name} (Questionable)`), q);
      check("it states the basis once (the game chance sentence), not again in the caveat", q.split(GAME_CHANCE_BASIS).length === 2 && !q.includes("That chance"), q);
      check("the caveat opens on the lineups as set", q.includes("By Sleeper's projections for the lineups as set,"), q);
      const leanQ = zeroed.theirs.as_set > zeroed.mine.as_set ? `${g.opponent} leads` : "you lead";
      check(`it says which way the lineups as set lean (${leanQ}), with numbers`, q.includes(leanQ) && q.includes(zeroed.theirs.as_set.toFixed(1)) && q.includes(zeroed.mine.as_set.toFixed(1)), q);
      check("it never writes 'projected for 0' for a Questionable tag", !q.includes("projected for 0"), q);
      check("the printed season-strength sentence is unchanged", q.includes(GAME_CHANCE_BASIS), q);

      const bye = show(base({ projectionOf: zeroProj, theirBench: [], byeOf: (id) => id === top }));
      check("a bye reads 'on a bye'", bye.includes(`${name} (on a bye)`), bye);
      const row0 = show(base({ projectionOf: zeroProj, theirBench: [] }));
      check("a healthy player with a Sleeper 0 row reads 'projected for 0'", row0.includes(`${name} (healthy, projected for 0)`), row0);
      const none = show(base({ projectionOf: (id) => (id === top ? null : real(id)), theirBench: [] }));
      check("no Sleeper row reads 'no projection', never 'projected for 0'", none.includes(`${name} (no projection)`) && !none.includes("projected for 0"), none);

      log(`\n4. ${l.leagueName}: a 0 the chance already counts, and auto-sub`);
      for (const st of ["Out", "IR", "PUP", "Sus"]) {
        const out = show(base({ projectionOf: zeroProj, theirBench: [], statusOf: (id) => (id === top ? st : null) }));
        check(`${name} ruled ${st} is already in the season model: no lineup caveat`, !out.includes("By Sleeper's projections for the lineups as set"), out);
        const word = st === "Sus" ? "suspended" : st;
        check(`${name} ruled ${st}: the line says the chance already has him off ${g.opponent}'s lineup`, out.includes("The game chance already has ") && out.includes(`${name} (${word})`) && out.includes(`off ${g.opponent}'s lineup.`), out);
      }
      const sub = show(base({ projectionOf: zeroProj, theirBench: [], statusOf: (id) => (id === top ? "Questionable" : null), autoSub: true }));
      check("an auto-sub league gets no caveat (Sleeper swaps the starter itself)", !sub.includes("By Sleeper's projections for the lineups as set"), sub);
      const mineZero = lineupGameRead({
        mine: { starters: myRow.starters, bench: [] },
        theirs: { starters: oppRow.starters, bench: [] },
        projectionOf: (id) => (id === top || id === myRow.starters.find((x) => x && x !== "0") ? 0 : real(id)),
        positionOf, nameOf, weeklySd: sd,
      });
      check("our own uncounted 0 silences the caveat (the fixes above change our number first)", !show(mineZero).includes("By Sleeper's projections for the lineups as set"), show(mineZero));

      // 4. Covered: the same 0 with the whole bench available reads the bench player.
      const pos = positionOf(top);
      const cover = benchOf(oppId, oppRow.starters).filter((id) => positionOf(id) === pos && (proj.get(id) ?? 0) > 0).sort((a, b) => (proj.get(b) ?? 0) - (proj.get(a) ?? 0))[0];
      if (cover) {
        const covered = base({ projectionOf: zeroProj, theirBench: benchOf(oppId, oppRow.starters) });
        check(`a 0 with ${nameOf(cover)} on the bench reads covered (more points than no cover)`, covered.theirs.expected > zeroed.theirs.expected, { covered: covered.theirs.expected, zeroed: zeroed.theirs.expected });
      } else log(`  (no projected ${pos} on the bench to test cover)`);
    }
  } finally {
    restore();
  }
  log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.log(err);
  process.exit(1);
});
