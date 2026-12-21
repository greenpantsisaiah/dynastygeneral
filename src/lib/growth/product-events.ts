/**
 * Product usage events (issue #365, decision #101): did a new account come
 * back? Table `product_events` (migration 0022), written server-side where a
 * page or a Coach reply already knows the signed-in user.
 *
 * Events: home_view (/home render), league_view (league page render),
 * coach_turn (after a Coach reply is returned), email_open_click (a page
 * loaded from an email link tagged `src=email_brief|email_game_day|email_welcome`).
 *
 * Same two rules as the signup funnel (funnel.ts): nothing here may fail or
 * slow a page or a Coach reply (writes never throw, errors are logged with
 * `[product-events]` and dropped, a missing table is silent), and the row
 * carries no email, IP, Sleeper username or chat text.
 *
 * Read side: `summarizeProductEvents` gives activation and week-2 return per
 * signup week and per signup source, shown on /admin/growth and printed by
 * scripts/report-product-events.ts. Pure, so tests share it.
 *
 * Deliberately free of server-only imports; the admin client loads lazily.
 */
import { channelOf, isMissingTableError } from "./funnel";
import { weekLabel, weekStartMs } from "./weekly-funnel";

export const PRODUCT_EVENTS = ["home_view", "league_view", "coach_turn", "email_open_click"] as const;
export type ProductEvent = (typeof PRODUCT_EVENTS)[number];

export const PRODUCT_SOURCES = ["email_brief", "email_game_day", "email_welcome", "direct"] as const;
export type ProductSource = (typeof PRODUCT_SOURCES)[number];
export type EmailSource = Exclude<ProductSource, "direct">;

/** Rows kept this long; the daily growth report purges older ones. */
export const PRODUCT_EVENTS_RETENTION_DAYS = 400;
/** Activation window: a home or league view this soon after signup. */
export const ACTIVATION_HOURS = 24;
/** Week-2 return: any event on days 8 through 14 after signup. */
export const WEEK2_FROM_DAY = 8;
export const WEEK2_TO_DAY = 14;

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAGUE_ID = /^[0-9A-Za-z_-]{1,40}$/;

/** The `src` param an email link carries, or null when it is not an email source. */
export function parseEmailSource(src: unknown): EmailSource | null {
  const v = Array.isArray(src) ? src[0] : src;
  if (typeof v !== "string") return null;
  return v === "email_brief" || v === "email_game_day" || v === "email_welcome" ? v : null;
}

/**
 * The sign-in link for a page an email can land on, keeping the email's
 * `src` so the page records `email_open_click` after sign-in (#365). A
 * signed-out phone is the common email case; dropping `src` at the login
 * redirect undercounts exactly those readers. Only a real email source is
 * carried; anything else is left off.
 */
export function signInHref(next: string, src: unknown): string {
  const source = parseEmailSource(src);
  const target = source && !/[?&]src=/.test(next) ? `${next}${next.includes("?") ? "&" : "?"}src=${source}` : next;
  return `/login?next=${encodeURIComponent(target)}`;
}

export type ProductEventRow = {
  user_id: string | null;
  anon_id: string | null;
  event: ProductEvent;
  league_id: string | null;
  source: ProductSource | null;
};

/** Build a row from untrusted parts. Each field is salvaged on its own; a bad one becomes null. */
export function buildProductEventRow(args: {
  event: ProductEvent;
  userId?: string | null;
  leagueId?: string | null;
  source?: ProductSource | null;
}): ProductEventRow {
  return {
    user_id: args.userId && UUID.test(args.userId) ? args.userId : null,
    anon_id: null,
    event: args.event,
    league_id: args.leagueId && LEAGUE_ID.test(args.leagueId) ? args.leagueId : null,
    source: args.source && (PRODUCT_SOURCES as readonly string[]).includes(args.source) ? args.source : null,
  };
}

type Inserter = {
  from: (table: string) => {
    insert: (rows: ProductEventRow[]) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  };
};

async function defaultClient(): Promise<Inserter> {
  const { getAdminClient } = await import("@/lib/supabase/admin");
  return getAdminClient() as unknown as Inserter;
}

