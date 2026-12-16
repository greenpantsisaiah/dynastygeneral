/**
 * Signed one-click unsubscribe links for marketing-style email (the
 * weekly brief). CAN-SPAM requires a working opt-out honored within 10
 * business days; RFC 8058 one-click lets mail clients unsubscribe with a
 * POST. The token is an HMAC of the user id, so a link cannot be forged
 * for another user and needs no database row to verify.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type { ListId } from "@/lib/email/subscriptions";

export const WEEKLY_BRIEF_LIST = "weekly_brief";

function secret(): string | null {
  return process.env.EMAIL_UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || null;
}

export function unsubscribeToken(userId: string, list = WEEKLY_BRIEF_LIST, key = secret()): string | null {
  if (!key) return null;
  return createHmac("sha256", key).update(`${list}:${userId}`).digest("base64url");
}

export function verifyUnsubscribeToken(
  userId: string,
  token: string,
  list = WEEKLY_BRIEF_LIST,
  key = secret(),
): boolean {
  const expected = unsubscribeToken(userId, list, key);
  if (!expected || !token) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The per-list unsubscribe link (issue #371). `v=2` marks a link that
 * stops only its own list; links sent before #371 carry no `v` and keep
 * meaning "stop everything", which is what they promised.
 */
export function unsubscribeUrl(appUrl: string, userId: string, list: ListId): string | null {
  const t = unsubscribeToken(userId, list);
  if (!t) return null;
  const q = new URLSearchParams({ u: userId, l: list, t, v: "2" });
  return `${appUrl.replace(/\/$/, "")}/api/email/unsubscribe?${q.toString()}`;
}

/** notifications rows that record opt-outs (no migration needed). Read list state only through `@/lib/email/subscriptions`. */
export const OPT_OUT = { league_id: "*", kind: (list: string) => `${list}_optout` };
