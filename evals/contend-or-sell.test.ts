/**
 * Contend-or-sell verdict engine: the season simulator is deterministic,
 * calibrated on toy leagues where the answer is known, respects the
 * bracket, and conserves probability; the sell delta is negative when a
 * starter leaves; decay reads the canonical age curve; buyers rank
 * contenders with holes first; the voices can disagree.
 * Run: npm run test:contend-or-sell
 */

import {
  bracketOrder,
  simulateSeason,
  type SimInput,
} from "../src/lib/strategy/verdict/season-sim";
import {
  buildSimInputFromSleeper,
  replacementPpg,
  startedPoints,
} from "../src/lib/strategy/verdict/from-sleeper";
import { offseasonValueDecay } from "../src/lib/strategy/verdict/decay";
import { rankBuyers } from "../src/lib/strategy/verdict/buyers";
import { convene, gambler, moneyball, strategist, STANCE_SCORE } from "../src/lib/strategy/verdict/voices";
import { buildContendOrSellVerdict } from "../src/lib/strategy/verdict/compose";
import { tradeWindow } from "../src/lib/strategy/verdict/trade-window";
import { leagueTypeFromSettings } from "../src/lib/strategy/league-state/snapshot";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { ageRetention } from "../src/lib/players/age-curve";
import { predictionType } from "../src/lib/predictions/registry";
import type { SleeperMatchup } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// A 12-team league, 10 weeks scored, 4 left, 6 playoff teams. Team strength
// rises with roster id; weekly noise is deterministic per (team, week).
function league(opts: { equal?: boolean } = {}): SimInput {
  const ids = Array.from({ length: 12 }, (_, i) => i + 1);
  const scored: Record<number, number[]> = {};
  for (const id of ids) {
    const mu = opts.equal ? 110 : 90 + id * 4;
    const seedId = opts.equal ? 1 : id;
    scored[id] = Array.from({ length: 10 }, (_, w) => mu + (((seedId * 7 + w * 13) % 21) - 10) * 2);
  }
  const teams = ids.map((id) => ({
    roster_id: id,
    wins: opts.equal ? 5 : Math.round((id - 1) * (10 / 11)),
    losses: 0,
    ties: 0,
    points_for: scored[id].reduce((s, x) => s + x, 0),
  }));
  for (const t of teams) t.losses = 10 - t.wins;
  const remaining: SimInput["remaining"] = [];
  for (let w = 0; w < 4; w++) {
    const wk: Array<[number, number]> = [];
    for (let k = 0; k < 6; k++) wk.push([ids[(k + w) % 12], ids[(11 - k + w) % 12]]);
    remaining.push(wk);
  }
  return { teams, scored, remaining, playoffTeams: 6 };
}

console.log("\n── bracket ──");
check("8-team bracket order is 1,8,4,5,2,7,3,6", bracketOrder(8).join(",") === "1,8,4,5,2,7,3,6");

console.log("\n── simulator invariants ──");
const L = league();
const a = simulateSeason(L, { sims: 4000, seed: 7 });
const b = simulateSeason(L, { sims: 4000, seed: 7 });
check("simulator ran", a.ok, a.ok ? "" : a.reason);
if (a.ok && b.ok) {
  check("same seed, same odds", JSON.stringify(a.odds) === JSON.stringify(b.odds));
  const odds = Object.values(a.odds);
  const titles = odds.reduce((s, o) => s + o.title_pct, 0);
  const seats = odds.reduce((s, o) => s + o.playoff_pct, 0);
  check("title odds sum to 1", near(titles, 1, 1e-9), String(titles));
  check("playoff odds sum to playoff_teams", near(seats, 6, 1e-9), String(seats));
  check("title odds never exceed playoff odds", odds.every((o) => o.title_pct <= o.playoff_pct + 1e-12));
  check("strongest team is the favorite", a.odds[12].title_pct === Math.max(...odds.map((o) => o.title_pct)));
  check("weakest team (0-10, 4 left) misses", a.odds[1].playoff_pct < 0.02, String(a.odds[1].playoff_pct));
}

const E = simulateSeason(league({ equal: true }), { sims: 6000, seed: 11 });
if (E.ok) {
  const t = Object.values(E.odds).map((o) => o.title_pct);
  check("identical teams: every title share near 1/12", t.every((x) => near(x, 1 / 12, 0.03)), t.map((x) => x.toFixed(3)).join(" "));
}

