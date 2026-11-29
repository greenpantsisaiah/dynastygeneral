/**
 * First-party signup funnel (issue #231).
 *
 * Events: landing_view, signup_form_start, signup_submit (client, via
 * POST /api/funnel) and signup_result (server, inside /api/brief-signup).
 * Stored in `funnel_events` (migration 0020), read at /admin/growth.
 *
 * Two rules: nothing here may fail or slow a signup (writes are
 * fire-and-forget and swallow errors after logging message + stack), and
 * untrusted input is salvaged per field (a bad visit id drops that field,
 * never the event).
 *
 * Deliberately free of server-only imports so tests can load it; the admin
 * client is loaded lazily inside recordFunnelEvent.
 */
import { parseSignupSource, type SignupSource } from "./signup-source";

export const FUNNEL_EVENTS = [
  "landing_view",
  "signup_form_start",
  "signup_submit",
  "signup_result",
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

/** Events the browser may send. signup_result is server-only. */
export const CLIENT_FUNNEL_EVENTS: readonly FunnelEvent[] = [
  "landing_view",
  "signup_form_start",
  "signup_submit",
];

export const FUNNEL_OUTCOMES = [
  "ok",
  "bad_username",
  "rate_limited",
  "invalid",
  "sleeper_down",
  "server_error",
  "existing",
] as const;
export type FunnelOutcome = (typeof FUNNEL_OUTCOMES)[number];

/** The /api/brief-signup branches, named once. */
export type SignupBranch =
  | "created"
  | "existing"
  | "rate_limited"
  | "unreadable_body"
  | "invalid_email"
  | "invalid_username"
  | "username_not_found"
  | "sleeper_down"
  | "offline"
  | "create_failed";

/** Map a signup branch to its stored outcome. One mapping, tested. */
export function outcomeForBranch(branch: SignupBranch): FunnelOutcome {
  switch (branch) {
    case "created":
      return "ok";
    case "existing":
      return "existing";
    case "rate_limited":
      return "rate_limited";
    case "unreadable_body":
    case "invalid_email":
    case "invalid_username":
      return "invalid";
    case "username_not_found":
      return "bad_username";
    case "sleeper_down":
      return "sleeper_down";
    case "offline":
    case "create_failed":
      return "server_error";
  }
}

export type FunnelRow = {
  event: FunnelEvent;
  outcome: FunnelOutcome | null;
  visit_id: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  ref: string | null;
  referrer_host: string | null;
};

const VISIT_ID = /^[a-zA-Z0-9_-]{8,64}$/;

/** Anonymous visit id, or null when the value is unusable. */
export function parseVisitId(input: unknown): string | null {
  return typeof input === "string" && VISIT_ID.test(input) ? input : null;
}

export function buildFunnelRow(args: {
  event: FunnelEvent;
  outcome?: FunnelOutcome | null;
  visitId?: unknown;
  source?: unknown;
}): FunnelRow {
  const src: SignupSource | null = parseSignupSource(args.source);
  return {
    event: args.event,
    outcome: args.outcome ?? null,
    visit_id: parseVisitId(args.visitId),
    utm_source: src?.utm_source ?? null,
    utm_medium: src?.utm_medium ?? null,
    utm_campaign: src?.utm_campaign ?? null,
    utm_content: src?.utm_content ?? null,
    ref: src?.ref ?? null,
    referrer_host: src?.referrer_host ?? null,
  };
}

/** Parse a client POST body. Null only when the event itself is unusable. */
export function parseClientFunnelEvent(json: unknown): FunnelRow | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const b = json as Record<string, unknown>;
  const event = CLIENT_FUNNEL_EVENTS.find((e) => e === b.event);
  if (!event) return null;
  return buildFunnelRow({ event, visitId: b.visit_id, source: b.source });
}

/**
 * True when Supabase says the table does not exist yet: Postgres 42P01
 * (undefined_table), PostgREST PGRST205 (table not in the schema cache), or
 * the matching message. The funnel ships before migration 0020 is applied to
 * production, so this state is expected and must stay silent: no throw, no
 * console.error (which the incident log and the post-deploy tripwire count).
 */
