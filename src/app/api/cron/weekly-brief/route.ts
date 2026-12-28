/**
 * Weekly read cron (Tuesday). Sends every account the sealed weekly read: one
 * frozen file (sealed/team-read.cjs) that holds the email's whole engine and
 * layout, so no other change in this repository can alter what users get.
 * This route only decides who gets it and when.
 *
 * Gates (all must hold or the route sends nothing):
 * - the owner approved this exact version of the file (holds.ts
 *   `approvalKind`, written only by his Approve tap). Not approved: held,
 * - flag weekly_brief_email on for the user,
 * - RESEND_API_KEY, EMAIL_MAILING_ADDRESS (CAN-SPAM postal address) and an
 *   unsubscribe signing secret are configured,
 * - the user has not opted out, and has not been sent this week's read,
 * - the send guard (send-guard.ts): its preview went out at least
 *   HOLD_LEAD_HOURS earlier and nobody tapped Hold,
 * - the read itself has its data. With no player values or no weekly
 *   projections it refuses, and the next hourly run tries again.
 *
 * `/notice` (or `?notice=1`) is the Monday run (vercel.json): the preview,
 * with an Approve button for the owner on a new version, and Hold / Send now
 * on an approved one. `?mode=preview` forces a plain preview run; add
 * `&force=1` to resend a preview (ignored on broadcasts).
 * `?dry=1` renders and counts without sending or writing (preview use).
 * `?dry=1&audit=1` is the practice run (/api/ops/email-dry-run): every
 * recipient rendered as a broadcast would, per-person verdicts returned.
 * Runs hourly on Tuesday (vercel.json) with a time budget, so a run that
 * cannot finish leaves the rest to the next hour; idempotent per week.
 *
 * After the regular season (season_type "post" or "off", #264) the same read
 * sends without lineup lines, keyed per send date. Only "pre" (no league set
 * yet) stays dark. An unreadable NFL state logs [cron:weekly-brief:skipped].
 */

import { withCronIncidents } from "@/lib/ops/incidents";
import { isDeliverableAddress } from "@/lib/email/recipient";
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { getNflState } from "@/lib/sleeper";
import { flagOn } from "@/lib/flags/server";
import { resolveMailingAddress } from "@/lib/email/mailing-address";
import { briefFrom } from "@/lib/email/sender";
import { isOffseasonType } from "@/lib/strategy/verdict/season-phase";
import { openSealed, readFaults, readSealedFile, sealedVersion, shortVersion } from "@/lib/email/sealed-read/seal";
import { tagEmailLinks } from "@/lib/email/link-source";
import { OWNER_PREVIEW_EMAIL, briefSendKind, honorForce, resolveSendMode } from "@/lib/email/send-guard";
import { claimSend, recordHeld } from "@/lib/email/send-claim";
import { loadHeldWithoutSend } from "@/lib/email/held-ledger";
import { sendWithRateLimitRetry } from "@/lib/email/send-retry";
import { weekGuard } from "@/lib/email/game-day/week-guard";
import { alreadySentIds, approveUrl, holdUrl, inNoticeWindow, noticeKind, readSendGate, sendLabel, sendNowUrl, slotDate, withApproveBanner, withHoldBanner, type SendSlot } from "@/lib/email/holds";
import { BRIEF_CRON } from "@/lib/email/brief-schedule";
import { OPT_OUT, WEEKLY_BRIEF_LIST, unsubscribeUrl } from "@/lib/email/unsubscribe";
import { optOutKinds, optedOutUsers, sendAllowed } from "@/lib/email/subscriptions";
import { markForAudience, ownerPreviewProfile } from "@/lib/email/audience";
import { loadAudiencePlan } from "@/lib/email/audience-load";
import { siteOrigin } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/** Stop starting new users after this many ms; the next hourly run continues. */
const TIME_BUDGET_MS = 240_000;
/** Briefs built and sent at once (see the worker pool in GET). */
const SEND_CONCURRENCY = 3;

