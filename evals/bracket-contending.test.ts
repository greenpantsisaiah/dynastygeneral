/**
 * "Contending now" is one rule in the regular season and the bracket (#615).
 *
 *   npx tsx --tsconfig tsconfig.json evals/bracket-contending.test.ts
 *
 * The plan label flips a build (tank / rebuilder / teardown / balanced) to
 * Contender or Win-now push when the team is contending this season. In the
 * regular season that meant title odds at or above an average team's 1 in N.
 * In the bracket it meant "still alive", so 12 Man. (6 seed, about 2% to win
 * the title) read Patient build on Dec 8 and Contender in the Dec 15 brief,
 * with "Contender means top 3 in roster value ... you are 9th of 12" beside it.
 *
 * Runs the live brief builder on the committed real-league snapshot
 * (izzydabomb) as captured and with the clock at the first playoff week:
 *   1. the rule itself (seasonContending) on a grid of bracket states;
 *   2. every plan league in the bracket: a season flip only when the bracket
 *      title odds clear an average team's share, and 12 Man. keeps its
 *      regular-season plan name;
 *   3. no plan card prints a ranks definition its ranks contradict, and a
 *      season-moved plan says why in odds.
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { seasonContending, postureSeason } = await import("../src/lib/strategy/posture/season");
  const { isContending } = await import("../src/lib/strategy/verdict/title-race");
  const { planMeansFor, planName } = await import("../src/lib/strategy/posture/plan");
  const { buildPlanCard } = await import("../src/lib/strategy/posture/plan-card");

  console.log("1. One rule for both halves of the season");
  const st = (kind: string) => ({ kind }) as never;
  check("alive at 2% of 12 is not contending", !seasonContending(postureSeason({ verdict: null, teams: 12, bracket: st("alive"), bracketTitlePct: 0.02 })));
  check("alive at 10% of 12 is contending (above 1 in 12)", seasonContending(postureSeason({ verdict: null, teams: 12, bracket: st("alive"), bracketTitlePct: 0.1 })));
  check("bye at 7% of 12 is not contending", !seasonContending(postureSeason({ verdict: null, teams: 12, bracket: st("bye"), bracketTitlePct: 0.07 })));
  check("the champion always is", seasonContending(postureSeason({ verdict: null, teams: 12, bracket: st("champion"), bracketTitlePct: null })));
  check("eliminated never is, whatever the odds", !seasonContending(postureSeason({ verdict: null, teams: 12, bracket: st("eliminated"), bracketTitlePct: 0.5 })));
  check("a declined bracket sim falls back to the bracket state", seasonContending(postureSeason({ verdict: null, teams: 12, bracket: st("alive"), bracketTitlePct: null })));
  check("the regular season keeps isContending", seasonContending({ title_pct: 0.09, teams: 12 }) === isContending(0.09, 12) && !seasonContending({ title_pct: 0.05, teams: 12 }));
  check("a flipped plan's meaning says why in odds", /^Contender this season: 25% to win the league/.test(planMeansFor({ category: "contender", season_reason: "25% to win the league, against an average team's 8%" })));
  check("an unflipped plan keeps its ranks definition", planMeansFor({ category: "rebuilder", season_reason: null }).startsWith(`${planName("rebuilder")} means `));

  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const quietly = async <T,>(f: () => Promise<T>): Promise<T> => {
    const q = { warn: console.warn, error: console.error, log: console.log };
    console.warn = () => {};
    console.error = () => {};
    console.log = () => {};
    try {
      return await f();
    } finally {
      Object.assign(console, q);
    }
  };

  console.log("2. First playoff week on the real-league snapshot");
  const reg = await quietly(() => buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now }));
  const regPlans = reg.leagues.filter((l) => l.plan);
  const playoffWeek = Math.min(...regPlans.map((l) => l.playoffRules?.playoffWeekStart ?? 99));
  const po = await quietly(() => buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: playoffWeek, seasonType: "regular", logTag: "eval", now }));
  const poPlans = po.leagues.filter((l) => l.plan);
  check("plan leagues read a plan in the playoffs", poPlans.length === regPlans.length && poPlans.length >= 4, `${poPlans.length} vs ${regPlans.length}`);
  let flips = 0;
  for (const l of poPlans) {
    const name = l.leagueName.trim();
    const plan = l.plan!;
    const before = regPlans.find((r) => r.leagueId === l.leagueId)?.plan;
    const pct = l.playoff?.odds?.title_pct ?? null;
    const teams = plan.totalTeams;
    console.log(`     ${name}: ${before?.name ?? "?"} -> ${plan.name}, bracket ${l.playoff?.status.kind ?? "none"}, title ${pct == null ? "n/a" : (pct * 100).toFixed(1) + "%"}`);
    // An out-of-race Middle with top-half picks reads Patient build (#258):
    // a season-set plan of the other direction, checked in section 4b.
    const outOfRaceBuild = !!plan.seasonReason && /so the plan is next season/.test(plan.seasonReason);
    if (plan.seasonReason && !outOfRaceBuild) {
      flips++;
      check(`${name}: a season-moved plan clears an average team's title share`, pct == null ? l.playoff?.status.kind === "champion" : isContending(pct, teams), `${pct} of ${teams}`);
    }
    if (pct != null && !isContending(pct, teams) && before && !before.seasonReason && !outOfRaceBuild) {
      check(`${name}: under an average team's share, the plan stays ${before.name}`, plan.name === before.name, `${before.name} -> ${plan.name}`);
    }
    const card = planCardFor(l, plan, ns.season_start_date ?? null, null, true, { now });
    if (plan.seasonReason && !outOfRaceBuild) {
      check(`${name}: the card says why the season decides it`, card.definitionLine.startsWith(`${plan.name} this season: `) && /chance to win the title|to win the league|champion/.test(card.definitionLine), card.definitionLine);
    }
    // Never "means top 3 in roster value" beside a roster-value rank outside the top 3.
    const top3Claim = / means top 3 in roster value/.test(card.definitionLine) || / means top 3 in roster value/.test(card.means);
    check(`${name}: no ranks definition its ranks contradict`, !top3Claim || (plan.valueRank != null && plan.valueRank <= 3), `${card.definitionLine} (value rank ${plan.valueRank})`);
  }
  const twelve = poPlans.find((l) => /^12 Man/.test(l.leagueName.trim()));
  const twelveBefore = regPlans.find((l) => /^12 Man/.test(l.leagueName.trim()));
  check("12 Man. is on the snapshot with a plan", !!twelve && !!twelveBefore);
  if (twelve && twelveBefore) {
    check("12 Man. keeps its week-13 plan name in the bracket (the #615 case)", twelve.plan!.name === twelveBefore.plan!.name, `${twelveBefore.plan!.name} -> ${twelve.plan!.name}`);
    check("12 Man. is not read as Contender", twelve.plan!.category !== "contender", twelve.plan!.name);
  }

  console.log("3. A season flip in the regular season prints the season reason too");
  const sample = poPlans[0]!.plan!;
  const flipped = buildPlanCard({ ...sample, category: "contender", valueRank: sample.totalTeams, seasonReason: "31% to win the league, against an average team's 8%" }, { tradesClosed: true, deadlineWeek: 12, reopenLabel: "Mon Jan 4", playoffWeekStart: 15, playoffPct: null, sale: null, inBracket: false });
  check("a low-value title favorite never reads 'means top 3 in roster value'", !/means top 3/.test(flipped.definitionLine) && !/means top 3/.test(flipped.means), flipped.definitionLine);
  check("and says the odds instead", /^Contender this season: 31% to win the league/.test(flipped.definitionLine), flipped.definitionLine);
  console.log(`     flips on the snapshot in week ${playoffWeek}: ${flips}`);


  console.log("4. Every roster in every bracket league (the class, not one team)");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { classifyRosterPosture, rosterValueRank } = await import("../src/lib/strategy/posture/detect");
  const { loadPlayoffOdds, teamPlayoffOdds } = await import("../src/lib/strategy/verdict/playoff-odds");
  const { playoffSettings } = await import("../src/lib/strategy/verdict/load");
  const { playoffStatus } = await import("../src/lib/sleeper/playoff-status");
  type Sl = import("../src/lib/sleeper/schemas").SleeperLeague;
  type Sb = import("../src/lib/sleeper/schemas").SleeperBracketEntry;
  type Sm = import("../src/lib/sleeper/schemas").SleeperMatchup;
  type Sp = import("../src/lib/sleeper/schemas").SleeperPlayer;
  const playersMap = new Map(Object.entries(snap.players as Record<string, Sp>));
  const userId = (snap.user as { user_id: string }).user_id;
  let underShare = 0;
  let legacyWouldFlip = 0;
  let racers = 0;
  for (const entry of snap.leagues) {
    const league = entry.league as Sl;
    const winners = (entry.winners_bracket ?? []) as Sb[];
    if (winners.length === 0) continue;
    const name = String(league.name).trim();
    const ps = playoffSettings(league);
    const week = ps.playoffWeekStart;
    const roundType = Number((league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
    const matchupsByWeek: Record<number, Sm[]> = {};
    for (const [w, rows] of Object.entries(entry.matchups as Record<string, Sm[]>)) if (Number(w) < week) matchupsByWeek[Number(w)] = rows;
    const rosters = entry.rosters as never[];
    const res = await quietly(async () => {
      const draftState = await resolveDraftState(league.league_id, userId);
      const ctx = await buildLeagueContext({ league, rosters, users: entry.users as never[], draftState, mySleeperUserId: userId });
      const po = await loadPlayoffOdds({ league, rosters, firstUnplayedWeek: week, matchupsByWeek, playersMap, winners, sims: 4000 });
      return { ctx, po };
    });
    if (!res.po.ok) {
      check(`${name}: the bracket sim runs`, false, res.po.reason);
      continue;
    }
    const snapL = res.ctx.snapshot;
    const valueOf = (id: string) => res.ctx.pricedPool.playerValuesById[id];
    for (const r of snapL.rosters) {
      const status = playoffStatus({ week, playoffWeekStart: ps.playoffWeekStart, roundType, rosterId: r.roster_id, winners });
      if (status.kind !== "alive" && status.kind !== "bye") continue;
      racers++;
      const pct = teamPlayoffOdds(res.po, { rosterId: r.roster_id, aheadWeek: week })!.title_pct;
      const base = { snap: snapL, myRosterId: r.roster_id, myCurrentValueRank: rosterValueRank({ snap: snapL, rosterId: r.roster_id, valueOf }), totalTeams: snapL.total_teams };
      const now = classifyRosterPosture({ ...base, season: postureSeason({ verdict: null, teams: snapL.total_teams, bracket: status, bracketTitlePct: pct }) });
      const ranks = classifyRosterPosture({ ...base, season: null });
      const legacy = classifyRosterPosture({ ...base, season: { bracket: status.kind } });
      const tag = `${name} roster ${r.roster_id} (${status.kind}, ${(pct * 100).toFixed(1)}%)`;
      if (!isContending(pct, snapL.total_teams)) {
        underShare++;
        if (legacy.category !== ranks.category) legacyWouldFlip++;
        check(`${tag}: under an average team's share, the plan is the ranks read`, now.category === ranks.category && now.season_reason == null, `${ranks.category} -> ${now.category}`);
      } else if (now.season_reason) {
        check(`${tag}: a season flip names the average-team line, no second number`, /at least an average team's chance to win the title \(1 in \d+\)/.test(now.season_reason) && !/%/.test(now.season_reason), now.season_reason);
      }
    }
  }
  check("covered teams in the title race", racers >= 20, String(racers));
  check("covered alive teams under an average team's share", underShare >= 5, String(underShare));
  check("the old bracket-only rule would have flipped at least one of them (the test has teeth)", legacyWouldFlip >= 1, String(legacyWouldFlip));
  console.log(`     ${racers} teams in the race, ${underShare} under the share, ${legacyWouldFlip} the old rule would have flipped`);

  console.log("5. The plans map and the plan footer never say ranks for a plan the season set (#637)");
  const { buildPlansSection } = await import("../src/lib/email/trade-desk/plans");
  const { planSourceLine } = await import("../src/lib/strategy/posture/plan");
  const section = buildPlansSection({ leagues: po.leagues, cards: [], seasonStartDate: ns.season_start_date ?? null, aheadWeek: playoffWeek, now });
  check("the playoff-week brief has a plans section", !!section);
  let seasonMarked = 0;
  for (const cell of section?.map ?? []) {
    for (const placed of cell.leagues) {
      const l = poPlans.find((x) => x.leagueName === placed.name)!;
      const plan = l.plan!;
      const rank = plan.valueRank;
      const tag = `${placed.name.trim()} in the ${cell.col === 2 ? "top 3" : cell.col === 1 ? "middle" : "low"} column (value rank ${rank} of ${plan.totalTeams})`;
      if (rank != null) check(`${tag}: the column matches the roster value rank`, cell.col === 2 ? rank <= 3 : rank > 3, plan.name);
      if (plan.seasonReason && cell.plan !== plan.category) {
        seasonMarked++;
        check(`${tag}: the season-set plan is named beside it`, placed.note === `${plan.name} this season`, String(placed.note));
      }
    }
  }
  check("every plan league sits on the map once", (section?.map ?? []).reduce((a, c) => a + c.leagues.length, 0) === poPlans.length);
  // On production values (#738, rubric values from the captured signal rows) no bracket team's season
  // moves its plan off its ranks, so the live map may mark nobody. Keep the teeth on a real league: a
  // title-race team whose season set the plan, sitting last in roster value, must be marked on the map.
  let markedSub = section?.sub;
  if (seasonMarked === 0) {
    const base = poPlans[0]!;
    const forced = { ...base, plan: { ...base.plan!, category: "contender" as const, name: planName("contender"), valueRank: base.plan!.totalTeams, seasonReason: "31% to win the league, against an average team's 8%" } };
    const leagues2 = po.leagues.map((l) => (l === base ? forced : l));
    const section2 = buildPlansSection({ leagues: leagues2, cards: [], seasonStartDate: ns.season_start_date ?? null, aheadWeek: playoffWeek, now });
    markedSub = section2?.sub;
    for (const cell of section2?.map ?? []) {
      for (const placed of cell.leagues) {
        if (placed.name !== base.leagueName || cell.plan === "contender") continue;
        seasonMarked++;
        check(`${placed.name.trim()} as a season-set Contender last in value: the plan is named beside it`, placed.note === `${planName("contender")} this season`, String(placed.note));
      }
    }
  }
  check("a season-set team is marked (the test has teeth)", seasonMarked >= 1, String(seasonMarked));
  check("the map's intro says marked plans exist", seasonMarked === 0 || /title chance this season sets its plan is marked/.test(markedSub ?? ""), markedSub);
  check("a season-set plan's footer does not say it was read from ranks", !/^Read from your roster value rank/.test(planSourceLine("25% to win the league")) && /chance to win the title/.test(planSourceLine("25% to win the league")));
  check("an unmoved plan's footer still says ranks", /^Read from your roster value rank/.test(planSourceLine(null)));
  const { readFileSync } = await import("node:fs");
  check("the league page plan card prints planSourceLine", /planSourceLine\(plan\.seasonReason(, plan\.seasonDecided)?(, plan\.picksLevel)?\)/.test(readFileSync("src/components/league/plan-card.tsx", "utf8")));

  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
