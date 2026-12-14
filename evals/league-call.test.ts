/**
 * league_call reasons (app-only per-league call on /home). Each reason must
 * name the gate that actually kept the league from a trade card, with
 * counts read from the panel, never a fixed phrase (reviewer, PR #141).
 * Run: npm run test:league-call
 */

import { buildTradeDeskModel, STANCE_LABEL, type DeskLeague } from "../src/lib/email/trade-desk/model";
import { factlessLine } from "../src/lib/copy/actionable";
import { buildDecisionItems, type LeagueCallItem } from "../src/lib/decisions/items";
import { convene, holdDissentLine, type Stance } from "../src/lib/strategy/verdict/voices";
import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

const panel = (stances: Stance[], headline: Stance) => ({
  voices: (["moneyball", "gambler", "strategist"] as const).map((voice, i) => ({ voice, stance: stances[i], line: `${voice} line.` })),
  consensus: new Set(stances).size === 1,
  balance: 0,
  headline,
});
const fairAsk = { fair: { player_id: "pick:2027:1:0", kind: "pick", name: "2027 1st", position: "PICK", value: 40 }, floor: null, great: null, target_value: 40 };
const shortBuyer = { label: "pmac", startable_at_pos: 1, starters_at_pos: 2, ask: fairAsk };
const shortNoAsk = { label: "bare", startable_at_pos: 1, starters_at_pos: 2, ask: null };
const deepBuyer = { label: "deep", startable_at_pos: 4, starters_at_pos: 2 };
const cand = (o: { stances: Stance[]; buyers?: unknown[]; value_now?: number; value_lost?: number }) => ({
  player: { player_id: "p1", name: "Saquon Barkley", position: "RB", age: 29, value: 40, ppg_started: 15 },
  decay: { value_now: o.value_now ?? 40, value_lost: o.value_lost ?? 8 },
  buyers: o.buyers ?? [shortBuyer],
  panel: panel(o.stances, "sell"),
});
function league(head: Stance, stances: Stance[], candidates: unknown[]): DeskLeague {
  return {
    leagueId: "L",
    leagueName: "Test League",
    kind: "dynasty",
    week: null,
    verdict: {
      odds: { playoff_pct: 0.5, title_pct: 0.1 },
      league: { teams: 12, fair_title_share: 1 / 12, rank_by_title_odds: 6 },
      candidates,
      trade_window: { open: true, deadline_week: 13 },
      panel: panel(stances, head),
    } as unknown as DeskLeague["verdict"],
  };
}
function call(l: DeskLeague): LeagueCallItem | undefined {
  const model = buildTradeDeskModel({ ownerName: "x", tier: "pro", resultsWeek: 11, leagues: [l] });
  return buildDecisionItems({ model, season: "2026" }).items.find((i): i is LeagueCallItem => i.kind === "league_call");
}

console.log("\nKeep branch counts the sellers");
const k0 = call(league("push", ["push", "push", "lean_push"], []));
check("0 sellers: 'none would sell'", !!k0?.reason.includes("3 of 3 analysts lean keep; none would sell"), k0?.reason);
const k1 = call(league("lean_push", ["push", "push", "lean_sell"], []));
check("1 seller: 'would sell but is outvoted'", !!k1?.reason.includes("2 of 3 analysts lean keep; 1 would sell but is outvoted"), k1?.reason);
check("never claims 'a starter'", !k0?.reason.includes("starter") && !k1?.reason.includes("starter"));

