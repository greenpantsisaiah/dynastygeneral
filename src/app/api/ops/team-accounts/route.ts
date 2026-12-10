/**
 * Mark the accounts behind today's live Stripe subscriptions as team
 * (`app_metadata.dg_team`), so reports stop counting them as customers.
 *
 *   POST /api/ops/team-accounts?expect=N
 *
 * Bearer HEALTH_TOKEN. Run by the "Ops mark team" workflow. Isaiah confirmed
 * 2026-12-08 that the only live subscriptions (2) are Minhaj's conversion
 * tests. The call refuses unless the live count equals `expect`, so a real
 * customer who subscribed since can never be marked by it. Returns counts
 * only, never an email or id. Future team accounts: the "Mark as team"
 * button on /admin/growth.
 */
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { loadStripePaid, logFunnelErr } from "@/lib/growth/funnel-load";

export const dynamic = "force-dynamic";

const LIVE = new Set(["active", "trialing", "past_due"]);

function authorized(req: Request): boolean {
  const token = process.env.HEALTH_TOKEN?.trim();
  return Boolean(token) && req.headers.get("authorization")?.trim() === `Bearer ${token}`;
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const expect = Number.parseInt(new URL(req.url).searchParams.get("expect") ?? "", 10);
  if (!Number.isInteger(expect) || expect < 1) return NextResponse.json({ ok: false, error: "expect=N required" }, { status: 400 });
  try {
    const paid = await loadStripePaid();
    if (!paid) return NextResponse.json({ ok: false, error: "stripe_unreadable" }, { status: 502 });
    const emails = new Set(paid.filter((p) => LIVE.has(p.status) && p.email).map((p) => p.email!.trim().toLowerCase()));
    const live = paid.filter((p) => LIVE.has(p.status)).length;
    if (live !== expect || emails.size !== expect) {
      return NextResponse.json({ ok: false, error: "count_mismatch", live, distinct_emails: emails.size, expect }, { status: 409 });
    }
    const admin = getAdminClient();
    let marked = 0;
    let already = 0;
    const missing: number[] = [];
    let found = 0;
    for (let page = 1; page <= 50 && found < emails.size; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw new Error(error.message);
      for (const u of data.users) {
        if (!u.email || !emails.has(u.email.trim().toLowerCase())) continue;
        found++;
        if ((u.app_metadata as { dg_team?: boolean } | undefined)?.dg_team === true) {
          already++;
          continue;
        }
        const { error: upErr } = await admin.auth.admin.updateUserById(u.id, { app_metadata: { ...(u.app_metadata ?? {}), dg_team: true } });
        if (upErr) throw new Error(upErr.message);
        marked++;
      }
      if (data.users.length < 1000) break;
    }
    if (found < emails.size) missing.push(emails.size - found);
    console.info(`[ops:team-accounts] marked=${marked} already=${already} no_account=${missing[0] ?? 0}`);
    return NextResponse.json({ ok: true, live, marked, already, no_account: missing[0] ?? 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logFunnelErr("[ops:team-accounts]", err);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
