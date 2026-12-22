/**
 * Daily growth stats: the numbers Isaiah reads every morning (2026-12-05
 * ask: new signups, conversions, visits, email opens and clicks).
 *
 * Same counting rules as the weekly funnel (weekly-funnel.ts): one
 * internal-account filter, Central-time windows, counts only. This module
 * adds the per-day view and two things the weekly count did not have:
 *
 *   - Paid from Stripe itself (subscriptions created, monthly vs yearly,
 *     checkouts opened vs paid). `subscriptions.created_at` is the signup
 *     time (a free row is inserted for every new account), so it can not
 *     say when someone paid.
 *   - Email opens and clicks per email type. Resend's email list has no
 *     kind, so each Resend row is matched to the `notifications` row the
 *     cron wrote for the same recipient within MATCH_WINDOW_MS.
 *
 * Pure: the ops endpoint loads rows, this module counts and renders.
 * Contract: docs/team/FUNNEL.md "Daily stats".
 */
import { heldWithoutSend } from "@/lib/email/held-ledger";
import {
  centralDay,
  emailKindOf,
  FUNNEL_TZ,
  isInternalAccount,
  tzOffsetMs,
  type CoachMessage,
  type EmailSendRow,
  type FunnelEventRow,
  type FunnelUser,
} from "./weekly-funnel";
import { ENGAGED_SECONDS, FUNNEL_CLEAN_SINCE_MS, FUNNEL_OUTCOMES, cleanFunnelEvents, submitToAccount, tallyFunnel, type FunnelOutcome, type FunnelTally, type SubmitToAccount } from "./funnel";
import {
  MESSAGE_ARMS,
  MESSAGE_ARM_IDS,
  MESSAGE_TEST_CAMPAIGN,
  armRateText,
  messageTestVerdict,
  type ArmReadout,
} from "../landing/message-test";
import { customerPaidRows, paidStarts, payingNowLine, summarizePaid, dollarsOf, PAYING_STATUSES, TRIAL_STATUSES, type PaidRow, type PaidSummary } from "./paid";
import { countNoun } from "@/lib/voice/count-noun";
import type { EmailSource, ProductEventRead } from "./product-events";

const DAY_MS = 86_400_000;
/** A Resend row belongs to the notifications row for the same person sent within this window. */
export const MATCH_WINDOW_MS = 10 * 60_000;

export type EmailType = "weekly_brief" | "game_day" | "welcome";
export const EMAIL_TYPES: EmailType[] = ["weekly_brief", "game_day", "welcome"];
/** The `src=` tag each email puts on its links (link-source.ts), so our own pages can count arrivals from it. */
export const EMAIL_SOURCE: Record<EmailType, EmailSource> = {
  weekly_brief: "email_brief",
  game_day: "email_game_day",
  welcome: "email_welcome",
};
const EMAIL_LABEL: Record<EmailType, string> = {
  weekly_brief: "Tuesday brief",
  game_day: "Game day",
  welcome: "Welcome",
};

/** One Resend email, reduced (created_at already a valid ISO string). */
export type ResendRow = { created_at: string; to: string[]; last_event: string | null };

/** Resend returns "2026-04-03 22:13:42.674981+00"; normalize to something Date.parse reads everywhere. */
export function parseResendTime(raw: string): number {
  const direct = Date.parse(raw);
  if (Number.isFinite(direct) && /[Tt]/.test(raw)) return direct;
  const iso = raw
    .trim()
    .replace(" ", "T")
    .replace(/(\.\d{3})\d+/, "$1")
    .replace(/([+-]\d{2})$/, "$1:00");
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : direct;
}

/** Where open/click tracking stands on the sending domain. */
export type TrackingStatus = {
  open: boolean;
  click: boolean;
  /** "verified" only when Resend will actually record opens and clicks. */
  subdomain_status: string | null;
  /** The DNS record still needed, when tracking is not verified yet. */
  dns?: { type: string; name: string; value: string } | null;
};

/** One Stripe subscription, reduced. The paid canonical lives in `paid.ts`. */
export type { PaidRow } from "./paid";

/** One Stripe Checkout session, reduced. */
export type CheckoutRow = { created_ms: number; status: string | null; paid: boolean; email: string | null };

export type DailyFunnelInput = {
  nowMs: number;
  /** Full days in the trend (plus today so far). */
  days: number;
  excluded: ReadonlySet<string>;
  users: FunnelUser[];
  events: FunnelEventRow[] | null;
  coach: CoachMessage[];
  sends: EmailSendRow[];
  /** Central day -> signed-in user ids seen that day. */
  activeUsersByDay: Map<string, string[]> | null;
  resend: ResendRow[] | null;
  tracking: TrackingStatus | null;
  /** null = Stripe could not be read. */
  paid: PaidRow[] | null;
  checkouts: CheckoutRow[] | null;
  offerOpen: boolean;
  /**
   * `product_events` rows with event `email_open_click` over the span (issue
   * #635): our own count of people who reached a signed-in page from an email
   * link, independent of Resend's click tracking. null = table unreadable;
   * omitted = not loaded.
   */
  emailClicks?: ProductEventRead[] | null;
  /**
   * `product_events` coach_turn rows over the span (every account), the
   * cross-check on chat_history. null = unreadable; omitted = not loaded.
   */
  coachTurns?: ProductEventRead[] | null;
  /**
   * First moment funnel visits, form steps, campaigns and message-test arms
   * count (default FUNNEL_CLEAN_SINCE, issue #639). Tests pass 0.
   */
  cleanSinceMs?: number;
};

