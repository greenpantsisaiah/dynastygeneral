/**
 * Money alerts: email the founder the moment a paying customer starts,
 * sets a cancel, cancels, or misses a payment. Fired from the Stripe
 * webhook (src/app/api/stripe/webhook/route.ts), so it does not wait on
 * the daily report.
 *
 * Isaiah 2026-12-08: two customers had been paying for over a week and he
 * learned it from a line in a report. Every change to who pays reaches him
 * the same day, with who it is, the plan and price, the start date and any
 * note they left in the app.
 *
 * Recipients: MONEY_ALERT_TO (comma list), else FEEDBACK_NOTIFY_TO, else the
 * first ADMIN_EMAILS entry, else the founder fallback the feedback email
 * uses. Never throws; a failed send logs [stripe:money-alert] (opens an
 * incident).
 */
import { countNoun } from "@/lib/voice/count-noun";

export type MoneyKind = "new_paid" | "day_pass" | "cancel_scheduled" | "cancel_undone" | "payment_failed" | "ended";

export type MoneyEvent = {
  kind: MoneyKind;
  amount_cents: number | null;
  interval: "month" | "year" | null;
  /** Subscription (or checkout) start, ms. */
  started_ms: number | null;
  /** When paid access ends, for a scheduled cancel, ms. */
  ends_ms: number | null;
  customer_id: string | null;
  email: string | null;
  user_id: string | null;
};

export type MoneyContext = {
  email: string | null;
  sleeper: string | null;
  account_since: string | null;
  feedback: { count: number; latest: string | null };
  /** A team or test account (Isaiah, Minhaj, agents): alerted, labeled, not counted. */
  team?: boolean;
};

type StripeishEvent = {
  type: string;
  data: { object: unknown; previous_attributes?: Record<string, unknown> | null };
};

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function planOf(sub: Obj): { amount_cents: number | null; interval: "month" | "year" | null } {
  const items = (sub.items as Obj | undefined)?.data as Obj[] | undefined;
  const price = items?.[0]?.price as Obj | undefined;
  const recurring = price?.recurring as Obj | undefined;
  const iv = recurring?.interval;
  return { amount_cents: num(price?.unit_amount), interval: iv === "year" ? "year" : iv === "month" ? "month" : null };
}

/**
 * The money change a Stripe event carries, or null when it carries none.
 * Pure, so the mapping is tested without Stripe.
 */
export function moneyEventFrom(event: StripeishEvent): MoneyEvent | null {
  const o = (event.data.object ?? {}) as Obj;
  const prev = event.data.previous_attributes ?? {};
  const customer = str(o.customer);
  if (event.type === "checkout.session.completed") {
    const details = (o.customer_details ?? {}) as Obj;
    const base = {
      amount_cents: num(o.amount_total),
      interval: null,
      started_ms: num(o.created) != null ? num(o.created)! * 1000 : null,
      ends_ms: null,
      customer_id: customer,
      email: str(details.email) ?? str(o.customer_email),
      user_id: str(o.client_reference_id),
    };
    if (o.mode === "payment") return { kind: "day_pass", ...base };
    if (o.mode === "subscription") return { kind: "new_paid", ...base };
    return null;
  }
  if (!event.type.startsWith("customer.subscription.")) return null;
  const meta = (o.metadata ?? {}) as Obj;
  const base = {
    ...planOf(o),
    started_ms: num(o.start_date) != null ? num(o.start_date)! * 1000 : num(o.created) != null ? num(o.created)! * 1000 : null,
    ends_ms: num(o.cancel_at) != null ? num(o.cancel_at)! * 1000 : num(o.current_period_end) != null ? num(o.current_period_end)! * 1000 : null,
    customer_id: customer,
    email: null,
    user_id: str(meta.user_id),
  };
  if (event.type === "customer.subscription.deleted") return { kind: "ended", ...base, ends_ms: null };
  if (event.type !== "customer.subscription.updated") return null;
  if ("cancel_at_period_end" in prev || "cancel_at" in prev) {
    const nowEnding = o.cancel_at_period_end === true || num(o.cancel_at) != null;
    const wasEnding = prev.cancel_at_period_end === true || num(prev.cancel_at) != null;
    if (nowEnding && !wasEnding) return { kind: "cancel_scheduled", ...base };
    if (!nowEnding && wasEnding) return { kind: "cancel_undone", ...base, ends_ms: null };
  }
  if ("status" in prev && o.status !== prev.status && (o.status === "past_due" || o.status === "unpaid")) {
    return { kind: "payment_failed", ...base, ends_ms: null };
  }
  return null;
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });

