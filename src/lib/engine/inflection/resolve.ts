/**
 * Inflection-window resolver. For an active window plus player inputs,
 * returns the bifurcation: Story A vs Story B probabilities, scorecard
 * of K signals with confidence labels, named historical comparators,
 * and conversation-ready framing.
 *
 * Phase 1: heuristic probabilities (hand-coded weights per signal).
 * Phase 2: replace the heuristic with a logistic regression fit on
 * historical outcome data per inflection type. The schema below is
 * stable across the transition; only the probability-computation
 * internal changes.
 *
 * Per the 2026-05-07 strategic decision: this layer is ADDITIVE. The
 * existing rubric x KTC x age-curve engine continues to produce a base
 * score. The inflection layer surfaces bifurcation as METADATA on
 * candidates in inflection windows.
 */

import type { ActiveWindow } from "./detect";
import { buildOpportunitySignal } from "./opportunity-signal";
import { hadLeadRole, hadWr1Season, WR1_FINISH } from "../../players/opportunity-read";
import {
  AGING_QB_SOURCED,
  AGING_RB_SOURCED,
  AGING_TE_SOURCED,
  AGING_WR_SOURCED,
  POST_INJURY_SOURCED,
  rookieComparatorsFor,
  rookieGroupLabel,
  stripSource,
} from "./comparators";
import { UNAVAILABLE_STATUSES } from "../../strategy/verdict/ask";
import { draftCapitalRead } from "./draft-day";
import type {
  InflectionInputs,
  InflectionResolution,
  InflectionSignal,
  InflectionComparator,
} from "./types";

// Hand-written comparators live in ./comparators.ts, each with its source.
const AGING_RB_COMPARATORS = stripSource(AGING_RB_SOURCED);
const AGING_WR_COMPARATORS = stripSource(AGING_WR_SOURCED);
const AGING_TE_COMPARATORS = stripSource(AGING_TE_SOURCED);
const AGING_QB_COMPARATORS = stripSource(AGING_QB_SOURCED);
const POST_INJURY_COMPARATORS = stripSource(POST_INJURY_SOURCED);

import { splitPcts } from "./split-pct";
import { ordinal as ordinalOf, productionSplit, ROLE_SNAP_SHARE, seasonDecidedRead, seasonShortRead, SMALL_ROLE_SNAP_SHARE } from "./rookie-season";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function confidenceSummary(
  signals: InflectionSignal[],
  opts: { hideMissing?: boolean } = {},
): InflectionResolution["confidence_summary"] {
  const validated_count = signals.filter(
    (s) => s.confidence === "validated" && s.direction !== "data_missing",
  ).length;
  const partial_count = signals.filter(
    (s) => s.confidence === "partial" && s.direction !== "data_missing",
  ).length;
  const weak_count = signals.filter(
    (s) => s.confidence === "weak" && s.direction !== "data_missing",
  ).length;
  const data_missing_count = signals.filter(
    (s) => s.direction === "data_missing",
  ).length;
  const total = signals.length;
  const live_signal_count = validated_count + partial_count + weak_count;

  // Honest framing: a card whose signals are mostly blind is leaning on
  // the position base rate, not on evidence. Surface that so a 64/36 split
  // built from one live signal does not read as an evidence-backed call.
  let evidence_basis: "prior_driven" | "mixed" | "evidence_backed";
  let calibration_note: string | null;
  if (data_missing_count === 0) {
    evidence_basis = "evidence_backed";
    calibration_note = null;
  } else if (live_signal_count <= 1) {
    evidence_basis = "prior_driven";
    calibration_note =
      live_signal_count === 0
        ? opts.hideMissing
          ? "No live signals yet. This is the position base rate, not a read on this player."
          : `No live signals yet: ${data_missing_count} of ${total} data missing. This is the position base rate, not a read on this player.`
        : opts.hideMissing
          ? "Mostly prior-driven: 1 live signal. Base-rate lean, not yet evidence-backed."
          : `Mostly prior-driven: ${live_signal_count} of ${total} signals live. Base-rate lean, not yet evidence-backed.`;
  } else {
    evidence_basis = "mixed";
    calibration_note = opts.hideMissing
      ? `Partial read: ${live_signal_count} live signals, the rest not yet available.`
      : `Partial read: ${live_signal_count} of ${total} signals live, ${data_missing_count} still missing.`;
  }

  // A card that hides its missing rows counts only the rows it shows, so the
  // header and the visible scorecard agree.
  const text = opts.hideMissing
    ? `${validated_count} of ${live_signal_count} live signals validated, ${partial_count} partial, ${weak_count} weak.`
    : `${validated_count} of ${total} signals validated, ${partial_count} partial, ${weak_count} weak, ${data_missing_count} data missing.`;
  return {
    validated_count,
    partial_count,
    weak_count,
    data_missing_count,
    live_signal_count,
    evidence_basis,
    calibration_note,
    text,
  };
}

function composeHeadline(
  player: string,
  windowLabel: string,
  pA: number,
  pB: number,
  storyA: string,
  storyB: string,
): string {
  const lean = pA >= pB ? storyA : storyB;
  const pct = splitPcts(pA, pB);
  const leanPct = pA >= pB ? pct.a : pct.b;
  return `${player} is in the ${windowLabel}. Model leans ${lean} (${leanPct}%). Two stories play out for players in this window: ${storyA} or ${storyB}. The signals below say which.`;
}