export type DayStats = {
  day: string;
  partial: boolean;
  /** False when the whole day is before the clean cutoff: its visit and form counts are null and print "not clean" (#639). */
  clean: boolean;
  visits: number | null;
  form_starts: number | null;
  /** Distinct visits that pressed submit; null when not collecting. */
  submits: number | null;
  /** /api/brief-signup results by outcome; null when not collecting. */
  results: Record<FunnelOutcome, number> | null;
  /** Real accounts out of real submits (#535); null when not collecting. */
  form_accounts: SubmitToAccount | null;
  signups: number;
  signups_with_sleeper: number;
  checkouts_started: number | null;
  paid_new: number | null;
  paid_monthly: number | null;
  paid_yearly: number | null;
  active: number | null;
  /** Coach questions from real accounts (the number the report leads with). */
  coach_questions: number;
  /**
   * Coach questions from team, test and agent accounts (Isaiah, Minhaj,
   * reviewers). Printed beside the real count so "0" never reads as
   * "Coach saved nothing" when the founder asked questions himself.
   */
  coach_questions_team: number;
  /**
   * Coach turns the route logged as `product_events` coach_turn (every
   * account). Compared with the chat_history rows above: more turns than
   * saved questions means chat history is dropping turns. null = not loaded.
   */
  coach_turns_logged: number | null;
  sent: Record<EmailType, number>;
};

export type EmailEngagement = {
  type: EmailType;
  sent: number;
  /** Resend rows matched to this type (the denominator for rates). */
  tracked: number;
  opened: number | null;
  clicked: number | null;
  /**
   * Real accounts our own pages saw arrive from this email's links
   * (`product_events` email_open_click by `src`, issue #635). Distinct
   * people, not page loads. null = not collecting.
   */
  came_to_app: number | null;
};

/** One campaign's form steps over the report span (issue #461). */
export type CampaignFunnel = FunnelTally & { campaign: string };

/**
 * One ad (utm_campaign + utm_content) over the report span, for ads that
 * reached the league scout: the Dec 21 team-type message test reads its three
 * ads (nine, plan, card) on real dynasty players, not every username typed.
 */
export type AdFunnel = FunnelTally & { campaign: string; content: string };

export type DailyFunnel = {
  generated_at: string;
  /**
   * People the content check held whose email for that week never went out,
   * per email, over the report's window (held-ledger.ts heldWithoutSend).
   * Real accounts only; each entry is one person and one week.
   */
  held_without_send: Record<EmailType, number>;
  timezone: string;
  days: DayStats[];
  /** Per utm_campaign over the whole span, most visits first; null when not collecting. */
  campaigns: CampaignFunnel[] | null;
  /** Per ad (campaign + utm_content) with any scout step, most visits first; null when not collecting. */
  ads: AdFunnel[] | null;
  /** Homepage message test (bet 1): one row per arm with any traffic, null when not collecting. */
  message_test: ArmReadout[] | null;
  /** Central day the arm counts start (the later of the window start and the clean-data cutoff). */
  message_test_since: string;
  /** Central day visits count from when the clean cutoff falls inside the report window, else null (#639). */
  clean_since: string | null;
  email: EmailEngagement[];
  /** `paying` / `monthly_revenue_cents` exclude free trials; `paid` is the full canonical summary (null = Stripe unreadable). */
  totals: { accounts: number; paying: number | null; monthly_revenue_cents: number | null; paid: PaidSummary | null };
  /** Each live Pro subscription (paying or in its free trial, real accounts only), oldest first: no email or id. */
  paying_detail: Array<{ started: string; account_since: string | null; amount_cents: number | null; interval: "month" | "year" | null; status: string; ending?: boolean }>;
  /** Paying changes on the last full Central day (real accounts only); null when Stripe was unreadable. */
  paying_changes: { day: string; started: number; ended: number; ending: number; past_due: number } | null;
  tracking: TrackingStatus | null;
  notes: string[];
};

/** UTC instant of 00:00 Central on the day containing `ms`. */
export function dayStartMs(ms: number): number {
  const local = new Date(ms + tzOffsetMs(ms));
  const midnightLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  return midnightLocal - tzOffsetMs(midnightLocal - tzOffsetMs(midnightLocal));
}

/** Day windows, oldest first: `days` full days plus today so far. */
export function dayWindows(nowMs: number, days: number): Array<{ start: number; end: number; label: string; partial: boolean }> {
  const today = dayStartMs(nowMs);
  const out: Array<{ start: number; end: number; label: string; partial: boolean }> = [];
  for (let i = days; i >= 0; i--) {
    const start = dayStartMs(today - i * DAY_MS + 3 * 3_600_000); // +3h guards the DST hour
    const end = i === 0 ? nowMs : dayStartMs(start + DAY_MS + 3 * 3_600_000);
    out.push({ start, end, label: centralDay(start + 3_600_000), partial: i === 0 });
  }
  return out;
}

