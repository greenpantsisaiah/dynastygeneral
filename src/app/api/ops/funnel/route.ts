/**
 * Weekly growth funnel, read-only, counts only (docs/team/FUNNEL.md).
 *
 * Requires `Authorization: Bearer <HEALTH_TOKEN>` (the same token the
 * incident watch uses), so agents never hold a database key: the weekly
 * GitHub workflow calls this and posts the result to the `funnel` issue.
 *
 *   GET /api/ops/funnel?weeks=6            -> JSON
 *   GET /api/ops/funnel?weeks=6&format=md  -> the weekly report (markdown)
 *
 * Returns no email, id, username or league: only per-week counts.
 */
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { loadCoach, loadEvents, loadResendEmails, loadSends, loadSubscriptions, loadUsers, logFunnelErr } from "@/lib/growth/funnel-load";
import { readActiveDays } from "@/lib/growth/activity";
import {
  buildWeeklyFunnel,
  centralDay,
  excludedEmailsFromEnv,
  renderFunnelMarkdown,
  weekWindows,
} from "@/lib/growth/weekly-funnel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAY_MS = 86_400_000;

export async function GET(req: Request) {
  const token = process.env.HEALTH_TOKEN?.trim();
  const auth = req.headers.get("authorization")?.trim();
  if (!token || auth !== `Bearer ${token}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const raw = Number.parseInt(url.searchParams.get("weeks") ?? "6", 10);
  const weeks = Number.isFinite(raw) ? Math.min(16, Math.max(1, raw)) : 6;
  const nowMs = Date.now();
  const windows = weekWindows(nowMs, weeks);
  const sinceMs = windows[0].start;
  const since = new Date(sinceMs).toISOString();
  const days: string[] = [];
  for (let t = sinceMs + 6 * 3_600_000; t < nowMs + DAY_MS; t += DAY_MS) days.push(centralDay(t));

  try {
    const admin = getAdminClient();
    const [users, events, coach, sends, subscriptions, activeU, activeP, resend] = await Promise.all([
      loadUsers(admin),
      loadEvents(admin, since),
      loadCoach(admin, since),
      loadSends(admin, since),
      loadSubscriptions(admin),
      readActiveDays("u", [...new Set(days)]).catch((err) => (logFunnelErr("[ops:funnel:activity]", err), null)),
      readActiveDays("p", [...new Set(days)]).catch((err) => (logFunnelErr("[ops:funnel:activity]", err), null)),
      loadResendEmails(sinceMs).then((rows) =>
        // No row ever opened while emails went out = tracking is off, not 0% opens.
        rows && rows.length > 0 && !rows.some((r) => r.last_event === "opened" || r.last_event === "clicked") ? null : rows,
      ),
    ]);
    const funnel = buildWeeklyFunnel({
      nowMs,
      weeks,
      excluded: excludedEmailsFromEnv(process.env),
      users,
      events,
      coach: coach ?? [],
      sends: sends ?? [],
      subscriptions: subscriptions ?? [],
      activeUsersByDay: activeU ?? new Map(),
      previewByDay: activeP ?? new Map(),
      resend,
      billingLive: founderProOpen(),
    });
    if (url.searchParams.get("format") === "md") {
      return new Response(renderFunnelMarkdown(funnel), {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return NextResponse.json({ ok: true, ...funnel }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logFunnelErr("[ops:funnel]", err);
    return NextResponse.json({ ok: false, error: "funnel read failed" }, { status: 500 });
  }
}
