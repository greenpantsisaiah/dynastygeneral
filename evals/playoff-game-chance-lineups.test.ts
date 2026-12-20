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
    const { stakesLine, lineupBlindSpot } = await import("../src/lib/email/game-day/games");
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
      check(`${l.leagueName}: the blind-spot line appears only when the opponent starts a 0`, (blind != null) === ((lu?.theirs.zeros.length ?? 0) > 0), { blind, zeros: lu?.theirs.zeros });
      if (blind) check(`${l.leagueName}: the blind-spot line rides in the game line`, line.includes(blind), line);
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
      const base = (projectionOf: (id: string) => number | null, theirBench: string[]) =>
        lineupGameRead({
          mine: { starters: myRow.starters, bench: benchOf(myId, myRow.starters) },
          theirs: { starters: oppRow.starters, bench: theirBench },
          projectionOf, positionOf, nameOf, weeklySd: sd,
        });
      const asIs = base((id) => proj.get(id) ?? null, benchOf(oppId, oppRow.starters));
      const top = oppRow.starters.filter((id) => id && id !== "0").sort((a, b) => (proj.get(b) ?? 0) - (proj.get(a) ?? 0))[0];
      const zeroed = base((id) => (id === top ? 0 : proj.get(id) ?? null), []);
      check(`zeroing ${nameOf(top)} with no bench cover lowers their expected points`, zeroed.theirs.expected < asIs.theirs.expected, { asIs: asIs.theirs.expected, zeroed: zeroed.theirs.expected });
      check("and moves the lineup chance toward us", (zeroed.win_pct ?? 0) > (asIs.win_pct ?? 1), { asIs: asIs.win_pct, zeroed: zeroed.win_pct });
      check("and names him as a zero", zeroed.theirs.zeros.some((z) => z.id === top), zeroed.theirs.zeros);
      const shown = { ...g, playoff: { ...g.playoff!, lineups: zeroed } };
      check("the game line names him and says the chance does not count lineups", (() => { const t = stakesLine(shown); return t.includes(`${g.opponent} starts `) && t.includes(nameOf(top)) && t.includes("projected for 0 points"); })(), stakesLine(shown));
      check("the printed season-strength sentence is unchanged", stakesLine(shown).includes(GAME_CHANCE_BASIS), stakesLine(shown));

      // 4. Covered: the same 0 with the whole bench available reads the bench player.
      const pos = positionOf(top);
      const cover = benchOf(oppId, oppRow.starters).filter((id) => positionOf(id) === pos && (proj.get(id) ?? 0) > 0).sort((a, b) => (proj.get(b) ?? 0) - (proj.get(a) ?? 0))[0];
      if (cover) {
        const covered = base((id) => (id === top ? 0 : proj.get(id) ?? null), benchOf(oppId, oppRow.starters));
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
