/**
 * Engine Integrity checks.
 *
 * "Did the engine see what it was supposed to see?" Single backstop
 * suite that runs N independent integrity assertions over the
 * snapshot, available pool, player values, and synthesized decision.
 * Any severe failure renders an unconditional danger banner on the
 * league hub; warnings show in `?diagnose=1`.
 *
 * Pattern that established this module: the Sam LaPorta incident
 * 2026-04-25, where a top-100 undrafted player was silently absent
 * from `available` because Sleeper's `roster.players` field
 * carried stale prior-season state. The Coach correctly hedged but
 * the Decision card surfaced wrong recommendations. Per user
 * 2026-04-25: "this is one of the most obvious core parts of this
 * product"; data integrity is non-negotiable EXPECTED behavior.
 *
 * Per user direction 2026-04-25: be 100% perfect on expected
 * behavior; experimental work goes on the delighter side. This
 * module is the expected-behavior backstop. Each check is a pure
 * function over already-loaded state, runs in O(n) over the pool,
 * and never makes external calls. Total render cost is sub-10ms.
 *
 * Add a new risk: add a new function plus one entry in
 * `runEngineIntegrityChecks`. No new infrastructure per check.
 */

import type { LeagueSnapshot } from "../strategy/league-state/snapshot";
import type { AvailablePlayer } from "./available";
import { isLiveDraft } from "../sleeper/roster-ownership";
import type { PlayerValue } from "./values";
import type { Decision } from "../strategy/decision-synthesis/types";
import { effectiveStarterReqs } from "../strategy/decision-synthesis/synthesize";
import { buildFormatRulesFromSnapshot } from "../engine/llm-contract";
import { runCompletenessSanityChecks, COMPLETENESS_LIMIT } from "./sanity";
import { countNoun } from "@/lib/voice/count-noun";

export type IntegrityKind =
  | "pool_missing_player"
  | "drafted_in_available"
  | "roster_not_found"
  | "roster_identity_mismatch"
  | "position_unknown"
  | "format_mismatch"
  | "cache_stale"
  | "starter_reqs_drift"
  | "availability_incoherent"
  | "cross_source_position"
  | "weak_recommendation"
  | "pricing_unresolved";

export type IntegritySeverity = "severe" | "warning";

export type IntegrityIssue = {
  kind: IntegrityKind;
  severity: IntegritySeverity;
  headline: string;
  detail: string;
  evidence: string;
  /** Optional numeric fact for user copy (cache_stale: age in hours). */
  value?: number;
};

export type IntegrityReport = {
  severity: "ok" | "severe" | "warning";
  issues: IntegrityIssue[];
  severe_count: number;
  warning_count: number;
};

export function runEngineIntegrityChecks(args: {
  snap: LeagueSnapshot;
  available: AvailablePlayer[];
  playerValues: Map<string, PlayerValue>;
  decision: Decision | null;
  rosterPositionsRaw: string[];
  playersFetchedAt: number | null;
  /**
   * Who is viewing. A viewer with no Sleeper identity, or one who is not a
   * member of this league, has no roster to find: that is a missing
   * identity (the page shows "No team for X"), not a data fault, so
   * roster_not_found drops to a warning and opens no incident. Omitted:
   * treated as a member (the strict, pre-2026-12-05 behavior).
   */
  viewer?: ViewerIdentity;
}): IntegrityReport {
  const issues: IntegrityIssue[] = [];

  issues.push(...runPoolCompletenessCheck(args));
  issues.push(...runDraftedPresenceCheck(args));
  issues.push(...runRosterIdentificationCheck(args));
  issues.push(...runRosterIdentityVerification(args));
  issues.push(...runPositionNormalizationCheck(args));
  issues.push(...runFormatDetectionCheck(args));
  issues.push(...runCacheFreshnessCheck(args));
  issues.push(...runStarterReqsConsistencyCheck(args));
  issues.push(...runAvailabilityCoherenceCheck(args));
  issues.push(...runCrossSourcePositionCheck(args));
  issues.push(...runDecisionStrengthCheck(args));
  issues.push(...runPricingResolutionCheck(args));

  const severe = issues.filter((i) => i.severity === "severe");
  const warnings = issues.filter((i) => i.severity === "warning");
  return {
    severity: severe.length > 0 ? "severe" : warnings.length > 0 ? "warning" : "ok",
    issues,
    severe_count: severe.length,
    warning_count: warnings.length,
  };
}