const inWin = (t: number, w: { start: number; end: number }) => Number.isFinite(t) && t >= w.start && t < w.end;
const asType = (kind: string): EmailType | null => {
  const k = emailKindOf(kind);
  return k === "weekly_brief" || k === "game_day" || k === "welcome" ? k : null;
};
/**
 * The Coach count for one day: real accounts first, then the team's own
 * questions beside it, so the founder's questions are visibly excluded on
 * purpose rather than missing (Isaiah, 2026-12-21: "I know I asked the coach
 * questions").
 */
export function coachLine(d: Pick<DayStats, "coach_questions" | "coach_questions_team">): string {
  const real = `${countNoun(d.coach_questions, "Coach question")} from real accounts`;
  return d.coach_questions_team > 0 ? `${real} (${d.coach_questions_team} more from the team and test accounts, not counted)` : real;
}

/**
 * When the Coach route logged more turns than chat_history saved, chat
 * history is dropping questions and every Coach count reads low. null when
 * the two agree or the turn log was not read.
 */
export function coachGapLine(d: Pick<DayStats, "coach_questions" | "coach_questions_team" | "coach_turns_logged">): string | null {
  if (d.coach_turns_logged == null) return null;
  const saved = d.coach_questions + d.coach_questions_team;
  if (d.coach_turns_logged <= saved) return null;
  return `**Coach count is low:** Coach answered ${d.coach_turns_logged} turns but chat history saved ${saved} questions, so some questions are missing from this count.`;
}

/** Label for visits that carry no utm_campaign tag. */
export const NO_CAMPAIGN = "no campaign tag";
/** Campaign rows printed in the morning report. */
export const MAX_REPORT_CAMPAIGNS = 5;
/** Ads listed in the league scout by-ad table. */
export const MAX_REPORT_ADS = 8;

/**
 * The dynasty count cell: the tagged count, plus how many result views were
 * written before the tag (migration 0026) so a 0 never reads as "no dynasty
 * players" when the rows simply were not tagged yet.
 */
export function dynastyCell(t: { dynasty_results: number; scout_untagged: number }): string {
  return t.scout_untagged > 0 ? `${t.dynasty_results} (${t.scout_untagged} not tagged)` : String(t.dynasty_results);
}

const OPENED = new Set(["opened", "clicked"]);

