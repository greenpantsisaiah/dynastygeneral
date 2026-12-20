/**
 * Weekly growth funnel: the five numbers the team grows against.
 *
 *   1. Visits   (homepage visits, form starts, submits; funnel_events, migration 0020)
 *   2. Signups  (real accounts created; auth users minus internal/test accounts)
 *   3. Usage    (weekly active accounts, preview visitors, Coach users, week-2 return)
 *   4. Email    (briefs / game-day / welcome sent and failed; opens and clicks from Resend)
 *   5. Paid     (paying and trialing Pro accounts from Stripe, via paid.ts)
 *
 * Pure: the ops endpoint loads rows, this module counts them, and the
 * same function feeds tests. Counts only, never an email, id or username,
 * so the output can sit in a GitHub issue and the Monday brief.
 *
 * Weeks start Monday 00:00 America/Chicago (Isaiah's time zone, and the
 * day the Monday brief runs). Contract: docs/team/FUNNEL.md.
 */
import { customerPaidRows, paidStarts, payingNowLine, summarizePaid, type PaidRow } from "./paid";

import { FUNNEL_CLEAN_SINCE_MS, FUNNEL_OUTCOMES, cleanFunnelEvents, submitToAccount, tallyFunnel, type FunnelEvent, type SubmitToAccount } from "./funnel";

export const FUNNEL_TZ = "America/Chicago";
const DAY_MS = 86_400_000;

// ------------------------------------------------------------ test accounts

/**
 * Accounts that are the team, an agent, or a test, never a customer:
 * reserved test domains, known agent logins, and an explicit list
 * (ADMIN_EMAILS + FUNNEL_EXCLUDE_EMAILS). A "+" alone never excludes: real
 * customers use plus addresses. A plus address is excluded only when its
 * base address is on the list (the team's own aliases) or its tag is an
 * agent/test tag.
 */
const AGENT_TAG = /^(dg|dgtest|dg-?test|test|qa|reviewer|agent|e2e)([-_.]|\d|$)/;
const TEST_DOMAINS = ["example.com", "example.org", "example.net", "resend.dev", "test", "invalid", "localhost"];
/** The studio's own domain: every account on it is the team (Isaiah, Minhaj). */
const TEAM_DOMAINS = ["greenpantsstudio.com"];

export function isInternalAccount(email: string | null | undefined, extra: ReadonlySet<string> = new Set()): boolean {
  if (!email) return true; // no email = not a reachable customer (anonymous / broken row)
  const e = email.trim().toLowerCase();
  if (extra.has(e)) return true;
  const at = e.lastIndexOf("@");
  if (at < 1) return true;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus > 0) {
    if (extra.has(`${local.slice(0, plus)}@${domain}`)) return true;
    if (AGENT_TAG.test(local.slice(plus + 1))) return true;
  }
  if (/^dg-?(reviewer|test|agent)/.test(local)) return true;
  return [...TEST_DOMAINS, ...TEAM_DOMAINS].some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Env exclusions plus every account marked team in Supabase
 * (`app_metadata.dg_team`, set from /admin/growth "Mark as team").
 * The one exclusion set every report and /admin/growth use.
 */
export function excludedEmails(env: Record<string, string | undefined>, users: ReadonlyArray<Pick<FunnelUser, "email" | "team">>): Set<string> {
  const out = excludedEmailsFromEnv(env);
  for (const u of users) if (u.team && u.email) out.add(u.email.trim().toLowerCase());
  return out;
}