// 1. Pool completeness. Reuses the existing FantasyCalc-baseline
// check from sanity.ts and projects results into the unified
// IntegrityIssue shape. The LaPorta-class bug.
//
// Bug fix 2026-05-15 (Do or Dynasty incident): the prior implementation
// only treated current-draft picks_made as "rostered." For returning
// dynasty leagues with no active draft, every consensus top player
// who is correctly excluded from `available` because they're on a
// roster from a prior season fired as "silently missing." Founder
// reported 169 severe issues on a clean pre-draft league. Fix: also
// include every player on any current roster.players list in the
// rostered set so the check distinguishes "rostered" from "missing."
function runPoolCompletenessCheck(args: {
  snap: LeagueSnapshot;
  available: AvailablePlayer[];
  playerValues: Map<string, PlayerValue>;
}): IntegrityIssue[] {
  const rosteredIds = new Set<string>();
  for (const p of args.snap.draft.picks_made) {
    if (p.player_id) rosteredIds.add(p.player_id);
  }
  for (const r of args.snap.rosters) {
    for (const pid of r.player_ids) {
      if (pid) rosteredIds.add(pid);
    }
  }
  const missing = runCompletenessSanityChecks({
    available: args.available,
    playerValues: args.playerValues,
    draftedIds: rosteredIds,
  });
  return missing.map((m) => ({
    kind: "pool_missing_player" as const,
    severity: "severe" as const,
    headline: `${m.name} (${m.position ?? "?"}, consensus #${m.consensus_rank}) silently missing from available pool`,
    detail: `Top-100 consensus player who is neither in the available pool nor in the drafted set. Recommendations downstream may exclude this player as a candidate.`,
    evidence: `player_id ${m.player_id}, consensus_rank ${m.consensus_rank}, raw_value ${m.raw_value.toFixed(1)}`,
  }));
}

// 2. Drafted-in-available. The inverse of LaPorta. If a drafted
// player_id appears in the available pool, the engine could
// recommend an already-taken player.
function runDraftedPresenceCheck(args: {
  snap: LeagueSnapshot;
  available: AvailablePlayer[];
}): IntegrityIssue[] {
  // Taken means what the pool excludes: the pick log while the draft is live, the rosters once it is
  // done (ownedPlayerIds rule). After completion a drafted-then-dropped player is a free agent, not
  // a taken player (Jayden Daniels in Imaginary Football, Dec 15).
  const draftedIds = new Set<string>();
  if (isLiveDraft(args.snap.draft.status)) {
    for (const p of args.snap.draft.picks_made) {
      if (p.player_id) draftedIds.add(p.player_id);
    }
  } else {
    for (const r of args.snap.rosters) for (const id of r.player_ids) draftedIds.add(id);
  }
  const issues: IntegrityIssue[] = [];
  for (const player of args.available) {
    if (!draftedIds.has(player.id)) continue;
    issues.push({
      kind: "drafted_in_available",
      severity: "severe",
      headline: `${player.name} (${player.position ?? "?"}) is in the available pool but already taken`,
      detail: `player_id is taken (in the pick log while the draft is live, on a roster after it) and also in the available pool. The engine could recommend a player who is no longer available.`,
      evidence: `player_id ${player.id}, position ${player.position ?? "?"}, team ${player.team ?? "?"}`,
    });
    // Cap reporting at first 5 to keep banner readable. The
    // pattern, not the count, is the trust signal.
    if (issues.length >= 5) break;
  }
  return issues;
}

/** The page's viewer: their Sleeper user id and whether they are in the league. */
export interface ViewerIdentity {
  sleeperUserId: string | null;
  isLeagueMember: boolean;
}

/**
 * True when the viewer should own a roster here: a known Sleeper user who
 * is in the league's member list. Only then is "no roster matched" a fault.
 */
export function viewerExpectsRoster(viewer: ViewerIdentity | undefined): boolean {
  if (!viewer) return true;
  return !!viewer.sleeperUserId && viewer.isLeagueMember;
}