function composeChatFraming(
  player: string,
  pA: number,
  pB: number,
  storyA: string,
  storyB: string,
  comparators: InflectionComparator[],
  signals: InflectionSignal[],
): string {
  const compText = (story: "a" | "b") =>
    comparators
      .filter((c) => c.story === story)
      .slice(0, 2)
      .map((c) => `${c.player} (${c.year ?? ""}, ${c.outcome_summary.charAt(0).toLowerCase()}${c.outcome_summary.slice(1).replace(/\.$/, "")})`)
      .join("; ");
  const aText = compText("a");
  const bText = compText("b");
  // A story with no comparators that fit it prints no comparison (issue
  // #718: a backup's "Keeps his role" side must not borrow lead-back seasons).
  const tree = [aText && `${storyA} like ${aText}`, bText && `${storyB} like ${bText}`]
    .filter(Boolean)
    .join("; ");
  const flippers = signals
    .filter((s) => s.direction !== "data_missing" && s.confidence !== "weak")
    .slice(0, 3)
    .map((s) => `${s.name.toLowerCase()}: ${(s.observation ?? "(see scorecard)").replace(/\.$/, "")}`)
    .join(" | ");
  const lean = pA >= pB ? storyA : storyB;
  const pct = splitPcts(pA, pB);
  const leanPct = pA >= pB ? pct.a : pct.b;
  return `${player}: model leans ${lean} (${leanPct}%).${tree ? ` Comp tree: ${tree}.` : ""} Things I would ask the league chat about: ${flippers || "what signals you would add"}.`;
}

function weightSignals(signals: InflectionSignal[]): {
  aWeight: number;
  bWeight: number;
} {
  let aWeight = 0;
  let bWeight = 0;
  for (const s of signals) {
    const w =
      s.confidence === "validated" ? 1 : s.confidence === "partial" ? 0.5 : 0.25;
    if (s.direction === "story_a") aWeight += w;
    if (s.direction === "story_b") bWeight += w;
  }
  return { aWeight, bWeight };
}

/**
 * The card's split: the window's prior moved toward the signals that point a
 * way, by at most `blend`, and only as far as the evidence covers the card.
 * Signals with no data shrink the move (a card with 1 live signal of 4 moves a
 * quarter as far as one with all 4), and a card whose live signals are all
 * neutral keeps the prior. Before 2026-12-15 a card with no directional
 * evidence read 18% (the prior halved toward 0) and one "clear path" room
 * count carried a rookie from 18% to 68% with 3 of 4 signals missing.
 */
function blendPrior(priorA: number, signals: InflectionSignal[], blend: number): {
  pA: number;
  pB: number;
} {
  const { aWeight, bWeight } = weightSignals(signals);
  const directional = aWeight + bWeight;
  if (directional === 0) return { pA: priorA, pB: 1 - priorA };
  const live = signals.filter((s) => s.direction !== "data_missing").length;
  const coverage = signals.length > 0 ? live / signals.length : 0;
  const move = blend * coverage;
  const pA = priorA * (1 - move) + (aWeight / directional) * move;
  return { pA, pB: 1 - pA };
}

/**
 * The rookie's room, in the words that fit his position. One starting QB
 * plays: a rookie QB behind an established one is a backup with no Year-1
 * role, never a "secondary role" (2026-12-15: Jalon Daniels and Cade
 * Klubnik read "clear secondary role"). Skill rooms share snaps, so one
 * player ahead still leaves a role.
 */
export function roomRead(
  position: string,
  ahead: number,
): { direction: InflectionSignal["direction"]; observation: string } {
  if (position === "QB") {
    if (ahead === 0) return { direction: "story_a", observation: "No established QB ahead; the starting job is open." };
    return {
      direction: "story_b",
      observation: `${ahead} established ${ahead === 1 ? "QB" : "QBs"} ahead; a backup until he wins the job.`,
    };
  }
  const pos = position === "TE" ? "TE" : position === "RB" ? "RB" : "WR";
  if (ahead === 0) return { direction: "story_a", observation: `No established ${pos} ahead; clear path to volume.` };
  if (ahead === 1) return { direction: "neutral", observation: `1 established ${pos} ahead; room for a second role.` };
  if (ahead === 2) return { direction: "neutral", observation: `2 established ${pos}s ahead; competing for snaps.` };
  return { direction: "story_b", observation: `${ahead} established ${pos}s ahead; crowded room limits Year-1 ceiling.` };
}

const fmt1 = (n: number): string => n.toFixed(1);

/**
 * The room once he has played: his snap share in his games says whether the
 * room is holding him back, not the head count (design-qa on #743: Carnell
 * Tate, 83% of snaps and 1st of 23 rookie WRs, read "crowded room limits
 * Year-1 ceiling"). Null before he has a snap share.
 */
