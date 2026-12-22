/**
 * Row loaders for the growth funnel (weekly and daily). Server-only:
 * service-role Supabase, Upstash, Resend and Stripe reads. The pure
 * counting lives in weekly-funnel.ts / daily-funnel.ts; this file only
 * fetches. Every external read degrades to null (named as a gap in the
 * report) instead of failing the whole count.
 */
import { getAdminClient } from "@/lib/supabase/admin";
import { isMissingTableError, isSchemaBehindError } from "@/lib/growth/funnel";
import { getStripe } from "@/lib/stripe/client";
import type { CheckoutRow, ResendRow } from "./daily-funnel";
import type { PaidRow } from "./paid";
import type { ProductEventRead } from "./product-events";
import type { CoachMessage, EmailSendRow, FunnelEventRow, FunnelUser } from "./weekly-funnel";

const PAGE = 1000;
const MAX_ROWS = 100_000;

export function logFunnelErr(tag: string, err: unknown): void {
  console.error(tag, err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
}

type Admin = ReturnType<typeof getAdminClient>;

/** Page through a select until it runs dry. Returns null on a missing table. */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[] | null> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) {
      if (isMissingTableError(error)) return null;
      throw error instanceof Error ? error : new Error((error as { message?: string }).message ?? "query failed");
    }
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

export async function loadUsers(admin: Admin): Promise<FunnelUser[]> {
  const users: FunnelUser[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      const meta = (u.user_metadata ?? {}) as { signup_source?: string };
      const team = (u.app_metadata as { dg_team?: boolean } | undefined)?.dg_team === true;
      users.push({ id: u.id, email: u.email ?? null, created_at: u.created_at, signup_source: meta.signup_source ?? null, team });
    }
    if (data.users.length < PAGE) break;
  }
  const profiles =
    (await fetchAll<{ id: string; sleeper_username: string | null }>((a, b) =>
      admin.from("profiles").select("id, sleeper_username").range(a, b),
    )) ?? [];
  const withSleeper = new Set(profiles.filter((p) => p.sleeper_username).map((p) => p.id));
  for (const u of users) u.has_sleeper = withSleeper.has(u.id);
  return users;
}

const EVENT_COLUMNS = "created_at, event, outcome, visit_id, utm_campaign, utm_content";

/**
 * Funnel rows since `since`, with the newest columns the database has: the
 * dynasty tag (migration 0026), the device columns (0023), then neither. A
 * missing column reads as untagged or 0 rather than failing the whole count.
 */
export async function loadEvents(admin: Admin, since: string) {
  const read = (cols: string) =>
    fetchAll<FunnelEventRow>((a, b) =>
      admin.from("funnel_events").select(cols).gte("created_at", since).order("created_at").range(a, b),
    );
  for (const cols of [`${EVENT_COLUMNS}, device, in_app, dynasty`, `${EVENT_COLUMNS}, device, in_app`]) {
    try {
      return await read(cols);
    } catch (err) {
      if (!isSchemaBehindError(err)) throw err;
    }
  }
  return read(EVENT_COLUMNS);
}

export function loadCoach(admin: Admin, since: string) {
  return fetchAll<CoachMessage>((a, b) =>
    admin.from("chat_history").select("user_id, created_at").eq("role", "user").gte("created_at", since).order("created_at").range(a, b),
  );
}

export function loadSends(admin: Admin, since: string) {
  return fetchAll<EmailSendRow>((a, b) =>
    admin.from("notifications").select("user_id, kind, status, sent_at").gte("sent_at", since).order("sent_at").range(a, b),
  );
}

/**
 * Arrivals from email links on our own pages (`product_events`
 * email_open_click, issue #635). null when the table is missing.
 */
export function loadEmailClicks(admin: Admin, since: string) {
  return fetchAll<ProductEventRead>((a, b) =>
    admin
      .from("product_events")
      .select("created_at, user_id, event, source")
      .eq("event", "email_open_click")
      .gte("created_at", since)
      .order("created_at")
      .range(a, b),
  );
}

/**
 * Coach turns the route logged (`product_events` coach_turn, every account):
 * the cross-check on chat_history in the daily report. null when unreadable.
 */
export function loadCoachTurns(admin: Admin, since: string) {
  return fetchAll<ProductEventRead>((a, b) =>
    admin
      .from("product_events")
      .select("created_at, user_id, event, source")
      .eq("event", "coach_turn")
      .gte("created_at", since)
      .order("created_at")
      .range(a, b),
  );
}

/** Resend's email list back to `sinceMs` (last_event = delivered / opened / clicked / bounced). */
export async function loadResendEmails(sinceMs: number): Promise<ResendRow[] | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  const { parseResendTime } = await import("./daily-funnel");
  const out: ResendRow[] = [];
  let after: string | null = null;
  try {
    for (let i = 0; i < 50; i++) {
      const url = new URL("https://api.resend.com/emails");
      url.searchParams.set("limit", "100");
      if (after) url.searchParams.set("after", after);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
      if (!res.ok) {
        console.error("[ops:funnel:resend]", res.status, (await res.text()).slice(0, 300));
        return null;
      }
      const body = (await res.json()) as {
        data?: Array<{ id: string; to?: string[] | string; created_at: string; last_event?: string | null }>;
        has_more?: boolean;
      };
      const data = body.data ?? [];
      let older = false;
      for (const e of data) {
        const t = parseResendTime(e.created_at);
        if (t < sinceMs) {
          older = true;
          continue;
        }
        out.push({ created_at: new Date(t).toISOString(), to: Array.isArray(e.to) ? e.to : e.to ? [e.to] : [], last_event: e.last_event ?? null });
      }
      if (!body.has_more || older || data.length === 0) break;
      after = data[data.length - 1].id;
    }
  } catch (err) {
    logFunnelErr("[ops:funnel:resend]", err);
    return null;
  }
  return out;
}