/** ADMIN_EMAILS + FUNNEL_EXCLUDE_EMAILS, lowercased. */
export function excludedEmailsFromEnv(env: Record<string, string | undefined>): Set<string> {
  return new Set(
    [env.ADMIN_EMAILS, env.FUNNEL_EXCLUDE_EMAILS]
      .flatMap((v) => (v ?? "").split(","))
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

// ------------------------------------------------------------ weeks (CT)

export function tzOffsetMs(utcMs: number, tz: string = FUNNEL_TZ): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** UTC instant of Monday 00:00 Central for the week containing `ms`. */
export function weekStartMs(ms: number): number {
  const local = new Date(ms + tzOffsetMs(ms));
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow);
  // Convert local midnight back to UTC with the offset in force at that time.
  return mondayLocal - tzOffsetMs(mondayLocal - tzOffsetMs(mondayLocal));
}

/** "2026-11-23" (the Central Monday) for a week start instant. */
export function weekLabel(startMs: number): string {
  const local = new Date(startMs + tzOffsetMs(startMs));
  return local.toISOString().slice(0, 10);
}

/** Central calendar day "YYYY-MM-DD" for an instant (the activity-set key). */
export function centralDay(ms: number): string {
  return new Date(ms + tzOffsetMs(ms)).toISOString().slice(0, 10);
}

/** Week windows, oldest first: `weeks` full weeks plus the current partial week. */
export function weekWindows(nowMs: number, weeks: number): Array<{ start: number; end: number; label: string; partial: boolean }> {
  const cur = weekStartMs(nowMs);
  const out: Array<{ start: number; end: number; label: string; partial: boolean }> = [];
  for (let i = weeks; i >= 0; i--) {
    const start = weekStartMs(cur - i * 7 * DAY_MS + DAY_MS); // +1 day guards the DST hour
    const end = i === 0 ? nowMs : weekStartMs(start + 8 * DAY_MS);
    out.push({ start, end, label: weekLabel(start), partial: i === 0 });
  }
  return out;
}

// ------------------------------------------------------------ inputs

export type FunnelUser = {
  id: string;
  email: string | null;
  created_at: string;
  signup_source?: string | null;
  has_sleeper?: boolean;
  /** Marked as a team or test account (`app_metadata.dg_team`). */
  team?: boolean;
};

export type FunnelEventRow = {
  created_at: string;
  event: FunnelEvent;
  outcome: string | null;
  visit_id: string | null;
  /** Coarse device class and in-app browser flag (migration 0023); absent before it. */
  device?: string | null;
  in_app?: boolean | null;
  /** scout_result_view: the username has a dynasty or keeper league (migration 0026). */
  dynasty?: boolean | null;
  /** Ad / creator campaign tag (issue #461); absent on older loaders. */
  utm_campaign?: string | null;
  /** Ad variant tag; the homepage message test puts its arm here. */
  utm_content?: string | null;
};

export type CoachMessage = { user_id: string; created_at: string };

export type EmailSendRow = { user_id: string; kind: string; status: string; sent_at: string };


/** One Resend email, reduced to what the funnel needs. */
export type ResendEmailRow = { created_at: string; to: string[]; last_event: string | null };

export type WeeklyFunnelInput = {
  nowMs: number;
  weeks: number;
  excluded: ReadonlySet<string>;
  users: FunnelUser[];
  /** null = funnel_events is not collecting (migration 0020 not applied). */
  events: FunnelEventRow[] | null;
  coach: CoachMessage[];
  sends: EmailSendRow[];
  /** Every Stripe subscription (`loadStripePaid`); null = Stripe could not be read. */
  paid: PaidRow[] | null;
  /** Central day -> signed-in user ids seen that day. Missing day = not tracked. */
  activeUsersByDay: Map<string, string[]>;
  /** Central day -> hashed preview usernames seen that day. */
  previewByDay: Map<string, string[]>;
  /** null = Resend events unavailable (no key, API error, or tracking off). */
  resend: ResendEmailRow[] | null;
  billingLive: boolean;
  /** First moment funnel visits count (default FUNNEL_CLEAN_SINCE, issue #639). Tests pass 0. */
  cleanSinceMs?: number;
};

// ------------------------------------------------------------ output

export type WeekFunnel = {
  week: string;
  partial: boolean;
  /**
   * How the week's visits relate to the clean cutoff (FUNNEL_CLEAN_SINCE, #639):
   * "clean" = the whole week counts, "from" = counted from `visits_from` only,
   * "not_clean" = the week ended before the cutoff, so `visits` is null.
   */
  visits_clean: "clean" | "from" | "not_clean";
  /** Central day the week's visits count from when `visits_clean` is "from". */
  visits_from: string | null;
  visits: null | {
    unique_visits: number;
    form_starts: number;
    submits: number;
    /** League scout steps (#778): sent a username, saw a scouted league with the email ask. */
    scouted: number;
    scout_results: number;
    /** Raw `ok` results; includes team and test signups (funnel rows carry no email). */
    signup_ok: number;
    signup_existing: number;
    signup_failed: number;
    /** Real accounts out of real submits (#535); the rate every report prints. */
    submit_to_account: SubmitToAccount;
  };
  signups: {
    new_accounts: number;
    from_homepage: number;
    with_sleeper: number;
    total_accounts_end: number;
    internal_excluded: number;
  };
  usage: {
    active_accounts: number | null;
    active_share: number | null;
    preview_visitors: number | null;
    coach_users: number;
    coach_questions: number;
    week2_return: null | { cohort: number; returned: number };
  };
  email: {
    weekly_brief_sent: number;
    game_day_sent: number;
    welcome_sent: number;
    failed: number;
    recipients: number;
    opened: number | null;
    clicked: number | null;
    resend_sent: number | null;
  };
  /** null = Stripe could not be read. Counted by `summarizePaid` / `paidStarts` (paid.ts), the daily report's rule. */
  paid: null | {
    paying: number;
    trialing: number;
    new_paid: number;
    monthly_revenue_cents: number;
    trial_monthly_cents: number;
    billing_live: boolean;
  };
};

export type WeeklyFunnel = {
  generated_at: string;
  timezone: string;
  weeks: WeekFunnel[];
  notes: string[];
};

/** "2026-12-12" -> "Sat Dec 12". */
function shortDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace(",", "");
}

