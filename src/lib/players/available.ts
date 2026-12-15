/**
 * Available players. The undrafted pool, ranked by a dynasty-aware
 * heuristic that combines Sleeper search_rank with age and position.
 * Server-only.
 *
 * Why not raw search_rank? Sleeper's rank is biased toward NFL relevance,
 * not dynasty value. It will rank a 27-yo journeyman backup (Mac Jones)
 * higher than a 23-yo starter-with-trade-catalyst (J.J. McCarthy). For
 * dynasty draft suggestions that's exactly the wrong ordering.
 *
 * Heuristic: dynasty_rank = search_rank × age_factor × position_factor.
 *   - age_factor: 0.7 if ≤ 23 (long career runway), 1.0 if 24-26,
 *                 1.3 if 27-29, 1.7 if 30+ (assets depreciate fast).
 *   - position_factor: 0.9 for QB in superflex (premium), else 1.0.
 *
 * Lower dynasty_rank = better player for a dynasty roster. KTC or a
 * dynasty-specific data feed would be sharper; this gets us 80% of the
 * way without a paid API.
 */

import { __dumpAllPlayers, humanize, type HumanPlayer } from "./cache";
import {
  getProjections,
  getAllAdpVariants,
  pickAdpFromVariants,
  type AdpVariantEntry,
  type AdpFormatKey,
} from "./projections";
import {
  ageFactor,
  positionFactor,
  positionAgeCutoff,
} from "./age-curve";
import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import { isLiveDraft } from "@/lib/sleeper/roster-ownership";

// Skill positions are always eligible. K and DST are conditionally
// eligible: included in the available pool only when the league
// rosters them (snap.starter_slots.hard.K > 0 or .DST > 0). Founder
// report 2026-05-11: "This draft had kickers and defense in it. I
// couldn't convince the Coach of that. Some drafts will have them.
// We need to read this from roster settings and include them in
// advice." Hardcoding K and DST out of the pool meant Coach saw zero
// K / DST candidates even when the league rostered both, and
// generalized that absence to "this league doesn't have K / DST."
const SKILL_POSITIONS = new Set(["QB", "RB", "WR", "TE"]);

function eligiblePositionsFor(snap: LeagueSnapshot): Set<string> {
  const set = new Set(SKILL_POSITIONS);
  if ((snap.starter_slots.hard.K ?? 0) > 0) set.add("K");
  if ((snap.starter_slots.hard.DST ?? 0) > 0) set.add("DST");
  return set;
}

export type AvailablePlayer = HumanPlayer & {
  search_rank: number;
  // Dynasty-adjusted ranking. Lower = more valuable. Used for sort
  // order in suggestion contexts. search_rank is preserved for the UI
  // to show alongside ("rank #N (Sleeper)") if needed.
  dynasty_rank: number;
  // Sleeper ADP for the league's format/scoring. Number = the avg pick
  // position this player goes at (lower = drafted earlier = higher value).
  // null when Sleeper has no data for this player at the chosen variant.
  adp: number | null;
  // Which ADP variant we resolved to (e.g., "dynasty_2qb" for superflex).
  // Useful for the UI to label "ADP (dynasty SF)" vs just "ADP."
  adp_variant: string;
  // ALL available ADP variants for this player, surfaced so the user
  // can cross-reference whatever variant their Sleeper UI happens to
  // show. Per founder feedback 2026-05-08: "your ADP and the ADP I'm
  // used to seeing are different planets. How would I even know that
  // or see the ADP it's referencing as such bargains?" Solution: stop
  // hiding variants behind a single resolved number.
  adp_alternatives: AdpVariantEntry[];
  // True when the player is an incoming rookie (years_exp === 0). UI
  // surfaces a ROOKIE tag; coach knows to acknowledge unknown landing
  // spot + speculative dynasty value for pre-NFL-draft rookies.
  is_rookie: boolean;
};

