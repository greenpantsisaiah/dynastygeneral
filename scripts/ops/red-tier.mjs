/**
 * Red tier (docs/team/INCIDENTS.md): money, trust, or every-user impact.
 * One list, read by the hourly GitHub incident watch (incident-watch.mjs)
 * and by the owner alert that runs on Vercel (src/lib/ops/owner-alert.ts).
 */
export const RED_CRONS = new Set(["weekly-brief", "game-day"]);
export const RED_INTEGRITY = new Set(["roster_identity_mismatch", "pool_missing_player", "pricing_unresolved"]);
export const RED_PATHS = [/^\/$/, /^\/home/, /signup/, /^\/auth/, /^\/api\/brief-signup/, /stripe|billing|checkout/];