function inWindow(iso: string, w: { start: number; end: number }): boolean {
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= w.start && t < w.end;
}

function daysOf(w: { start: number; end: number }): string[] {
  const out: string[] = [];
  for (let t = w.start + 6 * 3_600_000; t < w.end; t += DAY_MS) out.push(centralDay(t));
  return [...new Set(out)];
}

export function emailKindOf(kind: string): "weekly_brief" | "game_day" | "welcome" | "preview" | "optout" | "other" {
  if (kind.endsWith("_optout")) return "optout";
  if (kind.includes("_preview_")) return "preview";
  if (kind === "welcome_brief") return "welcome";
  if (kind.startsWith("weekly_brief_")) return "weekly_brief";
  if (kind.startsWith("game_day_")) return "game_day";
  return "other";
}

const FAILED_OUTCOMES = new Set(["bad_username", "invalid", "sleeper_down", "server_error", "rate_limited"]);
const OPENED = new Set(["opened", "clicked"]);

/** Count the five stages per week. Pure. */
export function buildWeeklyFunnel(input: WeeklyFunnelInput): WeeklyFunnel {
  const windows = weekWindows(input.nowMs, input.weeks);
  const real = input.users.filter((u) => !isInternalAccount(u.email, input.excluded));
  const realIds = new Set(real.map((u) => u.id));
  const internalIds = new Set(input.users.filter((u) => !realIds.has(u.id)).map((u) => u.id));
  const internalEmails = new Set(
    input.users.filter((u) => internalIds.has(u.id)).map((u) => (u.email ?? "").toLowerCase()),
  );
  const trackedDays = [...input.activeUsersByDay.keys()].sort();
  const firstTracked = trackedDays[0] ?? null;

  const activeIn = (w: { start: number; end: number }): Set<string> | null => {
    const days = daysOf(w);
    if (!firstTracked || days[days.length - 1] < firstTracked) return null;
    const s = new Set<string>();
    for (const d of days) for (const id of input.activeUsersByDay.get(d) ?? []) if (realIds.has(id)) s.add(id);
    // A real Coach question is usage too, even before the activity set existed.
    for (const m of input.coach) if (realIds.has(m.user_id) && inWindow(m.created_at, w)) s.add(m.user_id);
    return s;
  };

  const cleanSince = input.cleanSinceMs ?? FUNNEL_CLEAN_SINCE_MS;
  const cleanEvents = input.events ? cleanFunnelEvents(input.events, cleanSince) : null;

  const custPaid = input.paid ? customerPaidRows(input.paid, real, (e) => isInternalAccount(e, input.excluded)) : null;

  const weeks: WeekFunnel[] = windows.map((w, i) => {
    // 1. Visits
    let visits: WeekFunnel["visits"] = null;
    // Visits count only from the clean cutoff (#639): one rule, every report.
    const vw = { start: Math.max(w.start, cleanSince), end: w.end };
    const visits_clean: WeekFunnel["visits_clean"] = w.end <= cleanSince ? "not_clean" : w.start < cleanSince ? "from" : "clean";
    const visits_from = visits_clean === "from" ? centralDay(cleanSince + 3_600_000) : null;
    if (cleanEvents && visits_clean !== "not_clean") {
      // One step count for every report (tallyFunnel, #461); accounts from real users only (#535).
      const t = tallyFunnel(cleanEvents.filter((e) => inWindow(e.created_at, vw)));
      visits = {
        unique_visits: t.visits,
        form_starts: t.form_starts,
        submits: t.submits,
        scouted: t.scouted,
        scout_results: t.scout_results,
        signup_ok: t.results.ok,
        signup_existing: t.results.existing,
        signup_failed: FUNNEL_OUTCOMES.filter((o) => FAILED_OUTCOMES.has(o)).reduce((n, o) => n + t.results[o], 0),
        submit_to_account: submitToAccount({
          submits: t.submits,
          users: input.users,
          inWindow: (ms) => ms >= vw.start && ms < vw.end,
          isInternal: (e) => isInternalAccount(e, input.excluded),
        }),
      };
    }

    // 2. Signups
    const created = real.filter((u) => inWindow(u.created_at, w));
    const signups = {
      new_accounts: created.length,
      from_homepage: created.filter((u) => u.signup_source === "landing_brief").length,
      with_sleeper: created.filter((u) => u.has_sleeper).length,
      total_accounts_end: real.filter((u) => Date.parse(u.created_at) < w.end).length,
      internal_excluded: input.users.filter((u) => internalIds.has(u.id) && inWindow(u.created_at, w)).length,
    };

    // 3. Usage
    const active = activeIn(w);
    let preview: number | null = null;
    if (firstTracked && daysOf(w)[daysOf(w).length - 1] >= firstTracked) {
      const p = new Set<string>();
      for (const d of daysOf(w)) for (const h of input.previewByDay.get(d) ?? []) p.add(h);
      preview = p.size;
    }
    const coachWeek = input.coach.filter((m) => realIds.has(m.user_id) && inWindow(m.created_at, w));
    let week2: WeekFunnel["usage"]["week2_return"] = null;
    if (i > 0 && active) {
      const prev = windows[i - 1];
      const cohort = real.filter((u) => inWindow(u.created_at, prev));
      week2 = { cohort: cohort.length, returned: cohort.filter((u) => active.has(u.id)).length };
    }
    const usage = {
      active_accounts: active ? active.size : null,
      active_share: active && signups.total_accounts_end > 0 ? round2(active.size / signups.total_accounts_end) : null,
      preview_visitors: preview,
      coach_users: new Set(coachWeek.map((m) => m.user_id)).size,
      coach_questions: coachWeek.length,
      week2_return: week2,
    };

    // 4. Email
    const sendsWeek = input.sends.filter((s) => realIds.has(s.user_id) && inWindow(s.sent_at, w));
    const sentOf = (k: string) => sendsWeek.filter((s) => s.status === "sent" && emailKindOf(s.kind) === k).length;
    const delivered = sendsWeek.filter((s) => s.status === "sent" && ["weekly_brief", "game_day", "welcome"].includes(emailKindOf(s.kind)));
    let opened: number | null = null;
    let clicked: number | null = null;
    let resendSent: number | null = null;
    if (input.resend) {
      const rows = input.resend.filter(
        (r) => inWindow(r.created_at, w) && r.to.length > 0 && r.to.every((t) => !isInternalAccount(t, input.excluded) && !internalEmails.has(t.toLowerCase())),
      );
      resendSent = rows.length;
      opened = rows.filter((r) => r.last_event && OPENED.has(r.last_event)).length;
      clicked = rows.filter((r) => r.last_event === "clicked").length;
    }
    const email = {
      weekly_brief_sent: sentOf("weekly_brief"),
      game_day_sent: sentOf("game_day"),
      welcome_sent: sentOf("welcome"),
      failed: sendsWeek.filter((s) => s.status === "failed" && emailKindOf(s.kind) !== "preview").length,
      recipients: new Set(delivered.map((s) => s.user_id)).size,
      opened,
      clicked,
      resend_sent: resendSent,
    };

    // 5. Paid
    // One count with the daily report (#505): Stripe rows owned by a real
    // account, trials apart from paying. Status is today's, so a past
    // week reads "subscriptions started by then, in their state now".
    const paid: WeekFunnel["paid"] = custPaid
      ? (() => {
          const sum = summarizePaid(custPaid.rows, w.end);
          return {
            paying: sum.paying,
            trialing: sum.trialing,
            new_paid: paidStarts(custPaid.rows, w).started,
            monthly_revenue_cents: sum.monthly_revenue_cents,
            trial_monthly_cents: sum.trial_monthly_cents,
            billing_live: input.billingLive,
          };
        })()
      : null;

    return { week: w.label, partial: w.partial, visits_clean, visits_from, visits, signups, usage, email, paid };
  });

  const notes: string[] = [];
  if (!input.events) notes.push("Visits are not collecting: migration 0020 (funnel_events) is not applied to production.");
  if (!firstTracked) notes.push("Weekly active accounts start counting the day the activity tracker deploys; until then usage shows Coach questions only.");
  else notes.push(`Activity tracking started ${firstTracked}; earlier weeks show no active count.`);
  if (!input.resend) notes.push("Email opens and clicks are unavailable: Resend open/click tracking is off or the Resend read failed.");
  if (!input.billingLive) notes.push("Billing is off (beta open mode), so paid conversion is 0 by design until the 2027 rookie-draft launch.");
  if (!custPaid) notes.push("Stripe could not be read, so paid numbers are missing this week.");
  else {
    if (custPaid.internal)
      notes.push(`${custPaid.internal} paying or trialing Stripe subscription${custPaid.internal === 1 ? " is" : "s are"} on team or test accounts, not counted.`);
    if (custPaid.unmatched)
      notes.push(`${custPaid.unmatched} paying or trialing Stripe subscription${custPaid.unmatched === 1 ? " has" : "s have"} an email that matches no account, not counted. Check them in Stripe.`);
  }
  return { generated_at: new Date(input.nowMs).toISOString(), timezone: FUNNEL_TZ, weeks, notes };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ------------------------------------------------------------ markdown

function pct(n: number, d: number): string {
  return d > 0 ? `${Math.round((n / d) * 100)}%` : "n/a";
}

function delta(cur: number | null, prev: number | null): string {
  if (cur == null || prev == null) return "";
  const d = cur - prev;
  return d === 0 ? " (flat)" : d > 0 ? ` (+${d})` : ` (${d})`;
}

const dash = (v: number | null | undefined) => (v == null ? "not tracked" : String(v));

/**
 * The weekly report: last full week vs the week before, then a trend
 * table. Voice A: numbers lead, no em dashes, unknowns named.
 */
export function renderFunnelMarkdown(f: WeeklyFunnel): string {
  const full = f.weeks.filter((w) => !w.partial);
  const cur = full[full.length - 1];
  const prev = full[full.length - 2] ?? null;
  const live = f.weeks[f.weeks.length - 1];
  if (!cur) return "No full week of data yet.";
  const v = cur.visits;
  const pv = prev?.visits ?? null;
  // A week before the clean cutoff prints "not clean", never a number (#639).
  const visitCell = (w: WeekFunnel | null, missing: string) =>
    !w ? missing : w.visits_clean === "not_clean" ? "not clean" : w.visits ? String(w.visits.unique_visits) : missing;
  const fromNote = cur.visits_clean === "from" && cur.visits_from ? `counted from ${shortDay(cur.visits_from)}, after our own test visits were removed; ` : "";
  const lines: string[] = [];
  lines.push(`## Growth funnel, week of ${cur.week} (Monday to Sunday, Central)`);
  lines.push("");
  lines.push("| Stage | This week | Week before | Note |");
  lines.push("|---|---|---|---|");
  lines.push(
    `| 1. Visits | ${visitCell(cur, "not collecting")}${cur.visits_clean === "clean" && prev?.visits_clean === "clean" ? delta(v?.unique_visits ?? null, pv?.unique_visits ?? null) : ""} | ${visitCell(prev, "not collecting")} | ${v ? `${fromNote}${v.form_starts} started the form, ${v.scouted || v.scout_results ? `${v.scouted} scouted a league, ${v.scout_results} saw the email ask, ` : ""}${v.submits} submitted, ${v.signup_failed} failed` : cur.visits_clean === "not_clean" ? "before the clean count (our own test visits were in these rows)" : "migration 0020 not applied"} |`,
  );
  lines.push(
    `| 2. Signups (real accounts) | ${cur.signups.new_accounts}${delta(cur.signups.new_accounts, prev?.signups.new_accounts ?? null)} | ${prev?.signups.new_accounts ?? "n/a"} | ${cur.signups.from_homepage} from the homepage; ${cur.signups.total_accounts_end} real accounts total; ${cur.signups.internal_excluded} test/team accounts excluded |`,
  );
  lines.push(
    `| 3. Usage (weekly active accounts) | ${dash(cur.usage.active_accounts)}${delta(cur.usage.active_accounts, prev?.usage.active_accounts ?? null)} | ${dash(prev?.usage.active_accounts)} | ${cur.usage.active_share != null ? `${Math.round(cur.usage.active_share * 100)}% of accounts; ` : ""}${cur.usage.coach_questions} Coach questions from ${cur.usage.coach_users} accounts${cur.usage.week2_return ? `; week-2 return ${cur.usage.week2_return.returned} of ${cur.usage.week2_return.cohort}` : ""}${cur.usage.preview_visitors != null ? `; ${cur.usage.preview_visitors} signed-out preview visitors` : ""} |`,
  );
  const sent = cur.email.weekly_brief_sent + cur.email.game_day_sent + cur.email.welcome_sent;
  const psent = prev ? prev.email.weekly_brief_sent + prev.email.game_day_sent + prev.email.welcome_sent : null;
  lines.push(
    `| 4. Email (sent to real accounts) | ${sent}${delta(sent, psent)} | ${psent ?? "n/a"} | ${cur.email.weekly_brief_sent} Tuesday briefs, ${cur.email.game_day_sent} game-day, ${cur.email.welcome_sent} welcome, ${cur.email.failed} failed; ${cur.email.opened != null && cur.email.resend_sent ? `opened ${pct(cur.email.opened, cur.email.resend_sent)}, clicked ${pct(cur.email.clicked ?? 0, cur.email.resend_sent)}` : "opens and clicks not tracked"} |`,
  );
  const cp = cur.paid;
  const pp = prev?.paid ?? null;
  const livePaid = live.paid;
  lines.push(
    cp
      ? `| 5. Paid (paying, trials apart) | ${cp.paying}${delta(cp.paying, pp?.paying ?? null)} | ${pp ? pp.paying : "n/a"} | ${cp.billing_live ? `${cp.trialing} on a free trial, ${cp.new_paid} Pro starts this week. Now: ${livePaid ? payingNowLine({ paying: livePaid.paying, trialing: livePaid.trialing, monthly_revenue_cents: livePaid.monthly_revenue_cents, trial_monthly_cents: livePaid.trial_monthly_cents }) : "not readable from Stripe"}` : "billing off until launch"} |`
      : `| 5. Paid | not readable from Stripe | ${pp ? pp.paying : "n/a"} | Stripe read failed |`,
  );
  lines.push("");
  lines.push("### Where people drop (this week)");
  if (v) {
    lines.push(
      `Visit to form start ${pct(v.form_starts, v.unique_visits)}, form start to submit ${pct(v.submits, v.form_starts)}, submit to account ${pct(v.submit_to_account.accounts, v.submit_to_account.submits)} (${v.submit_to_account.accounts} real accounts from ${v.submit_to_account.submits} submits${v.submit_to_account.internal_excluded ? `; ${v.submit_to_account.internal_excluded} team or test signups excluded` : ""}), account to active next week: ${cur.usage.week2_return ? pct(cur.usage.week2_return.returned, cur.usage.week2_return.cohort) + " (last week's cohort)" : "not tracked yet"}.`,
    );
  } else if (cur.visits_clean === "not_clean") {
    lines.push("This week's visits predate the clean count, so drop-off starts at signup.");
  } else {
    lines.push("Top of funnel is dark until migration 0020 is applied; drop-off starts at signup.");
  }
  lines.push("");
  lines.push(`### Trend (${full.length} full weeks, plus this week so far)`);
  lines.push("| Week | Visits | Signups | Active | Coach Qs | Emails sent | Paid |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const w of f.weeks) {
    const s = w.email.weekly_brief_sent + w.email.game_day_sent + w.email.welcome_sent;
    lines.push(
      `| ${w.week}${w.partial ? " (so far)" : ""} | ${w.visits_clean === "not_clean" ? "not clean" : w.visits ? w.visits.unique_visits : "-"} | ${w.signups.new_accounts} | ${w.usage.active_accounts ?? "-"} | ${w.usage.coach_questions} | ${s} | ${w.paid ? w.paid.paying : "-"} |`,
    );
  }
  if (live && live !== cur) lines.push("");
  lines.push("");
  lines.push("### Gaps in the count");
  for (const n of f.notes) lines.push(`- ${n}`);
  lines.push("");
  lines.push("Counts only. Test, agent and team accounts are excluded (docs/team/FUNNEL.md).");
  return lines.join("\n");
}