console.log("\nSell branch names the gate that failed");
const s0 = call(league("lean_sell", ["lean_sell", "sell", "push"], [cand({ stances: ["push", "push", "push"] })]));
check("fallback candidate with 0 sell voices says 'None'", !!s0?.reason.startsWith("None of the three analysts would sell Saquon Barkley"), s0?.reason);
const s1 = call(league("lean_sell", ["lean_sell", "sell", "push"], [cand({ stances: ["sell", "push", "push"] })]));
check("1 sell voice says 'Only one'", !!s1?.reason.startsWith("Only one of the three analysts would sell"), s1?.reason);
const sb = call(league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"], buyers: [deepBuyer] })]));
check("no short buyer names the position", !!sb?.reason.startsWith("No team is short at RB"), sb?.reason);
const sv = call(league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"], value_now: 0.3 })]));
check("value_now under 1 says the player is worth too little", !!sv?.reason.includes("worth under 1 value point"), sv?.reason);
const sl = call(league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"], value_lost: 1 })]));
check("small offseason drop names the floor", !!sl?.reason.includes("avoids about 1 value point of offseason drop, under the 3 it takes"), sl?.reason);
const na = call(league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"], buyers: [shortNoAsk] })]));
check("short buyer with no fair return says there is nothing concrete to ask for", !!na?.reason.includes("nothing concrete to ask for"), na?.reason);
// Past the trade-by time cardFor drops the card first; the reason must say
// that, not fall through to the drop-size gate with a false number
// (design-qa, PR #161: Europa read "avoids under 3 value points" after the
// email said a 4-point drop).
{
  const l = league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"] })]);
  const model = buildTradeDeskModel({ ownerName: "x", tier: "pro", resultsWeek: 11, leagues: [l], seasonStartDate: "2026-09-09", now: new Date("2026-12-07T19:16:00Z") });
  const pc = buildDecisionItems({ model, season: "2026" }).items.find((i): i is LeagueCallItem => i.kind === "league_call");
  check("past trade-by: no trade card", model.cards.length === 0);
  check("past trade-by: reason names the closed window", !!pc?.reason.includes("Mon Dec 7, 12:00 PM CT, has passed"), pc?.reason);
  check("past trade-by: no drop-size reason", !!pc && !/value point/.test(pc.reason), pc?.reason);
  const l2 = league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"], buyers: [deepBuyer] })]);
  const m2 = buildTradeDeskModel({ ownerName: "x", tier: "pro", resultsWeek: 11, leagues: [l2], seasonStartDate: "2026-09-09", now: new Date("2026-12-07T19:16:00Z") });
  const pc2 = buildDecisionItems({ model: m2, season: "2026" }).items.find((i): i is LeagueCallItem => i.kind === "league_call");
  check("past trade-by, no card anyway: keeps its own reason", !!pc2?.reason.startsWith("No team is short at RB") && !pc2.reason.includes("has passed"), pc2?.reason);
}
const ok = call(league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"] })]));
check("a sale that clears every gate becomes a trade card, not a call", ok === undefined);

console.log("\nRedraft reads this season only");
const rd = (head: Stance, stances: Stance[]) => {
  const l = league(head, stances, []);
  l.kind = "redraft";
  (l.verdict as unknown as { horizon: string }).horizon = "this_season";
  return call(l);
};
const rLive = rd("lean_push", ["lean_push", "push", "push"]);
check("redraft live team: a hold with its numbers, never a slogan", !!rLive && /^No trade needed this week: (\d+%|>98%|<2%) playoffs, (\d+%|>98%|<2%) to win the league\.$/.test(rLive.title), rLive?.title);
check("redraft live team: a hold is not a decision card", rLive?.actionable === false);
check("redraft reason says a sale banks nothing, no offseason copy", !!rLive?.reason.includes("a sale banks nothing") && !/offseason|August|value point/.test(rLive?.reason ?? ""), rLive?.reason);
const rDead = rd("split", ["split", "split", "split"]);
check("redraft lost season says so", rDead?.title === "No trade: the season is over, and redraft rosters reset.", rDead?.title);
// Lint (issue #228, Isaiah's voice rule): every league call either names a move
// or says "no change, because X"; never "Play to win" or a bare stance as the title.
{
  const all: Array<LeagueCallItem | undefined> = [rLive, rDead, rd("push", ["push", "push", "push"]), rd("lean_push", ["lean_push", "lean_push", "split"])];
  for (const head of ["sell", "lean_sell", "split", "lean_push", "push"] as Stance[]) all.push(call(league(head, [head, head, head], [])));
  for (const c of all.filter((x): x is LeagueCallItem => !!x)) {
    check(`call title has a fact, move or hold: "${c.title}"`, factlessLine(c.title) === null && !/play to win|ride it/i.test(`${c.title} ${c.reason}`) && !Object.values(STANCE_LABEL).includes(c.title.replace(/\.$/, "")), c.title);
    check(`call is a hold, not a decision card: "${c.title}"`, c.actionable !== true);
  }
}

// Issue #226: a hold never prints an order. A sell-side league call is a
// hold (a sale that clears every gate is a trade card), so its chip is Hold,
// no voice label says "now", and the reason names what would flip it.
console.log("\nA hold never prints an order (issue #226)");
const NOW = /\bnow\b/i;
// An order is a sentence or clause that opens on one of these verbs
// (design-qa on #499: "A long shot; cash the chips." under a Hold chip).
const ORDER_VERBS = /^(sell|cash|trade|move|shop|start|lean|dump|flip|offer)\b/i;
/** The clauses of a voice line that open on an order verb, or say "now". */
function orders(line: string): string[] {
  const clauses = line.split(/[.;:!?]\s+|,\s+(?:so|and|but)\s+/).map((x) => x.trim()).filter(Boolean);
  return clauses.filter((x) => ORDER_VERBS.test(x) || NOW.test(x));
}
function holdContract(c: LeagueCallItem | undefined, label: string) {
  if (!c) return check(`${label}: has a league call`, false);
  const sellLean = c.voices.some((v) => v.stance === "sell" || v.stance === "lean_sell");
  const sellSide = c.stance === "sell" || c.stance === "lean_sell";
  if (sellSide) {
    check(`${label}: chip is the verdict (Hold), not the lean`, c.stance_label === "Hold", c.stance_label);
    check(`${label}: reason names what would flip it`, /It becomes a move|The next brief reprices it/.test(c.reason), c.reason);
  }
  if (sellSide || sellLean) {
    const bad = c.voices.filter((v) => NOW.test(v.stance_label));
    check(`${label}: no voice verdict says "now"`, bad.length === 0, bad.map((v) => v.stance_label).join(", "));
  }
  // Every league call is a hold, so no sell-side voice SENTENCE gives an
  // order either, whatever the call's headline.
  const ordered = c.voices.filter((v) => v.stance === "sell" || v.stance === "lean_sell").flatMap((v) => orders(v.line).map((o) => `${v.voice}: "${o}"`));
  check(`${label}: no sell-side voice sentence is an order`, ordered.length === 0, ordered.join(" | "));
  check(`${label}: never says the trade window closed while trades are open`, !/window has closed/.test(c.title), c.title);
}
for (const [name, c] of [["0 sell voices", s0], ["1 sell voice", s1], ["no short buyer", sb], ["worth too little", sv], ["small drop", sl], ["no fair return", na]] as const) holdContract(c, name);
{
  const l = league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"] })]);
  const model = buildTradeDeskModel({ ownerName: "x", tier: "pro", resultsWeek: 11, leagues: [l], seasonStartDate: "2026-09-09", now: new Date("2026-12-07T19:16:00Z") });
  const pc = buildDecisionItems({ model, season: "2026" }).items.find((i): i is LeagueCallItem => i.kind === "league_call");
  holdContract(pc, "past trade-by");
  check("past trade-by: names the trade-by time, not a closed window", !!pc?.title.includes("safe trade-by time has passed"), pc?.title);
  // Item 4: a move keeps its voices.
  const live = buildTradeDeskModel({ ownerName: "x", tier: "pro", resultsWeek: 11, leagues: [league("sell", ["sell", "sell", "push"], [cand({ stances: ["sell", "sell", "push"] })])] });
  const card = buildDecisionItems({ model: live, season: "2026" }).items.find((i) => i.kind === "trade") as { voices?: Array<{ stance_label: string }> } | undefined;
  check("a move (trade card) keeps its voices unchanged", !!card?.voices?.some((v) => v.stance_label === STANCE_LABEL.sell), JSON.stringify(card?.voices?.map((v) => v.stance_label)));
}

// Every sell-side sentence the three voice builders can print, rephrased for
// a hold, states a lean and never an order (so a new sell sentence without a
// rephrase pair in voices.ts fails here).
{
  console.log("\nEvery sell-side voice line under a hold states a lean (design-qa on #499)");
  const ctxs = [undefined, { player: "Jordan Mason", record: "0-12" }];
  const seen = new Set<string>();
  const left: string[] = [];
  for (const teams of [10, 12, 14])
    for (const title_pct of [0.004, 0.02, 0.04, 0.06, 0.09, 0.15])
      for (const retained of [0.8, 0.9, 0.95, 0.99])
        for (const kept of [0, 2, 8, 20])
          for (const title_delta of [0, -0.005, -0.03])
            for (const ctx of ctxs) {
              const f = { teams, title_pct, playoff_pct: title_pct * 3, title_delta, value_kept_by_selling: kept, roster_retained_share: retained };
              for (const v of convene(f, undefined, ctx).voices) {
                if (v.stance !== "sell" && v.stance !== "lean_sell") continue;
                const line = holdDissentLine(v);
                if (seen.has(line)) continue;
                seen.add(line);
                const o = orders(line);
                if (o.length) left.push(`${v.voice} ${v.stance}: "${line}"`);
              }
            }
  check("grid exercised sell-side lines from every voice", seen.size >= 6, `${seen.size}`);
  check("no rephrased sell-side line gives an order", left.length === 0, left.join("\n  "));
  check("the Gambler's long shot reads as a lean", holdDissentLine({ stance: "sell", line: "Chance to win the league under 2% against an average team's 8%. A long shot; cash the chips." }).endsWith("A long shot; the chips are worth cashing at a fair price."));
}

async function realLeague() {
  console.log("\nReal-league snapshot: every hold keeps the contract, at the capture and inside Dynasty Disasters' deadline week");
  const ow = console.warn;
  const oe = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  let calls = 0;
  let sellHolds = 0;
  const lines: string[] = [];
  try {
    for (const username of listRealLeagueSnapshots()) {
      const snap = loadRealLeagueSnapshot(username, { allowStale: true });
      const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
      if (nfl.season_type !== "regular") continue;
      const restore = installSnapshotFetch(snap);
      try {
        // The capture, and Wednesday of the next week (Dynasty Disasters'
        // week-14 deadline is Thu Dec 10, 7:15 PM CT).
        for (const at of [new Date(snap.captured_at), new Date(new Date(snap.captured_at).getTime() + 6 * 86400000)]) {
          const inputs = await loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now: at, logTag: "league-call" });
          const d = composeWeekDecisions({ inputs, ownerName: "x", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now: at, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
          for (const c of d.items.filter((i): i is LeagueCallItem => i.kind === "league_call")) {
            calls++;
            if (c.stance === "sell" || c.stance === "lean_sell") sellHolds++;
            const before = failed;
            holdContract(c, `${c.league_name.trim()} @ ${at.toISOString().slice(0, 10)}`);
            if (failed > before) lines.push(c.title);
          }
        }
      } finally {
        restore();
      }
    }
  } finally {
    console.warn = ow;
    console.error = oe;
  }
  check("real-league league calls rendered", calls >= 8, `${calls}`);
  check("at least one real sell-side hold exercised (Dynasty Disasters)", sellHolds >= 1, `${sellHolds}`);
}

realLeague().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
});