// 3. Roster identification. find(r => r.is_me) must return non-null
// or the entire user-roster pipeline is poisoned. Severe only when the
// viewer is a league member (co-owner mapping, stale id): a signed-out
// visitor or a name that is not in the league is a warning (incident
// #432, 2026-12-05: a journey run as ladovina11 on 12 Man.).
function runRosterIdentificationCheck(args: {
  snap: LeagueSnapshot;
  viewer?: ViewerIdentity;
}): IntegrityIssue[] {
  const me = args.snap.rosters.find((r) => r.is_me);
  if (me) return [];
  if (!viewerExpectsRoster(args.viewer)) {
    return [
      {
        kind: "roster_not_found",
        severity: "warning",
        headline: "No roster for this viewer in this league",
        detail:
          "The viewer has no Sleeper identity on this request, or is not a member of this league, so there is no roster to match. The page shows league-wide reads and a prompt to sign in or check the name.",
        evidence: `Total rosters: ${args.snap.rosters.length}; viewer ${args.viewer?.sleeperUserId ?? "unknown"}, league member: ${args.viewer?.isLeagueMember ? "yes" : "no"}`,
      },
    ];
  }
  return [
    {
      kind: "roster_not_found",
      severity: "severe",
      headline: "Your roster could not be identified in this league",
      detail:
        "snap.rosters.find(r => r.is_me) returned null. Possible causes: you are a co-owner (not primary owner), your Sleeper username changed, or the user-id mapping is stale. Until this is resolved every roster-aware surface (Decision card, position counts, anchors, Coach context) will treat you as having no players.",
      evidence: `Total rosters: ${args.snap.rosters.length}; none flagged is_me`,
    },
  ];
}

// 3b. Roster identity verification. The is_me roster passed the
// find() guard but may still be the wrong roster (wrong username
// in URL, stale profile mapping, navigation accident landed on
// someone else's hub). Cross-check against ground truth: during
// an active draft, picks_made is authoritative on which roster
// owns which players. If is_me roster has zero attributed picks
// while the draft has picks, the identity is almost certainly
// wrong. Pattern: Strawhatdoofy hub viewed under izzydabomb
// session 2026-04-25.
function runRosterIdentityVerification(args: {
  snap: LeagueSnapshot;
}): IntegrityIssue[] {
  const me = args.snap.rosters.find((r) => r.is_me);
  if (!me) return [];
  const picks = args.snap.draft.picks_made;
  if (picks.length === 0) return [];
  const minePickCount = picks.filter(
    (p) => p.roster_id === me.roster_id,
  ).length;
  if (minePickCount > 0) return [];

  // Has the user's slot been reached yet? In a snake-or-linear draft
  // for slot N, the first pick belonging to slot N is pick_no N in
  // round 1. If the most recent pick number is below the user's slot,
  // zero attributed picks is the NORMAL state (the user hasn't been
  // up yet). The integrity check should only fire when picks SHOULD
  // exist but are missing.
  //
  // Founder report 2026-05-18: SEVERE banner fired on a startup draft
  // at pick 1.10 because the user (slot 10) had not picked yet. Zero
  // picks for slot 10 with 9 picks made is correct behavior, not a
  // mismatch. The check was treating "draft has progressed" as binary
  // (picks.length > 0) instead of slot-aware.
  const mySlot = args.snap.draft.my_slot;
  const nextPickNo = args.snap.draft.next_pick_no;
  if (
    typeof mySlot === "number" &&
    typeof nextPickNo === "number" &&
    nextPickNo <= mySlot
  ) {
    // Draft has not yet reached the user's slot. Zero picks is normal.
    return [];
  }

  return [
    {
      kind: "roster_identity_mismatch",
      severity: "severe",
      headline: `You are mapped to roster ${me.roster_id} but Sleeper shows zero picks for that roster in this draft`,
      detail:
        "The hub identified your roster from owner_id matching, but ground-truth draft picks attribute zero selections to that roster while the draft has progressed. You are almost certainly viewing the wrong team. Common causes: a stale ?username= in the URL, a navigation that loaded another manager's view, or a saved-username mismatch. Every recommendation below this banner reflects the WRONG team's roster.",
      evidence: `is_me roster_id=${me.roster_id}, owner_id=${me.owner_id}, picks_in_draft=${picks.length}, picks_attributed_to_me=${minePickCount}, my_slot=${args.snap.draft.my_slot}, next_pick_no=${args.snap.draft.next_pick_no}`,
    },
  ];
}

