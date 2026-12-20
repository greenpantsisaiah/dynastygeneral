/**
 * When a dropped player clears waivers (#849). Sleeper keeps a player on
 * waivers for the league's `waiver_clear_days` after he is dropped, so after
 * this week's waiver run he still cannot be added as a free agent, and a claim
 * on him processes only once he clears. The drop time comes from the league's
 * transactions (`/league/<id>/transactions/<leg>`).
 *
 * Sleeper does not publish the exact clear minute, so surfaces print the
 * Central-time day only ("Wed Dec 23"), never a clock time.
 */
import type { SleeperTransaction } from "./schemas";

const DAY_MS = 86_400_000;

/** The league's waiver period after a drop, in days, or null when it does not say. */
export function waiverClearDays(settings: Record<string, unknown> | null | undefined): number | null {
  const n = Number(settings?.waiver_clear_days);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "Wed Dec 23" in Central time. */
export function clearDayLabel(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("month")} ${get("day")}`;
}

/**
 * Players still on waivers at `now`: each one's latest completed drop plus the
 * clear period, when that is after `now` and no later transaction added him.
 */
export function onWaiversMap(args: { transactions: SleeperTransaction[]; clearDays: number | null; now: Date }): Map<string, { at: string; label: string }> {
  const out = new Map<string, { at: string; label: string }>();
  if (!args.clearDays) return out;
  const last = new Map<string, { dropped: number; added: number }>();
  for (const t of args.transactions) {
    if (t.status !== "complete" || t.created == null) continue;
    for (const id of Object.keys(t.drops ?? {})) {
      const e = last.get(id) ?? { dropped: -Infinity, added: -Infinity };
      e.dropped = Math.max(e.dropped, t.created);
      last.set(id, e);
    }
    for (const id of Object.keys(t.adds ?? {})) {
      const e = last.get(id) ?? { dropped: -Infinity, added: -Infinity };
      e.added = Math.max(e.added, t.created);
      last.set(id, e);
    }
  }
  for (const [id, e] of last) {
    if (!Number.isFinite(e.dropped) || e.added > e.dropped) continue;
    const clear = new Date(e.dropped + args.clearDays * DAY_MS);
    if (clear.getTime() > args.now.getTime()) out.set(id, { at: clear.toISOString(), label: clearDayLabel(clear) });
  }
  return out;
}