const thin = simulateSeason({ ...L, scored: { 1: [100], 2: [90] } });
check("declines without enough scored weeks", !thin.ok);

console.log("\n── a weaker roster has lower odds (common random numbers) ──");
const shifted = simulateSeason(L, { sims: 4000, seed: 7, meanShift: { 9: -15 } });
if (a.ok && shifted.ok) {
  check("selling 15 pts/week lowers title odds", shifted.odds[9].title_pct < a.odds[9].title_pct);
  check("and lowers playoff odds", shifted.odds[9].playoff_pct < a.odds[9].playoff_pct);
}

console.log("\n── Sleeper adapter ──");
const mk = (week: number, rows: Array<[number, number, number | null, string[], Record<string, number>]>): SleeperMatchup[] =>
  rows.map(([roster_id, matchup_id, points, starters, pp]) => ({
    roster_id,
    matchup_id,
    points,
    starters,
    players: [...starters, "bench1"],
    players_points: { ...pp, bench1: 6 + week },
  })) as SleeperMatchup[];
const byWeek: Record<number, SleeperMatchup[]> = {
  1: mk(1, [[1, 1, 120, ["p1"], { p1: 20 }], [2, 1, 100, ["p2"], {}]]),
  2: mk(2, [[1, 1, 90, ["p1"], { p1: 10 }], [2, 1, 95, ["p2"], {}]]),
  3: mk(3, [[1, 1, 0, ["p1"], { p1: 0 }], [2, 1, 0, ["p2"], {}]]),
};
const sin = buildSimInputFromSleeper({ rosterIds: [1, 2], matchupsByWeek: byWeek, firstUnplayedWeek: 3, playoffWeekStart: 4, playoffTeams: 1 });
const t1 = sin.teams.find((t) => t.roster_id === 1)!;
check("standings from scored weeks", t1.wins === 1 && t1.losses === 1, JSON.stringify(t1));
check("points for summed", t1.points_for === 210);
check("unplayed week becomes remaining schedule", sin.remaining.length === 1 && sin.remaining[0].length === 1);
const sp = startedPoints(byWeek, 1, "p1", 3);
check("started ppg averages started weeks only", sp.weeks_started === 2 && sp.ppg_started === 15, JSON.stringify(sp));
const rp = replacementPpg(byWeek, 1, ["bench1"], 3, null);
check("replacement ppg reads bench points", rp.ppg === 7.5, JSON.stringify(rp));

console.log("\n── decay reads the canonical age curve ──");
const old = offseasonValueDecay({ value: 40, position: "WR", age: 33, years: 0.75 });
const expect = 40 * (1 - ageRetention("WR", 33.75) / ageRetention("WR", 33));
check("33yo WR loses value by August", old.value_lost > 0 && near(old.value_lost, expect, 1e-9));
const kid = offseasonValueDecay({ value: 60, position: "WR", age: 23, years: 0.75 });
check("23yo WR does not decay", kid.value_lost <= 0);
check("unknown age is no change", offseasonValueDecay({ value: 30, position: "RB", age: null, years: 0.75 }).value_lost === 0);

console.log("\n── buyers ──");
const buyers = rankBuyers({
  position: "WR",
  sellerRosterId: 1,
  // A real seller (2% against an average team's 25%): selling to contenders is the point.
  seller: { title_pct: 0.02, teams: 4 },
  rosters: [
    { roster_id: 1, label: "me", title_pct: 0.02, playoff_pct: 0.1, startable_at_pos: 0, starters_at_pos: 3 },
    { roster_id: 2, label: "deep contender", title_pct: 0.3, playoff_pct: 0.9, startable_at_pos: 6, starters_at_pos: 3 },
    { roster_id: 3, label: "thin contender", title_pct: 0.25, playoff_pct: 0.85, startable_at_pos: 2, starters_at_pos: 3 },
    { roster_id: 4, label: "thin rebuilder", title_pct: 0, playoff_pct: 0.01, startable_at_pos: 1, starters_at_pos: 3 },
  ],
});
check("seller excluded", buyers.every((x) => x.roster_id !== 1));
check("thin contender ranks first", buyers[0].roster_id === 3, buyers.map((x) => x.label).join(", "));
check("a team out of the playoffs ranks last, even with the bigger hole", buyers[buyers.length - 1].roster_id === 4);

