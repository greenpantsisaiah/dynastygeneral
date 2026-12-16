/**
 * Per-league last-visit snapshot cookie.
 *
 * Per design principle 11 (stable shape, variable content, visible
 * delta): the hub is a workspace returning users live in, not a
 * magazine. The product must surface what changed since the user
 * last looked, in 1.5 seconds, without making them re-read the story.
 *
 * This module persists a small fingerprint of the league state on
 * each hub render, then on the next render diffs the fingerprints to
 * produce a `delta_since_last_visit` digest. Cookie-mirrored so
 * server-rendered surfaces can render the digest without a client
 * round-trip.
 *
 * Per-league key so a user with multiple leagues sees per-league
 * deltas, not a single shared "last visit anywhere."
 */

import { cookies } from "next/headers";

export const LAST_VISIT_COOKIE_PREFIX = "dg_lv_";
const LAST_VISIT_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days; expires gracefully

/**
 * The fingerprint we store. Small enough to fit in a cookie (cookies
 * cap around 4KB; this should stay under 1KB even with 12 rosters).
 *
 * Versioned so a future shape change can ignore old cookies cleanly.
 */
export type LastVisitFingerprint = {
  v: 1;
  ts: string; // ISO timestamp
  // The roster this fingerprint describes (the roster being VIEWED, not
  // necessarily the signed-in user's). A fingerprint without it (cookies
  // written before 2026-12-14) never produces a digest: there is no way
  // to know whose roster it measured (issue #216).
  roster_id?: number;
  // Total picks made across the entire draft (lets us compute "N
  // picks made since you were last here").
  total_picks_made: number;
  // The standing-call player_id from the last render. Lets us flag
  // when the standing call has shifted.
  standing_call_id: string | null;
  // EV bank total at last render. Lets us compute a delta and flag
  // movement.
  ev_bank_total: number | null;
  // The user's roster size at last render. Lets us detect whether
  // the user themselves picked since last visit.
  my_roster_size: number;
  // Player IDs that were in the user's plan at last render
  // (standing call + top_candidates + next_picks_plan targets,
  // deduped, capped at 20). When a plan player gets drafted by
  // another roster between visits, plan-disruption detection
  // surfaces the "they grabbed X" acknowledgment. Optional; older
  // cookies without this field are treated as no-prior-plan.
  plan_player_ids?: string[];
  // Per-lane state at last render. Used to surface lane-state
  // transitions ("Win-Now Floor: CLOSE -> IN since last visit").
  // Map of lane_id -> state. Optional; older cookies without this
  // field are treated as no-prior-state and render no transition
  // markers.
  lane_states?: Record<string, "in" | "close" | "not_in">;
  // Per-position counts on the user's roster at last render. Powers
  // the within-surface delta marker on each PositionCard
  // (e.g. "RB 4/3 (+1 since last visit)"). Optional; older cookies
  // without this field render no per-position delta.
  my_position_counts?: Partial<Record<string, number>>;
  // The user's league rank at last render. Powers the rank delta
  // marker on the league-rank MetricCard ("rank 4 ↑2 since last
  // visit"). Optional; older cookies render no rank delta.
  my_league_rank?: number | null;
};

/**
 * One cookie per league AND viewed roster. Keyed by league alone, viewing
 * another manager (?username=) then your own team read as a change in your
 * numbers (issue #216). The old league-only name is never read again.
 */
export function cookieNameFor(leagueId: string, rosterId: number): string {
  return `${LAST_VISIT_COOKIE_PREFIX}${leagueId}_r${rosterId}`;
}

/**
 * The prior fingerprint is usable only when it describes the roster now
 * being viewed. Any other shape (no roster id, another roster) is no prior.
 */
export function priorForRoster(
  prior: LastVisitFingerprint | null,
  rosterId: number | null,
): LastVisitFingerprint | null {
  if (!prior || rosterId == null) return null;
  return prior.roster_id === rosterId ? prior : null;
}

export async function readLastVisit(
  leagueId: string,
  rosterId: number | null,
): Promise<LastVisitFingerprint | null> {
  if (rosterId == null) return null;
  try {
    const store = await cookies();
    const raw = store.get(cookieNameFor(leagueId, rosterId))?.value;
    if (!raw) return null;
    const parsed = JSON.parse(decodeURIComponent(raw));
    if (parsed?.v === 1) return priorForRoster(parsed as LastVisitFingerprint, rosterId);
  } catch {
    // Malformed cookie; treat as no last visit.
  }
  return null;
}

/**
 * Build the Set-Cookie payload for the next render's fingerprint.
 * The hub server component should compute this from the current
 * snapshot state and set the cookie before rendering.
 */
export function buildLastVisitCookie(
  leagueId: string,
  fingerprint: LastVisitFingerprint & { roster_id: number },
): {
  name: string;
  value: string;
  options: {
    httpOnly: boolean;
    sameSite: "lax";
    secure: boolean;
    path: string;
    maxAge: number;
  };
} {
  return {
    name: cookieNameFor(leagueId, fingerprint.roster_id),
    value: encodeURIComponent(JSON.stringify(fingerprint)),
    options: {
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: LAST_VISIT_MAX_AGE_S,
    },
  };
}