function planText(ev: MoneyEvent): string {
  if (ev.amount_cents == null) return "unknown price";
  if (ev.kind === "day_pass") return `${dollars(ev.amount_cents)} Day Pass`;
  return ev.interval ? `${dollars(ev.amount_cents)} a ${ev.interval}` : dollars(ev.amount_cents);
}

const HEAD: Record<MoneyKind, string> = {
  new_paid: "New paying customer",
  day_pass: "Day Pass bought",
  cancel_scheduled: "A customer set their plan to cancel",
  cancel_undone: "A customer took back their cancel",
  payment_failed: "A customer's payment failed",
  ended: "A paid plan ended",
};

/** Subject and body. Voice A, no em dashes, leads with the change. */
export function renderMoneyAlert(ev: MoneyEvent, ctx: MoneyContext, appUrl: string): { subject: string; text: string } {
  const who = ctx.email ?? ev.email ?? "unknown email";
  const subject = `${ctx.team ? "Team test: " : ""}${HEAD[ev.kind]}: ${who}, ${planText(ev)}`;
  const lines = [
    `${HEAD[ev.kind]}.`,
    ctx.team ? "This is a team or test account, so the reports do not count it as a customer." : null,
    "",
    `Who: ${who}${ctx.sleeper ? ` (Sleeper ${ctx.sleeper})` : ""}`,
    `Plan: ${planText(ev)}`,
    ev.started_ms != null ? `Paying since: ${day(ev.started_ms)}` : null,
    ev.kind === "cancel_scheduled" && ev.ends_ms != null ? `Paid access ends: ${day(ev.ends_ms)}` : null,
    ctx.account_since ? `Account since: ${day(Date.parse(ctx.account_since))}` : null,
    ctx.feedback.count
      ? `Feedback in the app: ${countNoun(ctx.feedback.count, "note")}. Latest: "${ctx.feedback.latest ?? ""}"`
      : "Feedback in the app: none yet. Stripe checkout has no comment box, so a reply to our emails is the other place a note would land.",
    "",
    `Everyone paying: ${appUrl}/admin/growth (Paying customers).`,
  ];
  return { subject, text: lines.filter((l): l is string => l != null).join("\n") };
}

const FALLBACK_RECIPIENT = "isaiah@greenpantsstudio.com";

export function moneyAlertRecipients(env: NodeJS.ProcessEnv = process.env): string[] {
  for (const key of ["MONEY_ALERT_TO", "FEEDBACK_NOTIFY_TO"]) {
    const list = (env[key] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (list.length) return list;
  }
  const admin = (env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean)[0];
  return [admin ?? FALLBACK_RECIPIENT];
}

/** Send the alert. Never throws. */
export async function sendMoneyAlert(ev: MoneyEvent, ctx: MoneyContext, appUrl: string): Promise<void> {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      console.error("[stripe:money-alert]", "RESEND_API_KEY missing; alert not sent", ev.kind);
      return;
    }
    const { subject, text } = renderMoneyAlert(ev, ctx, appUrl);
    const { Resend } = await import("resend");
    const { error } = await new Resend(apiKey).emails.send({
      from: process.env.EMAIL_FROM ?? "alerts@dynastygeneral.app",
      to: moneyAlertRecipients(),
      subject,
      text,
    });
    if (error) console.error("[stripe:money-alert]", ev.kind, error.message ?? "resend_error");
  } catch (err) {
    console.error("[stripe:money-alert]", ev.kind, err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
  }
}
