/**
 * Game Day email cron (BUILD_SPEC PR 3, first slice: the three-analyst
 * lineup panel), Saturday 10 AM CT with an 11 AM CT catch-up run (vercel.json; Sunday until 2026-12-05).
 *
 * Gates (all must hold or the route sends nothing):
 * - RESEND_API_KEY, the mailing address, EMAIL_REPLY_TO and an unsubscribe
 *   signing secret are configured (same preflight as the weekly brief),
 * - the send guard (src/lib/email/send-guard.ts, auto-send unless held,
 *   2026-12-01): users get the deployed GAME_DAY_TEMPLATE_VERSION when its
 *   Saturday preview notice (Hold button) went to the admin list at least
 *   HOLD_LEAD_HOURS earlier and nobody tapped Hold. No notice: a
 *   "[Preview]" copy goes to the admin list only and an incident opens,
 * - flag weekly_brief_email on for the user (the email kill switch), not
 *   opted out of the brief list, not already sent this week's game-day
 *   email for this template version,
 * - the content lint is clean (a preview still goes out with the failures
 *   listed on top).
 *
 * `/notice` (or `?notice=1`) is the Saturday run (vercel.json): the preview
 * notice with the Hold button. `?mode=preview` forces a plain preview run;
 * `&force=1` resends a preview.
 * `?dry=1` renders and counts without sending or writing. Games already
 * kicked off are treated as locked. Runs on demand from Vercel's Run button.
 */

import { withCronIncidents } from "@/lib/ops/incidents";
import { isDeliverableAddress } from "@/lib/email/recipient";
import { markForAudience } from "@/lib/email/audience";
import { loadAudiencePlan } from "@/lib/email/audience-load";
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { getNflState } from "@/lib/sleeper";
import { briefOwnerName } from "@/lib/email/build-brief";
import { resolveMailingAddress } from "@/lib/email/mailing-address";
import { gameDayFrom } from "@/lib/email/sender";
import { briefSendKind, honorForce, resolveSendMode } from "@/lib/email/send-guard";
import { claimSend, recordHeld } from "@/lib/email/send-claim";
import { loadHeldWithoutSend } from "@/lib/email/held-ledger";
import { sendWithRateLimitRetry } from "@/lib/email/send-retry";
import { classifyLint } from "@/lib/email/lint-policy";
import { checkRenderDrift, recordRenderStamp, type RenderDrift } from "@/lib/email/render-drift";
import { alreadySentIds, holdUrl, inNoticeWindow, noticeKind, readSendGate, sendLabel, sendNowUrl, slotDate, withHoldBanner, type SendSlot } from "@/lib/email/holds";
import { GAME_DAY_CRON } from "@/lib/email/brief-schedule";
import { weekGuard } from "@/lib/email/game-day/week-guard";
import { OPT_OUT, unsubscribeUrl } from "@/lib/email/unsubscribe";
import { optOutKinds, optedOutUsers, sendAllowed } from "@/lib/email/subscriptions";
import { flagOn } from "@/lib/flags/server";
import { loadLineupPanel } from "@/lib/email/game-day/load";
import { nothingToSet } from "@/lib/email/game-day/lineup";
import { saveEmailedTrades } from "@/lib/decisions/emailed";
import { gameDayRows, splitGameLines } from "@/lib/decisions/emailed-calls";
import { composeGameDayEmail, GAME_DAY_TEMPLATE_VERSION } from "@/lib/email/game-day/email";
import { loadGameDayDecisions } from "@/lib/email/game-day/moves";
import { siteOrigin } from "@/lib/site-url";
import { GAME_DAY_OFF_SEASON_NOTE, gameDayRuns, noticeNeedsSettledFallback, ownerSettledNotice, SETTLED_NOTICE_REASON } from "@/lib/email/game-day/season";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/** Stop starting new users after this many ms; the catch-up run continues. */
const TIME_BUDGET_MS = 240_000;

