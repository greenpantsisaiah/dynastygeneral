/**
 * A start/sit reason says what the ENGINE computed, not only what Sleeper projects.
 *
 * Isaiah, 2026-12-19, Imaginary Football: the Game Day email read "Start Malik Nabers over Tyler
 * Allgeier. Sleeper projects Nabers for 11.5 points, Allgeier for 7.3; they average 12.8 and 10.0
 * a game." The engine had blended those into its own expected points (about 11.8 to 8.0) and a
 * calibrated chance, and printed neither, so the call read as Sleeper repeated back. The product
 * exists to second-guess Sleeper; its reason must lead with its own numbers and name Sleeper's
 * projection as one input.
 *
 * One reason builder (`projectionSwapReason`, email/game-day/panel.ts) feeds the Moneyballer card,
 * the moves rows (email "Your moves", /home, the league page) and Coach `lineup_call.moves`. This
 * test replays the real-league snapshot with Isaiah's lineup (Allgeier at FLEX, Nabers benched)
 * and his projections, and checks every one of those paths.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { buildLeagueLineup, expectedPts, type LeagueLineup } from "../src/lib/email/game-day/lineup";
import { closeCallWhy, collectMoves, lineupMoves, moneyballRead, projectionSwapReason } from "../src/lib/email/game-day/panel";
import { shrinkPpg } from "../src/lib/email/game-day/lineup";
import { traceInputs, withoutRecentRate } from "./expected-trace";
import { coachLineupCall } from "../src/lib/coach/lineup-call";
import { formatOdds } from "../src/lib/strategy/verdict/format-odds";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.log(`  FAIL ${name}${detail === undefined ? "" : `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
}

const snap = JSON.parse(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/izzydabomb.json"), "utf8"));
const lg = snap.leagues.find((l: { league: { name: string } }) => l.league.name === "Imaginary Football");
const me = lg.rosters.find((r: { owner_id: string }) => r.owner_id === snap.user.user_id);
const NABERS = "11632", ALLGEIER = "8132", LAMB = "6786", DOUGLAS = "13296";

// Isaiah's lineup the morning of the email: Allgeier in a FLEX, Nabers on the bench.
const lineup = ["1166", "3198", "7594", LAMB, "12501", "10859", DOUGLAS, ALLGEIER, "7839", "TB"];
const mbw: Record<number, SleeperMatchup[]> = {};
for (const [k, v] of Object.entries(lg.matchups)) mbw[Number(k)] = v as SleeperMatchup[];
mbw[15] = mbw[15].map((r) => (r.roster_id === me.roster_id ? { ...r, starters: lineup } : r));
const players = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
for (const id of [LAMB, DOUGLAS]) players.set(id, { ...(players.get(id) as object), injury_status: null, status: "Active" } as unknown as SleeperPlayer);

const projections = new Map<string, number>();
for (let i = 0; i < 250; i++) projections.set(`filler${i}`, 1); // a full projections read (MIN_PROJECTED_ENTRIES)
for (const [id, v] of Object.entries({ [NABERS]: 11.5, [ALLGEIER]: 7.3, [LAMB]: 14, [DOUGLAS]: 13, "12501": 12, "3198": 15, "7594": 12, "1166": 17, "10859": 11, "11576": 3, "12481": 4, "12472": 3, "12524": 2, "9228": 2 })) projections.set(id, v);

const schedule = parseNflSchedule(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 15);
const l = buildLeagueLineup({
  input: { league: lg.league, rosters: lg.rosters, users: lg.users, matchupsByWeek: mbw }, sleeperUserId: snap.user.user_id, week: 15,
  schedule, players, now: new Date("2026-12-19T16:00:00Z"), playoffWeekStart: lg.league.settings.playoff_week_start, playoffTeams: lg.league.settings.playoff_teams, medianGame: false, seed: 7,
  projections,
}) as LeagueLineup;

const swap = l.swaps?.find((s) => s.bench.id === NABERS && s.starter.id === ALLGEIER);
check("Imaginary Football: the engine calls Nabers over Allgeier on the projection basis", !!swap && swap.basis === "projection", l.swaps?.map((s) => [s.bench.name, s.starter.name, s.basis]));

if (swap) {
  const eb = expectedPts(swap.bench)!, es = expectedPts(swap.starter)!;
  const lead = `The engine expects Nabers to score ${eb.toFixed(1)} points and Allgeier ${es.toFixed(1)}, so Nabers outscores him ${formatOdds(swap.p_higher)} of the time.`;
  check("the engine's own number differs from Sleeper's (it is a blend, not a copy)", Math.abs(eb - 11.5) > 0.05 || Math.abs(es - 7.3) > 0.05, { eb, es });

  console.log(`  (engine: Nabers ${eb.toFixed(2)}, Allgeier ${es.toFixed(2)}, p ${swap.p_higher.toFixed(3)})`);
  const row = collectMoves({ week: 15, leagues: [l], skipped: [] }).find((m) => m.by === "moneyball" && /Nabers/.test(m.clause));
  check("moves row (email, /home, league page): leads with the engine's expected points and chance", !!row && row.why.startsWith(lead), row?.why);
  check("moves row: names Sleeper's projections as the input, both numbers", !!row && /Sleeper projection with his season rate: Nabers 11\.5 and [\d.]+, Allgeier 7\.3 and [\d.]+\./.test(withoutRecentRate(row.why)), row?.why);

  const card = moneyballRead([l]).lines.join(" ");
  check("Moneyballer card: leads the reason with the engine's numbers", card.includes(`The engine expects Malik Nabers to score ${eb.toFixed(1)} points and Tyler Allgeier ${es.toFixed(1)}`), card);

  const coach = coachLineupCall(l, 15);
  const cs = coach.swaps.find((x) => x.start === "Malik Nabers" && x.sit === "Tyler Allgeier");
  check("Coach lineup_call.swaps carries the engine's numbers and the same reason the email prints", !!cs && cs.start_expected === Math.round(eb * 10) / 10 && cs.sit_expected === Math.round(es * 10) / 10 && cs.start_sleeper === 11.5 && cs.sit_sleeper === 7.3 && !!cs.why && cs.why.startsWith(`The engine expects Malik Nabers to score ${eb.toFixed(1)} points and Tyler Allgeier ${es.toFixed(1)}`) && /Malik Nabers 11\.5 and [\d.]+, Tyler Allgeier 7\.3 and [\d.]+\./.test(withoutRecentRate(cs.why)), { cs, row: row?.why });
  check("Coach lineup_call.moves still names the move", coach.moves.some((m) => /Nabers/.test(m)), coach.moves);
  check("the league page move list names the move", lineupMoves(l).some((m) => /Nabers/.test(m)));

  // design-qa on #858: a player short on games for this roster reads Sleeper's projection alone, and
  // the sentence must say so, by name, with the other side's season rate (never "their averages").
  const traced = (why: string) => {
    const m = why.match(/The engine expects (.+?) to score ([\d.]+) points and (.+?) ([\d.]+), so .+? of the time\. (.+)$/);
    return m ? traceInputs(m[5], new Map([[m[1], Number(m[2])], [m[3], Number(m[4])]]), () => NaN) : { ok: false, why: `no engine lead: ${why}` };
  };
  const oneGame = { ...swap, starter: { ...swap.starter, ppg: shrinkPpg("RB", 1, 9) } };
  const unrated = projectionSwapReason(oneGame as typeof swap, "Nabers", "Allgeier") ?? "";
  check("unrated branch: names the player short on games and the other's season rate", /blends Sleeper's 11\.5 for Nabers with his season rate of [\d.]+ a game; Allgeier has 1 game for you, so his 7\.3 is Sleeper's alone\./.test(withoutRecentRate(unrated)), unrated);
  check("unrated branch: the printed numbers trace to the named inputs", traced(unrated).ok, traced(unrated).why);
  const noGames = { ...swap, bench: { ...swap.bench, ppg: null }, starter: { ...swap.starter, ppg: shrinkPpg("RB", 2, 9) } };
  const neither = projectionSwapReason(noGames as typeof swap, "Nabers", "Allgeier") ?? "";
  check("neither rated: both are Sleeper's projections, named", /Neither has 3 games for you, so both are Sleeper's projections \(Nabers 11\.5, Allgeier 7\.3\)\./.test(neither), neither);
  check("neither rated: the printed numbers trace", traced(neither).ok, traced(neither).why);
  check("both rated (the real call): the printed numbers trace", traced(row?.why ?? "").ok, traced(row?.why ?? "").why);
  // #1022: Nabers' 8.8 over his last 7 games is shown beside his season rate on every path, and never enters the blend.
  check("the recent rate prints beside the season rate and is not an input", /Nabers 11\.5 and [\d.]+ \([\d.]+ over his last \d+ games\)/.test(row?.why ?? ""), row?.why);
  // design-qa on #865: Raheim Sanders projected 3.65 printed 3.6 as expected points and 3.7 as "Sleeper's alone".
  const half = { ...swap, starter: { ...swap.starter, proj: 3.65, ppg: shrinkPpg("RB", 1, 9) } };
  const halfWhy = projectionSwapReason(half as typeof swap, "Nabers", "Sanders") ?? "";
  const shown = halfWhy.match(/Sanders ([\d.]+), so/)?.[1], alone = halfWhy.match(/so his ([\d.]+) is Sleeper's alone/)?.[1];
  check("one value prints one way: a projection of 3.65 is the same string as expected points and as Sleeper's alone", !!shown && shown === alone, halfWhy);
  check("the 3.65 case traces exactly", traced(halfWhy).ok, traced(halfWhy).why);
}

// The class: no start/sit reason on any path opens with Sleeper's number as if it were the call.
const allWhys = [
  ...collectMoves({ week: 15, leagues: [l], skipped: [] }).map((m) => m.why),
  ...(l.closeCalls ?? []).map((c) => closeCallWhy(c, l)),
  ...moneyballRead([l]).lines,
];
check("no lineup reason leads with \"Sleeper projects\"", allWhys.every((w) => !/(^|\. )Sleeper projects /.test(w)), allWhys.filter((w) => /(^|\. )Sleeper projects /.test(w)));

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("all lineup-engine-reason checks passed");