function adpFormatFromSnapshot(snap: LeagueSnapshot): AdpFormatKey {
  return {
    isSuperflex: snap.format === "superflex" || snap.format === "2qb",
    isPpr: snap.scoring.includes("PPR"),
    isHalfPpr: snap.scoring.includes("half-PPR"),
    isTePremium: snap.scoring.includes("TE-premium"),
  };
}

function computeDynastyRank(
  searchRank: number,
  age: number | null,
  position: string | null,
  isSuperflex: boolean,
): number {
  // Position-specific age curve + tier-aware SF QB premium live in
  // `./age-curve.ts` (single source of truth across scout + available
  // surfaces). See that module for citations.
  return (
    searchRank *
    ageFactor(position, age) *
    positionFactor(position, isSuperflex, searchRank)
  );
}

export async function getAvailablePlayers(
  snap: LeagueSnapshot,
  opts: { limit?: number } = {},
): Promise<AvailablePlayer[]> {
  const limit = opts.limit ?? 200;
  // "Unavailable" depends on whether a draft is actively running.
  //
  // Active draft (drafting / paused): the only authoritative source of
  // "this player has been claimed" is `snap.draft.picks_made`. Sleeper's
  // `roster.players` field can carry stale player_ids from prior seasons
  // or converted leagues (keeper holdovers, league-conversion data); if
  // we union that into the exclusion set during a live draft we silently
  // kill real undrafted players. This bit Sam LaPorta on 2026-04-25:
  // top-100 TE, undrafted in the active draft, but present in some
  // roster's `roster.players` from prior-season state, so the pool
  // dropped him entirely. Coach couldn't reason about him because he
  // wasn't in the snapshot.
  //
  // Pre-draft / complete / no-draft: keep the roster union. Without it,
  // every veteran in an established post-draft league surfaces as
  // "available" (Bijan Robinson appearing as draftable in a year-old
  // league). After a draft completes, `roster.players` IS the source
  // of truth for who's claimed.
  const isActiveDraft = isLiveDraft(snap.draft.status);
  // The pick log is ownership only while the draft is live; once it is complete it is history
  // (ownedPlayerIds, roster-ownership.ts). Unioning it after completion kept every drafted-then-dropped
  // player out of the free-agent pool for the whole season (QA on #739, Dec 15: Jayden Daniels and
  // Matthew Stafford, both QB1s on no roster in Imaginary Football, were never offered as waiver adds).
  const drafted = new Set<string>();
  if (isActiveDraft) {
    for (const pick of snap.draft.picks_made) {
      if (pick.player_id) drafted.add(pick.player_id);
    }
  } else {
    for (const r of snap.rosters) {
      for (const id of r.player_ids) drafted.add(id);
    }
  }
  const all = await __dumpAllPlayers();
  const eligiblePositions = eligiblePositionsFor(snap);
  const ranked = all
    .filter((p) => !drafted.has(p.player_id))
    .filter((p) => {
      const pos = (p.position ?? "").toUpperCase();
      return eligiblePositions.has(pos);
    })
    .filter((p) => typeof p.search_rank === "number" && p.search_rank > 0)
    // Filter to plausibly-current NFL players. Layered rules:
    //   1. Declared rookies (years_exp === 0) ALWAYS pass. Even with
    //      no team assigned yet (pre-NFL-draft), no age, no ADP. Their
    //      existence in Sleeper's DB means they're drafted-for-dynasty
    //      targets. Cards tag them ROOKIE so the UI is honest about
    //      the speculative value.
    //   2. Position-specific age cap (RB 32, WR 33, TE 34, QB 38). Kills
    //      retirees (Brady, Brees, Roethlisberger) with stale active
    //      status while preserving legitimate aging-vet picks at QB
    //      (Rodgers, Stafford). The prior flat ≤35 cutoff amputated
    //      those entirely. See `age-curve.ts` for cutoff sources.
    //   3. Team required UNLESS sophomore (age ≤ 23, years_exp ≤ 1).
    //      Cuts Ruggs (22, 2 yrs, no team) while keeping 2nd-year
    //      unsigned prospects.
    //   4. K and DST bypass the age cap entirely. Kicker careers run
    //      long (Vinatieri, Tucker, Gould) and DST is a team unit with
    //      no individual age. Applying the skill-position cap would
    //      silently drop them. They still need a team and a
    //      search_rank.
    .filter((p) => {
      const pos = (p.position ?? "").toUpperCase();
      if (pos === "K" || pos === "DST" || pos === "DEF") {
        const team = (p.team ?? "").trim();
        return team.length > 0;
      }
      if (p.years_exp === 0) return true;
      if (typeof p.age !== "number") return false;
      if (p.age > positionAgeCutoff(p.position ?? null)) return false;
      const team = (p.team ?? "").trim();
      if (team) return true;
      const isSophomorePlus =
        p.age <= 23 &&
        typeof p.years_exp === "number" &&
        p.years_exp <= 1;
      return isSophomorePlus;
    })
    .sort((a, b) => (a.search_rank ?? 9999) - (b.search_rank ?? 9999))
    // Pull a wide window before dynasty re-sort. Sleeper's search_rank
    // is biased toward NFL relevance and prices in plenty of low-NFL-
    // value veterans ahead of high-dynasty-value players (Khalil Shakir,
    // Sam LaPorta, late-breakout WRs, post-rookie-deal RBs with trade
    // catalysts). The downstream KTC harmonization + rerankByConsensus
    // can rescue these players IF they make it into the enrichment loop;
    // they cannot be rescued if they were already dropped here. The
    // post-filter pool (QB/RB/WR/TE × within-position age cap × has
    // search_rank × team-or-sophomore) is naturally bounded at roughly
    // 1000-1500 plausibly-current skill players. We pull 3x the output
    // limit (floor 2000) so the dynasty re-sort has the entire long
    // tail to work with regardless of league shape, while still bounding
    // the enrichment loop on degenerate inputs (e.g., a future Sleeper
    // schema change that surfaces practice-squad-tier search_ranks past
    // ~3000). The final trim to `limit` (line 205) ensures downstream
    // callers see no behavior change in size, only in membership.
    .slice(0, Math.max(limit * 3, 2000));

  const isSuperflex =
    snap.format === "superflex" || snap.format === "2qb";

  // Best-effort: pull Sleeper projections so we can attach format-aware
  // ADP. Failures (network, schema drift) shouldn't break the suggestions
  // surface; degrade to ADP = null per player.
  let projections: Awaited<ReturnType<typeof getProjections>> | null = null;
  try {
    projections = await getProjections(snap.season);
  } catch (err) {
    console.error("[available:projections]", err);
  }
  const fmtKey = adpFormatFromSnapshot(snap);

  const enriched: AvailablePlayer[] = ranked.map((p) => {
    const search_rank = p.search_rank ?? 9999;
    const human = humanize(p);
    const is_rookie = p.years_exp === 0;
    const adpRaw = projections?.byPlayerId.get(p.player_id);
    const { value: adp, variant: adp_variant } = pickAdpFromVariants(
      adpRaw,
      { ...fmtKey, isRookie: is_rookie, position: human.position },
    );
    const adp_alternatives = getAllAdpVariants(adpRaw);
    return {
      ...human,
      search_rank,
      dynasty_rank: computeDynastyRank(
        search_rank,
        human.age,
        human.position,
        isSuperflex,
      ),
      adp,
      adp_variant,
      adp_alternatives,
      is_rookie,
    };
  });

  // Final sort by dynasty_rank, then trim to requested limit.
  enriched.sort((a, b) => a.dynasty_rank - b.dynasty_rank);
  return enriched.slice(0, limit);
}

export function topAvailableAtPosition(
  available: AvailablePlayer[],
  position: string,
  n = 3,
): AvailablePlayer[] {
  return available
    .filter((p) => (p.position ?? "").toUpperCase() === position.toUpperCase())
    .slice(0, n);
}