export function roomReadInSeason(
  position: string,
  ahead: number,
  snapShare: number | null | undefined,
): { direction: InflectionSignal["direction"]; observation: string } | null {
  if (snapShare == null) return null;
  const pct = `${Math.round(snapShare * 100)}%`;
  const pos = position === "QB" ? "QB" : position === "TE" ? "TE" : position === "RB" ? "RB" : "WR";
  const room =
    ahead === 0 ? `no established ${pos} ahead` : `${ahead} established ${ahead === 1 ? pos : `${pos}s`} ahead of him`;
  if (snapShare >= ROLE_SNAP_SHARE) {
    return {
      direction: "story_a",
      observation:
        ahead === 0
          ? `Plays ${pct} of snaps in his games with ${room}; the job is his.`
          : `Plays ${pct} of snaps in his games despite ${room}; the room has not held him back.`,
    };
  }
  if (snapShare < SMALL_ROLE_SNAP_SHARE) {
    return {
      direction: "story_b",
      observation:
        ahead === 0
          ? `Plays ${pct} of snaps in his games with ${room}; he has not won the job.`
          : `Plays ${pct} of snaps in his games with ${room}; the room is holding him back.`,
    };
  }
  return {
    direction: "neutral",
    observation:
      pos === "QB"
        ? `Plays ${pct} of snaps in his games with ${room}; not yet the full-time starter.`
        : `Plays ${pct} of snaps in his games with ${room}; a part-time role so far.`,
  };
}

/**
 * The examples a card shows: the side it leans first, then the other side.
 * A lean with no curated example of its own shows none, so a card that leans
 * "Keeps his role" never shows only cliffs (2026-12-15 Coach card check).
 */
function compsForLean(comps: InflectionComparator[], pA: number, pB: number): InflectionComparator[] {
  const lean: "a" | "b" = pA >= pB ? "a" : "b";
  const own = comps.filter((c) => c.story === lean);
  if (own.length === 0) return [];
  return [...own, ...comps.filter((c) => c.story !== lean)];
}

// Year-over-year volume trend (carries or targets) on RELATIVE change, so a
// backup's 47 to 18 carries (down 62%) and a bellcow's 260 to 242 (down 7%)
// are not read alike (issue #718: both used to be "Stable workload" under
// fixed count cutoffs). Inside the band is noise; past it the label says
// what was measured and by how much. FIXME: the band is a judgment call
// (no canonical yet); stats-steward to measure season-to-season volume
// noise by position.
const VOLUME_STABLE_BAND = 0.1;

function rostered(n: number, adj: string, team: string, pos: string): string {
  return `${n} ${adj} ${team} ${pos}${n === 1 ? " is" : "s are"} rostered in this league`;
}

/**
 * A player on no NFL team has no room: nobody ahead of him, behind him or
 * drafted over him. Without this an empty room read as good news (2026-12-23:
 * Le'Veon Moss, unsigned, "No established RB ahead; clear path to volume").
 */
const NO_TEAM_ROOM = {
  direction: "data_missing",
  observation: "He is not on an NFL team, so there is no room to read.",
} as const satisfies Pick<InflectionSignal, "direction" | "observation">;

function volumeTrend(
  prevPrev: number,
  prev: number,
  unit: "Carries" | "Targets",
): { direction: InflectionSignal["direction"]; observation: string } {
  const base = `${unit} ${prevPrev} to ${prev}`;
  if (prevPrev <= 0) {
    return prev > 0
      ? { direction: "story_a", observation: `${base}, up from none.` }
      : { direction: "neutral", observation: `${base}.` };
  }
  // Judge on the whole percent the card prints, so "up 10%" is never
  // called "within 10%" (design-qa on #721: 280 to 307 is +9.6%).
  const change = (prev - prevPrev) / prevPrev;
  const printed = Math.round(Math.abs(change) * 100);
  const band = Math.round(VOLUME_STABLE_BAND * 100);
  const pctText = `${printed}%`;
  if (printed >= band) {
    return change < 0
      ? { direction: "story_b", observation: `${base}, down ${pctText}.` }
      : { direction: "story_a", observation: `${base}, up ${pctText}.` };
  }
  return {
    direction: "neutral",
    observation: printed === 0 ? `${base}, unchanged.` : `${base}, ${change < 0 ? "down" : "up"} ${pctText} (under ${band}%).`,
  };
}

