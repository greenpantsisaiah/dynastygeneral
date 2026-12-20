/**
 * Draft-order rule detector (src/lib/players/draft-order-rule.ts).
 *
 *   npx tsx --tsconfig tsconfig.json evals/draft-order-rule.test.ts
 *
 * Synthetic seasons cover each rule, ties, a draft that does not match,
 * thin evidence and no history. The real-league section runs the loader over
 * every league in the committed snapshot (first-season leagues have no prior
 * season) and, when the history fixture is present
 * (evals/fixtures/real-leagues/draft-order-history/, written by
 * scripts/capture-draft-order-history.ts), over Dynasty Disasters' real
 * 2025 season and the 2026 rookie draft that followed it.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  detectDraftOrderRule,
  loadDraftOrderRule,
  slotsToPriorRosters,
  bracketPlaces,
  type BracketRow,
  type DraftLike,
  type DraftOrderSource,
  type PriorRoster,
  type SeasonPair,
} from "../src/lib/players/draft-order-rule";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

// ---------------------------------------------------------------- builders

/** Roster i (1-based) is owned by user "u<i>". */
function roster(i: number, wins: number, fpts: number, ppts: number, ties = 0): PriorRoster {
  return {
    roster_id: i,
    owner_id: `u${i}`,
    settings: { wins, losses: 14 - wins - ties, ties, fpts, fpts_decimal: 0, ppts, ppts_decimal: 0 },
  };
}

/**
 * 12 teams. Record order, best to worst: 1..12 (roster 1 is best). Max points order is the
 * reverse of the middle: ppts rank is scrambled so it differs from record order.
 */
function season(): PriorRoster[] {
  const ppts = [2100, 2400, 2200, 2000, 2500, 2300, 2600, 2150, 2450, 2250, 2350, 2050];
  return Array.from({ length: 12 }, (_, k) => roster(k + 1, 12 - k, 2000 - k * 50, ppts[k]));
}

/** Playoffs: rosters 1..6 in the bracket; finish 1st = roster 3, 2nd = 1, 3rd = 2, 4th = 5, 5th = 4, 6th = 6. */
const winners: BracketRow[] = [
  { r: 1, m: 1, t1: 3, t2: 6, w: 3, l: 6 },
  { r: 1, m: 2, t1: 4, t2: 5, w: 5, l: 4 },
  { r: 2, m: 3, t1: 1, t2: 5, w: 1, l: 5 },
  { r: 2, m: 4, t1: 2, t2: 3, w: 3, l: 2 },
  { p: 5, r: 2, m: 5, t1: 6, t2: 4, w: 4, l: 6 },
  { p: 1, r: 3, m: 6, t1: 1, t2: 3, w: 3, l: 1 },
  { p: 3, r: 3, m: 7, t1: 5, t2: 2, w: 2, l: 5 },
];
/** Consolation: rosters 7..12; finish 1st = 12, 2nd = 9, 3rd = 7, 4th = 10, 5th = 8, 6th = 11. */
const losers: BracketRow[] = [
  { r: 1, m: 1, t1: 7, t2: 8, w: 7, l: 8 },
  { r: 1, m: 2, t1: 10, t2: 11, w: 10, l: 11 },
  { r: 2, m: 3, t1: 12, t2: 7, w: 12, l: 7 },
  { r: 2, m: 4, t1: 9, t2: 10, w: 9, l: 10 },
  { p: 5, r: 2, m: 5, t1: 8, t2: 11, w: 8, l: 11 },
  { p: 1, r: 3, m: 6, t1: 12, t2: 9, w: 12, l: 9 },
  { p: 3, r: 3, m: 7, t1: 7, t2: 10, w: 7, l: 10 },
];

/** A draft whose slots 1..12 go to the given rosters, in order. */
function draftFor(order: number[], over: Partial<DraftLike> = {}): DraftLike {
  const draft_order: Record<string, number> = {};
  order.forEach((rid, i) => (draft_order[`u${rid}`] = i + 1));
  return { season: "2026", type: "linear", status: "complete", draft_order, ...over };
}