function logErr(tag: string, err: unknown): void {
  try {
    console.error(tag, err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
  } catch {
    // logging must never throw either
  }
}

/**
 * Write rows. NEVER throws and never rejects. A Supabase error logs
 * `[product-events]` (opens an incident); a missing table (migration 0022 not
 * applied yet) is dropped silently. `getClient` is injectable for tests.
 */
export async function recordProductEvents(
  rows: ProductEventRow[],
  getClient: () => Inserter | Promise<Inserter> = defaultClient,
): Promise<void> {
  try {
    const real = rows.filter((r) => r.user_id);
    if (real.length === 0) return;
    const client = await getClient();
    const { error } = await client.from("product_events").insert(real);
    if (error && !isMissingTableError(error)) console.error("[product-events]", error.message);
  } catch (err) {
    if (isMissingTableError(err)) return;
    logErr("[product-events]", err);
  }
}

/**
 * A signed-in page view: the view itself, plus `email_open_click` when the
 * URL came from an email link. Fire-and-forget: returns before the write
 * lands and never throws, so a page render cannot wait on it or fail on it.
 * Signed-out views are not stored (no account to follow), except a
 * welcome-email reader's, whose cookie names the account (#996).
 */
export function recordPageView(args: {
  event: "home_view" | "league_view";
  userId: string | null | undefined;
  leagueId?: string | null;
  src?: unknown;
  enabled?: boolean;
  getClient?: () => Inserter | Promise<Inserter>;
}): void {
  try {
    if (!args.userId || args.enabled === false) return;
    const email = parseEmailSource(args.src);
    const rows = [buildProductEventRow({ event: args.event, userId: args.userId, leagueId: args.leagueId, source: email ?? "direct" })];
    if (email) rows.push(buildProductEventRow({ event: "email_open_click", userId: args.userId, leagueId: args.leagueId, source: email }));
    void recordProductEvents(rows, args.getClient);
  } catch (err) {
    logErr("[product-events]", err);
  }
}

/**
 * An email link landing on a page that is not a home or league view (the
 * Game Day lineup page, Coach): only the `email_open_click` row, and only
 * when the URL carries an email `src=`. Same fire-and-forget contract as
 * `recordPageView`.
 */
export function recordEmailClick(args: {
  userId: string | null | undefined;
  leagueId?: string | null;
  src?: unknown;
  enabled?: boolean;
  getClient?: () => Inserter | Promise<Inserter>;
}): void {
  try {
    if (!args.userId || args.enabled === false) return;
    const email = parseEmailSource(args.src);
    if (!email) return;
    void recordProductEvents([buildProductEventRow({ event: "email_open_click", userId: args.userId, leagueId: args.leagueId, source: email })], args.getClient);
  } catch (err) {
    logErr("[product-events]", err);
  }
}

// ---------------------------------------------------------------- read side

export type ProductEventRead = {
  created_at: string;
  user_id: string | null;
  event: string;
  source: string | null;
};

export type CohortAccount = {
  id: string;
  created_at: string;
  utm_source?: string | null;
  referrer_host?: string | null;
};

export type CohortRow = {
  /** Central Monday of the signup week ("2026-12-07"). */
  week: string;
  week_start_ms: number;
  /** Signup channel: utm_source, else referring site, else direct (channelOf). */
  source: string;
  accounts: number;
  /** A home or league view within ACTIVATION_HOURS of signup. */
  activated: number;
  /** Opened a brief or welcome email link at any time. */
  opened_brief: number;
  /** Any event on days WEEK2_FROM_DAY..WEEK2_TO_DAY after signup. */
  week2_returned: number;
  /** Cohorts younger than WEEK2_TO_DAY days cannot have returned yet. */
  week2_open: boolean;
  coach_users: number;
  email_click_users: number;
};

export type ProductSummary = {
  /** One row per signup week (source "all"), newest first. */
  weeks: CohortRow[];
  /** One row per signup week and source, newest first, most accounts first. */
  bySource: CohortRow[];
};

/**
 * Activation and week-2 return per signup week, and per week and source.
 * Accounts are the caller's real (non-internal) signups; events without a
 * user_id, or for an account not in the list, are ignored. Pure.
 */
export function summarizeProductEvents(
  events: ProductEventRead[],
  accounts: CohortAccount[],
  nowMs: number,
): ProductSummary {
  const byUser = new Map<string, ProductEventRead[]>();
  for (const e of events) {
    if (!e.user_id) continue;
    let list = byUser.get(e.user_id);
    if (!list) byUser.set(e.user_id, (list = []));
    list.push(e);
  }
  const weeks = new Map<string, CohortRow>();
  const bySource = new Map<string, CohortRow>();
  const row = (map: Map<string, CohortRow>, startMs: number, source: string): CohortRow => {
    const key = `${startMs}|${source}`;
    let r = map.get(key);
    if (!r) {
      r = {
        week: weekLabel(startMs),
        week_start_ms: startMs,
        source,
        accounts: 0,
        activated: 0,
        opened_brief: 0,
        week2_returned: 0,
        week2_open: false,
        coach_users: 0,
        email_click_users: 0,
      };
      map.set(key, r);
    }
    return r;
  };
  for (const a of accounts) {
    const signup = Date.parse(a.created_at);
    if (!Number.isFinite(signup)) continue;
    const start = weekStartMs(signup);
    const evs = (byUser.get(a.id) ?? []).map((e) => ({ ...e, t: Date.parse(e.created_at) })).filter((e) => Number.isFinite(e.t));
    const activated = evs.some(
      (e) => (e.event === "home_view" || e.event === "league_view") && e.t >= signup && e.t - signup <= ACTIVATION_HOURS * 3_600_000,
    );
    const w2from = signup + (WEEK2_FROM_DAY - 1) * DAY_MS;
    const w2to = signup + WEEK2_TO_DAY * DAY_MS;
    const returned = evs.some((e) => e.t >= w2from && e.t < w2to);
    const openedBrief = evs.some((e) => e.event === "email_open_click" && (e.source === "email_brief" || e.source === "email_welcome"));
    const coach = evs.some((e) => e.event === "coach_turn");
    const clicked = evs.some((e) => e.event === "email_open_click");
    for (const r of [row(weeks, start, "all"), row(bySource, start, channelOf(a))]) {
      r.accounts += 1;
      if (activated) r.activated += 1;
      if (returned) r.week2_returned += 1;
      if (nowMs < w2to) r.week2_open = true;
      if (openedBrief) r.opened_brief += 1;
      if (coach) r.coach_users += 1;
      if (clicked) r.email_click_users += 1;
    }
  }
  const order = (a: CohortRow, b: CohortRow) => b.week_start_ms - a.week_start_ms || b.accounts - a.accounts || a.source.localeCompare(b.source);
  return { weeks: [...weeks.values()].sort(order), bySource: [...bySource.values()].sort(order) };
}

/** "3 of 5 (60%)"; "0 of 0" when the cohort is empty. */
export function shareLine(n: number, of: number): string {
  return of > 0 ? `${n} of ${of} (${Math.round((n / of) * 100)}%)` : "0 of 0";
}

/**
 * The silent-tracking check (detection for #365): the activity sets saw
 * signed-in accounts load pages in the last day while product_events wrote
 * nothing. `eventsLastDay` is null when the table is missing or unreadable
 * (nothing to compare), which never fires.
 */
export function productEventsSilent(args: { eventsLastDay: number | null; activeLastDay: number }): boolean {
  return args.eventsLastDay === 0 && args.activeLastDay > 0;
}

type Deleter = {
  from: (table: string) => {
    delete: () => { lt: (col: string, v: string) => PromiseLike<{ error: { message: string; code?: string } | null }> };
  };
};

/** Delete rows past PRODUCT_EVENTS_RETENTION_DAYS. Never throws; logs `[product-events:purge]`. */
export async function purgeProductEvents(client: Deleter, nowMs: number): Promise<void> {
  try {
    const cutoff = new Date(nowMs - PRODUCT_EVENTS_RETENTION_DAYS * DAY_MS).toISOString();
    const { error } = await client.from("product_events").delete().lt("created_at", cutoff);
    if (error && !isMissingTableError(error)) console.error("[product-events:purge]", error.message);
  } catch (err) {
    if (!isMissingTableError(err)) logErr("[product-events:purge]", err);
  }
}
