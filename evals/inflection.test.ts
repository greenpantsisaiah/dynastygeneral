/**
 * Inflection-scorecard calibration regression.
 *
 *   npx tsx --tsconfig tsconfig.json evals/inflection.test.ts
 *
 * Locks two trust fixes from the 2026-05-23 founder report ("all the
 * 'data missing' words make me think it's a bug"):
 *
 *   1. A data_missing signal never inflates the validated / partial /
 *      weak counts. The per-row badge and the header summary must agree:
 *      a blind row is DATA MISSING, not VALIDATED. (The contradiction the
 *      founder saw was "[VALIDATED] Workload trend ... data missing".)
 *
 *   2. A mostly-blind card is flagged prior_driven with a non-empty
 *      calibration_note, so a 64/36 split built from one live signal does
 *      not read as evidence-backed. A card with more live signals does not
 *      raise the prior_driven caveat.
 *
 * Tests the production hub path: resolveInflectionWindow with the inputs
 * the snapshot builder supplies, AND buildInflectionsFromSnapshot's
 * threading of prior-season usage (Sleeper /stats carries/targets) into
 * the workload-trend signal (plumbed 2026-05-23).
 */

import { resolveInflectionWindow } from "../src/lib/engine/inflection/resolve";
import { buildOpportunitySignal } from "../src/lib/engine/inflection/opportunity-signal";
import type { InflectionInputs } from "../src/lib/engine/inflection/types";
import {
  draftCapitalRead,
  draftDayOf,
} from "../src/lib/engine/inflection/draft-day";
import {
  ALL_SOURCED_COMPARATORS,
  ROOKIE_SOURCED,
  rookieComparatorsFor,
  draftTierOf,
} from "../src/lib/engine/inflection/comparators";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { wrFinishRanker, hadWr1Season, WR1_FINISH } from "../src/lib/players/opportunity-read";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";
import type {
  OpportunityProfile,
  PlayerSeasonStats,
} from "../src/lib/players/season-stats";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

function baseInputs(overrides: Partial<InflectionInputs>): InflectionInputs {
  return {
    player_id: "p1",
    player_name: "Test Player",
    position: "RB",
    age: 28,
    years_exp: 7,
    team: "PHI",
    career_carries: null,
    career_targets: null,
    prev_season_carries: null,
    prev_season_targets: null,
    prev_prev_season_carries: null,
    prev_prev_season_targets: null,
    same_team_same_position: [],
    draft_pick_overall: null,
    compounding_news_count: null,
    ...overrides,
  };
}