/** Count every day. Pure. */
export function buildDailyFunnel(input: DailyFunnelInput): DailyFunnel {
  const windows = dayWindows(input.nowMs, input.days);
  const real = input.users.filter((u) => !isInternalAccount(u.email, input.excluded));
  const realIds = new Set(real.map((u) => u.id));
  const emailOf = new Map(input.users.map((u) => [u.id, (u.email ?? "").toLowerCase()]));
  // Paid counts only Stripe subscriptions whose customer email is a real
  // (non-team, non-test) account: a subscription with no email, or one no
  // account owns, cannot be a customer of this app. The rest are reported
  // as a note, never silently dropped.
  // One rule for both reports: `customerPaidRows` in paid.ts (#505).
  const cust = input.paid ? customerPaidRows(input.paid, real, (e) => isInternalAccount(e, input.excluded)) : null;
  const paid = cust ? cust.rows : null;
  const paidInternal = cust?.internal ?? 0;
  const paidUnmatched = cust?.unmatched ?? 0;
  // Checkouts opened: a row without an email (abandoned before the email step) still counts.
  const customer = (email: string | null) => email == null || !isInternalAccount(email, input.excluded);
  const checkouts = input.checkouts?.filter((c) => customer(c.email)) ?? null;
  const sends = input.sends.filter((s) => realIds.has(s.user_id) && s.status === "sent" && asType(s.kind));
  const internalSends = input.sends.filter((s) => !realIds.has(s.user_id) && s.status === "sent" && asType(s.kind));

  // Visits count only from the clean cutoff (#639): one rule for the visits
  // line, the form steps, the trend, the campaign table and the arms.
  const cleanSince = input.cleanSinceMs ?? FUNNEL_CLEAN_SINCE_MS;
  const cleanEvents = input.events ? cleanFunnelEvents(input.events, cleanSince) : null;

  const days: DayStats[] = windows.map((w) => {
    const clean = w.end > cleanSince;
    const cw = { start: Math.max(w.start, cleanSince), end: w.end };
    // One step count for the admin page and this report (tallyFunnel).
    const tally = cleanEvents && clean ? tallyFunnel(cleanEvents.filter((e) => inWin(Date.parse(e.created_at), cw))) : null;
    const created = real.filter((u) => inWin(Date.parse(u.created_at), w));
    const paidDay = paid ? paidStarts(paid, w) : null;
    let active: number | null = null;
    if (input.activeUsersByDay && input.activeUsersByDay.has(w.label)) {
      const s = new Set((input.activeUsersByDay.get(w.label) ?? []).filter((id) => realIds.has(id)));
      for (const m of input.coach) if (realIds.has(m.user_id) && inWin(Date.parse(m.created_at), w)) s.add(m.user_id);
      active = s.size;
    }
    const sent = { weekly_brief: 0, game_day: 0, welcome: 0 } as Record<EmailType, number>;
    for (const s of sends) if (inWin(Date.parse(s.sent_at), w)) sent[asType(s.kind)!]++;
    return {
      day: w.label,
      partial: w.partial,
      clean,
      visits: tally ? tally.visits : null,
      form_starts: tally ? tally.form_starts : null,
      submits: tally ? tally.submits : null,
      results: tally ? tally.results : null,
      form_accounts: tally
        ? submitToAccount({ submits: tally.submits, users: input.users, inWindow: (ms) => inWin(ms, cw), isInternal: (e) => isInternalAccount(e, input.excluded) })
        : null,
      signups: created.length,
      signups_with_sleeper: created.filter((u) => u.has_sleeper).length,
      checkouts_started: checkouts ? checkouts.filter((c) => inWin(c.created_ms, w)).length : null,
      paid_new: paidDay ? paidDay.started : null,
      paid_monthly: paidDay ? paidDay.monthly : null,
      paid_yearly: paidDay ? paidDay.yearly : null,
      active,
      coach_questions: input.coach.filter((m) => realIds.has(m.user_id) && inWin(Date.parse(m.created_at), w)).length,
      coach_questions_team: input.coach.filter((m) => !realIds.has(m.user_id) && inWin(Date.parse(m.created_at), w)).length,
      coach_turns_logged: input.coachTurns ? input.coachTurns.filter((e) => inWin(Date.parse(e.created_at), w)).length : null,
      sent,
    };
  });

  // Email engagement over the full-day span (today so far included).
  const span = { start: windows[0].start, end: input.nowMs + 1 };
  const byRecipient = new Map<string, Array<{ t: number; type: EmailType }>>();
  for (const s of sends) {
    const t = Date.parse(s.sent_at);
    if (!inWin(t, span)) continue;
    const e = emailOf.get(s.user_id);
    if (!e) continue;
    const list = byRecipient.get(e) ?? [];
    list.push({ t, type: asType(s.kind)! });
    byRecipient.set(e, list);
  }
  const trackingLive = input.tracking?.subdomain_status === "verified" && (input.tracking.open || input.tracking.click);
  const eng = new Map<EmailType, { tracked: number; opened: number; clicked: number }>(
    EMAIL_TYPES.map((t) => [t, { tracked: 0, opened: 0, clicked: 0 }]),
  );
  for (const r of input.resend ?? []) {
    const t = parseResendTime(r.created_at);
    if (!inWin(t, span) || r.to.length !== 1) continue;
    const cands = byRecipient.get(r.to[0].toLowerCase());
    if (!cands) continue;
    let best: { t: number; type: EmailType } | null = null;
    for (const c of cands) if (Math.abs(c.t - t) <= MATCH_WINDOW_MS && (!best || Math.abs(c.t - t) < Math.abs(best.t - t))) best = c;
    if (!best) continue;
    const e = eng.get(best.type)!;
    e.tracked++;
    if (r.last_event && OPENED.has(r.last_event)) e.opened++;
    if (r.last_event === "clicked") e.clicked++;
  }
  // Our own arrivals count (#635): one row per person per email type.
  const arrivals = new Map<string, Set<string>>();
  for (const c of input.emailClicks ?? []) {
    if (c.event !== "email_open_click" || !c.user_id || !c.source || !realIds.has(c.user_id)) continue;
    if (!inWin(Date.parse(c.created_at), span)) continue;
    const set = arrivals.get(c.source) ?? new Set<string>();
    set.add(c.user_id);
    arrivals.set(c.source, set);
  }
  const email: EmailEngagement[] = EMAIL_TYPES.map((type) => {
    const e = eng.get(type)!;
    const known = input.resend != null && trackingLive;
    return {
      type,
      sent: sends.filter((s) => asType(s.kind) === type && inWin(Date.parse(s.sent_at), span)).length,
      tracked: e.tracked,
      opened: known ? e.opened : null,
      clicked: known && input.tracking?.click ? e.clicked : null,
      came_to_app: input.emailClicks ? (arrivals.get(EMAIL_SOURCE[type])?.size ?? 0) : null,
    };
  });

  const paidNow = paid ? summarizePaid(paid) : null;
  // Live rows by the same canonical statuses `summarizePaid` counts (#505): a trial is listed but labelled.
  const live = paid ? paid.filter((p) => PAYING_STATUSES.has(p.status) || TRIAL_STATUSES.has(p.status)) : [];
  const sinceOf = new Map(real.map((u) => [(u.email ?? "").trim().toLowerCase(), u.created_at]));
  const centralDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const payingDetail = live
    .slice()
    .sort((a, b) => a.created_ms - b.created_ms)
    .map((p) => {
      const acct = sinceOf.get((p.email ?? "").trim().toLowerCase());
      return {
        started: centralDay(p.created_ms),
        account_since: acct ? centralDay(Date.parse(acct)) : null,
        amount_cents: p.amount_cents,
        interval: p.interval,
        status: p.status,
        ending: p.cancel_at_period_end === true,
      };
    });

  // Per campaign over the full span (the ad-test readout, #461).
  let campaigns: CampaignFunnel[] | null = null;
  if (cleanEvents) {
    const byCampaign = new Map<string, FunnelEventRow[]>();
    for (const e of cleanEvents) {
      if (!inWin(Date.parse(e.created_at), span)) continue;
      const c = e.utm_campaign || NO_CAMPAIGN;
      const list = byCampaign.get(c) ?? [];
      list.push(e);
      byCampaign.set(c, list);
    }
    campaigns = [...byCampaign.entries()]
      .map(([campaign, evs]) => ({ campaign, ...tallyFunnel(evs) }))
      .sort((a, b) => b.visits - a.visits || a.campaign.localeCompare(b.campaign));
  }

  // Per ad (utm_content) inside a campaign, for ads that reached the scout.
  let ads: AdFunnel[] | null = null;
  if (cleanEvents) {
    const byAd = new Map<string, { campaign: string; content: string; evs: FunnelEventRow[] }>();
    for (const e of cleanEvents) {
      if (!inWin(Date.parse(e.created_at), span)) continue;
      const content = (e.utm_content ?? "").toLowerCase();
      if (!content) continue;
      const campaign = e.utm_campaign || NO_CAMPAIGN;
      const key = `${campaign}\u0000${content}`;
      const g = byAd.get(key) ?? { campaign, content, evs: [] };
      g.evs.push(e);
      byAd.set(key, g);
    }
    ads = [...byAd.values()]
      .map((g) => ({ campaign: g.campaign, content: g.content, ...tallyFunnel(g.evs) }))
      .filter((a) => a.scouted > 0 || a.scout_results > 0)
      .sort((a, b) => b.visits - a.visits || a.campaign.localeCompare(b.campaign) || a.content.localeCompare(b.content));
  }

  // Homepage message test (bet 1): the same step count, split by arm.
  let message_test: ArmReadout[] | null = null;
  const armSinceMs = Math.max(span.start, cleanSince);
  if (cleanEvents) {
    message_test = [];
    for (const id of MESSAGE_ARM_IDS) {
      const evs = cleanEvents.filter(
        (e) =>
          inWin(Date.parse(e.created_at), { start: armSinceMs, end: span.end }) &&
          e.utm_campaign === MESSAGE_TEST_CAMPAIGN &&
          (e.utm_content ?? "").toLowerCase() === id,
      );
      if (evs.length === 0) continue;
      const t = tallyFunnel(evs);
      message_test.push({ id, label: MESSAGE_ARMS[id].label, visits: t.visits, form_starts: t.form_starts, submits: t.submits });
    }
  }

  const notes: string[] = [];
  if (!input.events) notes.push("Visits are not collecting (funnel_events table missing).");
  if (!input.activeUsersByDay) notes.push("Active accounts are not tracked yet (activity sets unavailable).");
  if (!paid) notes.push("Stripe could not be read, so paid numbers are missing today.");
  if (!input.tracking) notes.push("Email tracking status could not be read from Resend.");
  else if (!trackingLive)
    notes.push(
      input.tracking.dns
        ? `Email opens and clicks start once DNS record ${input.tracking.dns.type} ${input.tracking.dns.name} -> ${input.tracking.dns.value} is added (Resend tracking is switched on and waiting on it).`
        : `Email opens and clicks are not recording yet (Resend tracking: ${input.tracking.subdomain_status ?? "off"}).`,
    );
  else notes.push("Opens are a floor and a ceiling at once: some apps block the pixel, others preload it. Read clicks as the firmer number.");
  if (paidInternal) notes.push(`${paidInternal} paying or trialing Stripe subscription${paidInternal === 1 ? " is" : "s are"} on team or test accounts, not counted.`);
  if (paidUnmatched)
    notes.push(`${paidUnmatched} paying or trialing Stripe subscription${paidUnmatched === 1 ? " has" : "s have"} an email that matches no account, not counted. Check them in Stripe.`);
  const todayWin = windows.find((w) => w.partial);
  const lastFull = [...windows].reverse().find((w) => !w.partial);
  const payingChanges =
    paid && lastFull
      ? {
          day: lastFull.label,
          started: paidStarts(paid, lastFull).started,
          ended: paid.filter((p) => p.ended_ms != null && inWin(p.ended_ms, lastFull)).length,
          ending: live.filter((p) => p.cancel_at_period_end).length,
          past_due: live.filter((p) => p.status === "past_due").length,
        }
      : null;
  for (const [w, label] of [
    [lastFull, "yesterday"],
    [todayWin, "today so far"],
  ] as const) {
    if (!w) continue;
    const k = internalSends.filter((s) => inWin(Date.parse(s.sent_at), w)).length;
    if (k) notes.push(`${countNoun(k, "email")} to team or test accounts ${label}, not counted.`);
  }
  if (!input.offerOpen) notes.push("Founder Pro checkout is closed (flag off), so no conversions are possible.");

  const heldRows = heldWithoutSend(input.sends.filter((s) => realIds.has(s.user_id)));
  const held_without_send = Object.fromEntries(EMAIL_TYPES.map((t) => [t, heldRows.filter((h) => h.email === t).length])) as Record<EmailType, number>;

  return {
    generated_at: new Date(input.nowMs).toISOString(),
    held_without_send,
    timezone: FUNNEL_TZ,
    days,
    campaigns,
    ads,
    message_test,
    message_test_since: centralDay(armSinceMs),
    clean_since: cleanSince > span.start ? centralDay(cleanSince + 3_600_000) : null,
    email,
    totals: {
      accounts: real.length,
      paying: paidNow ? paidNow.paying : null,
      monthly_revenue_cents: paidNow ? paidNow.monthly_revenue_cents : null,
      paid: paidNow,
    },
    paying_detail: payingDetail,
    paying_changes: payingChanges,
    tracking: input.tracking,
    notes,
  };
}