function pair(order: number[], over: Partial<DraftLike> = {}, rosters = season()): SeasonPair {
  return {
    prior: { season: "2025", rosters, winners_bracket: winners, losers_bracket: losers, playoff_teams: 6 },
    draft: draftFor(order, over),
  };
}

// Non-playoff teams are rosters 7..12. Slot order for the bottom six, worst record first, is 12..7.
const BOTTOM_BY_RECORD = [12, 11, 10, 9, 8, 7];
// Playoff teams worst finish first: 6, 4, 5, 2, 1, 3 (6th..1st).
const TOP_BY_FINISH = [6, 4, 5, 2, 1, 3];
// Playoff teams by record, worst first: 6..1.
const TOP_BY_RECORD = [6, 5, 4, 3, 2, 1];

console.log("rule detection (synthetic seasons)");
{
  const r = detectDraftOrderRule({ pairs: [pair([...BOTTOM_BY_RECORD, ...TOP_BY_RECORD])] });
  check("reverse record, playoff teams also by record", r.rule === "reverse_record" && r.basis === "detected" && r.matched_slots === 12, JSON.stringify(r));
  check("reports the season and slot counts", r.season === "2025" && r.total_slots === 12);
}
{
  const r = detectDraftOrderRule({ pairs: [pair([...BOTTOM_BY_RECORD, ...TOP_BY_FINISH])] });
  check("non-playoff by record, playoff teams by finish", r.rule === "playoff_finish" && r.basis === "detected", JSON.stringify(r));
}
{
  // Max points potential, lowest first, all 12 teams.
  const rs = season();
  const order = [...rs].sort((a, b) => (a.settings!.ppts as number) - (b.settings!.ppts as number)).map((x) => x.roster_id);
  const r = detectDraftOrderRule({ pairs: [pair(order)] });
  check("max points, lowest potential first", r.rule === "max_points" && r.basis === "detected", JSON.stringify(r));
}
{
  // Consolation winner (12) picks first, then 9, 7, 10, 8, 11; playoff teams by finish.
  const r = detectDraftOrderRule({ pairs: [pair([12, 9, 7, 10, 8, 11, ...TOP_BY_FINISH])] });
  check("toilet bowl, consolation winner first", r.rule === "toilet_bowl" && r.toilet_bowl_order === "winner_first", JSON.stringify(r));
}
{
  const r = detectDraftOrderRule({ pairs: [pair([11, 8, 10, 7, 9, 12, ...TOP_BY_FINISH])] });
  check("toilet bowl, consolation loser first", r.rule === "toilet_bowl" && r.toilet_bowl_order === "loser_first", JSON.stringify(r));
}
{
  // A draft nobody explains (lottery): shuffled bottom six.
  const r = detectDraftOrderRule({ pairs: [pair([9, 12, 7, 11, 8, 10, ...TOP_BY_RECORD])] });
  check("a lottery-like order matches no rule", r.rule === "unknown" && r.basis === "no_match", JSON.stringify(r));
}

