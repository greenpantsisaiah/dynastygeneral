/**
 * Weekly brief cron (Tuesday). For every account: the contend-or-sell
 * verdict for each in-season league, rendered by renderWeeklyBrief* and
 * sent through Resend. Free gets the verdict and who to sell; Pro also
 * gets who to sell TO. Accounts without a Sleeper username get the
 * connect nudge.
 *
 * Gates (all must hold or the route sends nothing):
 * - flag weekly_brief_email on for the user (dark by default; a bulk
 *   send is red tier in the team charter, so the first real send needs
 *   Isaiah's yes),
 * - RESEND_API_KEY, EMAIL_MAILING_ADDRESS (CAN-SPAM postal address) and an
 *   unsubscribe signing secret are configured,
 * - the user has not opted out, and has not been sent this week's brief,
 * - the send guard (src/lib/email/send-guard.ts, auto-send unless held,
 *   2026-12-01): users get the deployed WEEKLY_BRIEF_TEMPLATE_VERSION when
 *   its preview notice went to the admin list at least HOLD_LEAD_HOURS
 *   earlier and nobody tapped Hold. Held: nothing is sent. No notice: a
 *   "[Preview]" copy goes to the admin list only and an incident opens.
 *
 * `/notice` (or `?notice=1`) is the Monday run (vercel.json): the preview
 * notice with the Hold button, one per admin per send and version.
 * `?mode=preview` forces a plain preview run; add `&force=1` to resend a
 * preview (ignored on broadcasts). A broadcast is idempotent per week AND
 * template version.
 * `?dry=1` renders and counts without sending or writing (preview use).
 * `?dry=1&audit=1` is the practice run (/api/ops/email-dry-run): every
 * recipient rendered as a broadcast would, per-person verdicts returned.
 * Content findings: only BLOCK holds a person's email (lint-policy.ts).
 * Runs hourly on Tuesday (vercel.json) with a time budget, so a run that
 * cannot finish leaves the rest to the next hour; idempotent per week.
 *
 * After the regular season (nfl_state season_type "post" or "off", issue
 * #264) the same cron sends the offseason brief (offseason-brief.ts) under
 * its own template version, keyed per send date. A person whose leagues all
 * reset (redraft, best ball) gets it once a season; dynasty and keeper
 * managers get it every Tuesday. Only "pre" (no league set yet) stays dark,
 * and an unreadable NFL state logs [cron:weekly-brief:skipped] (an incident).
 */