// 4. Position normalization. If players on the user's roster have
// unrecognized positions, position_counts undercounts them and the
// "fill X hole" math is wrong (engine sees 0 RB when user has 1).
function runPositionNormalizationCheck(args: {
  snap: LeagueSnapshot;
}): IntegrityIssue[] {
  const me = args.snap.rosters.find((r) => r.is_me);
  if (!me) return [];
  const counted =
    me.position_counts.QB +
    me.position_counts.RB +
    me.position_counts.WR +
    me.position_counts.TE +
    me.position_counts.K +
    me.position_counts.DST;
  const expected = me.player_ids.length;
  const unknown = expected - counted;
  if (unknown <= 0) return [];
  return [
    {
      kind: "position_unknown",
      // Warning, not severe (2026-11-27): it logs and shows under
      // ?diagnose=1 but never puts a red banner on the page. Two-way
      // players (Travis Hunter: position "DB", fantasy_positions WR) now
      // resolve through `playerPosition`; what is left here is IDP or a
      // record with no fantasy position, which no skill-position math reads.
      severity: "warning",
      headline: `${countNoun(unknown, "player")} on your roster ${unknown === 1 ? "has" : "have"} unrecognized position`,
      detail: `These players don't count toward starter-requirement math. The engine may report wrong holes (e.g., "fill RB hole" when you actually have an RB the system can't categorize). Likely causes: Sleeper schema change, new position code, or stale player record without a position field.`,
      evidence: `player_ids on roster: ${expected}, counted by position: ${counted}, unaccounted: ${unknown}`,
    },
  ];
}

// 5. Format detection. detectFormat and parseStarterSlots both look
// at roster_positions but historically used different variant
// strings. Cross-check here so future divergence fires immediately.
const SUPERFLEX_VARIANTS = new Set([
  "SUPER_FLEX",
  "SUPERFLEX",
  "SF",
  "Q_FLEX",
]);

function runFormatDetectionCheck(args: {
  snap: LeagueSnapshot;
  rosterPositionsRaw: string[];
}): IntegrityIssue[] {
  const rawHasSf = args.rosterPositionsRaw.some((p) =>
    SUPERFLEX_VARIANTS.has(p.toUpperCase()),
  );
  const detectedSf =
    args.snap.format === "superflex" || args.snap.format === "2qb";
  // 2qb format has no SF slot but has 2 QB hard slots; hasSf=false
  // detectedSf=true is OK in that case. We compare strictly the SF
  // path: if rawHasSf disagrees with the parsed superflex count,
  // that's the bug class.
  const parsedSf = args.snap.starter_slots.superflex > 0;
  if (rawHasSf === parsedSf) return [];
  return [
    {
      kind: "format_mismatch",
      severity: "severe",
      headline: rawHasSf
        ? "League roster_positions contains a super-flex slot but starter_slots.superflex is 0"
        : "starter_slots.superflex is non-zero but no super-flex slot in roster_positions",
      detail: `parseStarterSlots and the raw roster_positions disagree on whether this league has a super-flex slot. This is the SF QB starter bug class: a misread here makes the engine treat a superflex league as 1QB or vice versa, producing wrong starter-need math everywhere.`,
      evidence: `roster_positions: ${args.rosterPositionsRaw.join(", ")} · parsed superflex count: ${args.snap.starter_slots.superflex}`,
    },
  ];
}

// 6. Cache freshness. Stale players blob = stale teams, missed
// trades, missed retirements. Warning at 24h, severe at 48h.
function runCacheFreshnessCheck(args: {
  playersFetchedAt: number | null;
}): IntegrityIssue[] {
  if (args.playersFetchedAt == null) return [];
  const ageMs = Date.now() - args.playersFetchedAt;
  const ageHours = ageMs / (1000 * 60 * 60);
  if (ageHours <= 24) return [];
  return [
    {
      kind: "cache_stale",
      severity: ageHours > 48 ? "severe" : "warning",
      headline: `Players cache is ${Math.round(ageHours)} hours old`,
      value: Math.round(ageHours),
      detail:
        "Stale data risks missed mid-season trades, retired players still appearing, position changes, and roster transactions. Hub auto-refreshes daily; if this banner persists, the refresh is failing (Sleeper rate-limit, network error, or schema change).",
      evidence: `Last fetch: ${new Date(args.playersFetchedAt).toISOString()}`,
    },
  ];
}