console.log("ties");
{
  // Rosters 11 and 12 level on record and points: either may hold slot 1.
  const rs = season();
  rs[10] = roster(11, 1, 1400, 2350);
  rs[11] = roster(12, 1, 1400, 2050);
  for (const order of [[12, 11], [11, 12]]) {
    const r = detectDraftOrderRule({ pairs: [pair([...order, 10, 9, 8, 7, ...TOP_BY_RECORD], {}, rs)] });
    check(`exact tie on record and points accepts ${order.join(",")} first`, r.rule === "reverse_record" || r.rule === "max_points" ? true : false, JSON.stringify(r));
  }
  // Level on record, points for breaks it.
  const rs2 = season();
  rs2[10] = roster(11, 1, 1500, 2350);
  rs2[11] = roster(12, 1, 1400, 2050);
  const ok = detectDraftOrderRule({ pairs: [pair([12, 11, 10, 9, 8, 7, ...TOP_BY_RECORD], {}, rs2)] });
  const bad = detectDraftOrderRule({ pairs: [pair([11, 12, 10, 9, 8, 7, ...TOP_BY_RECORD], {}, rs2)] });
  check("a record tie is broken by points for", ok.rule === "reverse_record" && bad.rule !== "reverse_record", `${ok.rule} / ${bad.rule}`);
  // Ties count as half a win.
  const rs3 = season();
  rs3[11] = roster(12, 0, 1000, 2050, 3); // 0-11-3: 1.5 wins of 14
  rs3[10] = roster(11, 1, 1010, 2350, 0); // 1-13: 1 win of 14, so worse than 12 only if a tie is half a win
  const half = detectDraftOrderRule({ pairs: [pair([11, 12, 10, 9, 8, 7, ...TOP_BY_RECORD], {}, rs3)] });
  const halfWrong = detectDraftOrderRule({ pairs: [pair([12, 11, 10, 9, 8, 7, ...TOP_BY_RECORD], {}, rs3)] });
  check("a tie counts as half a win", half.rule === "reverse_record" && halfWrong.rule !== "reverse_record", `${half.rule} / ${halfWrong.rule}`);
  // Exact tie between rules: identical orders return the most specific rule and say so.
  const same = season().map((r, i) => roster(r.roster_id, 12 - i, 2000 - i * 50, 3000 - i * 50));
  const tie = detectDraftOrderRule({ pairs: [pair([...BOTTOM_BY_RECORD, ...TOP_BY_RECORD], {}, same)] });
  check("rules that match equally return the most specific and record the tie", tie.basis === "detected_tie" && tie.rule === "max_points" && (tie.tied_with ?? []).includes("reverse_record"), JSON.stringify(tie));
}

console.log("unusable history");
{
  check("no pairs is no_history", (() => { const r = detectDraftOrderRule({ pairs: [] }); return r.rule === "unknown" && r.basis === "no_history"; })());
  const base = [...BOTTOM_BY_RECORD, ...TOP_BY_RECORD];
  for (const [label, over] of [
    ["an unfinished draft", { status: "drafting" }],
    ["an auction draft", { type: "auction" }],
    ["a draft two seasons on", { season: "2027" }],
  ] as Array<[string, Partial<DraftLike>]>) {
    const r = detectDraftOrderRule({ pairs: [pair(base, over)] });
    check(`${label} is not used`, r.basis === "no_history", JSON.stringify(r));
  }
  const noOrder = pair(base);
  noOrder.draft.draft_order = null;
  check("a draft with no order is not used", detectDraftOrderRule({ pairs: [noOrder] }).basis === "no_history");
  // Owners changed: only 3 of 12 draft users map to the prior season.
  const strangers = pair(base);
  strangers.draft.draft_order = Object.fromEntries(Object.entries(strangers.draft.draft_order!).map(([u, s], i) => [i < 3 ? u : `new${i}`, s]));
  check("a draft whose owners cannot be mapped is not used", detectDraftOrderRule({ pairs: [strangers] }).basis === "no_history");
  // Thin evidence: 11 of 12 teams made the playoffs.
  const thin = pair(base);
  thin.prior.winners_bracket = [{ r: 1, m: 1, t1: 1, t2: 2 }, { r: 1, m: 2, t1: 3, t2: 4 }, { r: 1, m: 3, t1: 5, t2: 6 }, { r: 1, m: 4, t1: 7, t2: 8 }, { r: 1, m: 5, t1: 9, t2: 10 }, { r: 1, m: 6, t1: 11, t2: 11 }, { p: 1, r: 2, m: 7, t1: 1, t2: 3, w: 1, l: 3 }];
  const tr = detectDraftOrderRule({ pairs: [thin] });
  check("one non-playoff team is too little to call", tr.rule === "unknown" && tr.basis === "no_match" && !!tr.note, JSON.stringify(tr));
  // Falls back to an older season when the newest has no usable draft.
  const older = pair(base);
  const r = detectDraftOrderRule({ pairs: [pair(base, { status: "pre_draft" }), older] });
  check("skips an unusable season and uses an older one", r.rule === "reverse_record", JSON.stringify(r));
}