// ------------------------------------------------------------ markdown

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-04" -> "Fri Dec 4". */
/** What a live subscription's status adds after its plan in "Who is paying"; a paid-up one adds nothing. */
const STATUS_NOTE: Record<string, string> = { trialing: ", in free trial", past_due: ", past due" };

/** Whether Resend's click column can be read at all (#635). */
export function trackingLine(t: TrackingStatus | null): string {
  if (!t) return "Resend click tracking: status could not be read today.";
  if (t.subdomain_status === "verified" && t.click) return "Resend click tracking: verified, so the Clicked column is real.";
  return "Resend clicks not tracked until links DNS verifies.";
}

export function dayName(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return `${WD[d.getUTCDay()]} ${MO[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

const n = (v: number | null) => (v == null ? "n/a" : String(v));

/** "ok 1, bad username 1" in outcome order; "none" when no result came back. */
export function resultsLine(results: Record<FunnelOutcome, number>): string {
  const parts = FUNNEL_OUTCOMES.filter((o) => results[o] > 0).map((o) => `${o.replace(/_/g, " ")} ${results[o]}`);
  return parts.length ? parts.join(", ") : "none";
}

/** The form steps summed over several days; null fields stay null. */
function sumSteps(days: DayStats[]): Pick<DayStats, "form_starts" | "submits" | "results" | "form_accounts"> {
  const results = Object.fromEntries(FUNNEL_OUTCOMES.map((o) => [o, 0])) as Record<FunnelOutcome, number>;
  let any = false;
  for (const d of days) if (d.results) { any = true; for (const o of FUNNEL_OUTCOMES) results[o] += d.results[o]; }
  const fa = days.every((d) => d.form_accounts)
    ? days.reduce((t, d) => ({ accounts: t.accounts + d.form_accounts!.accounts, submits: t.submits + d.form_accounts!.submits, internal_excluded: t.internal_excluded + d.form_accounts!.internal_excluded }), { accounts: 0, submits: 0, internal_excluded: 0 })
    : null;
  return { form_starts: sum(days, (d) => d.form_starts), submits: sum(days, (d) => d.submits), results: any ? results : null, form_accounts: fa };
}

/**
 * "3 started the form, 2 tapped sign up; results: ok 1, bad username 1"
 * (issues #461, #487). A tap counts even when a field check stopped it, so
 * taps minus results = taps the form stopped before the server.
 */
export function formSteps(d: Pick<DayStats, "form_starts" | "submits" | "results"> & { form_accounts?: SubmitToAccount | null }): string {
  if (d.form_starts == null) return "form not collecting";
  const submitted = d.submits == null ? "" : `, ${d.submits} tapped sign up`;
  const results = d.results ? `; results: ${resultsLine(d.results)}` : "";
  // The rate is real accounts over real submits (#535); raw results above still include team and test signups.
  const fa = d.form_accounts;
  const rate = fa && fa.submits > 0
    ? `; submit to account ${pct(fa.accounts, fa.submits)} (${fa.accounts} real of ${fa.submits}${fa.internal_excluded ? `, ${fa.internal_excluded} team or test signups excluded` : ""})`
    : "";
  return `${d.form_starts} started the form${submitted}${results}${rate}`;
}
function sum(days: DayStats[], f: (d: DayStats) => number | null): number | null {
  let s = 0;
  for (const d of days) {
    const v = f(d);
    if (v == null) return null;
    s += v;
  }
  return s;
}
function change(cur: number | null, prev: number | null): string {
  if (cur == null || prev == null) return "";
  const d = cur - prev;
  return d === 0 ? " (same)" : d > 0 ? ` (+${d})` : ` (${d})`;
}
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "n/a");

/**
 * The Visits line (issue #639). Counts only clean days: a day before the
 * cutoff says so instead of printing our own test visits; the 7-day total
 * says how many clean days it covers; a zero day names the stall.
 */
export function visitsLine(f: Pick<DailyFunnel, "clean_since">, y: DayStats, before: DayStats | null, last7: DayStats[]): string {
  const from = f.clean_since ? dayName(f.clean_since) : null;
  let yLine: string;
  if (!y.clean) yLine = `not counted for this day (visits count from ${from ?? "the clean cutoff"}, after our own test visits were removed)`;
  else if (y.visits == null) yLine = "not collecting";
  else if (y.visits === 0)
    yLine = `0 homepage visits, so no ad or campaign traffic reached the page: the signup bets are stalled until traffic runs again`;
  else yLine = `${y.visits}${before?.clean ? change(y.visits, before.visits) : ""} homepage visits, ${formSteps(y)}`;
  const cleanDays = last7.filter((d) => d.clean);
  const label = cleanDays.length < last7.length && from ? `7 days (clean since ${from}, ${countNoun(cleanDays.length, "day")})` : "7 days";
  const total = sum(cleanDays, (d) => d.visits);
  const week =
    cleanDays.length === 0
      ? `${label}: not counted yet`
      : total == null
        ? `${label}: ${n(total)}`
        : `${label}: ${total} visits, ${formSteps(sumSteps(cleanDays))}`;
  return `${yLine}. ${week}.`;
}

/**
 * The morning report. Leads with yesterday (the last full Central day)
 * against the day before, then the 7-day trend. Voice A, no em dashes,
 * counts only.
 */
/**
 * `extra` holds sections built outside this file (the spend pace,
 * `spend-pace.ts`, and the "Who signed up" read, `signup-cohort.ts`),
 * printed after the campaign tables.
 */
export function renderDailyMarkdown(f: DailyFunnel, extra: { cohort?: string; spend?: string; mau?: string } = {}): string {
  const full = f.days.filter((d) => !d.partial);
  const y = full[full.length - 1];
  const before = full[full.length - 2] ?? null;
  const today = f.days.find((d) => d.partial) ?? null;
  if (!y) return "No full day of data yet.";
  const last7 = full.slice(-7);
  const sentOf = (d: DayStats) => d.sent.weekly_brief + d.sent.game_day + d.sent.welcome;

  const L: string[] = [];
  L.push(`**Daily growth stats, ${dayName(y.day)}** (Central)`);
  L.push("");
  // Paying customers lead the report (Isaiah 2026-12-08: paying customers are the key number).
  const plan = (p: DailyFunnel["paying_detail"][number]) =>
    p.amount_cents == null ? "unknown price" : `${dollarsOf(p.amount_cents)} a ${p.interval ?? "period"}`;
  const c = f.paying_changes;
  const changeLine = c
    ? ` ${dayName(c.day)}: ${c.started} new, ${c.ended} cancelled${c.ending ? `; ${c.ending} set to cancel at the period end` : ""}${c.past_due ? `; ${c.past_due} with a failed payment` : ""}.`
    : "";
  L.push(
    `- **Paying customers:** ${f.totals.paid == null ? "not readable from Stripe today" : `${payingNowLine(f.totals.paid)}.${changeLine}`}`,
  );
  for (const p of f.paying_detail) {
    L.push(
      `  - ${plan(p)}, ${p.status === "trialing" ? "started" : "paying since"} ${dayName(p.started)}${p.account_since ? `, account since ${dayName(p.account_since)}` : ""}${p.ending ? ", set to cancel" : ""}${STATUS_NOTE[p.status] ?? ""}.`,
    );
  }
  if (f.paying_detail.length) L.push("  - Names and emails: dynastygeneral.app/admin/growth, Paying customers.");
  L.push(`- **Signups:** ${y.signups}${change(y.signups, before?.signups ?? null)}, ${y.signups_with_sleeper} connected Sleeper. 7 days: ${sum(last7, (d) => d.signups)}. ${f.totals.accounts} real accounts total.`);
  const paidLine =
    y.paid_new == null
      ? "not readable from Stripe today"
      : `${y.paid_new} new${y.paid_new ? ` (${y.paid_monthly} monthly, ${y.paid_yearly} yearly)` : ""}${y.checkouts_started != null ? ` from ${y.checkouts_started} checkouts opened` : ""}`;
  L.push(`- **Pro starts:** ${paidLine}. 7 days: ${n(sum(last7, (d) => d.paid_new))}.`);
  L.push(`- **Visits:** ${visitsLine(f, y, before, last7)}`);
  const coach = coachLine(y);
  if (y.active != null) L.push(`- **Used the app:** ${y.active} accounts${change(y.active, before?.active ?? null)}, ${coach}.`);
  else L.push(`- **Coach:** ${coach}${change(y.coach_questions, before?.coach_questions ?? null)}.`);
  const gap = coachGapLine(y);
  if (gap) L.push(`- ${gap}`);
  // FantasyCalc free-use limit (#583), built in fantasycalc-mau.ts.
  if (extra.mau) L.push(`- ${extra.mau}`);
  const heldTotal = EMAIL_TYPES.reduce((a, t) => a + (f.held_without_send?.[t] ?? 0), 0);
  L.push(
    `- **Held, still not sent:** ${heldTotal === 0 ? "nobody" : EMAIL_TYPES.filter((t) => f.held_without_send[t] > 0).map((t) => `${f.held_without_send[t]} ${t === "weekly_brief" ? EMAIL_LABEL[t] : EMAIL_LABEL[t].toLowerCase()}`).join(", ")}${heldTotal ? ". Names and reasons are in the email practice run and on the next Send now result; Send now reaches them once the check is fixed" : ""}.`,
  );
  L.push(`- **Emails sent:** ${sentOf(y)} (${EMAIL_TYPES.map((t) => `${y.sent[t]} ${t === "weekly_brief" ? EMAIL_LABEL[t] : EMAIL_LABEL[t].toLowerCase()}`).join(", ")}).`);
  if (f.campaigns && f.campaigns.some((c) => c.visits || c.form_starts || c.submits)) {
    L.push("");
    L.push(`**Signup form by campaign, since ${dayName(f.clean_since ?? f.days[0].day)}**`);
    L.push("");
    // Where a visit stops before the form (2026-12-12): did it stay, on what
    // device, inside an app's browser, and did it take the no-email path.
    // Shown once migration 0023 rows exist, so an old database never prints
    // a column of zeros that reads as "nobody stayed".
    const detail = f.campaigns.some((c) => c.engaged || c.phone || c.in_app || c.lookups || c.scouted || c.scout_results);
    if (detail) {
      // Scouted a league / Saw the email ask (#778): where the scout ad leaks,
      // before the username lookup or after the scouted league rendered.
      L.push(`| Campaign | Visits | Stayed ${ENGAGED_SECONDS}s or scrolled | On a phone | In an app's browser | Started form | Scouted a league | Saw the email ask | Typed a username with a dynasty league | Tapped sign up | Looked up, no email | Results |`);
      L.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
    } else {
      L.push("| Campaign | Visits | Started form | Tapped sign up | Results |");
      L.push("|---|---|---|---|---|");
    }
    for (const c of f.campaigns.slice(0, MAX_REPORT_CAMPAIGNS)) {
      L.push(
        detail
          ? `| ${c.campaign} | ${c.visits} | ${c.engaged} | ${c.phone} | ${c.in_app} | ${c.form_starts} | ${c.scouted} | ${c.scout_results} | ${dynastyCell(c)} | ${c.submits} | ${c.lookups} | ${resultsLine(c.results)} |`
          : `| ${c.campaign} | ${c.visits} | ${c.form_starts} | ${c.submits} | ${resultsLine(c.results)} |`,
      );
    }
  }
  if (f.ads && f.ads.length > 0) {
    L.push("");
    L.push(`**League scout by ad, since ${dayName(f.clean_since ?? f.days[0].day)}**`);
    L.push("");
    L.push("| Campaign | Ad | Visits | Scouted a league | Saw the email ask | Typed a username with a dynasty league | Tapped sign up |");
    L.push("|---|---|---|---|---|---|---|");
    for (const a of f.ads.slice(0, MAX_REPORT_ADS)) {
      L.push(`| ${a.campaign} | ${a.content} | ${a.visits} | ${a.scouted} | ${a.scout_results} | ${dynastyCell(a)} | ${a.submits} |`);
    }
    L.push("");
    L.push("A dynasty username has at least one dynasty or keeper league on Sleeper, read when the scouted league page renders. Counted once per visit.");
  }
  if (f.message_test && f.message_test.length > 0) {
    L.push("");
    L.push(`**Homepage message test, since ${dayName(f.message_test_since)}**`);
    L.push("");
    L.push("| Arm | Visits | Started form | Start rate | Submitted |");
    L.push("|---|---|---|---|---|");
    for (const a of f.message_test) {
      L.push(`| ${a.label} | ${a.visits} | ${a.form_starts} | ${armRateText(a)} | ${a.submits} |`);
    }
    L.push("");
    L.push(messageTestVerdict(f.message_test));
  } else if (f.message_test && (f.campaigns ?? []).some((c) => c.campaign === MESSAGE_TEST_CAMPAIGN && c.visits > 0)) {
    // Test traffic exists in the window but none of it counts yet: say so
    // instead of dropping the section (2026-12-12 stats seat: "the arm table
    // dropped out"). The campaign row above counts from the window start and
    // still holds our own browser-test visits from before the cutoff.
    L.push("");
    L.push(
      `**Homepage message test:** no arm visits counted since ${dayName(f.message_test_since)}. The ${MESSAGE_TEST_CAMPAIGN} visits above carry no arm tag; the table fills once an arm ad runs again.`,
    );
  }
  if (extra.spend) {
    L.push("");
    L.push(extra.spend);
  }
  if (extra.cohort) {
    L.push("");
    L.push(extra.cohort);
  }
  L.push("");
  L.push("**Email performance, last 7 days**");
  L.push("");
  L.push(trackingLine(f.tracking));
  L.push("");
  // Two independent counts side by side (#635): Resend's click, and people our
  // own signed-in pages saw arrive from that email's links.
  L.push("| Email | Sent | Opened | Clicked (Resend) | Came to the app (our pages) |");
  L.push("|---|---|---|---|---|");
  for (const e of f.email) {
    const opened = e.opened == null ? "not tracked" : `${e.opened} (${pct(e.opened, e.tracked)})`;
    const clicked = e.clicked == null ? "not tracked" : `${e.clicked} (${pct(e.clicked, e.tracked)})`;
    const came = e.came_to_app == null ? "not collecting" : `${e.came_to_app} (${pct(e.came_to_app, e.sent)} of sent)`;
    L.push(`| ${EMAIL_LABEL[e.type]} | ${e.sent} | ${opened} | ${clicked} | ${came} |`);
  }
  L.push("");
  L.push("Came to the app counts people, once each, who reached a signed-in page from that email's links; a reader who taps and never signs in is not in it.");
  L.push("");
  L.push("**7-day trend**");
  L.push("");
  L.push("| Day | Visits | Signups | Paid | Emails |");
  L.push("|---|---|---|---|---|");
  for (const d of [...last7, ...(today ? [today] : [])]) {
    L.push(`| ${dayName(d.day)}${d.partial ? " (so far)" : ""} | ${d.clean ? n(d.visits) : "not clean"} | ${d.signups} | ${n(d.paid_new)} | ${sentOf(d)} |`);
  }
  if (f.notes.length) {
    L.push("");
    for (const note of f.notes) L.push(`- ${note}`);
  }
  L.push("");
  L.push("Counts only. Test, agent and team accounts are excluded.");
  return L.join("\n");
}
