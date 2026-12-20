/**
 * First-party signup funnel (issue #231).
 *
 * Events: landing_view, landing_engaged, lookup_click, signup_form_start,
 * signup_submit, scout_submit, scout_result_view (client, via POST
 * /api/funnel) and signup_result (server, inside /api/brief-signup). Stored
 * in `funnel_events` (migration 0020; 0023 adds the engaged and lookup events
 * plus a coarse device class; 0025 adds the two scout steps, #778), read at
 * /admin/growth and in the daily report.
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
export { FUNNEL_CLEAN_SINCE, FUNNEL_CLEAN_SINCE_MS, cleanFunnelEvents } from "./clean-since";

export const FUNNEL_EVENTS = [
  "landing_view",
  "landing_engaged",
  "lookup_click",
  "signup_form_start",
  "signup_submit",
  "signup_result",
  "scout_submit",
  "scout_result_view",
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

/** Events the browser may send. signup_result is server-only. */
export const CLIENT_FUNNEL_EVENTS: readonly FunnelEvent[] = [
  "landing_view",
  "landing_engaged",
  "lookup_click",
  "signup_form_start",
  "signup_submit",
  "scout_submit",
  "scout_result_view",
];

export { ENGAGED_SECONDS } from "./funnel-constants";

/** Coarse device class from the user agent (the agent itself is never stored). */
export type DeviceClass = "phone" | "tablet" | "desktop";

/** In-app browsers (Facebook, Instagram, TikTok, Snapchat, Reddit, X, LINE). */
const IN_APP_UA = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|musical_ly|TikTok|BytedanceWebview|Snapchat|Reddit|Twitter|Line\//i;

/**
 * Phone, tablet or desktop, plus whether the page opened inside a social
 * app's browser. Null device when there is no user agent. Pure.
 */
export function deviceOf(userAgent: string | null | undefined): { device: DeviceClass | null; in_app: boolean | null } {
  const ua = userAgent ?? "";
  if (!ua) return { device: null, in_app: null };
  const in_app = IN_APP_UA.test(ua);
  let device: DeviceClass = "desktop";
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) device = "tablet";
  else if (/Mobi|iPhone|iPod|Android/i.test(ua)) device = "phone";
  return { device, in_app };
}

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
  /** Coarse device class (migration 0023); absent on server-written rows. */
  device?: DeviceClass | null;
  /** Opened inside a social app's browser (migration 0023). */
  in_app?: boolean | null;
  /**
   * scout_result_view only (migration 0026): the scouted username has at
   * least one dynasty or keeper league on Sleeper. One yes/no, never the
   * username or the league. Lets the ad read count real dynasty players.
   */
  dynasty?: boolean | null;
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
  /** Raw user agent; only its device class is kept. */
  userAgent?: string | null;
  /** scout_result_view only: the username has a dynasty or keeper league. */
  dynasty?: unknown;
}): FunnelRow {
  const src: SignupSource | null = parseSignupSource(args.source);
  const dev = args.userAgent !== undefined ? deviceOf(args.userAgent) : null;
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
    ...(dev ? { device: dev.device, in_app: dev.in_app } : {}),
    ...(args.event === "scout_result_view" && typeof args.dynasty === "boolean" ? { dynasty: args.dynasty } : {}),
  };
}

/**
 * User agents that are never a person: headless browsers (Playwright,
 * Puppeteer, our own journeys, design-qa and council renders), link
 * previewers and ad-review crawlers that run the page's script.
 */
const AUTOMATED_UA =
  /HeadlessChrome|Playwright|Puppeteer|Lighthouse|Googlebot|bingbot|Applebot|Twitterbot|Slackbot|Discordbot|LinkedInBot|DuckDuckBot|YandexBot|Bytespider|AdsBot|Google-InspectionTool|facebookexternalhit|meta-externalagent|Facebot|crawler|spider|vercel-screenshot/i;

/**
 * True when a beacon came from automation, not a visitor (2026-12-11): the
 * page says so (`automated`, from `navigator.webdriver`, which every
 * Playwright, Puppeteer and Selenium browser sets) or the user agent is a
 * known non-person. Our own journey runs opened the four message-test arm
 * URLs on every preview build, so arm D showed 55 "visits" while Meta had
 * delivered its ad 0 times, and every arm read 0 form starts. Pure.
 */
export function isAutomatedVisit(args: { automated?: unknown; userAgent?: string | null }): boolean {
  if (args.automated === true) return true;
  const ua = args.userAgent ?? "";
  return AUTOMATED_UA.test(ua);
}