console.log("slot mapping and brackets");
{
  const p = pair([...BOTTOM_BY_RECORD, ...TOP_BY_RECORD]);
  const m = slotsToPriorRosters(p);
  check("draft_order maps every slot to a prior roster", m.size === 12 && m.get(1) === 12 && m.get(12) === 1);
  // slot_to_roster_id path, owner mapped through the draft league's rosters.
  const viaSlots: SeasonPair = { ...p, draft: { ...p.draft, draft_order: null, slot_to_roster_id: { "1": 5, "2": 6 } }, draft_rosters: [{ roster_id: 5, owner_id: "u9" }, { roster_id: 6, owner_id: "u3" }] };
  const m2 = slotsToPriorRosters(viaSlots);
  check("slot_to_roster_id maps through owners", m2.get(1) === 9 && m2.get(2) === 3);
  // Co-owner counts.
  const co = pair([...BOTTOM_BY_RECORD, ...TOP_BY_RECORD]);
  co.prior.rosters[11] = { ...co.prior.rosters[11], owner_id: "someone", co_owners: ["u12"] };
  check("a co-owner maps to the roster", slotsToPriorRosters(co).get(1) === 12);
  const places = bracketPlaces(winners);
  check("bracket places: champion 1, runner-up 2, third 3", places.get(3) === 1 && places.get(1) === 2 && places.get(2) === 3 && places.get(5) === 4);
}

console.log("traded picks do not move slots (real Dynasty Disasters draft)");
{
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const dd = snap.leagues.find((l) => l.league.name === "Dynasty Disasters");
  const draft = dd?.drafts[0] as unknown as DraftLike | undefined;
  const tradedR1 = (dd?.traded_picks ?? []).filter((t) => t.season === "2026" && t.round === 1 && t.roster_id !== t.owner_id).length;
  if (dd && draft) {
    const rosters = dd.rosters as unknown as PriorRoster[];
    const m = slotsToPriorRosters({ prior: { season: "2025", rosters, winners_bracket: [], losers_bracket: [] }, draft });
    const picks = (dd.draft_picks[(dd.drafts[0] as { draft_id: string }).draft_id] ?? []).filter((p) => p.round === 1);
    // A traded slot: the pick was made by another roster than the slot's original owner.
    const traded = picks.filter((p) => m.get(Number(p.draft_slot)) !== p.roster_id).length;
    check("round-1 picks were traded in this league", tradedR1 > 0 && traded > 0, `${tradedR1} traded, ${traded} slots made by a new owner`);
    check("draft_order still names the original owner of every slot", m.size === rosters.length);
  } else check("snapshot has Dynasty Disasters", false);
}

