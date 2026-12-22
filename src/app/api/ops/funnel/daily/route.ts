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
  loadEmailClicks,
  loadCoachTurns,
  loadEvents,
  loadResendEmails,
  loadSends,
  loadStripeCheckouts,
  loadSignupCohort,
  loadStripePaid,
  loadUsers,
  logFunnelErr,
} from "@/lib/growth/funnel-load";
import { readResendTracking } from "@/lib/growth/resend-tracking";
import { excludedEmails, isInternalAccount } from "@/lib/growth/weekly-funnel";
import { isMissingTableError, scoutSilentDays } from "@/lib/growth/funnel";
import { productEventsSilent, purgeProductEvents } from "@/lib/growth/product-events";
import { alertMau, countMau, mauLine, MAU_DAYS, type MauRead } from "@/lib/growth/fantasycalc-mau";
import { readMonthSpend } from "@/lib/budget";
import { alertSpendPace, buildSpendReport, renderSpendMarkdown, type SpendReport } from "@/lib/growth/spend-pace";
import { buildSignupCohort, renderCohortMarkdown, type SignupCohort } from "@/lib/growth/signup-cohort";

/** The "Who signed up" read looks back this many days (#cohort, Isaiah 2026-12-18). */
const COHORT_DAYS = 14;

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
    const [users, events, coach, sends, activeU, resend, tracking, paid, checkouts, emailClicks, coachTurns] = await Promise.all([
      loadUsers(admin),
      loadEvents(admin, since),
      loadCoach(admin, since),
      loadSends(admin, since),
      readActiveDays("u", windows.map((w) => w.label)).catch((err) => (logFunnelErr("[ops:funnel-daily:activity]", err), null)),
      loadResendEmails(sinceMs),
      readResendTracking({ ensure: false }),
      loadStripePaid(),
      loadStripeCheckouts(sinceMs),
      // Our own email-arrival count (#635); a failed read prints "not collecting", never 0.
      loadEmailClicks(admin, since).catch((err) => (logFunnelErr("[ops:funnel-daily:email-clicks]", err), null)),
      // Cross-check on chat_history: a missing read prints no gap line, never a false one.
      loadCoachTurns(admin, since).catch((err) => (logFunnelErr("[ops:funnel-daily:coach-turns]", err), null)),
    ]);
    const funnel = buildDailyFunnel({
      nowMs,
      days,
      excluded: excludedEmails(process.env, users ?? []),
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
      emailClicks,
      coachTurns,
    });
    // #365 detection: signed-in accounts loaded pages in the last day (the
    // activity sets saw them) but product_events wrote nothing, so tracking
    // is silently broken. Opens an incident. Then the 400-day retention
    // purge the privacy page names.
    try {
      // Yesterday and today, Central: the same span on both sides.
      const lastTwoWins = windows.slice(-2);
      const dayAgo = new Date(lastTwoWins[0].start).toISOString();
      const lastTwo = lastTwoWins.map((w) => w.label);
      const activeLastDay = new Set(lastTwo.flatMap((d) => activeU?.get(d) ?? [])).size;
      const { count, error: peErr } = await admin
        .from("product_events")
        .select("id", { count: "exact", head: true })
        .gte("created_at", dayAgo);
      const eventsLastDay = peErr ? (isMissingTableError(peErr) ? null : (logFunnelErr("[product-events:count]", peErr), null)) : count ?? 0;
      if (productEventsSilent({ eventsLastDay, activeLastDay })) {
        console.error("[product-events:silent]", `${activeLastDay} signed-in accounts active, 0 product_events rows since yesterday`);
      }
      await purgeProductEvents(admin as never, nowMs);
    } catch (err) {
      logFunnelErr("[product-events:check]", err);
    }
    // #778 detection: a scout campaign had username-field starts but the
    // scout_submit beacon wrote nothing that day. Opens an incident.
    try {
      const centralDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
      const silent = scoutSilentDays(events ?? [], centralDay);
      if (silent.length) console.error("[funnel:scout-silent]", `scout campaign form starts with no scout_submit on ${silent.join(", ")}`);
    } catch (err) {
      logFunnelErr("[funnel:scout-silent-check]", err);
    }
    // Who the new accounts are (leagues, dynasty count, came back). A failed
    // read drops the section and logs; it never fails the report.
    let cohort: SignupCohort | null = null;
    try {
      const accounts = await loadSignupCohort(admin, {
        sinceMs: nowMs - COHORT_DAYS * 24 * 60 * 60 * 1000,
        excluded: excludedEmails(process.env, users ?? []),
      });
      cohort = buildSignupCohort(accounts, COHORT_DAYS);
    } catch (err) {
      logFunnelErr("[ops:cohort]", err);
    }
    // #703: month-to-date spend against each approved cap. Anthropic is read
    // from our own counter (budget.ts); items with no source say "not read".
    let spend: SpendReport | null = null;
    try {
      const month = await readMonthSpend(new Date(nowMs));
      spend = buildSpendReport(
        [
          month
            ? { id: "anthropic_prod", usd: month.usd, since_ms: month.since_ms }
            : { id: "anthropic_prod", usd: null, reason: "the spend counter could not be read" },
          { id: "meta_ads", usd: null, reason: "no Meta Ads read wired yet; check Ads Manager" },
          { id: "anthropic_ci", usd: null, reason: "CI has no API key since #595, so it cannot spend" },
          { id: "mako", usd: null, reason: "no Mako billing read wired yet" },
        ],
        nowMs,
      );
      alertSpendPace(spend, nowMs);
    } catch (err) {
      logFunnelErr("[ops:spend-pace]", err);
    }
    // #583: real accounts active in the last 30 days against FantasyCalc's
    // 1,000 free-use limit; alarms at 500. A failed read prints "not read".
    let mau: MauRead | null = null;
    try {
      const mauDays = dayWindows(nowMs, MAU_DAYS - 1).map((w) => w.label);
      const excluded = excludedEmails(process.env, users ?? []);
      const realIds = new Set((users ?? []).filter((u) => !isInternalAccount(u.email, excluded)).map((u) => u.id));
      const activeMonth = await readActiveDays("u", mauDays).catch((err) => (logFunnelErr("[ops:funnel-daily:mau]", err), null));
      mau = countMau({ activeByDay: activeMonth, days: mauDays, realIds });
      alertMau(mau, nowMs);
    } catch (err) {
      logFunnelErr("[ops:fantasycalc-mau]", err);
    }
    if (url.searchParams.get("format") === "md") {
      return new Response(renderDailyMarkdown(funnel, { cohort: cohort ? renderCohortMarkdown(cohort) : undefined, spend: spend ? renderSpendMarkdown(spend, nowMs) : undefined, mau: mau ? mauLine(mau) : undefined }), {
        // x-deploy-sha lets the report job wait for the build of the commit it ran for.
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store", "x-deploy-sha": process.env.VERCEL_GIT_COMMIT_SHA ?? "" },
      });
    }
    return NextResponse.json({ ok: true, ...funnel, cohort, spend, mau }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logFunnelErr("[ops:funnel-daily]", err);
    return NextResponse.json({ ok: false, error: "daily funnel read failed" }, { status: 500 });
  }
}
