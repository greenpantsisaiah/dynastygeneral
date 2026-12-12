/**
 * Title odds inside the fantasy playoffs (title_odds@v3, issue #324).
 *
 * Before this the season simulator stopped at playoff_week_start, so on the
 * Dec 15 brief (the first one inside the playoffs) every surface would go
 * dark on title odds for exactly the teams still playing. These checks run
 * the live-bracket simulator on the committed real-league snapshot's posted
 * winners brackets (8 leagues: 6-team and 4-team brackets with byes, an
 * 8-team bracket with consolation games, and a reseeding league with no
 * `from` links in round 2), offline.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/playoff-odds.test.ts
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && detail ? ` (${detail})` : ""}`);
}

type Roster = { roster_id: number; players?: string[] | null; settings?: Record<string, number> | null };

async function main() {
  const { loadPlayoffOdds } = await import("../src/lib/strategy/verdict/playoff-odds");
  const { simulateBracket, titlePathMatches, bracketSeeds } = await import("../src/lib/strategy/verdict/bracket-sim");
  const { buildSimInputFromSleeper } = await import("../src/lib/strategy/verdict/from-sleeper");
  const { playoffSettings } = await import("../src/lib/strategy/verdict/load");
  const { playoffStatus } = await import("../src/lib/sleeper/playoff-status");

  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const blob = snap.players as Record<string, SleeperPlayer>;
  const players = new Map(Object.entries(blob));
  const restore = installSnapshotFetch(snap);
  const logged: string[] = [];
  const origError = console.error;
  console.error = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); };

  // The snapshot was taken in week 13; weeks 1-12 are final. The playoffs
  // are simulated as if week 15 (round 1) were next.
  const scoredThrough = 12;
  const setup = (entry: (typeof snap.leagues)[number]) => {
    const league = entry.league as SleeperLeague;
    const ps = playoffSettings(league);
    const matchupsByWeek: Record<number, SleeperMatchup[]> = {};
    for (const [w, rows] of Object.entries(entry.matchups as Record<string, SleeperMatchup[]>)) {
      if (Number(w) <= scoredThrough) matchupsByWeek[Number(w)] = rows;
    }
    const rosters = entry.rosters as Roster[];
    const winners = (entry.winners_bracket ?? []) as SleeperBracketEntry[];
    const season = () =>
      buildSimInputFromSleeper({
        rosterIds: rosters.map((r) => r.roster_id),
        matchupsByWeek,
        firstUnplayedWeek: ps.playoffWeekStart,
        playoffWeekStart: ps.playoffWeekStart,
        playoffTeams: ps.playoffTeams,
        medianGame: ps.medianGame,
        players,
      });
    return { league, ps, matchupsByWeek, rosters, winners, season, name: String(league.name).trim() };
  };

  console.log("\n── every real league, round 1 next ──");
  let simmed = 0;
  for (const entry of snap.leagues) {
    const s = setup(entry);
    const res = await loadPlayoffOdds({
      league: s.league,
      rosters: s.rosters,
      firstUnplayedWeek: s.ps.playoffWeekStart,
      matchupsByWeek: s.matchupsByWeek,
      playersMap: players,
      winners: s.winners,
      sims: 4000,
    });
    if (!res.ok) {
      check(`${s.name}: simulated`, false, res.reason);
      continue;
    }
    simmed++;
    const inBracket = new Set<number>();
    for (const e of s.winners) for (const t of [e.t1, e.t2]) if (t != null) inBracket.add(t);
    const odds = Object.values(res.odds);
    const sum = odds.reduce((a, o) => a + o.title_pct, 0);
    check(`${s.name}: title odds sum to 1 (${sum.toFixed(3)})`, Math.abs(sum - 1) < 0.01);
    check(
      `${s.name}: only the ${inBracket.size} bracket teams can win`,
      odds.every((o) => (inBracket.has(o.roster_id) ? o.title_pct > 0 && o.alive : o.title_pct === 0 && !o.alive)),
    );
    check(`${s.name}: prediction type is title_odds@v3`, res.prediction_type === "title_odds@v3");
    // A bye is worth something: a bye team wins one game fewer.
    const byes = s.winners.filter((e) => e.r === 2 && e.t1 != null && e.p == null).map((e) => e.t1 as number);
    const r1 = s.winners.filter((e) => e.r === 1).flatMap((e) => [e.t1, e.t2]).filter((t): t is number => t != null);
    const meanR1 = r1.reduce((a, t) => a + res.odds[t].title_pct, 0) / Math.max(1, r1.length);
    if (byes.length) {
      check(
        `${s.name}: bye teams average better odds than round-1 teams`,
        byes.reduce((a, t) => a + res.odds[t].title_pct, 0) / byes.length > meanR1,
      );
    }
    // Same seed, same numbers (common random numbers for what-ifs).
    const again = await loadPlayoffOdds({ league: s.league, rosters: s.rosters, firstUnplayedWeek: s.ps.playoffWeekStart, matchupsByWeek: s.matchupsByWeek, playersMap: players, winners: s.winners, sims: 4000 });
    check(`${s.name}: deterministic for a seed`, again.ok && JSON.stringify(again.odds) === JSON.stringify(res.odds));
  }
  check(`simulated all 8 real leagues (got ${simmed})`, simmed === 8);

  console.log("\n── reseeding league (The Final Countdown: no from links in round 2) ──");
  {
    const s = setup(snap.leagues.find((e) => String((e.league as SleeperLeague).name).startsWith("The Final Countdown"))!);
    const path = titlePathMatches(s.winners);
    check("round-1 games feed the title through the reseed", [1, 2, 3, 4, 6].every((m) => path.has(m)), [...path].join(","));
    check("placement games stay off the title path", !path.has(5) && !path.has(7));
    const seeds = bracketSeeds(s.rosters);
    // The bye teams are whoever Sleeper's bracket gives a round-2 seat with no game (#623: the Dec 4
    // capture had rosters 10 and 9, the Dec 12 capture 9 and 3), so read them from the bracket.
    const byeIds = s.winners.filter((e) => e.r === 2 && e.t1 != null && e.t2 == null && e.p == null).map((e) => e.t1 as number);
    check("standings seeds put the two bye teams on top", byeIds.length === 2 && byeIds.every((id) => seeds[id] <= 2), JSON.stringify({ byeIds, seeds }));
    const topSeed = Number(Object.keys(seeds).find((id) => seeds[Number(id)] === 1));
    const noSeeds = simulateBracket({ season: s.season(), winners: s.winners, firstUnplayedWeek: 15, playoffWeekStart: 15 });
    check("refuses a reseeded bracket without seeds", !noSeeds.ok);
    const res = simulateBracket({ season: s.season(), winners: s.winners, firstUnplayedWeek: 15, playoffWeekStart: 15, seeds }, { track: topSeed });
    check("top seed's bye does not walk it into the final", res.ok && res.odds[topSeed].title_pct < 0.9);
    // Seed 1 meets the worst remaining seed: never the 3 seed while a lower seed is left.
    check("tracked bye team's opponent is unknown until round 1 is played", res.ok && res.game?.opponent_id === null && res.game?.week === 16);
  }

  console.log("\n── decided round 1 (Europa, week 16 next) ──");
  {
    const s = setup(snap.leagues.find((e) => String((e.league as SleeperLeague).name) === "Europa")!);
    const winners = s.winners.map((e) => {
      if (e.m === 1) return { ...e, w: 6, l: 3 };
      if (e.m === 2) return { ...e, w: 8, l: 7 };
      return e;
    });
    const res = simulateBracket({ season: s.season(), winners, firstUnplayedWeek: 16, playoffWeekStart: 15 }, { track: 10 });
    check("simulated", res.ok, res.ok ? "" : res.reason);
    if (res.ok) {
      const sum = Object.values(res.odds).reduce((a, o) => a + o.title_pct, 0);
      check(`odds still sum to 1 (${sum.toFixed(3)})`, Math.abs(sum - 1) < 0.01);
      check("round-1 losers are out", [3, 7].every((id) => res.odds[id].title_pct === 0 && !res.odds[id].alive));
      check("winners and byes are alive", [6, 8, 10, 1].every((id) => res.odds[id].alive && res.odds[id].title_pct > 0));
      check("the bye team's game is set: winner of match 1", res.game?.opponent_id === 6 && res.game.week === 16 && !res.game.final);
      check("its win chance is a real chance", !!res.game && res.game.win_pct > 0.05 && res.game.win_pct < 0.95);
      check("current round is 2", res.current_round === 2);
    }
    const champ = winners.map((e) => {
      if (e.m === 3) return { ...e, t2: 6, w: 10, l: 6 };
      if (e.m === 4) return { ...e, t2: 8, w: 1, l: 8 };
      if (e.m === 6) return { ...e, t1: 10, t2: 1, w: 1, l: 10 };
      return e;
    });
    const done = simulateBracket({ season: s.season(), winners: champ, firstUnplayedWeek: 18, playoffWeekStart: 15 });
    check("a decided final is 100% for the champion", done.ok && done.odds[1].title_pct === 1 && Object.values(done.odds).filter((o) => o.alive).length === 1);
  }

  console.log("\n── 777. consolation games are not 'win and you advance' ──");
  {
    const s = setup(snap.leagues.find((e) => String((e.league as SleeperLeague).name) === "777.")!);
    const winners = s.winners.map((e) => (e.r === 1 ? { ...e, w: e.t1, l: e.t2 } : e)).map((e) => {
      // Fill round 2 slots the way Sleeper does once round 1 is final.
      const byM = new Map(s.winners.map((x) => [x.m, x]));
      const from = (f: unknown, side: "w" | "l") => {
        const ref = (f as { w?: number; l?: number } | null)?.[side];
        const src = ref != null ? byM.get(ref) : undefined;
        return src ? (side === "w" ? src.t1 : src.t2) : null;
      };
      if (e.r !== 2) return e;
      const f1 = (e as Record<string, unknown>).t1_from as { w?: number; l?: number };
      const f2 = (e as Record<string, unknown>).t2_from as { w?: number; l?: number };
      return { ...e, t1: from(f1, f1?.w != null ? "w" : "l"), t2: from(f2, f2?.w != null ? "w" : "l") };
    });
    const m7 = winners.find((e) => e.m === 7)!;
    const st = playoffStatus({ week: 16, playoffWeekStart: 15, rosterId: m7.t1 as number, winners });
    check(`round-1 loser ${m7.t1} reads consolation in week 16 (got ${st.kind})`, st.kind === "consolation");
    const m5 = winners.find((e) => e.m === 5)!;
    const st5 = playoffStatus({ week: 16, playoffWeekStart: 15, rosterId: m5.t1 as number, winners });
    check(`round-1 winner ${m5.t1} is alive in week 16`, st5.kind === "alive");
    const res = simulateBracket({ season: s.season(), winners, firstUnplayedWeek: 16, playoffWeekStart: 15 });
    check("losers bracket teams carry no title odds", res.ok && [m7.t1, m7.t2].every((id) => res.odds[id as number].title_pct === 0));
  }

  console.log("\n── faults are logged, unposted brackets are not ──");
  {
    const s = setup(snap.leagues[0]);
    const before = logged.length;
    const bad = s.winners.map((e) => (e.m === 1 ? { ...e, t1: 999 } : e));
    const res = await loadPlayoffOdds({ league: s.league, rosters: s.rosters, firstUnplayedWeek: 15, matchupsByWeek: s.matchupsByWeek, playersMap: players, winners: bad });
    check("a bracket naming an unknown roster declines", !res.ok);
    check("and logs [playoff-sim]", logged.slice(before).some((l) => l.startsWith("[playoff-sim]")));
    const before2 = logged.length;
    const empty = await loadPlayoffOdds({ league: s.league, rosters: s.rosters, firstUnplayedWeek: 15, matchupsByWeek: s.matchupsByWeek, playersMap: players, winners: [] });
    check("an unposted bracket declines quietly", !empty.ok && !logged.slice(before2).some((l) => l.startsWith("[playoff-sim]")));
    const early = await loadPlayoffOdds({ league: s.league, rosters: s.rosters, firstUnplayedWeek: 14, matchupsByWeek: s.matchupsByWeek, playersMap: players, winners: s.winners });
    check("before the playoffs the loader stands down (v2 owns the regular season)", !early.ok);
  }

  console.error = origError;
  restore();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