/**
 * Parse a client POST body. Null when the event itself is unusable, or when
 * the beacon came from automation (`isAutomatedVisit`): a test run is never
 * a visit, a form start or a submit.
 */
export function parseClientFunnelEvent(json: unknown, userAgent?: string | null): FunnelRow | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const b = json as Record<string, unknown>;
  const event = CLIENT_FUNNEL_EVENTS.find((e) => e === b.event);
  if (!event) return null;
  if (isAutomatedVisit({ automated: b.automated, userAgent })) return null;
  return buildFunnelRow({ event, visitId: b.visit_id, source: b.source, userAgent: userAgent ?? null, dynasty: b.dynasty });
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

/**
 * True when the database is older than this code: a column it does not have
 * yet (Postgres 42703, PostgREST PGRST204) or an event name its check
 * constraint does not allow yet (23514). Expected for the minutes between a
 * deploy and migration 0023 applying, so it stays silent.
 */
export function isSchemaBehindError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === "42703" || e.code === "PGRST204" || e.code === "23514") return true;
  const m = typeof e.message === "string" ? e.message : "";
  return /column .* does not exist|could not find the '.*' column|violates check constraint/i.test(m);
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
    let { error } = await client.from("funnel_events").insert(row);
    // Database older than this code (migration 0023 not applied yet): keep
    // the row without the new fields; a new event name is dropped quietly.
    // Migration 0026 not applied yet: drop the dynasty tag first, keep the row.
    if (error && isSchemaBehindError(error) && "dynasty" in row) {
      const { dynasty: _y, ...noTag } = row;
      void _y;
      row = noTag;
      ({ error } = await client.from("funnel_events").insert(row));
    }
    if (error && isSchemaBehindError(error) && ("device" in row || "in_app" in row)) {
      const { device: _d, in_app: _i, ...legacy } = row;
      void _d;
      void _i;
      ({ error } = await client.from("funnel_events").insert(legacy));
    }
    if (error && !isMissingTableError(error) && !isSchemaBehindError(error)) console.error("[funnel:insert]", error.message);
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

/** One funnel's step counts. */
export type FunnelTally = {
  visits: number;
  /** Visits that stayed ENGAGED_SECONDS with the page visible, or scrolled past the first screen. */
  engaged: number;
  /** Visits that tapped "Look up your leagues without one" (no-email path, no account). */
  lookups: number;
  /** Visits on a phone, and inside a social app's browser (null device rows count in neither). */
  phone: number;
  in_app: number;
  form_starts: number;
  submits: number;
  /** Visits that sent a Sleeper username from the league scout (/my-league or /offseason, #778). */
  scouted: number;
  /** Visits whose scout result page rendered a league, so the email ask was on the page (#778). */
  scout_results: number;
  /**
   * Of those, visits whose username has a dynasty or keeper league (the
   * `dynasty` tag, migration 0026): real dynasty players. A result view
   * written before the tag counts in `scout_untagged` instead.
   */
  dynasty_results: number;
  /** Result views with no dynasty tag (written before migration 0026). */
  scout_untagged: number;
  results: Record<FunnelOutcome, number>;
};

/**
 * THE step count (issue #461): distinct visits, form starts and submits
 * (one per visit id per step; a row without an id counts on its own) and
 * signup results by outcome. summarizeFunnel and the daily report both
 * count through this, so /admin/growth and the morning report agree.
 * Pure.
 */
export function tallyFunnel(
  events: Array<{
    event: FunnelEvent | string;
    outcome: string | null;
    visit_id: string | null;
    device?: string | null;
    in_app?: boolean | null;
    dynasty?: boolean | null;
  }>,
): FunnelTally {
  const t: FunnelTally = { visits: 0, engaged: 0, lookups: 0, phone: 0, in_app: 0, form_starts: 0, submits: 0, scouted: 0, scout_results: 0, dynasty_results: 0, scout_untagged: 0, results: emptyResults() };
  const seen: Record<string, Set<string>> = {
    landing_view: new Set(),
    landing_engaged: new Set(),
    lookup_click: new Set(),
    signup_form_start: new Set(),
    signup_submit: new Set(),
    scout_submit: new Set(),
    scout_result_view: new Set(),
  };
  let anon = 0;
  for (const e of events) {
    if (e.event === "signup_result") {
      const o = FUNNEL_OUTCOMES.find((x) => x === e.outcome);
      if (o) t.results[o] += 1;
      continue;
    }
    const set = seen[e.event];
    if (!set) continue;
    const id = e.visit_id ?? `anon-${anon++}`;
    if (set.has(id)) continue;
    set.add(id);
    if (e.event === "landing_view") {
      t.visits += 1;
      if (e.device === "phone") t.phone += 1;
      if (e.in_app === true) t.in_app += 1;
    } else if (e.event === "landing_engaged") t.engaged += 1;
    else if (e.event === "lookup_click") t.lookups += 1;
    else if (e.event === "signup_form_start") t.form_starts += 1;
    else if (e.event === "scout_submit") t.scouted += 1;
    else if (e.event === "scout_result_view") {
      t.scout_results += 1;
      if (e.dynasty === true) t.dynasty_results += 1;
      else if (e.dynasty == null) t.scout_untagged += 1;
    }
    else t.submits += 1;
  }
  return t;
}