function resolveAgingCliffRB(p: InflectionInputs): InflectionResolution {
  const signals: InflectionSignal[] = [];

  const prev = p.prev_season_carries;
  const prevPrev = p.prev_prev_season_carries;
  if (prev != null && prevPrev != null) {
    const { direction, observation } = volumeTrend(prevPrev, prev, "Carries");
    signals.push({
      name: "Workload trend",
      description: "Year-over-year change in rushing carries (touches).",
      confidence: "validated",
      direction,
      observation,
      citation: "Football Outsiders RB age-curve cohort studies",
    });
  } else {
    signals.push({
      name: "Workload trend",
      description: "Year-over-year change in rushing carries (touches).",
      confidence: "validated",
      direction: "data_missing",
      observation: "Prior-season carries not available in current snapshot.",
    });
  }

  const mileage = p.career_carries;
  if (mileage != null) {
    let direction: InflectionSignal["direction"];
    let observation: string;
    if (mileage >= 2000) {
      direction = "story_b";
      observation = `${mileage.toLocaleString("en-US")} career carries through last season (very high mileage tier).`;
    } else if (mileage >= 1500) {
      direction = "story_b";
      observation = `${mileage.toLocaleString("en-US")} career carries through last season (high mileage tier).`;
    } else if (mileage >= 1000) {
      direction = "neutral";
      observation = `${mileage.toLocaleString("en-US")} career carries through last season (moderate mileage).`;
    } else {
      direction = "story_a";
      observation = `${mileage.toLocaleString("en-US")} career carries through last season (low mileage for age).`;
    }
    signals.push({
      name: "Career mileage",
      description: "Total career rushing carries; high mileage accelerates cliff.",
      confidence: "validated",
      direction,
      observation,
      citation: "Multiple cohort studies; PFF career-workload tracking",
    });
  } else {
    signals.push({
      name: "Career mileage",
      description: "Total career rushing carries; high mileage accelerates cliff.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Career carries not yet plumbed from outcome dataset.",
    });
  }

  const drafted = p.same_team_same_position.filter(
    (other) => other.player_id !== p.player_id && other.is_rookie,
  );
  const youngerRBs = p.same_team_same_position.filter(
    (other) =>
      other.player_id !== p.player_id &&
      other.age != null &&
      p.age != null &&
      other.age <= p.age - 3,
  );
  if (p.team == null) {
    signals.push({
      name: "Successor on roster",
      description: "Team has a notably younger RB at same position.",
      confidence: "validated",
      ...NO_TEAM_ROOM,
    });
  } else if (drafted.length > 0) {
    signals.push({
      name: "Successor on roster",
      description: "Team drafted or signed a younger RB at same position.",
      confidence: "validated",
      direction: "story_b",
      observation: `${rostered(drafted.length, "rookie", p.team, "RB")}.`,
      citation: "Depth-chart math; succession signal in dynasty studies",
    });
  } else if (youngerRBs.length >= 1) {
    signals.push({
      name: "Successor on roster",
      description: "Team has a notably younger RB at same position.",
      confidence: "validated",
      direction: "neutral",
      observation: `${rostered(youngerRBs.length, "younger", p.team, "RB")}, none a rookie.`,
    });
  } else {
    signals.push({
      name: "Successor on roster",
      description: "Team has a notably younger RB at same position.",
      confidence: "validated",
      direction: "story_a",
      observation: `No younger ${p.team} RB is rostered in this league.`,
    });
  }

  signals.push(
    buildOpportunitySignal({
      position: "RB",
      prev: p.prev_season_opportunity,
      prevPrev: p.prev_prev_season_opportunity,
    }),
  );

  signals.push({
    name: "Athletic decline indicators",
    description: "Broken-tackle rate, breakaway speed retention, 40-yard speed indicators.",
    confidence: "partial",
    direction: "data_missing",
    observation: "PFF / NextGen athletic metrics not yet in our pipeline. Queued for v2.",
  });

  signals.push({
    name: "OL trajectory",
    description: "Offensive line grade and continuity. Aging RB on declining OL = sharper cliff.",
    confidence: "partial",
    direction: "data_missing",
    observation: "OL grade ingestion queued for v2 (PFF source).",
  });

  const { pA, pB } = blendPrior(0.4, signals, 0.4);
  // Only a back the role data shows as a lead back gets "continued lead
  // role" as his upside story; a committee back or a backup (or a back with
  // no role data) keeps the role he has (issue #718).
  const storyA =
    hadLeadRole([p.prev_season_opportunity, p.prev_prev_season_opportunity]) === true
      ? "Continued lead role"
      : "Keeps his role";
  // The "continued lead role" comparators are lead-back seasons; a back
  // without a lead role keeps only the cliff side.
  const rbComps = compsForLean(
    storyA === "Continued lead role"
      ? AGING_RB_COMPARATORS
      : AGING_RB_COMPARATORS.filter((c) => c.story === "b"),
    pA,
    pB,
  );
  return {
    window: "aging_cliff_rb",
    story_a_label: storyA,
    story_b_label: "Cliff",
    p_story_a: round2(pA),
    p_story_b: round2(pB),
    confidence_summary: confidenceSummary(signals),
    signals,
    comparators: rbComps,
    headline: composeHeadline(p.player_name, "RB end-of-career risk window", pA, pB, storyA, "Cliff"),
    league_chat_framing: composeChatFraming(p.player_name, pA, pB, storyA, "Cliff", rbComps, signals),
  };
}

