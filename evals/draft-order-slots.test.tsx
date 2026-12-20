/**
 * Projected rookie-draft slots follow the league's own draft-order rule (#786).
 *
 *   npx tsx --tsconfig tsconfig.json evals/draft-order-slots.test.tsx
 *
 * Isaiah's Dynasty Disasters orders its rookie draft by max points, not record
 * (`loadDraftOrderRule` reproduces all 11 non-playoff slots of its 2025 draft
 * that way). The plan card read "By current standings, your 2027 1sts project
 * 1.02 to 1.04 (from Mt. St. Henry's Terrors, 4-10)": by max points that pick
 * lands 1.05. Checks that:
 *   - `projectedDraftSlots` orders by max points when told to, and by record
 *     otherwise or when any roster lacks max points (the label never lies);
 *   - on the committed real-league snapshot every surface built on
 *     `buildLeagueContext` reads the same rule: the brief's plan card (league
 *     page and email), the league scout's offseason draft list, and Coach's
 *     `holds_your_picks`, each labelled "by max points so far";
 *   - leagues with no detected rule keep record order and "by current standings".
 */

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { draftSlotBasisFor, projectedDraftSlots, slotBasisWords, slotLabel } from "../src/lib/players/future-picks";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";
const MT_ST_HENRYS = 4;
const CHRIS = 9;

