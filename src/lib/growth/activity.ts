/**
 * Weekly-active tracking for the growth funnel (stage 3, usage).
 *
 * One Upstash set per Central day: `active:u:<day>` holds signed-in user
 * ids, `active:p:<day>` holds a one-way hash of signed-out preview
 * usernames (the username itself is never stored). Sets expire after
 * ACTIVE_TTL_DAYS. Read by /api/ops/funnel; counted by weekly-funnel.ts.
 *
 * Fire-and-forget: a Redis failure is logged and dropped, never thrown,
 * so tracking can never slow or break a page. Each instance writes a
 * given id at most once per day.
 */
import { createHash } from "node:crypto";
import { Redis } from "@upstash/redis";
import { centralDay } from "./weekly-funnel";

export const ACTIVE_TTL_DAYS = 120;
const seen = new Set<string>();
let redis: Redis | null | undefined;

function client(): Redis | null {
  if (redis !== undefined) return redis;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  redis = url && token ? new Redis({ url, token }) : null;
  return redis;
}

export function activeKey(kind: "u" | "p", day: string): string {
  return `active:${kind}:${day}`;
}

export function previewHash(username: string): string {
  return createHash("sha256").update(`dg-preview:${username.trim().toLowerCase()}`).digest("hex").slice(0, 16);
}

function record(kind: "u" | "p", member: string): void {
  const day = centralDay(Date.now());
  const memo = `${kind}:${day}:${member}`;
  if (seen.has(memo)) return;
  const r = client();
  if (!r) return;
  seen.add(memo);
  if (seen.size > 50_000) seen.clear();
  const key = activeKey(kind, day);
  r.pipeline()
    .sadd(key, member)
    .expire(key, ACTIVE_TTL_DAYS * 86_400)
    .exec()
    .catch((err: unknown) => {
      seen.delete(memo);
      console.error("[growth:activity]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
    });
}

/** A signed-in account loaded a page today. */
export function recordActiveUser(userId: string): void {
  if (userId) record("u", userId);
}

/** A signed-out preview (homepage signup cookie) loaded /home today. */
export function recordActivePreview(username: string): void {
  if (username) record("p", previewHash(username));
}

/** Members per day for the given Central days. Days with no key are absent. */
export async function readActiveDays(
  kind: "u" | "p",
  days: string[],
): Promise<Map<string, string[]> | null> {
  const r = client();
  if (!r) return null;
  const p = r.pipeline();
  for (const d of days) p.smembers(activeKey(kind, d));
  const res = (await p.exec()) as unknown[];
  const out = new Map<string, string[]>();
  days.forEach((d, i) => {
    const members = res[i];
    if (Array.isArray(members) && members.length > 0) out.set(d, members.map(String));
  });
  return out;
}
