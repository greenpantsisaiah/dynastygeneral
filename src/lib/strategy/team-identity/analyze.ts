/**
 * Build the Team Identity synthesis from a snapshot, ranked
 * archetypes, inflection contexts, and per-player FantasyCalc values.
 *
 * Composes the existing engine outputs into a single identity
 * readout. The hub passes everything it already has; this module
 * doesn't re-fetch.
 */

import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import type { Position, RankedArchetype } from "../archetypes/schema";
import type { InflectionContext } from "@/lib/engine/inflection";
import { getHardStarterReqs } from "@/lib/engine/roster-fit";
import { roomCalls, type TeamBuild } from "@/lib/strategy/build/bands";
import {
  buildUserFeatureVector,
  findBestComparator,
} from "./comparators";
import type {
  BuildArchetypeReadout,
  ComparatorReadout,
  ForwardProjection,
  PositionRoomFingerprint,
  RiskFingerprint,
  TeamIdentity,
} from "./types";
import { countNoun, pluralize } from "@/lib/voice/count-noun";
import { formatShare } from "@/lib/strategy/verdict/format-odds";
import { ordinal } from "@/lib/strategy/posture/plan";

const SCORING_POSITIONS: Position[] = ["QB", "RB", "WR", "TE"];

export function analyzeTeamIdentity(args: {
  snap: LeagueSnapshot;
  rankedArchetypes: RankedArchetype[];
  inflections: InflectionContext[];
  // FantasyCalc-normalized per-player value (0-100). Same map used
  // by trade pricing.
  playerValueMap: Map<string, { value: number }>;
  // player_id -> { name, position }
  playerNameLookup: (id: string) => {
    name: string;
    position: string | null;
  } | null;
  // OPTIONAL: per-player-id age. When provided, drives the comparator-
  // team-narrative feature vector (young_skew, old_skew dimensions).
  // When omitted, comparator is null. Hub passes via playersMap.get(id)?.age.
  playerAges?: Map<string, number | null>;
  // The canonical build line for the user's roster (classifyLeagueBuilds
  // `nameLine`), or null when the roster has none. The panel and its
  // headline print this, never the archetype names, so one team has one
  // build name across the brief, /home and the league page.
  build: TeamBuild | null;
}): TeamIdentity | null {
  const { snap, rankedArchetypes, inflections, playerValueMap, playerNameLookup, playerAges, build: myBuild } = args;
  const buildLine = myBuild?.nameLine ?? null;
  const myRoster = snap.rosters.find((r) => r.is_me);
  if (!myRoster) return null;

  // ─── Build archetype readout ────────────────────────────────────
  // Pick-budget gate: archetypes that fit by ABSENCE (TE Streamer
  // fits because you have 0 TEs; QB Late Streamer fits because you
  // have 0 QBs) will fire at 100% confidence in the early rounds
  // before the user has had a chance to address those positions.
  // Bug surfaced 2026-05-08: 3 picks in, no TE drafted yet, top
  // archetype was "TE Streamer" at 100% fit purely because of the
  // absence. The user is being TOLD to draft RB next AND being
  // told their identity is TE Streamer. Contradictory framing.
  //
  // Fix: require minimum picks before any archetype can be named.
  // Also detect absence-based archetypes (those whose name contains
  // "Streamer" / "Late" / "Punt") and require an even higher pick
  // threshold for those.
  const totalPicks = snap.draft.picks_made.filter(
    (p) => p.roster_id === myRoster.roster_id,
  ).length;
  const MIN_PICKS_FOR_ANY_ARCHETYPE = 4;
  const MIN_PICKS_FOR_ABSENCE_ARCHETYPE = 7;

  let top: RankedArchetype | null = rankedArchetypes[0] ?? null;
  let second: RankedArchetype | null = rankedArchetypes[1] ?? null;

  // If the top archetype is absence-based, require more picks before
  // we let it claim the identity slot. Otherwise demote to the next
  // archetype in line that ISN'T absence-based.
  function isAbsenceBased(name: string): boolean {
    const lower = name.toLowerCase();
    return (
      lower.includes("streamer") ||
      lower.includes("late") ||
      lower.includes("punt") ||
      lower.includes("zero")
    );
  }

  if (top && isAbsenceBased(top.archetype.name) && totalPicks < MIN_PICKS_FOR_ABSENCE_ARCHETYPE) {
    // Find first non-absence-based archetype with reasonable score
    const fallback = rankedArchetypes.find(
      (a) => !isAbsenceBased(a.archetype.name) && a.total_score >= 0.4,
    );
    if (fallback) {
      top = fallback;
      const secondCandidate = rankedArchetypes.find(
        (a) => a !== fallback && !isAbsenceBased(a.archetype.name) && a.total_score >= 0.4,
      );
      second = secondCandidate ?? null;
    } else {
      top = null;
      second = null;
    }
  }

  // No archetype clears the real-signal floor (0.4, the same floor the
  // secondary-name logic uses). The roster sits in the middle with no
  // dominant lean. Founder request 2026-05-16: name that honestly as a
  // "Well-Rounded" build instead of forcing an ill-fitting archetype on
  // a balanced team. This is a fallback LABEL, not a competing archetype
  // in the ranking (perspectives, not horizon lanes); the engine still
  // ranks the real archetypes underneath.
  const WELL_ROUNDED_CEILING = 0.4;

  let build: BuildArchetypeReadout;
  if (!top || totalPicks < MIN_PICKS_FOR_ANY_ARCHETYPE) {
    build = {
      primary_name: "Forming",
      secondary_name: null,
      primary_confidence: 0,
      description: "Build pattern still forming. More picks needed for the engine to read your direction.",
      phase: null,
      name_line: buildLine,
    };
  } else if (top.total_score < WELL_ROUNDED_CEILING) {
    build = {
      primary_name: "Well-Rounded",
      secondary_name: null,
      primary_confidence: top.total_score,
      description:
        "Balanced across positions with no dominant lean. A flexible roster that can pivot win-now or future as the board breaks.",
      phase: top.phase ?? null,
      name_line: buildLine,
    };
  } else {
    // Treat the secondary as a real hybrid only when its score is
    // within 0.10 of the primary. Otherwise it's noise.
    const secondaryName: string | null =
      second != null &&
      top.total_score - second.total_score <= 0.1 &&
      second.total_score >= 0.4
        ? second.archetype.name
        : null;
    build = {
      primary_name: top.archetype.name,
      secondary_name: secondaryName,
      primary_confidence: top.total_score,
      description: top.archetype.tagline ?? "",
      phase: top.phase ?? null,
      name_line: buildLine,
    };
  }

  // ─── Position room fingerprint ──────────────────────────────────
  // Per position: sum of values across each roster's player_ids,
  // then rank user's roster against league. Identify strongest and
  // weakest positions. "Strongest" = the position where the user
  // ranks BEST (lowest rank number) across the league. "Weakest" =
  // the position where the user ranks WORST.
  const reqs = getHardStarterReqs(snap);
  const positionValuesByRoster = new Map<number, Record<Position, number>>();
  const positionAnchorsByRoster = new Map<number, Record<Position, string[]>>();
  for (const r of snap.rosters) {
    const valuesByPos: Record<Position, number> = {
      QB: 0,
      RB: 0,
      WR: 0,
      TE: 0,
      K: 0,
      DST: 0,
    };
    const anchorsByPos: Record<Position, Array<{ name: string; value: number }>> = {
      QB: [],
      RB: [],
      WR: [],
      TE: [],
      K: [],
      DST: [],
    };
    for (const id of r.player_ids ?? []) {
      const meta = playerNameLookup(id);
      if (!meta) continue;
      const pos = (meta.position ?? "").toUpperCase() as Position;
      if (
        pos !== "QB" &&
        pos !== "RB" &&
        pos !== "WR" &&
        pos !== "TE"
      ) {
        continue;
      }
      const v = playerValueMap.get(id);
      if (!v || typeof v.value !== "number") continue;
      valuesByPos[pos] += v.value;
      anchorsByPos[pos].push({ name: meta.name, value: v.value });
    }
    for (const pos of SCORING_POSITIONS) {
      anchorsByPos[pos].sort((a, b) => b.value - a.value);
    }
    positionValuesByRoster.set(r.roster_id, valuesByPos);
    positionAnchorsByRoster.set(
      r.roster_id,
      Object.fromEntries(
        SCORING_POSITIONS.map((p) => [p, anchorsByPos[p].map((a) => a.name)]),
      ) as Record<Position, string[]>,
    );
  }

  // Per-position rank for the user.
  const myPosRanks: Record<Position, { rank: number; total: number; value: number }> = {
    QB: { rank: 0, total: snap.total_teams, value: 0 },
    RB: { rank: 0, total: snap.total_teams, value: 0 },
    WR: { rank: 0, total: snap.total_teams, value: 0 },
    TE: { rank: 0, total: snap.total_teams, value: 0 },
    K: { rank: 0, total: snap.total_teams, value: 0 },
    DST: { rank: 0, total: snap.total_teams, value: 0 },
  };
  for (const pos of SCORING_POSITIONS) {
    const sorted = [...positionValuesByRoster.entries()].sort(
      (a, b) => (b[1][pos] ?? 0) - (a[1][pos] ?? 0),
    );
    const myEntry = sorted.findIndex(
      ([rid]) => rid === myRoster.roster_id,
    );
    myPosRanks[pos] = {
      rank: myEntry >= 0 ? myEntry + 1 : snap.total_teams,
      total: snap.total_teams,
      value: positionValuesByRoster.get(myRoster.roster_id)?.[pos] ?? 0,
    };
  }

  // The room calls come from the build's own rooms (classifyLeagueBuilds), the rooms the build line is written
  // from: the strongest room is the build's lead, the room to address is its worst light room. One room read.
  const calls = myBuild ? roomCalls(myBuild) : { strongest: null, weakest: null };
  const myAnchors = positionAnchorsByRoster.get(myRoster.roster_id);
  const position_room: PositionRoomFingerprint = {
    strongest: calls.strongest
      ? {
          position: calls.strongest.pos,
          rank: calls.strongest.rank,
          total: calls.strongest.of,
          anchors: (myAnchors?.[calls.strongest.pos] ?? []).slice(0, 2),
          value: myPosRanks[calls.strongest.pos].value,
        }
      : null,
    weakest: calls.weakest
      ? {
          position: calls.weakest.pos,
          rank: calls.weakest.rank,
          total: calls.weakest.of,
          count: myRoster.position_counts[calls.weakest.pos] ?? 0,
          required: reqs[calls.weakest.pos] ?? 0,
          startable: myRoster.startable_counts?.[calls.weakest.pos] ?? null,
          index: calls.weakest.index,
          share: calls.weakest.share,
        }
      : null,
  };

  // ─── Risk fingerprint ───────────────────────────────────────────
  let aging_cliff_count = 0;
  let post_injury_count = 0;
  let rookie_debut_count = 0;
  const namedPlayers: string[] = [];
  for (const ctx of inflections) {
    for (const r of ctx.resolutions) {
      if (
        r.window === "aging_cliff_rb" ||
        r.window === "aging_cliff_wr" ||
        r.window === "aging_cliff_te" ||
        r.window === "aging_cliff_qb"
      ) {
        aging_cliff_count++;
      } else if (r.window === "post_major_injury") {
        post_injury_count++;
      } else if (r.window === "rookie_debut") {
        rookie_debut_count++;
      }
    }
    if (namedPlayers.length < 3) namedPlayers.push(ctx.player_name);
  }
  const total_inflection_windows =
    aging_cliff_count + post_injury_count + rookie_debut_count;
  let riskTier: "low" | "moderate" | "high";
  if (total_inflection_windows <= 1) riskTier = "low";
  else if (total_inflection_windows <= 3) riskTier = "moderate";
  else riskTier = "high";
  const riskParts: string[] = [];
  if (aging_cliff_count > 0) riskParts.push(`${countNoun(aging_cliff_count, "aging cliff")}`);
  if (post_injury_count > 0) riskParts.push(`${countNoun(post_injury_count, "post-injury return")}`);
  if (rookie_debut_count > 0) riskParts.push(`${countNoun(rookie_debut_count, "rookie debut")}`);
  const risk: RiskFingerprint = {
    aging_cliff_count,
    post_injury_count,
    rookie_debut_count,
    total_inflection_windows,
    tier: riskTier,
    summary:
      riskParts.length === 0
        ? "Low variance: 0 roster players in inflection windows."
        : `${riskTier.charAt(0).toUpperCase() + riskTier.slice(1)} variance: ${riskParts.join(", ")}.`,
    named_players: namedPlayers,
  };

  // ─── Forward projection ─────────────────────────────────────────
  // Lineup talent: top-N at each position by value, sum, rank
  // across rosters by the same metric. Use canonical reqs.
  const lineupTalentByRoster = new Map<number, number>();
  for (const r of snap.rosters) {
    const anchors = positionAnchorsByRoster.get(r.roster_id);
    let sum = 0;
    if (anchors) {
      for (const pos of SCORING_POSITIONS) {
        const need = reqs[pos] ?? 0;
        const top = (anchors[pos] ?? []).slice(0, need);
        for (const name of top) {
          // Look up value for this named player by re-finding via the
          // position list. Cleaner alternative: store {name, value}
          // pairs in anchorsByPos and reuse them. Here we re-compute.
          const valuesEntry = positionValuesByRoster.get(r.roster_id);
          // The anchorsByPos was already sorted by value desc above,
          // so the top N are correctly selected; we just need their
          // values. Re-derive by iterating rostered players matching
          // these names.
          // For simplicity: assume avg value of position pool
          // approximates for this rough calc. We'll do a more
          // accurate per-player sum below.
          void valuesEntry;
          void name;
        }
      }
    }
    // Accurate version: iterate player_ids, group by position, sort
    // by value, sum top N where N = reqs[pos].
    const byPos: Record<Position, number[]> = {
      QB: [],
      RB: [],
      WR: [],
      TE: [],
      K: [],
      DST: [],
    };
    for (const id of r.player_ids ?? []) {
      const meta = playerNameLookup(id);
      if (!meta) continue;
      const pos = (meta.position ?? "").toUpperCase() as Position;
      if (pos !== "QB" && pos !== "RB" && pos !== "WR" && pos !== "TE") continue;
      const v = playerValueMap.get(id);
      if (!v || typeof v.value !== "number") continue;
      byPos[pos].push(v.value);
    }
    sum = 0;
    for (const pos of SCORING_POSITIONS) {
      const need = reqs[pos] ?? 0;
      byPos[pos].sort((a, b) => b - a);
      for (let i = 0; i < need && i < byPos[pos].length; i++) {
        sum += byPos[pos][i];
      }
    }
    lineupTalentByRoster.set(r.roster_id, sum);
  }
  const rankedTalent = [...lineupTalentByRoster.entries()].sort(
    (a, b) => b[1] - a[1],
  );
  const myTalentEntry = rankedTalent.findIndex(
    ([rid]) => rid === myRoster.roster_id,
  );
  // No priced starter (the league's value set did not load): there is no rank to
  // state, so 0 tells the headline and the panel to say nothing (incident #965).
  const lineupTalentRank =
    (lineupTalentByRoster.get(myRoster.roster_id) ?? 0) <= 0
      ? 0
      : myTalentEntry >= 0 ? myTalentEntry + 1 : snap.total_teams;
  const lineupTalentValue = lineupTalentByRoster.get(myRoster.roster_id) ?? 0;

  // Keeper slate: only when the league is a keeper format.
  let keeperSlate: ForwardProjection["keeper_slate"] = null;
  let maxKeepers: number | null = null;
  if (snap.league_type === "keeper" && snap.max_keepers != null && snap.max_keepers > 0) {
    maxKeepers = snap.max_keepers;
    const allRosterValues: Array<{ id: string; name: string; value: number }> = [];
    for (const id of myRoster.player_ids ?? []) {
      const meta = playerNameLookup(id);
      if (!meta) continue;
      const v = playerValueMap.get(id);
      if (!v || typeof v.value !== "number") continue;
      allRosterValues.push({ id, name: meta.name, value: v.value });
    }
    allRosterValues.sort((a, b) => b.value - a.value);
    keeperSlate = allRosterValues.slice(0, maxKeepers).map((p) => ({
      player_id: p.id,
      player_name: p.name,
      value: p.value,
    }));
  }

  const forward: ForwardProjection = {
    lineup_talent_value: lineupTalentValue,
    lineup_talent_rank: lineupTalentRank,
    total_teams: snap.total_teams,
    keeper_slate: keeperSlate,
    max_keepers: maxKeepers,
  };

  // ─── Headline narrative ─────────────────────────────────────────
  // One-line composition. Includes archetype name + position
  // strength + risk + forward projection rank if useful.
  const headlineParts: string[] = [];
  // The build line prints once, in the panel's Build block, so the headline leaves it out.
  if (forward.lineup_talent_rank > 0) {
    headlineParts.push(`lineup rank ${forward.lineup_talent_rank}/${forward.total_teams}`);
  }
  // Only the build's Elite room can be "the league's best": position_room.strongest is that room or null.
  if (position_room.strongest && position_room.strongest.rank === 1) {
    headlineParts.push(`league's best ${position_room.strongest.position}`);
  }
  if (risk.tier === "high") {
    headlineParts.push(`${risk.total_inflection_windows} inflection windows to manage`);
  }

  const headline =
    headlineParts.length > 0
      ? `${headlineParts.join(" · ").replace(/^./, (c) => c.toUpperCase())}.`
      : "Identity is forming. Take a few more picks and the engine will name your build.";

  // Comparator team narrative. Match the user's roster shape against
  // the curated NFL-team library. Returns null when the best match
  // doesn't clear the confidence floor or when ages are unavailable.
  // The data layer ships ahead of the UI refresh; the redesigned
  // panel will choose how to render it.
  let comparator: ComparatorReadout | null = null;
  try {
    if (playerAges && playerAges.size > 0) {
      const playerPositions = new Map<
        string,
        Position | null
      >();
      for (const id of myRoster.player_ids ?? []) {
        const meta = playerNameLookup(id);
        const pos = meta?.position?.toUpperCase() ?? null;
        playerPositions.set(
          id,
          pos === "QB" || pos === "RB" || pos === "WR" || pos === "TE"
            ? (pos as Position)
            : null,
        );
      }
      const featureVector = buildUserFeatureVector({
        snap,
        playerValueMap,
        playerAges,
        playerPositions,
      });
      if (featureVector) {
        comparator = findBestComparator(featureVector);
      }
    }
  } catch (err) {
    console.error("[team-identity:comparator]", err);
  }

  return { headline, build, position_room, risk, forward, comparator };
}