console.log("\n── a contending seller never sells to its title rival (#274) ──");
// The Final Countdown shape: the seller is 4th at 13.6% in a 12-team league
// (average team 8.3%), behind 38.6%, 21.9% and 17.9%.
const race = [
  { roster_id: 3, label: "me", title_pct: 0.136, playoff_pct: 0.9, startable_at_pos: 2, starters_at_pos: 2 },
  { roster_id: 10, label: "favorite", title_pct: 0.386, playoff_pct: 1, startable_at_pos: 1, starters_at_pos: 2 },
  { roster_id: 12, label: "second", title_pct: 0.219, playoff_pct: 0.95, startable_at_pos: 1, starters_at_pos: 2 },
  { roster_id: 9, label: "third", title_pct: 0.179, playoff_pct: 0.9, startable_at_pos: 1, starters_at_pos: 2 },
  { roster_id: 6, label: "bubble", title_pct: 0.052, playoff_pct: 0.5, startable_at_pos: 1, starters_at_pos: 2 },
  { roster_id: 5, label: "long shot", title_pct: 0.02, playoff_pct: 0.2, startable_at_pos: 0, starters_at_pos: 2 },
];
const contenderBuyers = rankBuyers({ position: "RB", sellerRosterId: 3, seller: { title_pct: 0.136, teams: 12 }, rosters: race });
const ahead = new Set([10, 12, 9]);
check("no team ahead of a contending seller is a buyer", contenderBuyers.every((b) => !ahead.has(b.roster_id)), contenderBuyers.map((b) => b.label).join(", "));
// Both are under an average team's share, so the bigger hole leads (#196: need first, then title chance).
check("teams behind it still are, the bigger hole first", contenderBuyers.map((b) => b.roster_id).join(",") === "5,6", contenderBuyers.map((b) => b.label).join(", "));
const leaderBuyers = rankBuyers({
  position: "RB",
  sellerRosterId: 10,
  seller: { title_pct: 0.386, teams: 12 },
  rosters: race,
});
check("the league leader never sells to the team chasing it", leaderBuyers.every((b) => b.roster_id !== 12), leaderBuyers.map((b) => b.label).join(", "));
const level = rankBuyers({
  position: "RB",
  sellerRosterId: 3,
  seller: { title_pct: 0.152, teams: 12 },
  rosters: [race[0], { ...race[4], label: "level", title_pct: 0.148 }, race[5]],
});
check("a team level on printed odds (15% vs 15%) is a rival", level.every((b) => b.label !== "level"), level.map((b) => b.label).join(", "));
const sellerBuyers = rankBuyers({ position: "RB", sellerRosterId: 5, seller: { title_pct: 0.02, teams: 12 }, rosters: race });
check("a real seller still sells to the favorite", sellerBuyers[0]?.roster_id === 10, sellerBuyers.map((b) => b.label).join(", "));

console.log("\n── voices can disagree ──");
const longshotOld = { teams: 12, title_pct: 0.02, playoff_pct: 0.2, title_delta: -0.005, value_kept_by_selling: 18, roster_retained_share: 0.85 };
check("everyone sells a long shot with an old core", convene(longshotOld).consensus && convene(longshotOld).headline === "sell");
const liveYoung = { teams: 12, title_pct: 0.14, playoff_pct: 0.8, title_delta: -0.04, value_kept_by_selling: 12, roster_retained_share: 0.99 };
check("gambler pushes a live ticket", gambler(liveYoung).stance === "push");
check("strategist pushes a young contender", strategist(liveYoung).stance === "push");
const coinflip = { teams: 12, title_pct: 0.06, playoff_pct: 0.55, title_delta: -0.03, value_kept_by_selling: 20, roster_retained_share: 0.88 };
const p = convene(coinflip);
check("bubble team with an aging core splits the panel", !p.consensus, p.voices.map((v) => `${v.voice}:${v.stance}`).join(" "));
check("moneyball sells when kept value beats priced odds", moneyball(coinflip, 100).stance === "sell" || moneyball(coinflip, 100).stance === "lean_sell");
check("moneyball pushes when a title is worth more", ["push", "lean_push"].includes(moneyball(coinflip, 2000).stance));