/** Practice-run verdict per person (scripts/ops/email-dry-run.mjs prints these). */
export type GameDayAuditStatus =
  | "would_send"
  | "would_send_flagged"
  | "held"
  | "already_sent"
  | "opted_out"
  | "deferred"
  | "flag_off"
  | "no_email"
  | "undeliverable"
  | "no_unsubscribe_link"
  | "no_read"
  | "nothing_to_set";
export interface GameDayAuditRow {
  user: string;
  status: GameDayAuditStatus;
  block: string[];
  warn: string[];
}
/** Emails built and sent at once (Sleeper-bound; stays under Resend's 2 req/s). */
const SEND_CONCURRENCY = 3;

function isProd(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
}

async function handleCron(request: Request): Promise<Response> {
  const started = Date.now();
  const url = new URL(request.url);
  const dry = url.searchParams.get("dry") === "1";
  // Practice run (/api/ops/email-dry-run?email=game-day): with dry, render
  // every recipient as a broadcast would, whatever the Hold or preview
  // state, and return one row per person (why they would or would not get
  // it). Never sends, never writes.
  const audit = dry && url.searchParams.get("audit") === "1";
  const force = url.searchParams.get("force") === "1";
  const cronSecret = process.env.CRON_SECRET;
  if (isProd() && !cronSecret) {
    console.error("[cron:game-day:exit] CRON_SECRET missing in production; refusing to run.");
    return NextResponse.json({ ok: false, error: "cron_secret_unconfigured" }, { status: 503 });
  }
  if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const mailingAddress = resolveMailingAddress()?.value;
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  if (!dry && (!apiKey || !mailingAddress || !replyTo)) {
    const missing = { RESEND_API_KEY: !apiKey, EMAIL_MAILING_ADDRESS: !mailingAddress, EMAIL_REPLY_TO: !replyTo };
    console.warn("[cron:game-day:exit] email_unconfigured", missing);
    return NextResponse.json({ ok: false, error: "email_unconfigured", missing }, { status: 503 });
  }
  if (!dry && !unsubscribeUrl("https://x", "preflight", "game_day")) {
    console.warn("[cron:game-day:exit] unsubscribe_secret_unconfigured");
    return NextResponse.json({ ok: false, error: "unsubscribe_secret_unconfigured" }, { status: 503 });
  }
  const notice = url.searchParams.get("notice") === "1" || url.pathname.endsWith("/notice");
  const requestedMode = notice ? "preview" : url.searchParams.get("mode");
  // The notice cron runs hourly across the day before and the day of the
  // send, so a version merged after the first preview still gets one; outside
  // that window there is nothing to preview yet.
  if (notice && !inNoticeWindow(GAME_DAY_CRON, new Date())) return NextResponse.json({ ok: true, note: "outside_notice_window" });
  // Game Day is a regular-season email only (issue #264: the weekly brief
  // carries the offseason). Read the season before the send gate, so an
  // offseason Saturday is a quiet exit and never a "[email:preview-only]"
  // incident for a notice that was never due.
  let nflError: string | null = null;
  const nfl = await getNflState().catch((err: unknown) => {
    nflError = err instanceof Error ? err.message : String(err);
    return null;
  });
  if (!nfl) {
    console.error("[cron:game-day:skipped]", "nfl_state_unreadable", nflError);
    return NextResponse.json({ ok: false, error: "nfl_state_unreadable" }, { status: 503 });
  }
  if (!gameDayRuns(nfl)) {
    console.info("[cron:game-day:exit] regular_season_only", nfl.season_type, nfl.week);
    return NextResponse.json({ ok: true, note: GAME_DAY_OFF_SEASON_NOTE });
  }
  const slot: SendSlot = { email: "game-day", version: GAME_DAY_TEMPLATE_VERSION, slot: slotDate(GAME_DAY_CRON, new Date()) };
  const admin = getAdminClient();
  let gate;
  try {
    gate = await readSendGate(admin, slot);
  } catch (err) {
    console.error("[cron:game-day:gate]", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "send_gate_unreadable" }, { status: 503 });
  }
  const guard = resolveSendMode({
    templateVersion: GAME_DAY_TEMPLATE_VERSION,
    previewTo: process.env.EMAIL_PREVIEW_TO,
    replyTo,
    requestedMode,
    noticeSentAt: gate.noticeSentAt,
    held: gate.held,
    sendNowAt: gate.sendNowAt,
    now: new Date(),
  });
  console.log("[cron:game-day:guard]", JSON.stringify({ ...guard, template: GAME_DAY_TEMPLATE_VERSION, slot: slot.slot }));
  if (guard.mode === "held" && !audit) {
    console.info("[email:held]", "game-day", slot.version, slot.slot);
    return NextResponse.json({ ok: true, mode: "held", template: GAME_DAY_TEMPLATE_VERSION, slot: slot.slot });
  }
  // A scheduled run that cannot broadcast is an incident: users get nothing this week.
  if (guard.mode === "preview" && requestedMode !== "preview" && !dry) console.error("[email:preview-only]", "game-day", guard.reason);
  if (guard.mode === "refuse" && !audit) {
    return NextResponse.json({ ok: false, error: "send_guard_refused", reason: guard.reason }, { status: 503 });
  }
  const preview = guard.mode === "preview" && !audit ? new Set(guard.to) : null;
  // A broadcast checks that the code rendering it is the code its preview used (#696). It never blocks the send.
  const renderDrift: RenderDrift | null = guard.mode === "broadcast" && !notice && !audit ? await checkRenderDrift(admin, "game-day", slot) : null;
  const appUrl = siteOrigin();

  const sendMode = preview ? "preview" : "broadcast";
  // The notice run logs under the notice kind: that row is what lets the send broadcast.
  const sendKind = notice ? noticeKind(slot) : briefSendKind(`game_day_${nfl.season}_w${nfl.week}`, GAME_DAY_TEMPLATE_VERSION, sendMode);
  const forceResend = honorForce(force, sendMode);

  const { data: profiles, error } = await admin.from("profiles").select("id, sleeper_username, display_name").not("sleeper_username", "is", null);
  if (error) {
    console.error("[cron:game-day:profiles]", error.message);
    return NextResponse.json({ ok: false, error: "profiles_query_failed" }, { status: 500 });
  }
  const ids = (profiles ?? []).map((p) => p.id as string);
  const { data: marks } = ids.length
    ? await admin
        .from("notifications")
        .select("user_id, kind, status, sent_at")
        .in("user_id", ids)
        .eq("league_id", OPT_OUT.league_id)
        .in("kind", [...optOutKinds("game_day"), sendKind])
    : { data: [] as Array<{ user_id: string; kind: string; status: string; sent_at: string | null }> };
  const optedOut = optedOutUsers((marks ?? []) as Array<{ user_id: string; kind: string }>, "game_day");
  const done = alreadySentIds((marks ?? []) as Array<{ user_id: string; kind: string; status: string; sent_at: string | null }>, { kind: sendKind, notice, slot, force: forceResend });

  // One game-day email per person per week (2026-11-29: a template bump after
  // the 10 AM broadcast made the 11 AM catch-up send Isaiah a [Preview]
  // duplicate). Per person: anyone a broadcast already reached this week, under
  // any template version, is skipped; everyone else (deferred, failed, new)
  // still gets theirs. No owner preview once the week has broadcast.
  // A manual ?mode=preview&force=1 still previews.
  const weekPrefix = `game_day_${nfl.season}_w${nfl.week}_`;
  if (!forceResend && !notice && ids.length) {
    const { data: weekRows, error: weekErr } = await admin
      .from("notifications")
      .select("user_id, kind")
      .in("user_id", ids)
      .eq("status", "sent")
      .like("kind", `${weekPrefix.replace(/_/g, "\\_")}%`);
    if (weekErr) {
      console.error("[cron:game-day:week-check]", weekErr.message);
      return NextResponse.json({ ok: false, error: "week_check_failed" }, { status: 500 });
    }
    const week = weekGuard((weekRows ?? []).map((r) => ({ user_id: r.user_id as string, kind: r.kind as string })), weekPrefix, sendMode);
    if (week.stop && !audit) {
      console.log("[cron:game-day:skip] week already broadcast; no owner preview", weekPrefix);
      return NextResponse.json({ ok: true, note: "already_broadcast_this_week", week: nfl.week, template: GAME_DAY_TEMPLATE_VERSION });
    }
    for (const u of week.sentUsers) done.add(u);
  }

  // Test accounts are marked and duplicates skipped (audience.ts, 2026-12-08).
  let audience: Awaited<ReturnType<typeof loadAudiencePlan>>;
  try {
    audience = await loadAudiencePlan(admin, (profiles ?? []).map((p) => ({ id: p.id as string, sleeper_username: (p.sleeper_username as string | null) ?? null })));
  } catch (err) {
    console.error("[cron:game-day:audience]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "audience_unreadable" }, { status: 503 });
  }

  const result = { ok: true, dry, mode: guard.mode, render_drift: renderDrift, template: GAME_DAY_TEMPLATE_VERSION, week: nfl.week, kind: sendKind, duplicate: 0, test_accounts: 0, eligible: 0, sent: 0, failed: 0, skipped: 0, deferred: 0, flag_off: 0, not_admin: 0, no_read: 0, nothing_to_set: 0, settled_notices: 0, undeliverable: 0, lint_blocked: 0, lint_warned: 0, lint_reasons: {} as Record<string, number> };
  /** Practice run only: one row per person, Sleeper username, no email addresses. */
  const auditRows: GameDayAuditRow[] = [];
  const { Resend } = dry ? { Resend: null } : await import("resend");
  const resend = Resend && apiKey ? new Resend(apiKey) : null;
  const now = new Date();

  /** Notice run: preview recipients skipped only because every league they have is settled (#264). */
  const settledPreview: Array<{ userId: string; email: string; unsub: string }> = [];
  const handleProfile = async (profile: NonNullable<typeof profiles>[number]): Promise<void> => {
    const userId = profile.id as string;
    const note = (status: GameDayAuditStatus, block: string[] = [], warn: string[] = []) => {
      if (audit) auditRows.push({ user: (profile.sleeper_username as string | null) ?? `account ${userId.slice(0, 8)}`, status, block, warn });
    };
    if (!preview && !flagOn("weekly_brief_email", userId)) {
      result.flag_off++;
      note("flag_off");
      return;
    }
    if (optedOut.has(userId) || done.has(userId)) {
      result.skipped++;
      note(optedOut.has(userId) ? "opted_out" : "already_sent");
      return;
    }
    if (Date.now() - started > TIME_BUDGET_MS) {
      result.deferred++;
      note("deferred");
      return;
    }
    const email = audience.emails.get(userId) ?? null;
    if (!email) {
      result.skipped++;
      note("no_email");
      return;
    }
    if (!isDeliverableAddress(email)) {
      result.undeliverable++;
      note("undeliverable");
      return;
    }
    if (preview && !preview.has(email)) {
      result.not_admin++;
      return;
    }
    const plan = audience.plan.get(userId);
    if (plan?.duplicateOf && !preview && !notice) {
      result.duplicate++;
      return;
    }
    const unsub = unsubscribeUrl(appUrl, userId, "game_day");
    if (!unsub) {
      result.skipped++;
      note("no_unsubscribe_link");
      return;
    }
    const username = profile.sleeper_username as string;
    const res = await loadLineupPanel({ username, season: nfl.season, week: nfl.week, now, logTag: "cron:game-day" });
    if ("error" in res) {
      result.no_read++;
      console.warn("[cron:game-day:read]", userId, res.error);
      note("no_read");
      return;
    }
    // Every league on a bye, out of the playoffs, or best ball: nothing to
    // send. A counted skip, not a lint error (an error tag would open an
    // incident for every eliminated manager each playoff Sunday; design-qa PR #241).
    if (nothingToSet(res.panel)) {
      result.nothing_to_set++;
      note("nothing_to_set");
      if (notice) settledPreview.push({ userId, email, unsub });
      return;
    }
    result.eligible++;
    const decided = await loadGameDayDecisions({ db: admin, userId, now, tradeStates: res.tradeStates, rosterStates: res.rosterStates });
    const out = composeGameDayEmail({
      claims: decided.claims,
      trades: decided.trades,
      tradeStates: res.tradeStates,
      ownerName: briefOwnerName(profile.display_name as string | null, username),
      panel: res.panel,
      appUrl,
      username,
      userNames: res.userNames,
      unsubscribeUrl: unsub,
      mailingAddress: mailingAddress ?? "",
      sendDate: now,
      preview: !!preview,
    });
    // Only a BLOCK finding holds this person's email; style findings send
    // and open an incident (lint-policy.ts, 2026-12-02 audit).
    const verdict = classifyLint(out.lint);
    if (!preview && verdict.block.length) {
      result.lint_blocked++;
      for (const r of verdict.block) result.lint_reasons[r] = (result.lint_reasons[r] ?? 0) + 1;
      note("held", verdict.block, verdict.warn);
      if (audit) return;
      console.error("[cron:game-day:lint]", userId, JSON.stringify(verdict.block));
      // The ledger keeps the hold, so this person never goes missing (held-ledger.ts).
      if (!dry) await recordHeld(admin, userId, sendKind, verdict.block);
      return;
    }
    if (!preview && verdict.warn.length) {
      result.lint_warned++;
      note("would_send_flagged", [], verdict.warn);
      if (!audit) console.error("[email:lint-warn]", "game-day", userId, JSON.stringify(verdict.warn));
    } else note("would_send");
    if (dry || !resend) return;
    // Claim the recipient first, so an overlapping run (a second Send now,
    // or Send now during the scheduled cron) cannot email them twice.
    if (!preview && !notice) {
      let claimed = false;
      try {
        claimed = await claimSend(admin, userId, sendKind);
      } catch (err) {
        result.failed++;
        console.error("[cron:game-day:claim]", userId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
        return;
      }
      if (!claimed) {
        result.skipped++;
        return;
      }
    }
    // Last check before the send: a list that is off never gets mail (issue #371).
    if (!sendAllowed({ userId, list: "game_day", optedOut })) {
      result.skipped++;
      return;
    }
    const hold = notice ? holdUrl(appUrl, userId, slot) : null;
    const sendNow = notice ? sendNowUrl(appUrl, userId, slot) : null;
    const body = hold
      ? withHoldBanner(out.html, out.text, { email: "game-day", version: slot.version, when: sendLabel(slot.slot, GAME_DAY_CRON.hourUtc), holdUrl: hold, sendNowUrl: sendNow, note: "Injuries and lineups refresh when it sends." })
      : { html: out.html, text: out.text };
    const marked = markForAudience({ subject: out.subject, ...body }, { audience: plan?.audience ?? "customer", email, sleeperUsername: username });
    if (plan?.audience === "test") result.test_accounts++;
    const { error: sendErr } = await sendWithRateLimitRetry(() => resend.emails.send({
      from: gameDayFrom(),
      to: email,
      replyTo,
      subject: preview ? `[Preview] ${marked.subject}` : marked.subject,
      html: marked.html,
      text: marked.text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }));
    await admin.from("notifications").upsert(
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
    // The preview Isaiah sees is the render the broadcast is checked against (#696).
    if (notice && !sendErr && !dry) await recordRenderStamp(admin, userId, "game-day", slot);
    // The calls this email made, saved for the look-back. Best-effort; never fails the send.
    // The game lines are also the logged predictions for matchup_win_odds@v1 (#536): a failed save opens its own incident.
    if (!sendErr) {
      const { lines, calls } = splitGameLines(gameDayRows({ userId, panel: res.panel, season: nfl.season, templateVersion: GAME_DAY_TEMPLATE_VERSION, sendMode, sentAt: now }));
      await saveEmailedTrades(admin, calls);
      await saveEmailedTrades(admin, lines, "[predictions:game-line]");
    }
    if (sendErr) {
      result.failed++;
      console.error("[cron:game-day:send]", userId, sendErr.name ?? "", sendErr.message);
    } else result.sent++;
  };
  const queue = [...(profiles ?? [])];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      try {
        await handleProfile(p);
      } catch (err) {
        result.failed++;
        console.error("[cron:game-day:user]", p.id, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      }
    }
  };
  await Promise.all(Array.from({ length: SEND_CONCURRENCY }, worker));
  // Late season: every preview recipient's leagues are settled, so no
  // render went out and no notice row was written. Without one, Saturday's
  // broadcast falls to preview-only and the managers still playing get
  // nothing. Send the owner a short Hold notice instead and record it, with
  // its reason, as this slot's notice (issue #264).
  if (notice && !dry && resend && noticeNeedsSettledFallback({ ...result, settledPreview: settledPreview.length })) {
    for (const r of settledPreview) {
      const hold = holdUrl(appUrl, r.userId, slot);
      if (!hold || !sendAllowed({ userId: r.userId, list: "game_day", optedOut })) continue;
      const msg = ownerSettledNotice({ slot, when: sendLabel(slot.slot, GAME_DAY_CRON.hourUtc), week: nfl.week, holdUrl: hold, sendNowUrl: sendNowUrl(appUrl, r.userId, slot), unsubscribeUrl: r.unsub, mailingAddress: mailingAddress ?? "" });
      const { error: sendErr } = await sendWithRateLimitRetry(() => resend.emails.send({
        from: gameDayFrom(),
        to: r.email,
        replyTo,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        headers: { "List-Unsubscribe": `<${r.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }));
      await admin.from("notifications").upsert(
        { user_id: r.userId, league_id: OPT_OUT.league_id, kind: sendKind, status: sendErr ? "failed" : "sent", error_message: sendErr?.message ?? SETTLED_NOTICE_REASON, sent_at: new Date().toISOString() },
        { onConflict: "user_id,league_id,kind" },
      );
      if (sendErr) {
        result.failed++;
        console.error("[cron:game-day:settled-notice]", r.userId, sendErr.name ?? "", sendErr.message);
      } else {
        result.settled_notices++;
        console.info("[cron:game-day:settled-notice] sent", r.userId);
      }
    }
  }
  // Everyone held this week whose email still has not gone out (this run or an earlier one).
  let heldWithoutSend: Array<{ user: string; reasons: string[] }> | null = null;
  if (!dry && !preview && !notice) {
    try {
      heldWithoutSend = (await loadHeldWithoutSend(admin, weekPrefix)).map((h) => ({ user: h.username ?? `account ${h.user_id.slice(0, 8)}`, reasons: h.reasons }));
    } catch (err) {
      console.error("[cron:game-day:held-ledger]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    }
  }
  console.log("[cron:game-day:result]", JSON.stringify({ ...result, profiles: (profiles ?? []).length, held_without_send: heldWithoutSend?.length ?? null }));
  return NextResponse.json({ ...result, held_without_send: heldWithoutSend, ...(audit ? { audit: auditRows } : {}) });
}

// A throw or 5xx records a cron incident; a clean run stamps the heartbeat
// the hourly incident watch checks (docs/team/INCIDENTS.md).
export const GET = withCronIncidents("game-day", handleCron);