import { withCronIncidents } from "@/lib/ops/incidents";
import { isDeliverableAddress } from "@/lib/email/recipient";
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { getNflState } from "@/lib/sleeper";
import { briefOwnerName, buildBriefLeagues } from "@/lib/email/build-brief";
import { flagOn } from "@/lib/flags/server";
import { resolveMailingAddress } from "@/lib/email/mailing-address";
import { briefFrom } from "@/lib/email/sender";
import { effectiveTier } from "@/lib/auth/session";
import { WEEKLY_BRIEF_TEMPLATE_VERSION, briefRenderTier, composeWeeklyBrief, type DeskLeague } from "@/lib/email/weekly-brief";
import { OFFSEASON_BRIEF_TEMPLATE_VERSION, composeOffseasonBrief, isOffseasonType } from "@/lib/email/offseason-brief";
import { briefSendKind, honorForce, resolveSendMode } from "@/lib/email/send-guard";
import { claimSend, recordHeld } from "@/lib/email/send-claim";
import { loadHeldWithoutSend } from "@/lib/email/held-ledger";
import { sendWithRateLimitRetry } from "@/lib/email/send-retry";
import { classifyLint } from "@/lib/email/lint-policy";
import { weekGuard } from "@/lib/email/game-day/week-guard";
import { checkRenderDrift, recordRenderStamp, type RenderDrift } from "@/lib/email/render-drift";
import { alreadySentIds, holdUrl, inNoticeWindow, needsApproval, noticeKind, readSendGate, sendLabel, sendNowUrl, slotDate, withHoldBanner, type SendSlot } from "@/lib/email/holds";
import { BRIEF_CRON } from "@/lib/email/brief-schedule";
import { OPT_OUT, WEEKLY_BRIEF_LIST, unsubscribeUrl } from "@/lib/email/unsubscribe";
import { optOutKinds, optedOutUsers, sendAllowed } from "@/lib/email/subscriptions";
import { mapTokenRow, emailedTradeRows, loadPreviousEmailedTrades, loadPreviousGameDayCalls, saveEmailedTrades } from "@/lib/decisions/emailed";
import { briefItemRows } from "@/lib/decisions/emailed-calls";
import { markForAudience } from "@/lib/email/audience";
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
  // On hold until approved: no send is coming, so there is nothing to preview.
  if (notice && needsApproval("weekly-brief")) return NextResponse.json({ ok: true, mode: "held", note: "held_until_approved" });
  if (notice && !inNoticeWindow(BRIEF_CRON, new Date())) return NextResponse.json({ ok: true, note: "outside_notice_window" });
  const now = new Date();
  // The season decides which brief this run sends, so it is read before the
  // send gate: the notice and the broadcast must agree on the template.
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
  const templateVersion = offseason ? OFFSEASON_BRIEF_TEMPLATE_VERSION : WEEKLY_BRIEF_TEMPLATE_VERSION;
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
    held: gate.held,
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
  // A broadcast checks that the code rendering it is the code its preview used (#696). It never blocks the send.
  const renderDrift: RenderDrift | null = guard.mode === "broadcast" && !notice && !audit ? await checkRenderDrift(admin, "weekly-brief", slot) : null;
  const appUrl = siteOrigin();
  const from = briefFrom();

  // Offseason sends are keyed by send date: there is no NFL week to key on.
  const offseasonPrefix = `${WEEKLY_BRIEF_LIST}_${nfl.season}_off`;
  const weekKind = offseason ? `${offseasonPrefix}_${slot.slot}` : `${WEEKLY_BRIEF_LIST}_${nfl.season}_w${nfl.week}`;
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
  const [{ data: subs }, { data: marks }] = await Promise.all([
    admin.from("subscriptions").select("user_id, tier, status").in("user_id", ids),
    admin
      .from("notifications")
      .select("user_id, kind, status, sent_at")
      .in("user_id", ids)
      .eq("league_id", OPT_OUT.league_id)
      .in("kind", [...optOutKinds("weekly_brief"), sendKind]),
  ]);
  const tierBy = new Map((subs ?? []).map((s) => [s.user_id as string, effectiveTier(s)]));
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

  // Redraft and best ball leagues reset, so a person with only those gets the
  // offseason brief once a season (the wrap), not every Tuesday.
  const hadOffseasonBrief = new Set<string>();
  if (offseason && sendMode === "broadcast" && !notice && ids.length) {
    const { data: offRows, error: offErr } = await admin
      .from("notifications")
      .select("user_id")
      .in("user_id", ids)
      .eq("status", "sent")
      .like("kind", `${offseasonPrefix.replace(/_/g, "\\_")}\\_%`);
    if (offErr) {
      console.error("[cron:weekly-brief:offseason-check]", offErr.message);
      return NextResponse.json({ ok: false, error: "offseason_check_failed" }, { status: 500 });
    }
    for (const r of offRows ?? []) hadOffseasonBrief.add(r.user_id as string);
  }
  let offseasonNoLeagues = 0;

  // Test accounts are marked and duplicates skipped (audience.ts, 2026-12-08).
  let audience: Awaited<ReturnType<typeof loadAudiencePlan>>;
  try {
    audience = await loadAudiencePlan(admin, (profiles ?? []).map((p) => ({ id: p.id as string, sleeper_username: (p.sleeper_username as string | null) ?? null })));
  } catch (err) {
    console.error("[cron:weekly-brief:audience]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "audience_unreadable" }, { status: 503 });
  }

  const result = { ok: true, dry, mode: guard.mode, render_drift: renderDrift, template: templateVersion, offseason, wrap_done: 0, duplicate: 0, test_accounts: 0, not_admin: 0, lint_blocked: 0, lint_warned: 0, lint_repaired: 0, compacted: 0, week: sendKind, eligible: 0, sent: 0, failed: 0, skipped: 0, deferred: 0, flag_off: 0, undeliverable: 0, lint_reasons: {} as Record<string, number> };
  /** Practice run only: one row per recipient, no email addresses. */
  const auditRows: Array<{ user: string; status: "would_send" | "would_send_flagged" | "held" | "already_sent" | "deferred"; block: string[]; warn: string[]; repaired: string[]; compacted: string[]; leagues: number }> = [];
  const { Resend } = dry ? { Resend: null } : await import("resend");
  const resend = Resend && apiKey ? new Resend(apiKey) : null;

  // Build and send up to SEND_CONCURRENCY briefs at a time. Each brief
  // spends most of its time waiting on Sleeper, so a small pool raises the
  // Tuesday ceiling about 3x while staying under Resend's default 2
  // requests per second. Counters are shared; JS runs one callback at a time.
  let unsubscribeUnconfigured = false;
  const queue = [...(profiles ?? [])];
  const handleProfile = async (profile: (typeof queue)[number]): Promise<void> => {
    const userId = profile.id as string;
    // Preview runs skip the flag (so a preview works with the flag off) but
    // only ever reach the admin list, checked against the auth email below.
    if (!preview && !flagOn("weekly_brief_email", userId)) {
      result.flag_off++;
      return;
    }
    const auditUser = (profile.sleeper_username as string | null) ?? `account ${userId.slice(0, 8)}`;
    if (optedOut.has(userId)) {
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
    const email = audience.emails.get(userId) ?? null;
    if (!email) {
      result.skipped++;
      return;
    }
    if (!isDeliverableAddress(email)) {
      result.undeliverable++;
      return;
    }
    if (preview && !preview.has(email.toLowerCase())) {
      result.not_admin++;
      return;
    }
    const plan = audience.plan.get(userId);
    // A second account reading the same Sleeper user into the same inbox
    // (or a test account on a customer's Sleeper user) repeats a real email.
    if (plan?.duplicateOf && !preview && !notice) {
      result.duplicate++;
      return;
    }
    result.eligible++;
    // Beta: everyone gets the full brief until the free/Pro split is switched on.
    const tier = briefRenderTier(tierBy.get(userId) ?? "free", flagOn("brief_pro_split", userId));
    const username = (profile.sleeper_username as string | null) ?? null;
    let leagues: DeskLeague[] = [];
    let resultsWeek = (nfl.week ?? 0) - 1;
    if (username) {
      try {
        const lastCalls = offseason ? [] : await loadPreviousEmailedTrades(admin, userId, new Date());
        const lastGameDayCalls = offseason ? [] : await loadPreviousGameDayCalls(admin, userId, new Date());
        ({ leagues, resultsWeek } = await buildBriefLeagues({ username, season: nfl.season, nflWeek: nfl.week ?? 0, seasonType: nfl.season_type, logTag: "cron:weekly-brief", lastCalls, lastGameDayCalls }));
      } catch (err) {
        console.error("[cron:weekly-brief:sleeper]", userId, err instanceof Error ? err.message : err);
      }
    }
    if (offseason) {
      if (leagues.length === 0) offseasonNoLeagues++;
      // Nothing changes week to week in a league that resets: one wrap a season.
      if (hadOffseasonBrief.has(userId) && !leagues.some((l) => l.kind === "dynasty" || l.kind === "keeper")) {
        result.wrap_done++;
        return;
      }
    }
    const sendStart = new Date();
    const brief = offseason
      ? composeOffseasonBrief({
          ownerName: briefOwnerName(profile.display_name as string | null, username),
          sleeperUsername: username,
          leagues,
          appUrl,
          unsubscribeUrl: unsub,
          mailingAddress: mailingAddress ?? "",
          sendDate: sendStart,
        })
      : composeWeeklyBrief({
      // display_name holds the email for email signups: never greet with an address.
      ownerName: briefOwnerName(profile.display_name as string | null, username),
      sleeperUsername: username,
      tier,
      leagues,
      resultsWeek,
      nflWeek: nfl.week,
      seasonStartDate: nfl.season_start_date,
      season: nfl.season,
      appUrl,
      unsubscribeUrl: unsub,
      mailingAddress: mailingAddress ?? "",
      // Send time, so a trade whose trade-by time has passed never prints.
      sendDate: sendStart,
      preview: !!preview,
    });
    // The content lint blocks a broadcast; a preview still goes out with
    // the failures listed on top so the owner sees what would be blocked.
    const sentAt = new Date();
    // Only a BLOCK finding (wrong or non-compliant) holds this person's
    // email; style findings send and open an incident for a template fix
    // (lint-policy.ts, 2026-12-02 audit).
    const verdict = classifyLint(brief.lint);
    if (audit) {
      auditRows.push({
        user: auditUser,
        status: doneThisWeek.has(userId) ? "already_sent" : verdict.block.length ? "held" : verdict.warn.length ? "would_send_flagged" : "would_send",
        block: verdict.block,
        warn: verdict.warn,
        repaired: brief.repaired,
        compacted: brief.compacted,
        leagues: leagues.length,
      });
      if (verdict.block.length) {
        result.lint_blocked++;
        for (const r of verdict.block) result.lint_reasons[r] = (result.lint_reasons[r] ?? 0) + 1;
      } else if (verdict.warn.length) result.lint_warned++;
      if (brief.repaired.length) result.lint_repaired++;
      if (brief.compacted.length) result.compacted++;
      return;
    }
    if (brief.repaired.length) {
      result.lint_repaired++;
      console.error("[email:lint-repaired]", "weekly-brief", userId, JSON.stringify(brief.repaired));
    }
    // A size step is the fallback working, not a fault: info, no incident.
    if (brief.compacted.length) {
      result.compacted++;
      console.info("[email:compacted]", "weekly-brief", userId, JSON.stringify(brief.compacted));
    }
    if (!preview && verdict.block.length > 0) {
      result.lint_blocked++;
      for (const r of verdict.block) result.lint_reasons[r] = (result.lint_reasons[r] ?? 0) + 1;
      console.error("[cron:weekly-brief:lint]", userId, JSON.stringify(verdict.block));
      // The ledger keeps the hold, so this person never goes missing (held-ledger.ts).
      if (!dry && !notice) await recordHeld(admin, userId, sendKind, verdict.block);
      return;
    }
    if (!preview && verdict.warn.length > 0) {
      result.lint_warned++;
      console.error("[email:lint-warn]", "weekly-brief", userId, JSON.stringify(verdict.warn));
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
    if (!sendAllowed({ userId, list: "weekly_brief", optedOut })) {
      result.skipped++;
      return;
    }
    const hold = notice ? holdUrl(appUrl, userId, slot) : null;
    const sendNow = notice ? sendNowUrl(appUrl, userId, slot) : null;
    const body = hold
      ? withHoldBanner(brief.html, brief.text, { email: "weekly-brief", version: slot.version, when: sendLabel(slot.slot, BRIEF_CRON.hourUtc), holdUrl: hold, sendNowUrl: sendNow, note: offseason ? "Plans, picks and values refresh when it sends." : "Monday night's game and the odds refresh when it sends." })
      : { html: brief.html, text: brief.text };
    const marked = markForAudience({ subject: brief.subject, ...body }, { audience: plan?.audience ?? "customer", email, sleeperUsername: username });
    if (plan?.audience === "test") result.test_accounts++;
    // Size fallback step 5 (#534): the link carries a short token, so the map
    // it opens is saved BEFORE the send (a failed save logs and incidents).
    if (brief.mapToken) {
      await saveEmailedTrades(admin, [mapTokenRow({ userId, token: brief.mapToken.token, payload: brief.mapToken.payload, templateVersion: WEEKLY_BRIEF_TEMPLATE_VERSION, sendMode: preview ? "preview" : "broadcast", sentAt: new Date() })], "[build-map:token-save]");
    }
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
    // The preview Isaiah sees is the render the broadcast is checked against (#696).
    if (notice && !sendErr && !dry) await recordRenderStamp(admin, userId, "weekly-brief", slot);
    // The app shows these trades exactly as emailed until their trade-by
    // time (decisions/emailed.ts). Best-effort; never fails the send.
    if (!sendErr && !offseason) {
      await saveEmailedTrades(admin, [
        ...emailedTradeRows({ userId, items: brief.items, templateVersion, sendMode: preview ? "preview" : "broadcast", sentAt }),
        ...briefItemRows({ userId, items: brief.items, templateVersion, sendMode: preview ? "preview" : "broadcast", sentAt }),
      ]);
    }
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
  // Every eligible person with no league after the season: Sleeper's season
  // rolled over before our league read did. Users would get an empty brief.
  if (offseason && result.eligible > 0 && offseasonNoLeagues === result.eligible) {
    console.error("[cron:weekly-brief:offseason-empty]", JSON.stringify({ season: nfl.season, season_type: nfl.season_type, eligible: result.eligible }));
  }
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