console.log("\n── composed verdict ──");
const vArgs: Parameters<typeof buildContendOrSellVerdict>[0] = {
  sim: L,
  rosterId: 8,
  sims: 3000,
  seed: 3,
  // A fixed clock (late November, about 0.73 years to August 20): the composer has no fallback clock (#908).
  now: new Date("2026-11-25T18:00:00Z"),
  players: [
    { player_id: "old", name: "Old WR", position: "WR", age: 33, value: 35, ppg_started: 16, weeks_started: 9, replacement_ppg: 8 },
    { player_id: "young", name: "Young WR", position: "WR", age: 23, value: 80, ppg_started: 18, weeks_started: 10, replacement_ppg: 8 },
    { player_id: "rb", name: "Aging RB", position: "RB", age: 30, value: 14, ppg_started: 9, weeks_started: 6, replacement_ppg: 7 },
  ],
  buyers: (pos) =>
    L.teams.map((t) => ({ roster_id: t.roster_id, label: `T${t.roster_id}`, title_pct: 0, playoff_pct: 0, startable_at_pos: t.roster_id % 4, starters_at_pos: pos === "WR" ? 3 : 2 })),
};
const v = buildContendOrSellVerdict(vArgs);
check("verdict built", v.ok, v.ok ? "" : v.reason);
if (v.ok) {
  const V = v.verdict;
  check("young player is never in the sell package", !V.package.player_ids.includes("young"));
  check("old WR is in the sell package", V.package.player_ids.includes("old"));
  check("selling starters lowers title odds", V.package.title_delta < 0);
  // The buyer rows came in at 0% / 0%; every named buyer must carry the simulator's odds instead.
  check("buyers carry simulated odds", V.candidates[0].buyers.every((b) => b.playoff_pct > 0), V.candidates[0].buyers.map((b) => `${b.label} ${b.playoff_pct}`).join("; "));
  check("contender premium is labelled unknown", V.contender_premium.value === 0 && V.contender_premium.status === "unknown");
  check("three voices on the panel", V.panel.voices.length === 3);
  check("every cited prediction type is registered", V.provenance.prediction_types.every((id) => predictionType(id) !== undefined), V.provenance.prediction_types.filter((id) => !predictionType(id)).join(","));
}

console.log("\n── trade window (no sell advice where you cannot trade) ──");
check("best ball closes the window", !tradeWindow({ best_ball: true, trade_deadline_week: 99 }, 12).open);
check("deadline week itself is still open", tradeWindow({ best_ball: false, trade_deadline_week: 12 }, 12).open);
check("past the deadline is closed", (() => { const w = tradeWindow({ best_ball: false, trade_deadline_week: 11 }, 12); return !w.open && w.reason === "deadline_passed"; })());
check("99 means no deadline", tradeWindow({ best_ball: false, trade_deadline_week: 99 }, 17).open);
check("null deadline is open", tradeWindow({ best_ball: false, trade_deadline_week: null }, 17).open);
// #580: a redraft league past its deadline never promises offseason trading (rosters reset); dynasty and keeper do.
{
  const label = (t: "redraft" | "keeper" | "dynasty") => { const w = tradeWindow({ best_ball: false, trade_deadline_week: 12, league_type: t }, 14); return w.open ? "" : w.label; };
  check("redraft past the deadline: trades are done for the season, no offseason", /Trades are done for this season/.test(label("redraft")) && !/offseason/.test(label("redraft")), label("redraft"));
  // design-qa on #628: an eliminated redraft team has no lineup lever, so the label never points at one.
  check("redraft past-deadline label never names a lineup lever", !/lineup|lever/i.test(label("redraft")), label("redraft"));
  check("dynasty and keeper past the deadline keep the offseason line", /offseason/.test(label("dynasty")) && /offseason/.test(label("keeper")));
  // Real-league snapshot: every redraft league (777., Imaginary Football) reads its type from Sleeper settings.
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const redrafts = snap.leagues.filter((l) => leagueTypeFromSettings(l.league.settings ?? null) === "redraft" && !(l.league.settings as Record<string, unknown> | undefined)?.best_ball);
  check("real snapshot has redraft leagues to check", redrafts.length > 0, String(redrafts.length));
  for (const l of redrafts) {
    const dl = Number((l.league.settings as Record<string, unknown>).trade_deadline ?? 0);
    const w = tradeWindow({ best_ball: false, trade_deadline_week: dl, league_type: leagueTypeFromSettings(l.league.settings ?? null) }, dl + 1);
    check(`${l.league.name}: redraft past its deadline never says offseason`, w.open || !/offseason/.test(w.label), w.open ? "open" : w.label);
  }
}
{
  const closed = buildContendOrSellVerdict({ ...vArgs, tradeWindow: tradeWindow({ best_ball: true, trade_deadline_week: null }, 12) });
  check("closed window: no sell candidates", closed.ok && closed.verdict.candidates.length === 0 && closed.verdict.package.player_ids.length === 0);
  check("closed window still reports odds", closed.ok && closed.verdict.odds.title_pct >= 0 && !closed.verdict.trade_window.open);
}