function resolveAgingCliffWR(p: InflectionInputs): InflectionResolution {
  const signals: InflectionSignal[] = [];

  const prev = p.prev_season_targets;
  const prevPrev = p.prev_prev_season_targets;
  if (prev != null && prevPrev != null) {
    const { direction, observation } = volumeTrend(prevPrev, prev, "Targets");
    signals.push({
      name: "Target trend",
      description: "Year-over-year change in receiving targets.",
      confidence: "validated",
      direction,
      observation,
      citation: "FO + PFF aging WR cohort studies",
    });
  } else {
    signals.push({
      name: "Target trend",
      description: "Year-over-year change in receiving targets.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Prior-season targets not in current pipeline.",
    });
  }

  const drafted = p.same_team_same_position.filter(
    (other) => other.player_id !== p.player_id && other.is_rookie,
  );
  const youngerWRs = p.same_team_same_position.filter(
    (other) =>
      other.player_id !== p.player_id &&
      other.age != null &&
      p.age != null &&
      other.age <= p.age - 4,
  );
  if (p.team == null) {
    signals.push({
      name: "Ascending WR on roster",
      description: "Team has a notably younger WR at same position.",
      confidence: "validated",
      ...NO_TEAM_ROOM,
    });
  } else if (drafted.length > 0) {
    signals.push({
      name: "Ascending WR on roster",
      description: "Team drafted a WR who could displace target share.",
      confidence: "validated",
      direction: "story_b",
      observation: `${rostered(drafted.length, "rookie", p.team, "WR")}.`,
    });
  } else if (youngerWRs.length >= 1) {
    signals.push({
      name: "Ascending WR on roster",
      description: "Team has a notably younger WR.",
      confidence: "validated",
      direction: "neutral",
      observation: `${rostered(youngerWRs.length, "younger", p.team, "WR")}, none a rookie.`,
    });
  } else {
    signals.push({
      name: "Ascending WR on roster",
      description: "Team has a notably younger WR at same position.",
      confidence: "validated",
      direction: "story_a",
      observation: `No younger ${p.team} WR is rostered in this league.`,
    });
  }

  signals.push(
    buildOpportunitySignal({
      position: "WR",
      prev: p.prev_season_opportunity,
      prevPrev: p.prev_prev_season_opportunity,
    }),
  );

  signals.push({
    name: "Separation / route-run efficiency",
    description: "PFF separation and route-run grades; declines precede cliff.",
    confidence: "partial",
    direction: "data_missing",
    observation: "PFF metrics not yet in our pipeline.",
  });

  signals.push({
    name: "QB tier",
    description: "Quality of QB; aging WR with elite QB ages better.",
    confidence: "partial",
    direction: "data_missing",
    observation: "QB tier classification queued for v2.",
  });

  // The finish that decides the upside story, shown so the label is
  // checkable. It names the role, not evidence for either story: it moves
  // neither the odds nor the evidence tally (design-qa on #741).
  const evidence = [...signals];
  const finishes = [
    p.prev_season_wr_finish != null ? `WR${p.prev_season_wr_finish} last season` : null,
    p.prev_prev_season_wr_finish != null ? `WR${p.prev_prev_season_wr_finish} the season before` : null,
  ].filter((x): x is string => x != null);
  if (finishes.length > 0) {
    signals.push({
      name: "Recent WR finish",
      description: `Finish among NFL wide receivers in PPR points. A top-${WR1_FINISH} finish is a WR1 season.`,
      confidence: "validated",
      direction: "neutral",
      observation: `${finishes.join(", ")} (PPR points).`,
    });
  }

  const { pA, pB } = blendPrior(0.35, evidence, 0.4);
  // Only a receiver with a WR1 season (a top-12 WR finish in PPR points)
  // in one of the last two seasons gets "continued WR1 production" as his
  // upside story; anyone else, or a receiver with no finish data, keeps
  // the role he has (issue #722, the WR twin of #718).
  const wr1 =
    hadWr1Season([p.prev_season_wr_finish, p.prev_prev_season_wr_finish]) === true;
  const storyA = wr1 ? "Continued WR1 production" : "Keeps his role";
  // The WR1 comparators are WR1 seasons; a receiver without one
  // keeps only the cliff side.
  const wrComps = compsForLean(
    wr1 ? AGING_WR_COMPARATORS : AGING_WR_COMPARATORS.filter((c) => c.story === "b"),
    pA,
    pB,
  );
  return {
    window: "aging_cliff_wr",
    story_a_label: storyA,
    story_b_label: "Cliff",
    p_story_a: round2(pA),
    p_story_b: round2(pB),
    confidence_summary: confidenceSummary(evidence),
    signals,
    comparators: wrComps,
    headline: composeHeadline(p.player_name, "WR end-of-career risk window", pA, pB, wr1 ? "Continued WR1" : storyA, "Cliff"),
    league_chat_framing: composeChatFraming(p.player_name, pA, pB, storyA, "Cliff", wrComps, signals),
  };
}

function resolveAgingCliffTE(p: InflectionInputs): InflectionResolution {
  const signals: InflectionSignal[] = [];
  const prev = p.prev_season_targets;
  const prevPrev = p.prev_prev_season_targets;
  if (prev != null && prevPrev != null) {
    const { direction, observation } = volumeTrend(prevPrev, prev, "Targets");
    signals.push({
      name: "Target trend",
      description: "Year-over-year target change.",
      confidence: "validated",
      direction,
      observation,
    });
  } else {
    signals.push({
      name: "Target trend",
      description: "Year-over-year target change.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Prior-season targets not available.",
    });
  }
  const drafted = p.same_team_same_position.filter(
    (other) => other.player_id !== p.player_id && other.is_rookie,
  );
  signals.push({
    name: "Successor on roster",
    description: "Team drafted a rookie TE.",
    confidence: "validated",
    ...(p.team == null
      ? NO_TEAM_ROOM
      : drafted.length > 0
        ? { direction: "story_b", observation: `${rostered(drafted.length, "rookie", p.team, "TE")}.` }
        : { direction: "story_a", observation: `No rookie ${p.team} TE is rostered in this league.` }),
  });
  signals.push(
    buildOpportunitySignal({
      position: "TE",
      prev: p.prev_season_opportunity,
      prevPrev: p.prev_prev_season_opportunity,
    }),
  );

  signals.push({
    name: "12-personnel rate",
    description: "How often the offense uses 2-TE sets; TE-friendly schemes age better.",
    confidence: "partial",
    direction: "data_missing",
    observation: "Scheme classification not yet in pipeline.",
  });
  signals.push({
    name: "OC tenure",
    description: "TE production correlates with OC continuity.",
    confidence: "partial",
    direction: "data_missing",
    observation: "OC tenure not yet in pipeline.",
  });
  const { pA, pB } = blendPrior(0.35, signals, 0.4);
  return {
    window: "aging_cliff_te",
    story_a_label: "Continued TE1 production",
    story_b_label: "Cliff",
    p_story_a: round2(pA),
    p_story_b: round2(pB),
    confidence_summary: confidenceSummary(signals),
    signals,
    comparators: compsForLean(AGING_TE_COMPARATORS, pA, pB),
    headline: composeHeadline(p.player_name, "TE end-of-career risk window", pA, pB, "Continued TE1", "Cliff"),
    league_chat_framing: composeChatFraming(p.player_name, pA, pB, "Continued TE1 production", "Cliff", compsForLean(AGING_TE_COMPARATORS, pA, pB), signals),
  };
}