async function main() {
console.log("loader");
{
  const league = (id: string, season: string, prev: string | null) => ({ league_id: id, season, previous_league_id: prev, settings: { playoff_teams: 6 } });
  const base = [...BOTTOM_BY_RECORD, ...TOP_BY_RECORD];
  const src: DraftOrderSource = {
    getLeague: async (id) => ({ L26: league("L26", "2026", "L25"), L25: league("L25", "2025", "L24"), L24: league("L24", "2024", null), SOLO: league("SOLO", "2026", null) } as Record<string, ReturnType<typeof league>>)[id] ?? null,
    getRosters: async () => season(),
    // The 2026 league's draft is unfinished; the 2025 league's draft followed the 2024 season.
    getLeagueDrafts: async (id) => (id === "L26" ? [draftFor(base, { status: "pre_draft" })] : id === "L25" ? [draftFor(base, { season: "2025" })] : []),
    getWinnersBracket: async () => winners,
    getLosersBracket: async () => losers,
  };
  const first = await loadDraftOrderRule({ leagueId: "SOLO", source: src });
  check("a league with no prior season is unknown / no_history", first.rule === "unknown" && first.basis === "no_history");
  const walked = await loadDraftOrderRule({ leagueId: "L26", source: src });
  check("walks back past an unusable draft to the one that finished", walked.rule === "reverse_record" && walked.season === "2024", JSON.stringify(walked));
  const errs: unknown[][] = [];
  const origErr = console.error;
  console.error = (...a: unknown[]) => { errs.push(a); };
  const missing = await loadDraftOrderRule({ leagueId: "NOPE", source: src });
  const boom = await loadDraftOrderRule({ leagueId: "L26", source: { ...src, getRosters: async () => { throw new Error("sleeper down"); } } });
  console.error = origErr;
  check("a missing league is no_history and logs the tag", missing.basis === "no_history" && errs.some((e) => String(e[0]).startsWith("[draft-order-rule")));
  check("a fetch failure is no_history, logs message and stack", boom.basis === "no_history" && errs.some((e) => String(e[1] ?? e[0]).includes("sleeper down") || String(e[2] ?? "").includes("sleeper down")));
}

console.log("real leagues (committed snapshot)");
{
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const histFile = join(__dirname, "fixtures/real-leagues/draft-order-history/izzydabomb.json");
  type Step = { league_id: string; league: Record<string, unknown>; rosters: PriorRoster[]; drafts: DraftLike[]; winners_bracket: BracketRow[]; losers_bracket: BracketRow[] };
  const hist: { steps: Step[] } | null = existsSync(histFile) ? JSON.parse(readFileSync(histFile, "utf8")) : null;
  const byId = new Map<string, Step>();
  for (const s of hist?.steps ?? []) byId.set(s.league_id, s);
  const leagueRows = new Map<string, Record<string, unknown>>();
  for (const s of hist?.steps ?? []) leagueRows.set(s.league_id, s.league);
  for (const l of snap.leagues) leagueRows.set(l.league.league_id, l.league);
  const src: DraftOrderSource = {
    getLeague: async (id) => (leagueRows.get(id) as ReturnType<DraftOrderSource["getLeague"]> extends Promise<infer R> ? R : never) ?? null,
    getRosters: async (id) => (snap.leagues.find((l) => l.league.league_id === id)?.rosters as unknown as PriorRoster[]) ?? byId.get(id)?.rosters ?? [],
    getLeagueDrafts: async (id) => (snap.leagues.find((l) => l.league.league_id === id)?.drafts as unknown as DraftLike[]) ?? byId.get(id)?.drafts ?? [],
    getWinnersBracket: async (id) => byId.get(id)?.winners_bracket ?? [],
    getLosersBracket: async (id) => byId.get(id)?.losers_bracket ?? [],
  };
  for (const l of snap.leagues) {
    const hasPrev = !!l.league.previous_league_id;
    if (hasPrev && !hist) {
      console.log(`  - ${l.league.name}: has a prior season; history fixture not captured yet, skipped`);
      continue;
    }
    const r = await loadDraftOrderRule({ leagueId: l.league.league_id, source: src });
    console.log(`  . ${l.league.name}: ${r.rule} / ${r.basis}${r.matched_slots != null ? ` (${r.matched_slots}/${r.total_slots}, ${r.season})` : ""}`);
    if (!hasPrev) check(`${l.league.name}: first season reads unknown / no_history`, r.rule === "unknown" && r.basis === "no_history");
    else check(`${l.league.name}: prior season and rookie draft were read`, r.basis !== "no_history", JSON.stringify(r));
  }
}

}

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exit(1);
});