console.log("\n── voice copy never contradicts or prints zeros ──");
const zeroFacts = { teams: 12, title_pct: 0.02, playoff_pct: 0.1, title_delta: -0.001, value_kept_by_selling: 0.2, roster_retained_share: 0.99 };
const mb = moneyball(zeroFacts);
check("moneyball never prints 'worth 0' or '0%'", !/worth 0\b|costs 0%|about 0 value/.test(mb.line), mb.line);
const st = strategist(zeroFacts);
check("young non-contender strategist says keep, not 'not the window' alone", st.stance === "lean_push" && /keep it/.test(st.line), st.line);
for (const share of [0.85, 0.95, 0.99]) for (const tp of [0.01, 0.3]) {
  const r2 = strategist({ ...zeroFacts, roster_retained_share: share, title_pct: tp });
  const says = /Sell|selling/.test(r2.line) && !/rather than selling/.test(r2.line);
  check(`strategist line matches stance (${share}, ${tp})`, !(says && (r2.stance === "push" || r2.stance === "lean_push")), `${r2.stance}: ${r2.line}`);
}

console.log("\n── redraft: this season only, no offseason value (design QA on #142) ──");
{
  const r = buildContendOrSellVerdict({ ...vArgs, leagueType: "redraft" });
  check("redraft verdict built", r.ok);
  if (r.ok) {
    const R = r.verdict;
    check("redraft horizon is this_season", R.horizon === "this_season");
    check("redraft: no sell candidates", R.candidates.length === 0 && R.package.player_ids.length === 0);
    check("redraft: no value kept by selling", R.package.value_kept_by_selling === 0);
    check("redraft: roster keeps all its value (nothing decays that the user owns)", R.roster_retained_share === 1);
    check("redraft: no voice leans sell", R.panel.voices.every((x) => STANCE_SCORE[x.stance] >= 0), R.panel.voices.map((x) => x.stance).join(","));
    const text = R.panel.voices.map((x) => x.line).join(" ");
    check("redraft: no offseason / August / value-drop copy", !/offseason|August|value drop|value point|loses value|next season to build/.test(text.replace("no next season", "")), text);
    check("redraft: no decay prediction type cited", !R.provenance.prediction_types.includes("offseason_value_decay@v2"));
    check("redraft: same odds as the dynasty run (season sim unchanged)", v.ok && near(R.odds.title_pct, v.verdict.odds.title_pct, 1e-9));
  }
  const dyn = buildContendOrSellVerdict({ ...vArgs, leagueType: "dynasty" });
  check("dynasty horizon is next_season and keeps the sell package", dyn.ok && dyn.verdict.horizon === "next_season" && dyn.verdict.candidates.length > 0);
  const keeper = buildContendOrSellVerdict({ ...vArgs, leagueType: "keeper" });
  check("keeper still reads offseason decay", keeper.ok && keeper.verdict.horizon === "next_season" && keeper.verdict.package.value_kept_by_selling > 0);
  // Voice cases in redraft: lost season, long shot, contender.
  const base = { teams: 12, title_delta: 0, value_kept_by_selling: 0, roster_retained_share: 1, horizon: "this_season" as const, record: "3-9" };
  const dead = convene({ ...base, title_pct: 0.001, playoff_pct: 0.005 });
  check("redraft lost season: every voice splits, headline split", dead.headline === "split" && dead.voices.every((x) => x.stance === "split"), dead.voices.map((x) => x.line).join(" | "));
  const longShot = convene({ ...base, title_pct: 0.03, playoff_pct: 0.2 });
  check("redraft long shot: lean keep, never sell", longShot.headline === "lean_push", longShot.headline);
  check("redraft lines name the record", dead.voices.every((x) => /3-9|Redraft/.test(x.line)));
  const contender = convene({ ...base, title_pct: 0.25, playoff_pct: 0.9, record: "9-3" });
  check("redraft contender: push", contender.headline === "push" || contender.headline === "lean_push", contender.headline);
  const all = [dead, longShot, contender].flatMap((p) => p.voices.map((x) => x.line));
  check("redraft lines carry no em dash", all.every((l) => !l.includes("\u2014")));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