function resolveAgingCliffQB(p: InflectionInputs): InflectionResolution {
  const signals: InflectionSignal[] = [
    {
      name: "Mobility retention",
      description: "Rushing-yard production trend; mobile QBs cliff harder than pocket passers.",
      confidence: "partial",
      direction: "data_missing",
      observation: "QB rushing-yard tracking by year queued for v2.",
    },
    {
      name: "Supporting cast",
      description: "WR room quality and OL stability.",
      confidence: "partial",
      direction: "data_missing",
      observation: "Cast quality classification queued for v2.",
    },
    {
      name: "OC continuity",
      description: "Same OC year-over-year; mid-30s QBs benefit from system stability.",
      confidence: "partial",
      direction: "data_missing",
      observation: "OC tracking queued for v2.",
    },
  ];
  const priorA = 0.55;
  const priorB = 0.45;
  return {
    window: "aging_cliff_qb",
    story_a_label: "Continued production",
    story_b_label: "Cliff",
    p_story_a: round2(priorA),
    p_story_b: round2(priorB),
    confidence_summary: confidenceSummary(signals),
    signals,
    comparators: compsForLean(AGING_QB_COMPARATORS, priorA, priorB),
    headline: composeHeadline(p.player_name, "QB end-of-career window", priorA, priorB, "Continued production", "Cliff"),
    league_chat_framing: composeChatFraming(p.player_name, priorA, priorB, "Continued production", "Cliff", compsForLean(AGING_QB_COMPARATORS, priorA, priorB), signals),
  };
}

/** "On IR", "Out", "Suspended": the reason a rookie has no games, from Sleeper's status. */
function statusPhrase(status: string): string {
  if (status === "IR" || status === "PUP") return `On ${status}`;
  if (status === "NA") return "Not active";
  if (status === "COV") return "On the COVID list";
  return status;
}

/** Why a rookie is not playing, or null when he can. No NFL team comes before any status. */
function notPlayingReason(p: Pick<InflectionInputs, "team" | "injury_status">): string | null {
  if (p.team == null) return "Not on an NFL team";
  return p.injury_status && UNAVAILABLE_STATUSES.has(p.injury_status) ? statusPhrase(p.injury_status) : null;
}

function rookieSeasonLine(
  season: NonNullable<InflectionInputs["rookie_season"]>,
  why: string | null,
): string {
  if (season.games_played <= 0 || season.ppg == null) {
    return why ? `${why}, no games played this season.` : "No games played this season yet.";
  }
  // "this season" names the window: every NFL game he played, on any
  // roster. Coach's lineup rate (lineup_call ppg_basis) counts only his
  // weeks for the user's roster, a different number (Malachi Fields, 7.4
  // here vs 4.4 there, 2026-12-15).
  const base = `Averaging ${season.ppg.toFixed(1)} ${season.scoring_label} points a game over ${season.games_played} ${season.games_played === 1 ? "game" : "games"} this season`;
  return season.role_line ? `${base}; ${season.role_line}.` : `${base}.`;
}

