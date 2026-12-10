/**
 * Paid: THE one count of paying and trialing Pro accounts (issue #505).
 *
 * Both growth reports read this module: the daily report
 * (`daily-funnel.ts`, "Paying now") and the weekly funnel
 * (`weekly-funnel.ts`, stage 5). Before it, the daily report counted
 * Stripe subscriptions in a free trial as paying ("Paying now: 2, $28 a
 * month") while the weekly report read the `subscriptions` table and
 * printed "Paid: 0, 3 trialing". One number, two answers.
 *
 * Rules:
 *   - Source is Stripe (the server of record for money), never the
 *     `subscriptions` table: that row is created at signup, so its
 *     `created_at` is the signup time, and it lags webhooks.
 *   - A subscription counts only when its customer email is a real
 *     (non-team, non-test) account. Team / test and unmatched rows are
 *     returned as counts for a note, never silently dropped.
 *   - Paying = `active` or `past_due` (billed; past_due is a failed retry,
 *     still owed). Trialing = `trialing`: in Founder Pro's 14-day free
 *     trial, no money has moved, so it is never "paying" and adds nothing
 *     to monthly revenue. Its would-be revenue is reported on its own line.
 *   - A "start" is a live subscription (paying or trialing) created in the
 *     window: someone who opened Pro that day or week.
 *
 * Pure: no IO. The loader is `loadStripePaid` in `funnel-load.ts`.
 */
/** One Stripe subscription, reduced. */
export type PaidRow = {
  created_ms: number;
  status: string;
  interval: "month" | "year" | null;
  amount_cents: number | null;
  email: string | null;
  /** When the subscription ended (Stripe ended_at / canceled_at), if it has. */
  ended_ms?: number | null;
  /** Live but set to end at the period end. */
  cancel_at_period_end?: boolean;
};

export const PAYING_STATUSES: ReadonlySet<string> = new Set(["active", "past_due"]);
export const TRIAL_STATUSES: ReadonlySet<string> = new Set(["trialing"]);
const LIVE = (s: string) => PAYING_STATUSES.has(s) || TRIAL_STATUSES.has(s);

const norm = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();

export type CustomerPaid = {
  /** Stripe rows whose email is a real account. */
  rows: PaidRow[];
  /** Live (paying or trialing) rows on team / test accounts. */
  internal: number;
  /** Live rows whose email matches no account. */
  unmatched: number;
};

/** Keep only Stripe rows owned by a real account; count the rest. */
export function customerPaidRows(
  paid: readonly PaidRow[],
  /** Real (non-team, non-test) accounts. */
  realUsers: ReadonlyArray<{ email: string | null }>,
  /** The funnel's test-account rule (`isInternalAccount` with the exclusion list). */
  isInternal: (email: string) => boolean,
): CustomerPaid {
  const realEmails = new Set(realUsers.map((u) => norm(u.email)).filter(Boolean));
  const rows: PaidRow[] = [];
  let internal = 0;
  let unmatched = 0;
  for (const p of paid) {
    if (realEmails.has(norm(p.email))) rows.push(p);
    else if (!LIVE(p.status)) continue;
    else if (p.email != null && isInternal(p.email)) internal++;
    else unmatched++;
  }
  return { rows, internal, unmatched };
}

/** Monthly revenue of one row in cents: a yearly plan counts a twelfth. */
export function monthlyCents(p: PaidRow): number {
  if (p.amount_cents == null) return 0;
  return p.interval === "year" ? Math.round(p.amount_cents / 12) : p.amount_cents;
}

export type PaidSummary = {
  paying: number;
  trialing: number;
  /** From paying subscriptions only. */
  monthly_revenue_cents: number;
  /** What the trials add a month if every one converts. */
  trial_monthly_cents: number;
};

/**
 * Paying and trialing counts among `rows` (already customer-filtered),
 * optionally only subscriptions created before `beforeMs` (a past week's
 * end; status is today's, the same approximation for every week).
 */
export function summarizePaid(rows: readonly PaidRow[], beforeMs = Infinity): PaidSummary {
  const out: PaidSummary = { paying: 0, trialing: 0, monthly_revenue_cents: 0, trial_monthly_cents: 0 };
  for (const p of rows) {
    if (!(p.created_ms < beforeMs)) continue;
    if (PAYING_STATUSES.has(p.status)) {
      out.paying++;
      out.monthly_revenue_cents += monthlyCents(p);
    } else if (TRIAL_STATUSES.has(p.status)) {
      out.trialing++;
      out.trial_monthly_cents += monthlyCents(p);
    }
  }
  return out;
}

export type PaidStarts = { started: number; monthly: number; yearly: number };

/** Live subscriptions (paying or trialing) created in [start, end). */
export function paidStarts(rows: readonly PaidRow[], w: { start: number; end: number }): PaidStarts {
  const s = rows.filter((p) => LIVE(p.status) && Number.isFinite(p.created_ms) && p.created_ms >= w.start && p.created_ms < w.end);
  return {
    started: s.length,
    monthly: s.filter((p) => p.interval === "month").length,
    yearly: s.filter((p) => p.interval === "year").length,
  };
}

/** "$28" or "$17.50": whole dollars when even. */
export function dollarsOf(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** The one sentence both reports print for paid right now. */
export function payingNowLine(s: PaidSummary): string {
  const trial = s.trialing
    ? `; ${s.trialing} on a free trial (${dollarsOf(s.trial_monthly_cents)} a month more if ${s.trialing === 1 ? "it converts" : "they convert"})`
    : "";
  return `${s.paying} paying, ${dollarsOf(s.monthly_revenue_cents)} a month${trial}`;
}