/**
 * The fact under the "Address next" / "Light room" card on the Team Identity panel.
 *
 * It printed `count/required starters at POS` from raw headcount ("12/3 starters
 * at WR" on a 12th-of-12 WR room), which reads as a surplus beside "Address next".
 * The room is picked on value (`roomCalls`: bottom 3 by the value of its starters
 * plus one backup, at most ROOM_LIGHT_INDEX of the league's average share), so the
 * line says the fact it was picked on. When fewer players sit in the league's
 * startable tier (`startable_counts`, buildPositionDepth) than there are starting
 * spots, that count leads; when the spots are covered, the line says so and that
 * the room is still short on value, so it never reads as a surplus under
 * "Address next" (design-qa on #822: "2 startable TEs of 2 rostered, for 1 starting spot").
 */
export interface WeakRoomFacts {
  position: string;
  rank: number;
  total: number;
  count: number;
  required: number;
  startable: number | null;
  /** The room's value share over the league's average share (RoomRead.index). */
  index?: number | null;
  /** The room's share of the roster's four-room starting value (RoomRead.share). */
  share?: number | null;
}

export function weakRoomLine(w: WeakRoomFacts): string {
  const spots = `${w.required} starting ${pluralize(w.required, "spot")}`;
  const posWord = (n: number) => pluralize(n, w.position, `${w.position}s`);
  // The fact the room was picked on: its share of the starting value against
  // the league's average share (share / index). Rank already prints in the header.
  const value =
    w.share != null && w.index != null && w.index > 0
      ? `${w.position} is ${formatShare(w.share)} of your starting value; the league average is ${formatShare(w.share / w.index)}.`
      : `Starters plus one backup rank ${ordinal(w.rank)} of ${w.total} by value.`;
  if (w.startable == null) return `${w.count} ${posWord(w.count)} rostered for ${spots}. ${value}`;
  if (w.startable < w.required) return `${w.startable} startable ${posWord(w.startable)} of ${w.count} rostered, for ${spots}.`;
  return `${w.startable} startable ${posWord(w.startable)} ${pluralize(w.startable, "covers", "cover")} ${spots}, but the room is short on value. ${value}`;
}