function resolveRookieDebut(p: InflectionInputs): InflectionResolution {
  const signals: InflectionSignal[] = [];

  const pick = p.draft_pick_overall;
  if (pick != null) {
    const { direction, observation } = draftCapitalRead(pick);
    signals.push({
      name: "Draft capital",
      description: "Where the player was drafted; hit rates step down by round.",
      confidence: "validated",
      direction,
      observation,
      citation: "Massey-Thaler 2013 + Football Outsiders rookie hit-rate tables",
    });
  } else {
    signals.push({
      name: "Draft capital",
      description: "Where the player was drafted.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Draft pick number not in current snapshot.",
    });
  }

  // The NFL room, one count in every league (#797); the league's rosters only
  // when no depth-chart read reached the card.
  // On the NFL chart only players ahead of him (lower depth order) who can
  // play count: not IR / PUP / Out / Inactive (design-qa on #933).
  const myDepth = p.nfl_depth_order ?? null;
  const established = p.nfl_room
    ? p.nfl_room.filter(
        (other) =>
          other.player_id !== p.player_id &&
          other.years_exp != null &&
          other.years_exp >= 1 &&
          !(other.injury_status && UNAVAILABLE_STATUSES.has(other.injury_status)) &&
          other.status !== "Inactive" &&
          (myDepth == null || (other.depth_chart_order != null && other.depth_chart_order < myDepth)),
      )
    : p.same_team_same_position.filter(
        (other) => other.player_id !== p.player_id && other.years_exp != null && other.years_exp >= 1,
      );
  const { direction, observation } = p.team == null ? NO_TEAM_ROOM : roomRead(p.position, established.length);
  signals.push({
    name: "Position-room saturation",
    description: "Count of established players ahead at the same position on the team.",
    confidence: "validated",
    direction,
    observation,
    citation: "Depth-chart math; rookie target / touch share studies",
  });

  signals.push({
    name: p.position === "RB" ? "OL run-block grade" : p.position === "QB" ? "Supporting cast" : "QB tier",
    description:
      p.position === "RB"
        ? "OL grade strongly correlates with rookie RB Year-1 output."
        : p.position === "QB"
          ? "Supporting cast and line quality shape a rookie QB's Year-1 output."
          : "QB quality strongly correlates with rookie WR/TE Year-1 output.",
    confidence: "validated",
    direction: "data_missing",
    observation:
      p.position === "RB"
        ? "PFF OL run-block grade queued for v2 ingestion."
        : p.position === "QB"
          ? "Supporting cast classification queued for v2."
          : "QB tier classification queued for v2.",
  });

  signals.push({
    name: "Scheme fit",
    description: "Scheme alignment with athletic profile (air-raid speed, gap-RB power).",
    confidence: "partial",
    direction: "data_missing",
    observation: "Scheme tag for receiving / rushing scheme queued for v2.",
  });

  const pre = blendPrior(0.35, signals, 0.5);
  const season = p.rookie_season ?? null;
  // In season his own production moves the split (productionSplit); the
  // preseason split stays as provenance.
  const prod = season ? productionSplit(season, p.position, pre.pA) : null;
  if (season) {
    // The preseason split above read the room by head count; once he has
    // played, the card says what the room has done to his snaps.
    const now = p.team == null ? null : roomReadInSeason(p.position, established.length, season.snap_share_in_games);
    const i = signals.findIndex((s) => s.name === "Position-room saturation");
    if (now && i >= 0) {
      signals[i] = {
        ...signals[i],
        description: "Established players at his position on the team, against his snap share this season.",
        direction: now.direction,
        observation: now.observation,
      };
    }
  }
  if (prod && season) {
    const lineText =
      season.line_ppg != null && season.line_slots != null && season.ppg != null
        ? `; ${fmt1(season.ppg)} against a startable line of ${fmt1(season.line_ppg)} (the ${ordinalOf(season.line_slots)} best rostered ${p.position})`
        : "";
    signals.push({
      name: "This season's production",
      description: "Points a game against this league's startable line at his position, and his place among its rostered rookies.",
      confidence: "partial",
      // A decided season points at no story: the observation says where it ended (#797).
      direction: prod.decided || prod.short ? "neutral" : prod.pProd >= 2 / 3 ? "story_a" : prod.pProd <= 1 / 3 ? "story_b" : "neutral",
      observation:
        season.games_played <= 0 || season.ppg == null
          ? // One reach rule with the read (prod.decided); the stat line already says no games (design-qa on #933).
            `${prod.decided ? "Too few weeks left to reach the 3 games a read needs" : "No games to set against the line yet"}${season.line_ppg != null && season.line_slots != null ? ` (startable line ${fmt1(season.line_ppg)}, the ${ordinalOf(season.line_slots)} best rostered ${p.position})` : ""}.`
          : season.rank_line
            ? // A decided card's lead already states points against the line (design-qa on #933).
              `${season.rank_line}${prod.decided ? "" : lineText}.`
            : `${fmt1(season.ppg)} ${season.scoring_label} points a game${lineText.replace(/^; [\d.]+/, "")}.`,
    });
  }
  const pA = prod ? prod.pA : pre.pA;
  const pB = 1 - pA;
  // Comparators are keyed by the rookie's own position and draft tier; a
  // position or tier with none curated shows none (never the WR list).
  // A decided season, or no NFL team, is no breakout-or-bust race: no examples of one (#797).
  const rookieComps = prod?.decided || prod?.short || p.team == null ? [] : compsForLean(rookieComparatorsFor(p.position, p.draft_pick_overall), pA, pB);
  const preSplit = splitPcts(pre.pA, pre.pB);
  const nowSplit = splitPcts(pA, pB);
  const inSeasonRead = season
    ? {
        games_played: season.games_played,
        line: rookieSeasonLine(season, notPlayingReason(p)),
        rank_line: season.rank_line,
        preseason_read: `Preseason read: ${preSplit.a}% Year-1 breakout, ${preSplit.b}% slow start / bust.`,
        current_read: prod
          ? prod.decided
            ? seasonDecidedRead({
                gamesPlayed: season.games_played,
                ppg: season.ppg,
                line: season.line_ppg,
                lineSlots: season.line_slots,
                position: p.position,
                why: notPlayingReason(p),
                gamesLeft: season.weeks_left ?? season.games_left ?? 0,
              })
            : prod.short
              ? seasonShortRead({ gamesPlayed: season.games_played, weeksLeft: season.weeks_left ?? 0 })
              : `Read now, counting his season: ${nowSplit.a}% Year-1 breakout, ${nowSplit.b}% slow start / bust.`
          : null,
      }
    : undefined;
  if (inSeasonRead) {
    return {
      window: "rookie_debut",
      story_a_label: "Year-1 breakout",
      story_b_label: "Slow start / bust",
      // A decided season carries no odds anywhere it is read (#797).
      p_story_a: prod?.decided || prod?.short ? null : round2(pA),
      p_story_b: prod?.decided || prod?.short ? null : round2(pB),
      ...(prod?.decided ? { season_decided: true } : prod?.short ? { season_short: true } : {}),
      confidence_summary: confidenceSummary(signals, { hideMissing: true }),
      signals,
      comparators: rookieComps,
      comparator_group: rookieGroupLabel(p.position, p.draft_pick_overall),
      in_season_read: inSeasonRead,
      headline: `${p.player_name} rookie season: ${inSeasonRead.line}${inSeasonRead.rank_line ? ` ${inSeasonRead.rank_line}.` : ""}${inSeasonRead.current_read ? ` ${inSeasonRead.current_read}` : ""} ${inSeasonRead.preseason_read}`,
      league_chat_framing: `${p.player_name}: ${inSeasonRead.line}${inSeasonRead.rank_line ? ` ${inSeasonRead.rank_line}.` : ""}${inSeasonRead.current_read ? ` ${inSeasonRead.current_read}` : ""} ${inSeasonRead.preseason_read}${prod?.decided ? "" : prod?.short ? " What would change the read: him getting on the field." : " What would change the read: a change in his snap share or target volume."}`,
    };
  }
  return {
    window: "rookie_debut",
    story_a_label: "Year-1 breakout",
    story_b_label: "Slow start / bust",
    p_story_a: round2(pA),
    p_story_b: round2(pB),
    confidence_summary: confidenceSummary(signals, { hideMissing: true }),
    signals,
    comparators: rookieComps,
    comparator_group: rookieGroupLabel(p.position, p.draft_pick_overall),
    headline: composeHeadline(p.player_name, "Rookie debut window", pA, pB, "Year-1 breakout", "Slow start / bust"),
    league_chat_framing: composeChatFraming(p.player_name, pA, pB, "Year-1 breakout", "Slow start / bust", rookieComps, signals),
  };
}