export function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === "42P01" || e.code === "PGRST205") return true;
  const m = typeof e.message === "string" ? e.message : "";
  return /could not find the table/i.test(m) || /relation ["']?(public\.)?funnel_events["']? does not exist/i.test(m);
}

type Inserter = {
  from: (table: string) => {
    insert: (row: FunnelRow) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  };
};

async function defaultClient(): Promise<Inserter> {
  const { getAdminClient } = await import("@/lib/supabase/admin");
  return getAdminClient() as unknown as Inserter;
}

/**
 * Write one event. NEVER throws and never rejects: a missing config, a
 * Supabase error is logged and dropped; a missing
 * table (migration 0020 not applied yet) is dropped silently. Callers may `void` it or await it; neither can fail a signup.
 * `getClient` is injectable for tests.
 */
export async function recordFunnelEvent(
  row: FunnelRow,
  getClient: () => Inserter | Promise<Inserter> = defaultClient,
): Promise<void> {
  try {
    const client = await getClient();
    const { error } = await client.from("funnel_events").insert(row);
    if (error && !isMissingTableError(error)) console.error("[funnel:insert]", error.message);
  } catch (err) {
    if (isMissingTableError(err)) return;
    console.error(
      "[funnel:record]",
      err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err),
    );
  }
}

// ---------------------------------------------------------------- admin

export type FunnelSummaryRow = {
  day: string;
  channel: string;
  visits: number;
  form_starts: number;
  submits: number;
  results: Record<FunnelOutcome, number>;
  accounts: number;
};

export type AccountSource = {
  created_at: string;
  utm_source?: string | null;
  referrer_host?: string | null;
};

type SummaryEvent = {
  created_at: string;
  event: FunnelEvent;
  outcome: FunnelOutcome | null;
  visit_id: string | null;
  utm_source: string | null;
  referrer_host: string | null;
};

/** Channel label: utm_source, else referrer host, else "direct". */
export function channelOf(s: {
  utm_source?: string | null;
  referrer_host?: string | null;
}): string {
  return s.utm_source || s.referrer_host || "direct";
}

function emptyResults(): Record<FunnelOutcome, number> {
  return Object.fromEntries(FUNNEL_OUTCOMES.map((o) => [o, 0])) as Record<FunnelOutcome, number>;
}

/**
 * Per day and channel: unique visits (distinct visit ids; rows without an
 * id count each), form starts, submits, results by outcome, and accounts.
 * Pure, so the admin page and tests share it.
 */
export function summarizeFunnel(
  events: SummaryEvent[],
  accounts: AccountSource[],
): FunnelSummaryRow[] {
  type Acc = FunnelSummaryRow & { seen: Record<string, Set<string>> };
  const map = new Map<string, Acc>();
  const get = (iso: string, channel: string): Acc => {
    const day = iso.slice(0, 10);
    const key = `${day}|${channel}`;
    let r = map.get(key);
    if (!r) {
      r = {
        day,
        channel,
        visits: 0,
        form_starts: 0,
        submits: 0,
        results: emptyResults(),
        accounts: 0,
        seen: {
          landing_view: new Set(),
          signup_form_start: new Set(),
          signup_submit: new Set(),
        },
      };
      map.set(key, r);
    }
    return r;
  };
  let anon = 0;
  for (const e of events) {
    const r = get(e.created_at, channelOf(e));
    if (e.event === "signup_result") {
      if (e.outcome) r.results[e.outcome] += 1;
      continue;
    }
    const id = e.visit_id ?? `anon-${anon++}`;
    const seen = r.seen[e.event];
    if (seen.has(id)) continue;
    seen.add(id);
    if (e.event === "landing_view") r.visits += 1;
    else if (e.event === "signup_form_start") r.form_starts += 1;
    else r.submits += 1;
  }
  for (const a of accounts) get(a.created_at, channelOf(a)).accounts += 1;
  return [...map.values()]
    .map((r) => ({
      day: r.day,
      channel: r.channel,
      visits: r.visits,
      form_starts: r.form_starts,
      submits: r.submits,
      results: r.results,
      accounts: r.accounts,
    }))
    .sort((a, b) => (a.day === b.day ? b.visits - a.visits : a.day < b.day ? 1 : -1));
}
