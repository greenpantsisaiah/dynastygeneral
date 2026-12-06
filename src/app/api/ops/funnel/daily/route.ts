/**
 * Daily growth stats, read-only, counts only (docs/team/FUNNEL.md "Daily stats").
 *
 * Requires `Authorization: Bearer <HEALTH_TOKEN>`. The "Funnel daily"
 * workflow calls this every morning and posts the markdown on the
 * "Growth stats (daily)" issue; the project's morning task relays it.
 *
 *   GET /api/ops/funnel/daily?days=7            -> JSON
 *   GET /api/ops/funnel/daily?days=7&format=md  -> the morning report
 *
 * Returns no email, id or username: only per-day counts.
 */
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { readActiveDays } from "@/lib/growth/activity";
import { buildDailyFunnel, dayWindows, renderDailyMarkdown } from "@/lib/growth/daily-funnel";
import {
  loadCoach,
  loadEvents,
  loadResendEmails,
  loadSends,
  loadStripeCheckouts,
  loadStripePaid,
  loadUsers,
  logFunnelErr,
} from "@/lib/growth/funnel-load";
import { readResendTracking } from "@/lib/growth/resend-tracking";
import { excludedEmailsFromEnv } from "@/lib/growth/weekly-funnel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const token = process.env.HEALTH_TOKEN?.trim();
  const auth = req.headers.get("authorization")?.trim();
  if (!token || auth !== `Bearer ${token}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const raw = Number.parseInt(url.searchParams.get("days") ?? "8", 10);
  // 8 full days by default: yesterday, the day before, and a 7-day trend.
  const days = Number.isFinite(raw) ? Math.min(31, Math.max(2, raw)) : 8;
  const nowMs = Date.now();
  const windows = dayWindows(nowMs, days);
  const sinceMs = windows[0].start;
  const since = new Date(sinceMs).toISOString();

  try {
    const admin = getAdminClient();
    const [users, events, coach, sends, activeU, resend, tracking, paid, checkouts] = await Promise.all([
      loadUsers(admin),
      loadEvents(admin, since),
      loadCoach(admin, since),
      loadSends(admin, since),
      readActiveDays("u", windows.map((w) => w.label)).catch((err) => (logFunnelErr("[ops:funnel-daily:activity]", err), null)),
      loadResendEmails(sinceMs),
      readResendTracking({ ensure: false }),
      loadStripePaid(),
      loadStripeCheckouts(sinceMs),
    ]);
    const funnel = buildDailyFunnel({
      nowMs,
      days,
      excluded: excludedEmailsFromEnv(process.env),
      users,
      events,
      coach: coach ?? [],
      sends: sends ?? [],
      activeUsersByDay: activeU,
      resend,
      tracking: tracking.ok ? tracking.tracking : null,
      paid,
      checkouts,
      offerOpen: founderProOpen(),
    });
    if (url.searchParams.get("format") === "md") {
      return new Response(renderDailyMarkdown(funnel), {
        // x-deploy-sha lets the report job wait for the build of the commit it ran for.
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store", "x-deploy-sha": process.env.VERCEL_GIT_COMMIT_SHA ?? "" },
      });
    }
    return NextResponse.json({ ok: true, ...funnel }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logFunnelErr("[ops:funnel-daily]", err);
    return NextResponse.json({ ok: false, error: "daily funnel read failed" }, { status: 500 });
  }
}
