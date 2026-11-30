/**
 * League auto-sub policy (owner rule OR10, docs/team/OWNER_RULES.md).
 *
 * Lineup advice about a questionable or late-game starter must know whether
 * the league auto-subs an inactive starter. Isaiah, 2026-11-28: "I want to
 * make sure you know when auto-sub is available, because that might be the
 * better call here." Read straight off Sleeper's league.settings:
 *
 *  - max_subs: auto-subs allowed per week; 0 means off.
 *  - sub_start_time_eligibility, sub_lock_if_starter_active: extra limits
 *    some leagues turn on. Their exact Sleeper semantics are not yet
 *    confirmed, so they are surfaced as-is and copy must not explain them
 *    until someone checks the Sleeper docs (FIXME below).
 *  - best_ball: lineups set themselves, so no start or sit advice at all.
 */

export interface AutoSubPolicy {
  /** Sleeper sets the lineup itself (best ball): no lineup advice applies. */
  best_ball: boolean;
  /** The league will swap in a bench player for an inactive starter. */
  auto_sub: boolean;
  /** Auto-subs allowed per week (0 when off). */
  max_subs: number;
  /** FIXME: semantics unconfirmed; do not describe in copy yet. */
  sub_start_time_eligibility: boolean;
  /** FIXME: semantics unconfirmed; do not describe in copy yet. */
  sub_lock_if_starter_active: boolean;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function readAutoSubPolicy(settings: Record<string, unknown> | null | undefined): AutoSubPolicy {
  const s = settings ?? {};
  const bestBall = num(s.best_ball) === 1;
  const maxSubs = Math.max(0, num(s.max_subs));
  return {
    best_ball: bestBall,
    auto_sub: !bestBall && maxSubs > 0,
    max_subs: bestBall ? 0 : maxSubs,
    sub_start_time_eligibility: num(s.sub_start_time_eligibility) === 1,
    sub_lock_if_starter_active: num(s.sub_lock_if_starter_active) === 1,
  };
}