// 7. Starter-reqs consistency. effectiveStarterReqs (used by the
// engine for fill_starter rules) and qb_starters_max (used by the
// LLM contract) must produce the same QB number. If they ever
// drift, the SF QB starter bug returns.
function runStarterReqsConsistencyCheck(args: {
  snap: LeagueSnapshot;
}): IntegrityIssue[] {
  const eng = effectiveStarterReqs(args.snap);
  const fr = buildFormatRulesFromSnapshot(args.snap);
  if (eng.QB === fr.qb_starters_max) return [];
  return [
    {
      kind: "starter_reqs_drift",
      severity: "severe",
      headline: `QB starter-need disagreement: engine=${eng.QB}, LLM contract=${fr.qb_starters_max}`,
      detail: `effectiveStarterReqs and format_rules.qb_starters_max are supposed to produce the same number for QB (hard.QB + superflex). Drift here means the Decision card and the Coach disagree about whether the user has a QB hole. This is the bug class shipped in 3c61992.`,
      evidence: `effectiveStarterReqs.QB=${eng.QB}, qb_starters_max=${fr.qb_starters_max}`,
    },
  ];
}

// 8. Availability coherence. A candidate flagged "probably_gone" on
// the Top 3 must not also be a primary recommendation in the Next
// Picks Plan at the corresponding slot. The Higgins bug class.
function runAvailabilityCoherenceCheck(args: {
  decision: Decision | null;
}): IntegrityIssue[] {
  if (!args.decision) return [];
  const probablyGoneNames = new Set<string>();
  for (const c of args.decision.top_candidates) {
    if (c.availability_next_pick === "probably_gone") {
      probablyGoneNames.add(c.name);
    }
  }
  if (probablyGoneNames.size === 0) return [];
  const issues: IntegrityIssue[] = [];
  for (const item of args.decision.next_picks_plan) {
    for (const name of item.target_names) {
      if (!probablyGoneNames.has(name)) continue;
      issues.push({
        kind: "availability_incoherent",
        severity: "severe",
        headline: `${name} is flagged "probably gone by next pick" but recommended at ${item.pick_label}`,
        detail: `The engine identified this player as fragile-to-gone before your next slot, then recommended him AT that slot. This is the Higgins bug class: divergent ADP filters between the candidate badge and the next-picks-plan pool. They must use the same predicate.`,
        evidence: `pick_label ${item.pick_label}, target_position ${item.target_position}`,
      });
      if (issues.length >= 3) return issues;
    }
  }
  return issues;
}

// 9. Cross-source position check. FantasyCalc and Sleeper both
// publish position; if they disagree on a top-100 player, one
// source is wrong and we want to know.
function runCrossSourcePositionCheck(args: {
  available: AvailablePlayer[];
  playerValues: Map<string, PlayerValue>;
}): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const cap = Math.min(args.available.length, 100);
  for (let i = 0; i < cap; i++) {
    const p = args.available[i];
    const v = args.playerValues.get(p.id);
    if (!v || !v.position || !p.position) continue;
    const sleeper = p.position.toUpperCase();
    const fc = v.position.toUpperCase();
    if (sleeper === fc) continue;
    // DST and DEF are aliases per INVARIANTS; treat as equal.
    if (
      (sleeper === "DST" && fc === "DEF") ||
      (sleeper === "DEF" && fc === "DST")
    ) {
      continue;
    }
    issues.push({
      kind: "cross_source_position",
      severity: "warning",
      headline: `${p.name}: Sleeper position "${sleeper}" disagrees with FantasyCalc "${fc}"`,
      detail: `One source has stale or wrong position data for this player. The engine trusts Sleeper today; if Sleeper is wrong, every position-aware decision for this player is wrong.`,
      evidence: `player_id ${p.id}, sleeper ${sleeper}, fantasycalc ${fc}`,
    });
    if (issues.length >= 5) break;
  }
  return issues;
}