/** Real accounts out of real submits (issue #535). */
export type SubmitToAccount = {
  /** Real (non-team, non-test) accounts created from the homepage form in the window. */
  accounts: number;
  /** Submits with the team's own form signups taken out; never below `accounts`. */
  submits: number;
  /** Team, agent and test accounts created from the form in the window (counts only). */
  internal_excluded: number;
};

/**
 * THE submit-to-account count for every report (issue #535). Funnel rows
 * carry no email, so an `ok` result from a journey test or a reviewer login
 * cannot be told from a customer's. The account list can: the numerator is
 * real accounts with `signup_source: landing_brief` created in the window,
 * and each internal form account takes its one submit out of the
 * denominator. An internal submit that ended without an account (an
 * "existing" retry) still counts as a submit; the rate can read low, never high.
 * Pure.
 */
export function submitToAccount(args: {
  submits: number;
  users: Array<{ email: string | null; created_at: string; signup_source?: string | null }>;
  inWindow: (createdMs: number) => boolean;
  isInternal: (email: string | null) => boolean;
}): SubmitToAccount {
  let accounts = 0;
  let internal = 0;
  for (const u of args.users) {
    if (u.signup_source !== "landing_brief" || !args.inWindow(Date.parse(u.created_at))) continue;
    if (args.isInternal(u.email)) internal++;
    else accounts++;
  }
  return { accounts, submits: Math.max(accounts, args.submits - internal), internal_excluded: internal };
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
  const groups = new Map<string, { day: string; channel: string; events: SummaryEvent[]; accounts: number }>();
  const get = (iso: string, channel: string) => {
    const day = iso.slice(0, 10);
    const key = `${day}|${channel}`;
    let g = groups.get(key);
    if (!g) {
      g = { day, channel, events: [], accounts: 0 };
      groups.set(key, g);
    }
    return g;
  };
  for (const e of events) get(e.created_at, channelOf(e)).events.push(e);
  for (const a of accounts) get(a.created_at, channelOf(a)).accounts += 1;
  return [...groups.values()]
    .map((g) => ({ day: g.day, channel: g.channel, ...tallyFunnel(g.events), accounts: g.accounts }))
    .sort((a, b) => (a.day === b.day ? b.visits - a.visits : a.day < b.day ? 1 : -1));
}

/** Campaigns that land on the league scout (/my-league, /offseason): their form start is the username field. */
export const SCOUT_CAMPAIGN = /^(scout|offseason)/i;

/**
 * The scout beacon went quiet (#778 detection): a Central day, after the
 * first `scout_submit` row ever seen (so the check starts once the event is
 * live and migration 0025 is applied, never before), where a scout campaign
 * had username-field starts but no `scout_submit`. Returns those days; the
 * daily route logs `[funnel:scout-silent]` for them, which opens an incident.
 * `dayOf` maps an ISO time to its Central day label. Pure.
 */
export function scoutSilentDays(
  events: Array<{ created_at: string; event: string; utm_campaign?: string | null }>,
  dayOf: (iso: string) => string,
): string[] {
  const firstSubmit = events.find((e) => e.event === "scout_submit");
  if (!firstSubmit) return [];
  const liveFrom = dayOf(firstSubmit.created_at);
  const starts = new Set<string>();
  const submits = new Set<string>();
  for (const e of events) {
    const day = dayOf(e.created_at);
    if (day <= liveFrom) continue;
    if (e.event === "scout_submit") submits.add(day);
    else if (e.event === "signup_form_start" && SCOUT_CAMPAIGN.test(e.utm_campaign ?? "")) starts.add(day);
  }
  return [...starts].filter((d) => !submits.has(d)).sort();
}