async function main() {
  console.log("1. The projection rule");
  const r = (id: number, w: number, l: number, mp?: number | null) => ({ roster_id: id, wins: w, losses: l, ties: 0, max_points: mp });
  const four = [r(1, 4, 10, 1900), r(2, 2, 12, 2100), r(3, 9, 5, 1700), r(4, 10, 4, 2000)];
  const byRecord = projectedDraftSlots(four)!;
  const byMax = projectedDraftSlots(four, "max_points")!;
  check("record order: worst record first", [2, 1, 3, 4].every((id, i) => byRecord.get(id)!.lo === i + 1));
  check("max-points order: lowest max points first", [3, 1, 4, 2].every((id, i) => byMax.get(id)!.lo === i + 1), [...byMax].map(([k, v]) => `${k}:${v.lo}`).join(" "));
  check("level max points share a range", projectedDraftSlots([r(1, 1, 1, 50), r(2, 1, 1, 50), r(3, 1, 1, 60)], "max_points")!.get(2)!.hi === 2);
  check("a roster without max points falls back to record", projectedDraftSlots([r(1, 4, 10, 1900), r(2, 2, 12, null)], "max_points")!.get(2)!.lo === 1);
  check("basis is max points only when the rule is max points", draftSlotBasisFor({ draft_order: { rule: "max_points" }, rosters: four }) === "max_points" && draftSlotBasisFor({ draft_order: { rule: "unknown" }, rosters: four }) === "record" && draftSlotBasisFor({ rosters: four }) === "record");
  check("basis falls back to record when a roster lacks max points", draftSlotBasisFor({ draft_order: { rule: "max_points" }, rosters: [...four, r(5, 1, 1, null)] }) === "record");
  check("label words", slotBasisWords("record") === "by current standings" && slotBasisWords("record", { final: true }) === "by final record" && slotBasisWords("max_points") === "by max points so far" && slotBasisWords("max_points", { final: true }) === "by final max points");

  console.log("\n2. Isaiah's Dynasty Disasters on the real-league snapshot");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const errors: string[] = [];
  console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(String).join(" ").slice(0, 200));
  console.log = () => {};
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { OffseasonCard } = await import("../src/components/scout/league-scout-view");
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  let brief: Awaited<ReturnType<typeof buildBriefLeagues>>;
  let scout: Awaited<ReturnType<typeof loadLeagueScout>>;
  let coach: Awaited<ReturnType<typeof buildCoachPrompt>>;
  try {
    brief = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval-draft-order", now });
    scout = await loadLeagueScout({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now, leagueId: DYNASTY_DISASTERS });
    coach = await buildCoachPrompt({ leagueId: DYNASTY_DISASTERS, username: "izzydabomb", message: "Who holds my 1st?", activePlays: [], companionBeat: null, userId: "anonymous-dev" });
  } finally {
    Object.assign(console, quiet);
  }
  check("no [draft-order-rule] fetch errors in replay", !errors.some((e) => e.includes("[draft-order-rule")), errors.filter((e) => e.includes("draft-order")).join(" | "));

  // Max points per roster straight from the captured Sleeper rosters, the fact the rule reads.
  const raw = snap.leagues.find((l) => l.league.league_id === DYNASTY_DISASTERS)!;
  const mp = (x: Record<string, unknown>) => {
    const s = (x.settings ?? {}) as Record<string, number>;
    return (s.ppts ?? 0) + (s.ppts_decimal ?? 0) / 100;
  };
  const lowerThanHenrys = raw.rosters.filter((x) => mp(x) < mp(raw.rosters.find((y) => y.roster_id === MT_ST_HENRYS)!)).length;
  check("Mt. St. Henry's has 4 teams below it on max points (so its 1st projects 1.05)", lowerThanHenrys === 4, String(lowerThanHenrys));

  const dd = brief.leagues.find((l) => l.leagueId === DYNASTY_DISASTERS)!;
  check("Dynasty Disasters plan reads the max-points basis", dd.plan?.slotBasis === "max_points", dd.plan?.slotBasis);
  const henrys = dd.plan?.nextFirsts.find((f) => f.from?.startsWith("Mt. St. Henry"));
  check("Mt. St. Henry's 1st projects 1.05", !!henrys && slotLabel(henrys.slot) === "1.05", henrys ? slotLabel(henrys.slot) : "missing");
  check("its standing is printed in max points, not a record", !!henrys && /^[\d,]+\.\d max points$/.test(henrys.standing), henrys?.standing);
  const card = planCardFor(dd, dd.plan!, ns.season_start_date ?? null, null, false, { now });
  check("plan card slot line says by max points so far and 1.05", !!card.pickSlots && card.pickSlots.startsWith("By max points so far") && card.pickSlots.includes("1.05 (from Mt. St. Henry"), card.pickSlots ?? "none");
  check("plan card slot line never says by current standings here", !(card.pickSlots ?? "").includes("current standings"));

  // #845: the leak line names the traded own 1st's projected slot, on the league's basis.
  const leak = dd.plan!.leaks.find((l) => l.season === dd.plan!.ownNextFirst?.season);
  check("Dynasty Disasters: your own next 1st is traded (the leak)", !!leak && dd.plan!.ownNextFirst?.slot != null, leak?.holder);
  const wantSlot = dd.plan!.ownNextFirst?.slot ? slotLabel(dd.plan!.ownNextFirst.slot) : "?";
  check("the own pick projects 1.01 by max points (0-14, fewest points)", wantSlot === "1.01", wantSlot);
  check("leak line names the slot and the basis", (card.verdictLine ?? "").includes(`your own ${leak?.season} 1st, the projected ${wantSlot} by max points so far. ${leak?.holder} has it.`), card.verdictLine ?? "none");
  check("leak line nests no parentheses", !/\([^()]*\([^()]*\)[^()]*\)/.test(card.verdictLine ?? ""), card.verdictLine ?? "");
  check("leak line has no record wording here", !/current standings/.test(card.verdictLine ?? ""), card.verdictLine ?? "");
  for (const l of brief.leagues.filter((x) => x.plan && x.leagueId !== DYNASTY_DISASTERS)) {
    check(`${l.leagueName.trim()}: no detected max-points rule, record basis`, l.plan!.slotBasis === "record", l.plan!.slotBasis);
    const c = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, false, { now });
    if (c.pickSlots) check(`${l.leagueName.trim()}: slot line keeps "By current standings"`, c.pickSlots.startsWith("By current standings"), c.pickSlots);
  }

  const sc = scout.ok ? scout.scout : null;
  const draft = sc?.offseason?.draft ?? null;
  if (draft) {
    check("scout draft list reads the max-points basis", draft.basis === "max_points", draft.basis);
    const h = draft.firsts.find((f) => f.fromRosterId === MT_ST_HENRYS);
    check("scout lists Mt. St. Henry's 1st at 1.05 (plan card and scout agree)", !h || h.slot === "1.05", h?.slot);
    check("every listed standing is in max points", draft.firsts.every((f) => /max points$/.test(f.standing)), draft.firsts.map((f) => f.standing).join(" | "));
    const html = renderToStaticMarkup(<OffseasonCard read={sc!.offseason!} />);
    check("scout card note names the league's order", html.includes("Projected by max points so far, lowest first") && !html.includes("worst record first"));
    check("max-points scout card never prints \"by current standings\" (#924)", !html.includes("current standings"));
  } else {
    check("scout has an offseason draft list for Dynasty Disasters", false, scout.ok ? "no offseason read" : "scout failed");
  }

  check("Coach prompt built", coach.ok);
  if (coach.ok) {
    const stake = coach.pickStakes.get(CHRIS);
    const p2027 = stake?.picks.find((p) => p.pick === "2027 1st");
    check("Coach: Chris holds Isaiah's 2027 1st, labelled by max points so far", p2027?.slot_basis === "by max points so far" && /by max points so far/.test(stake?.motive ?? ""), `${p2027?.slot_basis} | ${stake?.motive?.slice(0, 80)}`);
  }

  // Design-qa on #877: under max points a loss or a lineup call moves nothing, so no "why the pick moves" line may say it does.
  console.log("\n3. Max points: no line says losses move the pick");
  const RECORD_MOTIVE = /losses help|gains? when you lose|gain when you lose|a weaker lineup|to lose\. You hold|root for .* to lose/i;
  const ddLines = [card.statLine, card.rootLine ?? "", card.move.text, card.pickSlots ?? ""];
  check("plan card: no record motive (stat, root, move, slots)", ddLines.every((x) => !RECORD_MOTIVE.test(x)), ddLines.filter((x) => RECORD_MOTIVE.test(x)).join(" | "));
  check("plan card: no root-against line under max points", card.rootLine == null, card.rootLine ?? "");
  if (coach.ok) {
    const stake = coach.pickStakes.get(CHRIS);
    check("Coach motive: max points wording, no record motive", !!stake && !RECORD_MOTIVE.test(stake.motive) && /scores less/.test(stake.motive), stake?.motive);
    check("Coach picks carry moved_by max_points", !!stake && stake.picks.every((p) => p.moved_by === "max_points"), stake?.picks.map((p) => p.moved_by).join());
    const { ownPickAskCorrection } = await import("../src/lib/players/pick-stakes");
    const corr = ownPickAskCorrection(stake?.picks ?? [], () => "Chris");
    check("Coach correction: max points wording, no record motive", !!corr && !RECORD_MOTIVE.test(corr) && /scores less/.test(corr), corr);
  }
  // A record league keeps the record wording (the rule is the basis, not a blanket rewrite).
  const { gainLine } = await import("../src/lib/players/pick-stakes");
  check("record basis keeps 'They gain when you lose'", /gain when you lose/.test(gainLine("record")) && !RECORD_MOTIVE.test(gainLine("max_points")));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
