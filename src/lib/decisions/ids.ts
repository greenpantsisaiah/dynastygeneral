/**
 * Decision item ids and deep links. A leaf module (type-only imports) so the
 * email renderers can link to an item without importing items.ts, which
 * imports them back.
 */
import type { DecisionKind } from "./items";

/** Stable item id; the email link and the home anchor both use it. */
export function decisionItemId(kind: DecisionKind, season: string, week: number, leagueId: string | null, subject: string): string {
  return `${kind}:${season}w${week}:${leagueId ?? "all"}:${subject}`;
}

/** Deep link from an email to the item on the home. */
export function decisionItemHref(appUrl: string, id: string): string {
  return `${appUrl.replace(/\/$/, "")}/home?item=${encodeURIComponent(id)}`;
}

/** The trade item's id: one per league, week ahead and lead player. */
export function tradeItemId(season: string, aheadWeek: number, leagueId: string, playerId: string): string {
  return decisionItemId("trade", season, aheadWeek, leagueId, playerId);
}