/** Every Stripe subscription, reduced: the one paid source both funnel reports count through `paid.ts`. */
export async function loadStripePaid(): Promise<PaidRow[] | null> {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  try {
    const stripe = getStripe();
    const rows: PaidRow[] = [];
    for await (const s of stripe.subscriptions.list({ status: "all", limit: 100, expand: ["data.customer"] })) {
      const item = s.items.data[0];
      const price = item?.price;
      const cust = s.customer;
      const email = typeof cust === "object" && cust && !("deleted" in cust && cust.deleted) ? (cust as { email?: string | null }).email ?? null : null;
      rows.push({
        created_ms: s.created * 1000,
        status: s.status,
        interval: price?.recurring?.interval === "year" ? "year" : price?.recurring?.interval === "month" ? "month" : null,
        amount_cents: price?.unit_amount ?? null,
        email,
        ended_ms: s.ended_at ? s.ended_at * 1000 : s.canceled_at && s.status === "canceled" ? s.canceled_at * 1000 : null,
        cancel_at_period_end: s.cancel_at_period_end === true,
      });
      if (rows.length >= 5000) break;
    }
    return rows;
  } catch (err) {
    logFunnelErr("[ops:funnel:stripe]", err);
    return null;
  }
}

/** Stripe Checkout sessions opened since `sinceMs` (opened vs paid = checkout conversion). */
export async function loadStripeCheckouts(sinceMs: number): Promise<CheckoutRow[] | null> {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  try {
    const stripe = getStripe();
    const rows: CheckoutRow[] = [];
    for await (const c of stripe.checkout.sessions.list({ created: { gte: Math.floor(sinceMs / 1000) }, limit: 100 })) {
      rows.push({
        created_ms: c.created * 1000,
        status: c.status ?? null,
        paid: c.payment_status === "paid" || c.status === "complete",
        email: c.customer_details?.email ?? c.customer_email ?? null,
      });
      if (rows.length >= 5000) break;
    }
    return rows;
  } catch (err) {
    logFunnelErr("[ops:funnel:stripe-checkout]", err);
    return null;
  }
}

/**
 * Real accounts created since `sinceMs`, each with its Sleeper league kinds
 * this season and its product events (the "Who signed up" read,
 * `signup-cohort.ts`). Internal accounts are dropped through the same
 * `isInternalAccount` filter as every report. A failed Sleeper read leaves
 * that account's leagues null (printed as "not read"), never 0.
 */
export async function loadSignupCohort(admin: Admin, args: { sinceMs: number; excluded: ReadonlySet<string> }) {
  const { isInternalAccount } = await import("./weekly-funnel");
  const { parseSignupSource } = await import("./signup-source");
  const { getNflState, getUserByUsername, getLeaguesForUser } = await import("@/lib/sleeper/client");
  const { leagueKind } = await import("@/lib/email/build-brief");
  const since = new Date(args.sinceMs).toISOString();

  const fresh: Array<{ id: string; created_at: string; signup_utm: ReturnType<typeof parseSignupSource> }> = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      if (u.created_at < since) continue;
      if ((u.app_metadata as { dg_team?: boolean } | undefined)?.dg_team === true) continue;
      if (isInternalAccount(u.email, args.excluded)) continue;
      const meta = (u.user_metadata ?? {}) as { signup_utm?: unknown };
      fresh.push({ id: u.id, created_at: u.created_at, signup_utm: parseSignupSource(meta.signup_utm) });
    }
    if (data.users.length < PAGE) break;
  }
  if (!fresh.length) return [];
  const ids = fresh.map((u) => u.id);

  const profiles =
    (await fetchAll<{ id: string; sleeper_user_id: string | null; sleeper_username: string | null }>((a, b) =>
      admin.from("profiles").select("id, sleeper_user_id, sleeper_username").in("id", ids).range(a, b),
    )) ?? [];
  const events =
    (await fetchAll<{ user_id: string; created_at: string; event: string }>((a, b) =>
      admin.from("product_events").select("user_id, created_at, event").in("user_id", ids).gte("created_at", since).order("created_at").range(a, b),
    ).catch((err) => (logFunnelErr("[ops:cohort:events]", err), null))) ?? [];
  const profileOf = new Map(profiles.map((p) => [p.id, p]));

  const state = await getNflState().catch(() => null);
  const season = state?.season ?? String(new Date().getUTCFullYear());
  const leaguesOf = async (id: string) => {
    const p = profileOf.get(id);
    if (!p || (!p.sleeper_user_id && !p.sleeper_username)) return null;
    try {
      const uid = p.sleeper_user_id ?? (await getUserByUsername(p.sleeper_username!))?.user_id ?? null;
      if (!uid) return [];
      return (await getLeaguesForUser(uid, season)).map(leagueKind);
    } catch (err) {
      logFunnelErr("[ops:cohort:sleeper]", err);
      return null;
    }
  };
  const out: import("./signup-cohort").CohortAccount[] = [];
  // Five Sleeper reads at a time: a new-signup window is tens of accounts.
  for (let i = 0; i < fresh.length; i += 5) {
    const chunk = fresh.slice(i, i + 5);
    const leagues = await Promise.all(chunk.map((u) => leaguesOf(u.id)));
    chunk.forEach((u, j) =>
      out.push({
        created_at: u.created_at,
        signup_utm: u.signup_utm,
        leagues: leagues[j],
        events: events.filter((e) => e.user_id === u.id).map(({ created_at, event }) => ({ created_at, event })),
      }),
    );
  }
  return out;
}