// 11. Decision strength (self-audit). The standing call should be the
// strongest GETTABLE player at its position. When the decision surfaces a
// SAFE (likely_here), materially higher-VALUE same-position candidate but
// recommends a weaker one, the engine has drifted toward a fringe pick.
// This is the runtime smoke alarm for the bug class the 2026-05-24
// board/Coach divergence belonged to: a starter hole filled with a
// coin-flip fringe player while a safe, better player at the same
// position sat on the board. It reads ONLY the decision object (the
// engine's own surfaced candidates), so it catches the symptom whatever
// the upstream cause. Warning, not severe: legitimate edges exist (a
// reason the candidate set does not encode), but every fire is worth a
// human glance via ?diagnose=1 + the Vercel log.
const WEAK_RECOMMENDATION_VALUE_GAP = 15;
function runDecisionStrengthCheck(args: {
  decision: Decision | null;
}): IntegrityIssue[] {
  const decision = args.decision;
  if (!decision) return [];
  const call = decision.recommendation;
  const callValue = call.value;
  if (typeof callValue !== "number") return [];
  const callPos = call.position;
  if (!callPos) return [];
  let strongerSafe: { name: string; value: number } | null = null;
  for (const c of decision.quadrant_candidates) {
    if (c.player_id === call.player_id) continue;
    if (c.position !== callPos) continue;
    if (typeof c.value !== "number") continue;
    // A safe alternative has no survival excuse for being passed over.
    if (c.availability_next_pick !== "likely_here") continue;
    if (c.value - callValue < WEAK_RECOMMENDATION_VALUE_GAP) continue;
    if (!strongerSafe || c.value > strongerSafe.value) {
      strongerSafe = { name: c.name, value: c.value };
    }
  }
  if (!strongerSafe) return [];
  const gap = Math.round(strongerSafe.value - callValue);
  return [
    {
      kind: "weak_recommendation",
      severity: "warning",
      headline: `Standing call ${call.name} (${callPos}, value ${Math.round(callValue)}) is weaker than safe same-position option ${strongerSafe.name} (value ${Math.round(strongerSafe.value)})`,
      detail: `The board surfaced ${strongerSafe.name} as likely to still be available at the user's pick AND ${gap} value points higher at the same position, yet the call is ${call.name}. Either the standing-call selection is drifting toward a fringe pick (the 2026-05-24 board/Coach class) or the divergence has a reason the candidate set does not encode. Verify the selection.`,
      evidence: `call ${call.player_id} value ${Math.round(callValue)}, alt ${strongerSafe.name} value ${Math.round(strongerSafe.value)}, gap ${gap}, threshold ${WEAK_RECOMMENDATION_VALUE_GAP}`,
    },
  ];
}

// 12. Pricing resolution (fail loud, not silent-wrong). The consensus
// rerank cascade ranks priced players (KTC value) above ADP-only and
// raw-search-rank players. When the value map comes back EMPTY for a
// non-empty pool, every player falls to the fallback tiers and the board
// silently ranks by Sleeper search_rank, which is NFL-relevance, not
// dynasty value. That is a confident-but-wrong board, the worst failure
// mode. Surface it loudly (severe -> danger banner + log) so the user
// knows the rankings are degraded rather than trusting a bad order.
// FantasyCalc being down is a legitimate cause; the honest move is still
// to say so, not to render a degraded board as authoritative.
function runPricingResolutionCheck(args: {
  available: AvailablePlayer[];
  playerValues: Map<string, PlayerValue>;
}): IntegrityIssue[] {
  if (args.available.length === 0) return [];
  if (args.playerValues.size > 0) return [];
  return [
    {
      kind: "pricing_unresolved",
      severity: "severe",
      headline: `Player values failed to resolve for ${args.available.length} available players; rankings are degraded`,
      detail: `The FantasyCalc value map is empty for a non-empty pool, so the consensus rerank fell back to Sleeper search_rank (NFL relevance, not dynasty value). Standing call, candidate ordering, and trade math are unreliable until values resolve. Likely cause: FantasyCalc fetch or cache failure.`,
      evidence: `available ${args.available.length}, priced 0`,
    },
  ];
}