function isProd(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
}

async function handleCron(request: Request): Promise<Response> {
  const started = Date.now();
  const url = new URL(request.url);
  const dry = url.searchParams.get("dry") === "1";
  const force = url.searchParams.get("force") === "1";
  // Practice run (2026-12-02 audit): with dry, render every recipient the
  // way a broadcast would, whatever the Hold / notice state, and report each
  // one's content-check verdict. Never sends, never writes a send row.
  // Reached read-only through /api/ops/email-dry-run.
  const audit = dry && url.searchParams.get("audit") === "1";

  const cronSecret = process.env.CRON_SECRET;
  if (isProd() && !cronSecret) {
    console.error("[cron:weekly-brief:exit] CRON_SECRET missing in production; refusing to run.");
    return NextResponse.json({ ok: false, error: "cron_secret_unconfigured" }, { status: 503 });
  }
  if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    console.warn("[cron:weekly-brief:exit] unauthorized");
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  // Our name first, then whatever name the address was saved under in Vercel.
  const mailingAddress = resolveMailingAddress()?.value;
  // The brief asks for replies, so it never sends from a dead inbox.
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  if (!dry && (!apiKey || !mailingAddress || !replyTo)) {
    const missing = { RESEND_API_KEY: !apiKey, EMAIL_MAILING_ADDRESS: !mailingAddress, EMAIL_REPLY_TO: !replyTo };
    console.warn("[cron:weekly-brief:exit] email_unconfigured", missing);
    return NextResponse.json(
      { ok: false, error: "email_unconfigured", missing },
      { status: 503 },
    );
  }
  if (!dry && !unsubscribeUrl("https://x", "preflight", "weekly_brief")) {
    console.warn("[cron:weekly-brief:exit] unsubscribe_secret_unconfigured");
    return NextResponse.json({ ok: false, error: "unsubscribe_secret_unconfigured" }, { status: 503 });
  }
  const notice = url.searchParams.get("notice") === "1" || url.pathname.endsWith("/notice");
  const requestedMode = notice ? "preview" : url.searchParams.get("mode");
  // The notice cron runs hourly across the day before and the day of the
  // send, so a version merged after the first preview still gets one; outside
  // that window there is nothing to preview yet.
  if (notice && !inNoticeWindow(BRIEF_CRON, new Date())) return NextResponse.json({ ok: true, note: "outside_notice_window" });
  const now = new Date();
  let nflError: string | null = null;
  const nfl = await getNflState().catch((err: unknown) => {
    nflError = err instanceof Error ? err.message : String(err);
    return null;
  });
  if (!nfl) {
    // A scheduled send that silently does nothing is how #264 hid: always an incident.
    console.error("[cron:weekly-brief:skipped]", "nfl_state_unreadable", nflError);
    return NextResponse.json({ ok: false, error: "nfl_state_unreadable" }, { status: 503 });
  }
  const offseason = isOffseasonType(nfl.season_type);
  if (!offseason && (nfl.season_type !== "regular" || !nfl.week)) {
    // Preseason: leagues for the new season are not set yet. Expected, not an incident.
    console.warn("[cron:weekly-brief:exit] preseason", nfl.season_type, nfl.week);
    return NextResponse.json({ ok: true, note: "preseason" });
  }
  const templateVersion = sealedVersion();
  const slot: SendSlot = { email: "weekly-brief", version: templateVersion, slot: slotDate(BRIEF_CRON, now) };
  const admin = getAdminClient();
  let gate;
  try {
    gate = await readSendGate(admin, slot);
  } catch (err) {
    console.error("[cron:weekly-brief:gate]", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "send_gate_unreadable" }, { status: 503 });
  }
  const guard = resolveSendMode({
    templateVersion,
    previewTo: process.env.EMAIL_PREVIEW_TO,
    replyTo,
    requestedMode,
    noticeSentAt: gate.noticeSentAt,
    // Only the Approve tap opens the sealed file to users. A Send now tap changes when it goes, never whether.
    held: gate.held || !gate.approved,
    sendNowAt: gate.sendNowAt,
    now,
  });
  console.log("[cron:weekly-brief:guard]", JSON.stringify({ ...guard, template: templateVersion, offseason, slot: slot.slot }));
  if (guard.mode === "held" && !audit) {
    console.info("[email:held]", "weekly-brief", slot.version, slot.slot);
    return NextResponse.json({ ok: true, mode: "held", template: templateVersion, slot: slot.slot });
  }
  // A scheduled run that cannot broadcast is an incident: users get nothing this week.
  if (guard.mode === "preview" && requestedMode !== "preview" && !dry) console.error("[email:preview-only]", "weekly-brief", guard.reason);
  if (guard.mode === "refuse" && !dry) {
    return NextResponse.json({ ok: false, error: "send_guard_refused", reason: guard.reason }, { status: 503 });
  }
  const preview = guard.mode === "preview" && !audit ? new Set(guard.to) : null;
  // A preview or a practice run may open an unapproved file: it reaches the preview list or nobody.
  const opened = openSealed(readSealedFile(), gate.approved || preview || audit ? templateVersion : null);
  if (!opened.ok) {
    console.error("[email:sealed-refused]", opened.reason, opened.version);
    return NextResponse.json({ ok: false, error: "sealed_refused", reason: opened.reason }, { status: 503 });
  }
  const appUrl = siteOrigin();
  const from = briefFrom();

  // Offseason sends are keyed by send date: there is no NFL week to key on.
  const weekKind = offseason ? `${WEEKLY_BRIEF_LIST}_${nfl.season}_off_${slot.slot}` : `${WEEKLY_BRIEF_LIST}_${nfl.season}_w${nfl.week}`;
  // Previews log under their own kind so they never mark the real send done.
  const sendMode = preview ? "preview" : "broadcast";
  // The notice run logs under the notice kind: that row is what lets Tuesday broadcast.
  const sendKind = notice ? noticeKind(slot) : briefSendKind(weekKind, templateVersion, sendMode);
  const forceResend = honorForce(force, sendMode);

  const { data: profiles, error } = await admin
    .from("profiles")
    .select("id, sleeper_username, display_name");
  if (error) {
    console.error("[cron:weekly-brief:profiles]", error.message);
    return NextResponse.json({ ok: false, error: "profiles_query_failed" }, { status: 500 });
  }
  const ids = (profiles ?? []).map((p) => p.id as string);
  const { data: marks, error: marksErr } = await admin
    .from("notifications")
    .select("user_id, kind, status, sent_at")
    .in("user_id", ids)
    .eq("league_id", OPT_OUT.league_id)
    .in("kind", [...optOutKinds("weekly_brief"), sendKind]);
  // An unreadable opt-out list must never read as "nobody opted out".
  if (marksErr) {
    console.error("[cron:weekly-brief:gate]", "marks", marksErr.message);
    return NextResponse.json({ ok: false, error: "marks_query_failed" }, { status: 500 });
  }
  const optedOut = optedOutUsers((marks ?? []) as Array<{ user_id: string; kind: string }>, "weekly_brief");
  const doneThisWeek = alreadySentIds((marks ?? []) as Array<{ user_id: string; kind: string; status: string; sent_at: string | null }>, { kind: sendKind, notice, slot, force: forceResend });
  // One brief per person per week, under ANY template version (2026-12-02
  // audit): a fix merged mid-week must never re-mail someone who already
  // got that week's brief. Same rule game-day has had since 2026-11-29.
  if (!forceResend && !notice && sendMode === "broadcast" && ids.length) {
    const weekPrefix = `${weekKind}_`;
    const { data: weekRows, error: weekErr } = await admin
      .from("notifications")
      .select("user_id, kind")
      .in("user_id", ids)
      .eq("status", "sent")
      .like("kind", `${weekPrefix.replace(/_/g, "\\_")}%`);
    if (weekErr) {
      console.error("[cron:weekly-brief:week-check]", weekErr.message);
      return NextResponse.json({ ok: false, error: "week_check_failed" }, { status: 500 });
    }
    for (const u of weekGuard((weekRows ?? []).map((r) => ({ user_id: r.user_id as string, kind: r.kind as string })), weekPrefix, "broadcast").sentUsers) doneThisWeek.add(u);
  }

  // Test accounts and duplicates get no broadcast (audience.ts).
  let audience: Awaited<ReturnType<typeof loadAudiencePlan>>;
  try {
    audience = await loadAudiencePlan(admin, (profiles ?? []).map((p) => ({ id: p.id as string, sleeper_username: (p.sleeper_username as string | null) ?? null })), { optedOut, alreadySent: doneThisWeek });
  } catch (err) {
    console.error("[cron:weekly-brief:audience]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "audience_unreadable" }, { status: 503 });
  }

  const result = { ok: true, dry, mode: guard.mode, template: templateVersion, offseason, no_sleeper: 0, nothing_to_say: 0, waiting_for_data: 0, duplicate: 0, test_accounts: 0, lint_blocked: 0, week: sendKind, eligible: 0, sent: 0, failed: 0, skipped: 0, deferred: 0, flag_off: 0, undeliverable: 0, lint_reasons: {} as Record<string, number> };
  /** Practice run only: one row per recipient, no email addresses. */
  const auditRows: Array<{ user: string; status: "would_send" | "held" | "already_sent" | "deferred" | "no_email" | "duplicate" | "test_account"; block: string[]; warn: string[]; repaired: string[]; compacted: string[]; leagues: number }> = [];
  const { Resend } = dry ? { Resend: null } : await import("resend");
  const resend = Resend && apiKey ? new Resend(apiKey) : null;

  // Build and send up to SEND_CONCURRENCY briefs at a time. Each brief
  // spends most of its time waiting on Sleeper, so a small pool raises the
  // Tuesday ceiling about 3x while staying under Resend's default 2
  // requests per second. Counters are shared; JS runs one callback at a time.
  let unsubscribeUnconfigured = false;
  let queue = [...(profiles ?? [])];
  // A preview goes to the owner's inbox and nowhere else, whether or not an account uses it.
  if (preview) {
    const owner = ownerPreviewProfile(queue as Array<{ id: string; sleeper_username: string | null; display_name: string | null }>, audience, OWNER_PREVIEW_EMAIL);
    if (!owner) console.error("[cron:weekly-brief:owner-preview]", "no account to build the owner's preview from; it did not go out");
    queue = owner ? [owner] : [];
  }
  const handleProfile = async (profile: (typeof queue)[number]): Promise<void> => {
    const userId = profile.id as string;
    // Preview runs skip the flag, so a preview works with the flag off.
    if (!preview && !flagOn("weekly_brief_email", userId)) {
      result.flag_off++;
      return;
    }
    const auditUser = (profile.sleeper_username as string | null) ?? `account ${userId.slice(0, 8)}`;
    // Unsubscribing one account never hides the owner's own preview.
    if (optedOut.has(userId) && !preview) {
      result.skipped++;
      return;
    }
    // A practice run still renders people already sent this week: it checks the email, not the ledger.
    if (doneThisWeek.has(userId) && !audit) {
      result.skipped++;
      return;
    }
    if (Date.now() - started > TIME_BUDGET_MS) {
      result.deferred++;
      if (audit) auditRows.push({ user: auditUser, status: "deferred", block: [], warn: [], repaired: [], compacted: [], leagues: 0 });
      return;
    }
    const unsub = unsubscribeUrl(appUrl, userId, "weekly_brief");
    if (!unsub) {
      unsubscribeUnconfigured = true;
      return;
    }
    const email = preview ? OWNER_PREVIEW_EMAIL : (audience.emails.get(userId) ?? null);
    if (!email) {
      result.skipped++;
      return;
    }
    if (!isDeliverableAddress(email)) {
      result.undeliverable++;
      return;
    }
    const plan = audience.plan.get(userId);
    // A test account, or a second account that would repeat one person's email.
    if (plan?.skip && !preview && !notice) {
      if (plan.skip === "test") result.test_accounts++;
      else result.duplicate++;
      if (audit) auditRows.push({ user: auditUser, status: plan.skip === "test" ? "test_account" : "duplicate", block: [], warn: plan.keptBecause ? [`one copy goes to the ${plan.keptBecause} account`] : [], repaired: [], compacted: [], leagues: 0 });
      return;
    }
    result.eligible++;
    const username = (profile.sleeper_username as string | null) ?? null;
    const auditRow = (status: (typeof auditRows)[number]["status"], block: string[] = [], leagues = 0) => {
      if (audit) auditRows.push({ user: auditUser, status, block, warn: [], repaired: [], compacted: [], leagues });
    };
    // No Sleeper account, no teams to read: this email has nothing true to say.
    if (!username) {
      result.no_sleeper++;
      auditRow("no_email");
      return;
    }
    const made = await opened.read.buildTeamRead({ username, appUrl, unsubscribeUrl: unsub, mailingAddress: mailingAddress ?? "", now: new Date() });
    if (!made.ok) {
      if (made.reason === "nothing_to_say") {
        result.nothing_to_say++;
        auditRow("no_email");
        return;
      }
      // Missing data is not an email with gaps: this person waits for the next hourly run.
      result.waiting_for_data++;
      auditRow("held", [made.reason]);
      console.error("[email:sealed-waiting]", "weekly-brief", userId, made.reason);
      return;
    }
    const tag = (body: string, html: boolean) => tagEmailLinks(body, appUrl, "email_brief", { html });
    const brief = { subject: made.subject, html: tag(made.html, true), text: tag(made.text, false) };
    const faults = readFaults(brief, unsub);
    const leagueCount = made.model.cards.length + made.model.oneSeason.length;
    if (faults.length) {
      result.lint_blocked++;
      for (const f of faults) result.lint_reasons[f] = (result.lint_reasons[f] ?? 0) + 1;
    }
    if (audit) {
      auditRow(doneThisWeek.has(userId) ? "already_sent" : faults.length ? "held" : "would_send", faults, leagueCount);
      return;
    }
    if (faults.length && !preview) {
      console.error("[cron:weekly-brief:lint]", userId, JSON.stringify(faults));
      // The ledger keeps the hold, so this person never goes missing (held-ledger.ts).
      if (!dry && !notice) await recordHeld(admin, userId, sendKind, faults);
      return;
    }
    if (dry || !resend) return;
    // Claim the recipient first, so an overlapping run (a second Send now,
    // or Send now during the scheduled cron) cannot email them twice.
    if (!preview && !notice) {
      let claimed = false;
      try {
        claimed = await claimSend(admin, userId, sendKind);
      } catch (err) {
        result.failed++;
        console.error("[cron:weekly-brief:claim]", userId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        return;
      }
      if (!claimed) {
        result.skipped++;
        return;
      }
    }
    // Last check before the send: a list that is off never gets mail (issue #371).
    if (!preview && !sendAllowed({ userId, list: "weekly_brief", optedOut })) {
      result.skipped++;
      return;
    }
    // An unapproved version offers Approve; an approved one offers Hold and Send now.
    const approve = notice && !gate.approved ? approveUrl(appUrl, userId, slot) : null;
    const hold = notice && gate.approved ? holdUrl(appUrl, userId, slot) : null;
    const sendNow = notice && gate.approved ? sendNowUrl(appUrl, userId, slot) : null;
    const when = sendLabel(slot.slot, BRIEF_CRON.hourUtc);
    const body = notice && !gate.approved
      ? withApproveBanner(brief.html, brief.text, { version: shortVersion(slot.version), when, approveUrl: approve })
      : hold
      ? withHoldBanner(brief.html, brief.text, { email: "weekly-brief", version: shortVersion(slot.version), when, holdUrl: hold, sendNowUrl: sendNow, note: "The numbers refresh when it sends." })
      : { html: brief.html, text: brief.text };
    const marked = markForAudience({ subject: brief.subject, ...body }, { audience: plan?.audience ?? "customer", email, sleeperUsername: username });
    const { error: sendErr } = await sendWithRateLimitRetry(() => resend.emails.send({
      from,
      to: email,
      replyTo,
      subject: preview ? `[Preview] ${marked.subject}` : marked.subject,
      html: marked.html,
      text: marked.text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }));
    const { error: markErr } = await admin.from("notifications").upsert(
      {
        user_id: userId,
        league_id: OPT_OUT.league_id,
        kind: sendKind,
        status: sendErr ? "failed" : "sent",
        error_message: sendErr?.message ?? null,
        sent_at: new Date().toISOString(),
      },
      { onConflict: "user_id,league_id,kind" },
    );
    if (markErr) console.error("[cron:weekly-brief:mark]", userId, markErr.message);
    if (sendErr) {
      result.failed++;
      // Surface the provider's reason (e.g. unverified sender domain) in
      // the Vercel function log, not just the notifications row.
      console.error("[cron:weekly-brief:send]", userId, sendErr.name ?? "", sendErr.message);
    } else result.sent++;
  };
  const worker = async () => {
    for (let profile = queue.shift(); profile; profile = queue.shift()) {
      if (unsubscribeUnconfigured) return;
      // One person's error never stops the batch (2026-12-02 audit).
      try {
        await handleProfile(profile);
      } catch (err) {
        result.failed++;
        console.error("[cron:weekly-brief:user]", profile.id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
    }
  };
  await Promise.all(Array.from({ length: SEND_CONCURRENCY }, worker));
  if (unsubscribeUnconfigured) {
    console.warn("[cron:weekly-brief:exit] unsubscribe_secret_unconfigured");
    return NextResponse.json({ ok: false, error: "unsubscribe_secret_unconfigured" }, { status: 503 });
  }
  // One summary line per run so the Vercel log answers "why zero sent"
  // (flag_off = override not live, skipped = opted out / already sent).
  // Nobody could be read: a data source is down for everyone, not for one person.
  if (result.eligible > 0 && result.waiting_for_data === result.eligible) console.error("[cron:weekly-brief:skipped]", "no_data", JSON.stringify({ eligible: result.eligible }));
  console.log("[cron:weekly-brief:result]", JSON.stringify({ ...result, profiles: (profiles ?? []).length, from }));
  if (audit) return NextResponse.json({ ...result, audit: auditRows.sort((a, b) => a.user.localeCompare(b.user)) });
  // Everyone held this week whose brief still has not gone out (this run or an earlier one).
  let heldWithoutSend: Array<{ user: string; reasons: string[] }> | null = null;
  if (!dry && !preview && !notice) {
    try {
      heldWithoutSend = (await loadHeldWithoutSend(admin, `${weekKind}_`)).map((h) => ({ user: h.username ?? `account ${h.user_id.slice(0, 8)}`, reasons: h.reasons }));
    } catch (err) {
      console.error("[cron:weekly-brief:held-ledger]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    }
  }
  return NextResponse.json({ ...result, held_without_send: heldWithoutSend });
}

// A throw or 5xx records a cron incident; a clean run stamps the heartbeat
// the hourly incident watch checks (docs/team/INCIDENTS.md).
export const GET = withCronIncidents("weekly-brief", handleCron);