async function run() {
  console.log("\n── 1. Aging RB, no usage data (the live hub case) ──");
  {
    // What from-snapshot.ts actually builds: roster signals only, no
    // career/prev-season carries/opportunity. 5 of 6 signals go
    // data_missing (the opportunity signal added 2026-05-25 is blind
    // here too, since baseInputs carries no prior-season role data).
    const r = resolveInflectionWindow(
      "aging_cliff_rb",
      baseInputs({ player_name: "Saquon Barkley" }),
    );
    const cs = r.confidence_summary;
    check(
      "5 of 6 signals data missing",
      cs.data_missing_count === 5 && r.signals.length === 6,
      cs.text,
    );
    check(
      "only the live successor signal counts as validated",
      cs.validated_count === 1,
      `validated=${cs.validated_count}`,
    );
    check(
      "no data_missing row is also counted validated/partial/weak",
      cs.validated_count + cs.partial_count + cs.weak_count ===
        r.signals.filter((s) => s.direction !== "data_missing").length,
      `live=${cs.live_signal_count}`,
    );
    check(
      "live_signal_count is 1",
      cs.live_signal_count === 1,
      `live=${cs.live_signal_count}`,
    );
    check(
      "evidence_basis is prior_driven",
      cs.evidence_basis === "prior_driven",
      cs.evidence_basis,
    );
    check(
      "calibration_note fires and reads as a base-rate lean",
      cs.calibration_note != null &&
        /prior-driven/i.test(cs.calibration_note),
      cs.calibration_note ?? "null",
    );
  }

  console.log("\n── 2. Aging QB, every signal data missing ──");
  {
    const r = resolveInflectionWindow(
      "aging_cliff_qb",
      baseInputs({ position: "QB", age: 38, player_name: "Aaron Rodgers" }),
    );
    const cs = r.confidence_summary;
    check(
      "all signals data missing",
      cs.data_missing_count === r.signals.length && cs.live_signal_count === 0,
      cs.text,
    );
    check(
      "evidence_basis is prior_driven with zero live signals",
      cs.evidence_basis === "prior_driven",
      cs.evidence_basis,
    );
    check(
      "calibration_note names it as the base rate, not a player read",
      cs.calibration_note != null && /base rate/i.test(cs.calibration_note),
      cs.calibration_note ?? "null",
    );
  }

  console.log("\n── 3. Aging RB WITH usage data: more live signals, no false caveat ──");
  {
    // Career mileage + workload trend now resolve; the two v2 hardcoded
    // signals (athletic decline, OL trajectory) plus the opportunity
    // signal (no role data supplied here) stay missing.
    const r = resolveInflectionWindow(
      "aging_cliff_rb",
      baseInputs({
        career_carries: 1820,
        prev_season_carries: 280,
        prev_prev_season_carries: 300,
      }),
    );
    const cs = r.confidence_summary;
    check(
      "three signals live, three missing",
      cs.live_signal_count === 3 && cs.data_missing_count === 3,
      cs.text,
    );
    check(
      "evidence_basis is mixed, not prior_driven",
      cs.evidence_basis === "mixed",
      cs.evidence_basis,
    );
    check(
      "calibration_note is the quieter partial-read line",
      cs.calibration_note != null && /partial read/i.test(cs.calibration_note),
      cs.calibration_note ?? "null",
    );
  }

  console.log(
    "\n── 4. buildInflectionsFromSnapshot threads prior-season usage ──",
  );
  {
    // The plumbing fix (2026-05-23): the builder must pass carries/targets
    // from the Sleeper /stats maps into the inputs. Before this, the maps
    // existed but the builder dropped them, so the workload-trend signal
    // rendered data_missing for every aging-RB card (the founder's report).
    const snap = {
      rosters: [{ is_me: true, player_ids: ["4866"] }],
    } as unknown as LeagueSnapshot;
    const playersMap = new Map<string, SleeperPlayer>([
      [
        "4866",
        {
          player_id: "4866",
          full_name: "Workload Test RB",
          position: "RB",
          team: "PHI",
          age: 28,
          years_exp: 7,
        } as unknown as SleeperPlayer,
      ],
    ]);
    const stat = (carries: number): PlayerSeasonStats => ({
      player_id: "4866",
      pts_ppr: null,
      pts_half_ppr: null,
      pts_std: null,
      games_played: 16,
      carries,
      targets: 40,
      receptions: null,
      rec_yards: null,
      rec_tds: null,
      air_yards: null,
      drops: null,
      rz_targets: null,
      off_snaps: null,
      team_off_snaps: null,
    });
    const findWorkload = (ctx: Awaited<ReturnType<typeof buildInflectionsFromSnapshot>>) =>
      ctx[0]?.resolutions
        .flatMap((r) => r.signals)
        .find((s) => s.name === "Workload trend");

    const withUsage = await buildInflectionsFromSnapshot({
      snap,
      playersMap,
      playerSignalsMap: new Map(),
      teamSignalsMap: new Map(),
      playerHealthMap: new Map(),
      prevSeasonStats: new Map([["4866", stat(240)]]),
      prevPrevSeasonStats: new Map([["4866", stat(300)]]),
    });
    const wlWith = findWorkload(withUsage);
    check(
      "with usage maps, workload trend resolves (not data_missing)",
      wlWith != null && wlWith.direction !== "data_missing",
      wlWith?.observation ?? "no signal",
    );
    check(
      "the carries drop is read as story_b (240 vs 300)",
      wlWith?.direction === "story_b",
      wlWith?.direction ?? "none",
    );

    const withoutUsage = await buildInflectionsFromSnapshot({ snap, playersMap, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map() });
    const wlWithout = findWorkload(withoutUsage);
    check(
      "without usage maps, workload trend is data_missing (graceful)",
      wlWithout != null && wlWithout.direction === "data_missing",
      wlWithout?.direction ?? "none",
    );

    // careerUsage threads career_carries -> the mileage signal.
    const findMileage = (
      ctx: Awaited<ReturnType<typeof buildInflectionsFromSnapshot>>,
    ) =>
      ctx[0]?.resolutions
        .flatMap((r) => r.signals)
        .find((s) => s.name === "Career mileage");
    const withCareer = await buildInflectionsFromSnapshot({
      snap,
      playersMap,
      playerSignalsMap: new Map(),
      teamSignalsMap: new Map(),
      playerHealthMap: new Map(),
      careerUsage: new Map([["4866", { carries: 1850, targets: 300 }]]),
    });
    const mileage = findMileage(withCareer);
    check(
      "careerUsage lights up the mileage signal as high-mileage story_b",
      mileage != null &&
        mileage.direction === "story_b" &&
        /1,850/.test(mileage.observation),
      mileage?.observation ?? "no signal",
    );
    const mileageWithout = findMileage(withoutUsage);
    check(
      "without careerUsage, mileage is data_missing (graceful)",
      mileageWithout != null && mileageWithout.direction === "data_missing",
      mileageWithout?.direction ?? "none",
    );
  }

  console.log("\n── 5. buildOpportunitySignal direction is trend-based ──");
  {
    const prof = (over: Partial<OpportunityProfile>): OpportunityProfile => ({
      snap_share: null,
      targets_per_game: null,
      adot: null,
      drop_rate: null,
      rz_targets_per_game: null,
      targets: null,
      ...over,
    });

    const rising = buildOpportunitySignal({
      position: "WR",
      prev: prof({ snap_share: 0.5, targets_per_game: 4.6 }),
      prevPrev: prof({ snap_share: 0.35, targets_per_game: 3.2 }),
    });
    check(
      "rising snap share reads story_a (continued role)",
      rising.direction === "story_a" && /up 15 pts/.test(rising.observation ?? ""),
      rising.observation ?? "none",
    );

    const falling = buildOpportunitySignal({
      position: "WR",
      prev: prof({ snap_share: 0.45 }),
      prevPrev: prof({ snap_share: 0.65 }),
    });
    check(
      "eroding snap share reads story_b (cliff edge)",
      falling.direction === "story_b" && /down 20 pts/.test(falling.observation ?? ""),
      falling.observation ?? "none",
    );

    const stable = buildOpportunitySignal({
      position: "WR",
      prev: prof({ snap_share: 0.62 }),
      prevPrev: prof({ snap_share: 0.6 }),
    });
    check("stable snap share reads neutral", stable.direction === "neutral");

    const missing = buildOpportunitySignal({
      position: "WR",
      prev: null,
      prevPrev: null,
    });
    check(
      "no prior role data degrades to data_missing",
      missing.direction === "data_missing",
    );

    // Targets-per-game fallback when snap share is absent both seasons.
    const tgtFallback = buildOpportunitySignal({
      position: "TE",
      prev: prof({ targets_per_game: 6 }),
      prevPrev: prof({ targets_per_game: 4 }),
    });
    check(
      "targets/game trend fires when snap share is absent",
      tgtFallback.direction === "story_a",
      tgtFallback.observation ?? "none",
    );

    // One season of role data: report the level, claim no direction.
    const oneSeason = buildOpportunitySignal({
      position: "WR",
      prev: prof({ snap_share: 0.7 }),
      prevPrev: null,
    });
    check(
      "single season of role data stays neutral",
      oneSeason.direction === "neutral" && /one season/.test(oneSeason.observation ?? ""),
      oneSeason.observation ?? "none",
    );

    // RB carries the pass-down framing, not the receiver framing.
    const rb = buildOpportunitySignal({
      position: "RB",
      prev: prof({ snap_share: 0.4 }),
      prevPrev: prof({ snap_share: 0.55 }),
    });
    check(
      "RB opportunity signal uses the pass-down-role name",
      rb.name === "Pass-down role + snap share" && rb.direction === "story_b",
      rb.name,
    );
  }

  console.log(
    "\n── 6. buildInflectionsFromSnapshot threads opportunity from /stats ──",
  );
  {
    // Aging WR (31) whose snap share climbed 35% -> 50% across the two
    // prior seasons. The builder must derive opportunity via the canonical
    // buildOpportunityProfile from the SAME /stats maps and light up the
    // signal as story_a, with no extra fetch.
    const snap = {
      rosters: [{ is_me: true, player_ids: ["wr1"] }],
    } as unknown as LeagueSnapshot;
    const playersMap = new Map<string, SleeperPlayer>([
      [
        "wr1",
        {
          player_id: "wr1",
          full_name: "Aging WR",
          position: "WR",
          team: "MIA",
          age: 31,
          years_exp: 9,
        } as unknown as SleeperPlayer,
      ],
    ]);
    const stat = (
      offSnaps: number,
      targets: number,
    ): PlayerSeasonStats => ({
      player_id: "wr1",
      pts_ppr: null,
      pts_half_ppr: null,
      pts_std: null,
      games_played: 16,
      carries: null,
      targets,
      receptions: null,
      rec_yards: null,
      rec_tds: null,
      air_yards: null,
      drops: null,
      rz_targets: null,
      off_snaps: offSnaps,
      team_off_snaps: 1000,
    });
    const findOpportunity = (
      ctx: Awaited<ReturnType<typeof buildInflectionsFromSnapshot>>,
    ) =>
      ctx[0]?.resolutions
        .flatMap((r) => r.signals)
        .find((s) => s.name === "Earned opportunity (snap share + targets)");

    const withUsage = await buildInflectionsFromSnapshot({
      snap,
      playersMap,
      playerSignalsMap: new Map(),
      teamSignalsMap: new Map(),
      playerHealthMap: new Map(),
      prevSeasonStats: new Map([["wr1", stat(500, 90)]]),
      prevPrevSeasonStats: new Map([["wr1", stat(350, 70)]]),
    });
    const oppWith = findOpportunity(withUsage);
    check(
      "snap share 35% -> 50% lights up opportunity as story_a",
      oppWith != null && oppWith.direction === "story_a",
      oppWith?.observation ?? "no signal",
    );

    const withoutUsage = await buildInflectionsFromSnapshot({ snap, playersMap, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map() });
    const oppWithout = findOpportunity(withoutUsage);
    check(
      "without /stats maps, opportunity is data_missing (graceful)",
      oppWithout != null && oppWithout.direction === "data_missing",
      oppWithout?.direction ?? "none",
    );
  }

  console.log(
    "\n── 7. buildInflectionsFromSnapshot threads draftPickByPlayerId (Phase 3b) ──",
  );
  {
    // A true rookie (years_exp=0) enters the rookie-debut window. With a
    // draftPickByPlayerId entry the "Draft capital" signal must light up
    // with the right tier label and direction. Without it, it stays
    // data_missing (graceful). Locks the Phase 3b wiring of
    // player_signals.draft_pick_no into the inflection model.
    const snap = {
      rosters: [{ is_me: true, player_ids: ["rk1"] }],
    } as unknown as LeagueSnapshot;
    const playersMap = new Map<string, SleeperPlayer>([
      [
        "rk1",
        {
          player_id: "rk1",
          full_name: "Rookie Test WR",
          position: "WR",
          team: "ATL",
          age: 22,
          years_exp: 0,
        } as unknown as SleeperPlayer,
      ],
    ]);
    const findDraft = (
      ctx: Awaited<ReturnType<typeof buildInflectionsFromSnapshot>>,
    ) =>
      ctx[0]?.resolutions
        .flatMap((r) => r.signals)
        .find((s) => s.name === "Draft capital");

    const withPick = await buildInflectionsFromSnapshot({
      snap,
      playersMap,
      playerSignalsMap: new Map(),
      teamSignalsMap: new Map(),
      playerHealthMap: new Map(),
      draftPickByPlayerId: new Map([["rk1", 8]]),
    });
    const dWith = findDraft(withPick);
    check(
      "pick 8 lights up Draft capital as top-15 / story_a",
      dWith != null &&
        dWith.direction === "story_a" &&
        /top-15/i.test(dWith.observation ?? ""),
      dWith?.observation ?? "no signal",
    );

    const withDay3 = await buildInflectionsFromSnapshot({
      snap,
      playersMap,
      playerSignalsMap: new Map(),
      teamSignalsMap: new Map(),
      playerHealthMap: new Map(),
      draftPickByPlayerId: new Map([["rk1", 200]]),
    });
    const dDay3 = findDraft(withDay3);
    check(
      "pick 200 lights up Draft capital as Day 3 / story_b",
      dDay3 != null &&
        dDay3.direction === "story_b" &&
        /Day 3/.test(dDay3.observation ?? ""),
      dDay3?.observation ?? "no signal",
    );

    const withoutPick = await buildInflectionsFromSnapshot({ snap, playersMap, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map() });
    const dNone = findDraft(withoutPick);
    check(
      "without draftPickByPlayerId, Draft capital is data_missing",
      dNone != null && dNone.direction === "data_missing",
      dNone?.direction ?? "none",
    );
  }


  console.log("\n── 8. Draft-capital tiers say the real draft day (issue #253) ──");
  {
    const obs = (pick: number, round?: number) =>
      draftCapitalRead(pick, { round }).observation;
    // Pin the boundaries: 15, 16, 32, 33, 50, 51, 100, 101.
    check("pick 15 is top-15", /top-15/.test(obs(15)));
    check("pick 16 is picks 16 to 50", /picks 16 to 50/.test(obs(16)));
    check("pick 32 is Day 1", draftDayOf(32) === 1);
    check("pick 33 is Day 2", draftDayOf(33) === 2);
    check("pick 50 is picks 16 to 50, no day printed", !/Day/.test(obs(50)));
    check("pick 51 is Day 2", /Day 2/.test(obs(51)) && !/Day 3/.test(obs(51)));
    check("pick 100 is Day 2", draftDayOf(100) === 2 && /Day 2/.test(obs(100)));
    check("pick 101 is Day 3", draftDayOf(101) === 3 && /Day 3/.test(obs(101)));
    // The exact picks customers saw mislabelled "Day 3" in production.
    for (const pick of [53, 56, 61, 69, 74, 75, 79, 84, 87, 89, 90, 95]) {
      check(
        `pick ${pick} reads Day 2, never Day 3`,
        /Day 2/.test(obs(pick)) && !/Day 3/.test(obs(pick)),
        obs(pick),
      );
    }
    // Direction and thresholds are unchanged from the shipped model.
    check("pick 74 stays story_b", draftCapitalRead(74).direction === "story_b");
    check("pick 30 stays neutral", draftCapitalRead(30).direction === "neutral");
    // A known round wins over the pick bands (comp picks move round 3's end).
    check("round 3 pick 102 is Day 2", draftDayOf(102, { round: 3 }) === 2);
    check("round 4 pick 99 is Day 3", draftDayOf(99, { round: 4 }) === 3);
    // The live card path prints it.
    const card = resolveInflectionWindow(
      "rookie_debut",
      baseInputs({ position: "WR", years_exp: 0, age: 22, draft_pick_overall: 74 }),
    );
    const row = card?.signals.find((x) => x.name === "Draft capital");
    check(
      "rookie card at pick 74 prints Day 2",
      /Day 2/.test(row?.observation ?? "") && !/Day 3/.test(row?.observation ?? ""),
      row?.observation ?? "none",
    );
  }

  console.log("\n── 9. Comparator facts, each with its source (issues #253, #650) ──");
  {
    check("every comparator has an https source", ALL_SOURCED_COMPARATORS.every((c) => /^https:\/\//.test(c.source)));
    // The Peterson line: his post-ACL rushing title was 2012 (MVP year, the
    // separate post-injury comparator); the age-30 rushing title was 2015.
    // 2017 was a split season (Saints, Cardinals) with no title.
    const aging = ALL_SOURCED_COMPARATORS.filter((c) => c.player === "Adrian Peterson");
    check("no Adrian Peterson 2017 line", !aging.some((c) => c.year === 2017));
    check(
      "Peterson age-30 rushing title is 2015",
      aging.some((c) => c.year === 2015 && /Rushing title/.test(c.outcome_summary) && /age 30/.test(c.outcome_summary)),
    );
    // Any "age N" or "at N" in an outcome must match the season (a birthday
    // either side of kickoff makes the age Y-born or Y-born-1).
    for (const c of ALL_SOURCED_COMPARATORS) {
      const m = c.outcome_summary.match(/(?:age|at) (\d{2})\b/);
      if (!m || c.born == null || c.year == null) continue;
      const n = Number(m[1]);
      const season = c.year - c.born;
      check(
        `${c.player} ${c.year}: age ${n} fits a ${c.born} birth year`,
        n === season || n === season - 1,
        `season age ${season}`,
      );
    }
    // Garrett Wilson was the No. 10 pick, not a Day 3 pick.
    const wilson = ROOKIE_SOURCED.WR?.find((c) => c.player === "Garrett Wilson");
    check("Garrett Wilson is not a Day-3 pick", wilson != null && !/Day-?3/i.test(wilson.outcome_summary) && /No\. 10/.test(wilson.outcome_summary));
    // Rookie comparators are keyed by position; no player sits in two lists.
    const seen = new Map<string, string>();
    let dup = "";
    for (const [pos, rows] of Object.entries(ROOKIE_SOURCED)) {
      for (const r of rows ?? []) {
        if (seen.has(r.player) && seen.get(r.player) !== pos) dup = r.player;
        seen.set(r.player, pos);
      }
    }
    check("no rookie comparator appears under two positions", dup === "", dup);
    check("a position with no curated list shows none (K)", rookieComparatorsFor("K", 20).length === 0);
    for (const pos of ["QB", "RB", "WR", "TE"] as const) {
      const comps = resolveInflectionWindow(
        "rookie_debut",
        baseInputs({ position: pos, years_exp: 0, age: 22, draft_pick_overall: 20 }),
      )?.comparators ?? [];
      const own = new Set((ROOKIE_SOURCED[pos] ?? []).map((c) => c.player));
      check(`${pos} rookie shows only ${pos} comparators`, comps.length > 0 && comps.every((c) => own.has(c.player)));
    }
    // Examples come from the rookie's own draft tier (2026-12-15: every
    // example was a first-round pick, even for Day 3 picks).
    for (const pos of ["QB", "RB", "WR", "TE"] as const) {
      for (const [pick, tier] of [[10, "round1"], [60, "day2"], [180, "day3"]] as const) {
        const rows = rookieComparatorsFor(pos, pick);
        const src = new Map((ROOKIE_SOURCED[pos] ?? []).map((r) => [r.player, r.pick]));
        check(`${pos} pick ${pick}: examples come from ${tier}`, rows.length > 0 && rows.every((r) => draftTierOf(src.get(r.player)) === tier), rows.map((r) => `${r.player} ${src.get(r.player)}`).join(", "));
      }
    }
    check("an undrafted rookie is compared with Day 3 picks", draftTierOf(null) === "day3" && draftTierOf(105) === "day2" && draftTierOf(106) === "day3" && draftTierOf(32) === "round1");
  }

  console.log("\n── 10. Volume trends are relative; lead role needs role data (issue #718) ──");
  {
    const trend = (pos: "RB" | "WR" | "TE", a: number, b: number) => {
      const isRb = pos === "RB";
      const r = resolveInflectionWindow(
        "aging_cliff_" + pos.toLowerCase() as "aging_cliff_rb",
        baseInputs({
          position: pos,
          age: 31,
          prev_prev_season_carries: isRb ? a : null,
          prev_season_carries: isRb ? b : null,
          prev_prev_season_targets: isRb ? null : a,
          prev_season_targets: isRb ? null : b,
        }),
      );
      return r.signals.find((x) => x.name === (isRb ? "Workload trend" : "Target trend"));
    };
    const grid: Array<[ "RB" | "WR" | "TE", number, number, string, string]> = [
      ["RB", 47, 18, "story_b", "Carries 47 to 18, down 62%."],
      ["RB", 260, 242, "neutral", "Carries 260 to 242, down 7% (under 10%)."],
      ["RB", 280, 307, "story_a", "Carries 280 to 307, up 10%."],
      ["RB", 300, 272, "neutral", "Carries 300 to 272, down 9% (under 10%)."],
      ["RB", 200, 260, "story_a", "Carries 200 to 260, up 30%."],
      ["WR", 129, 110, "story_b", "Targets 129 to 110, down 15%."],
      ["WR", 120, 120, "neutral", "Targets 120 to 120, unchanged."],
      ["TE", 80, 95, "story_a", "Targets 80 to 95, up 19%."],
      ["TE", 0, 30, "story_a", "Targets 0 to 30, up from none."],
    ];
    for (const [pos, a, b, dir, obs] of grid) {
      const sig = trend(pos, a, b);
      check(`${pos} ${a} to ${b}: ${dir}, "${obs}"`, sig?.direction === dir && sig?.observation === obs, `${sig?.direction} ${sig?.observation}`);
      check(`${pos} ${a} to ${b}: no "Stable" or "target share" label`, !/Stable|target share/i.test(sig?.observation ?? ""));
    }
    const prof = (share: number) => ({ snap_share: share, snap_share_in_games_played: share } as unknown as OpportunityProfile);
    const lead = resolveInflectionWindow("aging_cliff_rb", baseInputs({ prev_season_opportunity: prof(0.62), prev_prev_season_opportunity: prof(0.7) }));
    check("a back with a 62% snap share keeps the \"Continued lead role\" story", lead.story_a_label === "Continued lead role" && lead.headline.includes("Continued lead role"), lead.story_a_label);
    const backup = resolveInflectionWindow("aging_cliff_rb", baseInputs({ prev_season_opportunity: prof(0.22), prev_prev_season_opportunity: prof(0.31) }));
    check("a backup (22% and 31% snaps) is not offered a lead role", backup.story_a_label === "Keeps his role" && !/lead role/i.test(backup.headline + backup.league_chat_framing), backup.story_a_label);
    const backupText = JSON.stringify(backup);
    check("a backup's card carries no lead-back comparators or lead-role claim", backup.comparators.every((c) => c.story === "b") && !/lead role|retains|behind him|Rushing title/i.test(backupText.replace(/"window":"aging_cliff_rb"/, "")), backup.comparators.map((c) => c.player).join(","));
    check("a backup's chat text has no empty comparison", !/TBD/.test(backup.league_chat_framing), backup.league_chat_framing);
    check("a lead back keeps his lead-back comparators", lead.comparators.some((c) => c.story === "a"));
    const unknown = resolveInflectionWindow("aging_cliff_rb", baseInputs({}));
    check("no role data claims no lead role", unknown.story_a_label === "Keeps his role", unknown.story_a_label);
  }

  console.log("\n── 11. WR1 story needs a WR1 season (issue #722) ──");
  {
    // Real rosters from the izzydabomb snapshot and real 2024 and 2025 WR
    // PPR totals (nflverse, every WR with points).
    const real = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
    const wrSeasons = JSON.parse(readFileSync(join(__dirname, "fixtures/inflection/wr-season-ppr-2024-2025.json"), "utf8")) as {
      seasons: Record<string, Array<{ id: string; name: string; team: string; pts_ppr: number; targets: number }>>;
    };
    const players = new Map<string, SleeperPlayer>(
      Object.entries(real.players as Record<string, SleeperPlayer>),
    );
    // Unrostered receivers from the nflverse file are WRs too (in production
    // the Sleeper players blob supplies their positions).
    const allPlayers = new Map(players);
    for (const rows of Object.values(wrSeasons.seasons)) {
      for (const r of rows) if (!allPlayers.has(r.id)) allPlayers.set(r.id, { player_id: r.id, full_name: r.name, position: "WR", team: r.team } as unknown as SleeperPlayer);
    }
    const seasonMap = (season: string, only?: Set<string>) =>
      new Map(
        wrSeasons.seasons[season]
          .filter((r) => !only || only.has(r.id))
          .map((r) => [r.id, { player_id: r.id, pts_ppr: r.pts_ppr, pts_half_ppr: null, pts_std: null, games_played: 17, carries: null, targets: r.targets, receptions: null, rec_yards: null, rec_tds: null, air_yards: null, drops: null, rz_targets: null, off_snaps: null, team_off_snaps: null, team: r.team } as PlayerSeasonStats]),
      );
    const agingWrIds = new Set<string>();
    for (const L of real.leagues) {
      for (const r of L.rosters as Array<{ owner_id: string | null; players: string[] | null }>) {
        if (r.owner_id !== real.user.user_id) continue;
        for (const id of r.players ?? []) {
          const sp = players.get(id) as unknown as { position?: string; age?: number } | undefined;
          if (sp?.position === "WR" && (sp.age ?? 0) >= 30) agingWrIds.add(id);
        }
      }
    }
    check("the snapshot holds Meyers, Adams and Raymond among the aging WRs", ["5947", "2133", "3634"].every((id) => agingWrIds.has(id)), [...agingWrIds].join(","));
    const snap = { rosters: [{ is_me: true, player_ids: [...agingWrIds] }] } as unknown as LeagueSnapshot;
    const wrCard = (ctx: Awaited<ReturnType<typeof buildInflectionsFromSnapshot>>, id: string) =>
      ctx.find((c) => c.player_id === id)?.resolutions.find((r) => r.window === "aging_cliff_wr");
    const build = (pm: Map<string, SleeperPlayer>, prev?: Map<string, PlayerSeasonStats>, prevPrev?: Map<string, PlayerSeasonStats>) =>
      buildInflectionsFromSnapshot({ snap, playersMap: pm, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map(), prevSeasonStats: prev, prevPrevSeasonStats: prevPrev });

    // No finish data: no aging WR on the real rosters is offered WR1 production.
    const bare = await build(players);
    for (const id of agingWrIds) {
      const card = wrCard(bare, id);
      const name = (players.get(id) as unknown as { full_name: string }).full_name;
      check(`${name}: no finish data, no WR1 story`, card != null && card.story_a_label === "Keeps his role" && !/WR1/.test(card.headline + card.league_chat_framing), card?.story_a_label);
      check(`${name}: no WR1 comparators under Keeps his role`, card != null && card.comparators.every((c) => c.story === "b"));
    }

    // Real seasons: Adams WR11 (2024) and WR9 (2025); Meyers WR19 and WR32;
    // Raymond WR109 and WR94.
    const realCards = await build(allPlayers, seasonMap("2025"), seasonMap("2024"));
    const want: Array<[string, string, string]> = [
      ["2133", "Davante Adams", "Continued WR1 production"],
      ["5947", "Jakobi Meyers", "Keeps his role"],
      ["3634", "Kalif Raymond", "Keeps his role"],
    ];
    for (const [id, name, label] of want) {
      const card = wrCard(realCards, id);
      check(`${name} on real 2024-2025 finishes reads "${label}"`, card?.story_a_label === label, card?.story_a_label);
    }
    const adams = wrCard(realCards, "2133");
    check("Adams's WR1 card keeps its WR1 comparators", adams != null && adams.comparators.some((c) => c.story === "a") && adams.headline.includes("Continued WR1"));
    const meyers = wrCard(realCards, "5947");
    check("Meyers's card claims no WR1 production (story, headline, chat, comparators)", meyers != null && !/WR1/.test(meyers.story_a_label + meyers.headline + meyers.league_chat_framing) && meyers.comparators.every((c) => c.story === "b"));
    const finish = (r: typeof meyers) => r?.signals.find((x) => x.name === "Recent WR finish")?.observation;
    check("Meyers's card shows the finishes behind the label", finish(meyers) === "WR32 last season, WR19 the season before (PPR points).", finish(meyers));
    check("Adams's card shows his WR1 finishes", finish(adams) === "WR9 last season, WR11 the season before (PPR points).", finish(adams));
    // The tally counts only the evidence rows: Meyers's card shows 6 rows,
    // the header counts 5 (2 validated, 1 partial, 2 missing), as before #741.
    check("the finish row is not counted in the evidence tally", meyers != null && meyers.signals.length === 6 && meyers.confidence_summary.text.startsWith("2 of 5 signals validated"), meyers?.confidence_summary.text);
    // One receiver, one finish in every league: a second league whose
    // rosters hold none of the other receivers reads the same finish and
    // label, because finishes rank the whole season file, not the rosters.
    const otherSnap = { rosters: [{ is_me: true, player_ids: ["5947", "2133"] }] } as unknown as LeagueSnapshot;
    const other = await buildInflectionsFromSnapshot({ snap: otherSnap, playersMap: allPlayers, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map(), prevSeasonStats: seasonMap("2025"), prevPrevSeasonStats: seasonMap("2024") });
    check("a second league with other rosters reads the same finishes and labels", ["5947", "2133"].every((id) => finish(wrCard(other, id)) === finish(wrCard(realCards, id)) && wrCard(other, id)?.story_a_label === wrCard(realCards, id)?.story_a_label));
    check("no finish data, no finish row", wrCard(bare, "5947")?.signals.every((x) => x.name !== "Recent WR finish") === true);

    // The ranker itself.
    const rank = wrFinishRanker(seasonMap("2025"), (id) => (allPlayers.get(id) as unknown as { position?: string } | undefined)?.position ?? null);
    check("Adams finished WR9 in 2025", rank("2133") === 9, String(rank("2133")));
    check("Meyers finished WR32 in 2025", rank("5947") === 32, String(rank("5947")));
    const withTe = new Map(seasonMap("2025", new Set(["2133"])));
    withTe.set("te-x", { ...withTe.get("2133")!, player_id: "te-x", pts_ppr: 300 });
    withTe.set("unk-x", { ...withTe.get("2133")!, player_id: "unk-x", pts_ppr: 250 });
    const rank2 = wrFinishRanker(withTe, (id) => (id === "te-x" ? "TE" : id === "2133" ? "WR" : null));
    check("a TE who outscored him does not count; an unknown position does", rank2("2133") === 2, String(rank2("2133")));
    check("no season row: no finish", rank("no-such-id") === null);
    check(`hadWr1Season: [13, null] false, [null, ${WR1_FINISH}] true, [] null`, hadWr1Season([13, null]) === false && hadWr1Season([null, WR1_FINISH]) === true && hadWr1Season([]) === null);
  }

  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
