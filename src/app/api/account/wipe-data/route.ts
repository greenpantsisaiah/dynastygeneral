/**
 * POST /api/account/wipe-data
 *
 * "Wipe my server data": deletes everything the user typed, chose or set
 * (WIPE_DELETE) and clears user-typed fields on engine rows
 * (WIPE_CLEAR_FIELDS), across every league. Keeps the account, Sleeper data
 * and the engine's own calls (WIPE_KEEP). The plan and its rule live in
 * src/lib/account/wipe-plan.ts (issue #370).
 *
 * Auth required. Runs with the service role because some of these tables
 * have no user delete policy; every statement is scoped to the signed-in
 * user's id.
 */

import { NextResponse } from "next/server";
import { getOptionalUser } from "@/lib/auth/session";
import { getAdminClient } from "@/lib/supabase/admin";
import { WIPE_CLEAR_FIELDS, WIPE_DELETE } from "@/lib/account/wipe-plan";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  // Tight rate limit: this is a destructive operation. Three attempts
  // per minute is plenty for a confirmed-via-prompt UI flow and keeps
  // a stolen-session attacker from using this as a denial vector.
  const rate = await checkRateLimit("account-action", clientIpFrom(req));
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      { status: 429 },
    );
  }

  const user = await getOptionalUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "auth_required" },
      { status: 401 },
    );
  }

  const db = getAdminClient();
  const errors: string[] = [];

  for (const table of WIPE_DELETE) {
    const res = await db.from(table).delete().eq("user_id", user.id);
    if (res.error) errors.push(`${table}: ${res.error.message}`);
  }
  for (const [table, fields] of Object.entries(WIPE_CLEAR_FIELDS)) {
    const patch = Object.fromEntries(fields.map((f) => [f, null]));
    const res = await db.from(table).update(patch).eq("user_id", user.id);
    if (res.error) errors.push(`${table}: ${res.error.message}`);
  }

  if (errors.length > 0) {
    console.error("[account:wipe]", user.id, errors.join(" / "));
    return NextResponse.json(
      { ok: false, error: "Something went wrong. Try again in a moment." },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true });
}