export function summarizeIntegrityReport(report: IntegrityReport): string {
  if (report.severity === "ok") return "integrity: clean";
  const head = report.issues
    .slice(0, 3)
    .map((i) => `[${i.severity}] ${i.kind}: ${i.headline}`);
  return `integrity: ${report.severe_count} severe, ${report.warning_count} warning. Top: ${head.join(" | ")}`;
}

/**
 * Plain-language line a user sees for a severe integrity issue, in Voice A.
 * The raw kind, headline, and evidence are engineering data: they render
 * only under `?diagnose=1` and go to the incident log
 * (`lib/ops/incidents.ts`), never to a user's default view. Each line says
 * what is affected on the page, so a partial answer is still never served
 * silently (the reason the banner exists), without asking the user to debug.
 */
export function userFacingIntegrityNote(issue: IntegrityIssue, count = 1): string {
  const many = count > 1;
  switch (issue.kind) {
    case "pool_missing_player":
      return `${many ? `${count} top-${COMPLETENESS_LIMIT} players are` : `A top-${COMPLETENESS_LIMIT} player is`} missing from the available list, so suggestions on this page may skip a real option.`;
    case "drafted_in_available":
      return `${many ? `${count} players who are already drafted still show` : "A player who is already drafted still shows"} as available, so the board below may list someone you cannot take.`;
    case "roster_not_found":
      return "Your roster could not be matched in this league, so the reads below are league-wide, not about your team.";
    case "roster_identity_mismatch":
      return "This page may be showing another manager's team. Opening the league again from your league list reloads your own roster.";
    case "position_unknown":
      return `${many ? `${count} players on your roster have` : "A player on your roster has"} a position the engine does not score yet, so position counts on this page may be short by ${many ? count : "one"}.`;
    case "format_mismatch":
    case "starter_reqs_drift":
      return "The league's starting lineup rules did not load cleanly, so starter counts on this page may be off.";
    case "cache_stale":
      return issue.value != null
        ? `Player data is ${issue.value} hours old, so moves since then may not show yet.`
        : "Player data is more than a day old, so recent moves may not show yet.";
    case "availability_incoherent":
    case "weak_recommendation":
      return "The pick suggestion below did not pass a consistency check, so treat it as one option among the others listed.";
    case "cross_source_position":
      return "Two data sources disagree on a player's position, so that player may be grouped wrong on this page.";
    case "pricing_unresolved":
      return "Player values did not load, so rankings and trade math on this page are rough until the next refresh.";
  }
}

/** Impact order for the Data note: identity and missing values first. */
const NOTE_PRIORITY: IntegrityKind[] = [
  "roster_identity_mismatch",
  "roster_not_found",
  "pricing_unresolved",
  "pool_missing_player",
  "drafted_in_available",
  "format_mismatch",
  "starter_reqs_drift",
  "availability_incoherent",
  "weak_recommendation",
  "cache_stale",
  "position_unknown",
  "cross_source_position",
];

/**
 * The Data note's lines: one plain line per distinct issue, counted per
 * kind, sorted by impact, capped at `max`. When lines are hidden the last
 * line says how many, so nothing is dropped silently.
 */
export function userFacingIntegrityNotes(issues: IntegrityIssue[], max = 3): string[] {
  const byKind = new Map<IntegrityKind, IntegrityIssue[]>();
  for (const it of issues) byKind.set(it.kind, [...(byKind.get(it.kind) ?? []), it]);
  const rank = (k: IntegrityKind) => {
    const i = NOTE_PRIORITY.indexOf(k);
    return i === -1 ? NOTE_PRIORITY.length : i;
  };
  const kinds = [...byKind.keys()].sort((a, b) => rank(a) - rank(b));
  const lines = Array.from(
    new Set(kinds.map((k) => userFacingIntegrityNote(byKind.get(k)![0], byKind.get(k)!.length))),
  );
  if (lines.length <= max) return lines;
  const hidden = lines.length - max;
  return [...lines.slice(0, max), `${countNoun(hidden, "more data issue")} logged for a fix.`];
}
