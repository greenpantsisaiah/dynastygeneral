/**
 * GET /api/account/export-data
 *
 * Right-to-data-portability control: returns a JSON file containing
 * everything Dynasty General has stored about the authenticated user
 * server-side. Streams as `Content-Disposition: attachment` so the
 * browser saves a file rather than rendering JSON in the address bar.
 *
 * Includes every table /privacy discloses as holding user data, scoped to
 * the user (EXPORT_TABLES in src/lib/account/export-plan.ts; issue #361).
 * evals/privacy-tables.test.ts fails when a disclosed table is left out.
 *
 * Excludes:
 *   - other users' data of any kind
 *   - server logs, Stripe webhook events, internal admin metadata
 *   - the user's auth.users row (Supabase manages it; the user can
 *     export from Supabase if they want the full record)
 *
 * Auth required. Service-role read on tables the user owns; RLS would
 * filter to user_id anyway, but we use the service role to keep this
 * endpoint working even if RLS is mis-targeted on a future migration.
 * The user_id filter is the authority.
 */

import { NextResponse } from "next/server";
import { getOptionalUser } from "@/lib/auth/session";
import { getAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";
import { buildAccountExport } from "@/lib/account/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // Tight rate limit. Building the export reads several tables; an
  // attacker spamming this on a stolen session would generate
  // disproportionate Supabase load. Five per minute is more than any
  // honest user needs.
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

  const admin = getAdminClient();
  const { tables, failed } = await buildAccountExport(async (q) => {
    // A caseless match escapes LIKE wildcards, so "a_b@x.com" never matches "axb@x.com".
    const base = admin.from(q.table).select("*");
    let query = q.caseless ? base.ilike(q.column, q.values[0].replace(/[\\%_]/g, (c) => `\\${c}`)) : base.in(q.column, q.values);
    for (const col of q.order) query = query.order(col, { ascending: true });
    const res = await query.range(q.from, q.to);
    return { data: (res.data ?? null) as Record<string, unknown>[] | null, error: res.error };
  }, { id: user.id, email: user.email ?? null });

  const { profiles, subscriptions, ...rest } = tables;
  const payload = {
    exported_at: new Date().toISOString(),
    user: {
      id: user.id,
      email: user.email,
    },
    profile: profiles?.[0] ?? null,
    subscription: subscriptions?.[0] ?? null,
    ...rest,
    // A table whose read failed is named here, never printed as an empty list.
    tables_not_read: failed,
  };

  const body = JSON.stringify(payload, null, 2);
  const filename = `dynasty-copilot-export-${new Date()
    .toISOString()
    .slice(0, 10)}.json`;
  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