function resolvePostInjury(p: InflectionInputs): InflectionResolution {
  const signals: InflectionSignal[] = [
    {
      name: "Compounding-news count",
      description: "How many news items in the offseason mention this player's injury, role, or trade.",
      confidence: "partial",
      direction:
        p.compounding_news_count != null && p.compounding_news_count >= 4
          ? "story_b"
          : "neutral",
      observation:
        p.compounding_news_count != null
          ? `${p.compounding_news_count} compounding-news items in offseason.`
          : "Not coded for this player.",
      citation: "v1 RB signal extraction (in-house)",
    },
    {
      name: "Injury type and recency",
      description: "ACL vs Achilles vs soft-tissue chronic; recovery curves differ sharply.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Injury-history signal queued for v2 extraction.",
      citation: "Sports-medicine literature on ACL/Achilles return curves",
    },
    {
      name: "Age at injury",
      description: "Players under 26 recover better than 28+ for ACL/Achilles/concussion windows.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Tied to v2 injury-history extraction.",
    },
    {
      name: "Position athleticism dependency",
      description: "Speed / explosion players recover slower than possession-style players.",
      confidence: "validated",
      direction: "data_missing",
      observation: "Athleticism profile queued for v2.",
    },
    {
      name: "Pre-injury career mileage",
      description: "High-mileage players have worse post-injury recovery outcomes.",
      confidence: "partial",
      direction: "data_missing",
      observation: "Career mileage tied to v2 outcome ingestion expansion.",
    },
  ];
  const priorA = 0.3;
  const priorB = 0.7;
  return {
    window: "post_major_injury",
    story_a_label: "Full return",
    story_b_label: "Diminished return",
    p_story_a: round2(priorA),
    p_story_b: round2(priorB),
    confidence_summary: confidenceSummary(signals),
    signals,
    comparators: compsForLean(POST_INJURY_COMPARATORS, priorA, priorB),
    headline: composeHeadline(p.player_name, "Post-major-injury return window", priorA, priorB, "Full return", "Diminished return"),
    league_chat_framing: composeChatFraming(p.player_name, priorA, priorB, "Full return", "Diminished return", compsForLean(POST_INJURY_COMPARATORS, priorA, priorB), signals),
  };
}

export function resolveInflectionWindow(
  window: ActiveWindow,
  inputs: InflectionInputs,
): InflectionResolution {
  switch (window) {
    case "aging_cliff_rb":
      return resolveAgingCliffRB(inputs);
    case "aging_cliff_wr":
      return resolveAgingCliffWR(inputs);
    case "aging_cliff_te":
      return resolveAgingCliffTE(inputs);
    case "aging_cliff_qb":
      return resolveAgingCliffQB(inputs);
    case "rookie_debut":
      return resolveRookieDebut(inputs);
    case "post_major_injury":
      return resolvePostInjury(inputs);
  }
}
