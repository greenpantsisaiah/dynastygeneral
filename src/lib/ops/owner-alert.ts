/**
 * Owner alert: the hourly Vercel cron emails Isaiah, and nobody else, when a
 * scheduled email fails or stops, a key page is down, or the GitHub incident
 * watch has gone quiet.
 *
 * Why (2026-12-22): he is switching the scheduled agents off. Until now a red
 * incident reached him through a GitHub issue filed by a workflow whose
 * schedule GitHub skips for hours at a time. This path needs no agent, no
 * GitHub run and no extra token. It runs on Vercel, so it cannot report
 * Vercel itself being down; the GitHub watch stays as the backstop for that.
 *
 * Quiet by design: one email per fault per day, faults found together share
 * one email, and at most DAILY_CAP emails a day. An email held on purpose is
 * not a fault: a held run answers 200 (so its cron counts as healthy), and
 * `emailSendStatus` never raises `alert` on a held send.
 */

import { RED_CRONS, RED_PATHS } from "../../../scripts/ops/red-tier.mjs";
import type { IncidentRecord } from "./incidents";

const HOUR = 3_600_000;
/** Incidents seen this recently count. The cron is hourly, so two runs see each one. */
export const LOOKBACK_HOURS = 2;
/** A page error must repeat before it is an outage and not one bad request. */
export const MIN_PAGE_ERRORS = 3;
/** GitHub skips up to about 8 hours in a normal night; a full day is a stopped watch. */
export const WATCH_QUIET_HOURS = 24;
export const REPEAT_AFTER_SECONDS = 24 * 60 * 60;
export const DAILY_CAP = 3;
export const PROBE_PATHS = ["/", "/login", "/api/health"] as const;

const EMAIL_CRONS: Record<string, { name: string; maxGapHours: number }> = {
  "weekly-brief": { name: "Tuesday email", maxGapHours: 24 * 8 },
  "game-day": { name: "Saturday game-day email", maxGapHours: 24 * 8 },
  "welcome-notice": { name: "welcome email", maxGapHours: 6 },
};

/** Log tags that mean an email did not reach someone (not a lint note or a hold). */
const SEND_FAILURE = /^cron:(weekly-brief|game-day):(send|user|claim|audience|profiles|gate|skipped)$|^(welcome-notice):(send|profiles|config)$/;

export interface OwnerFault {
  /** Stable key: the same fault is emailed once a day. */
  key: string;
  /** Plain sentence for Isaiah. */
  line: string;
}

export interface EmailStatus {
  email: string;
  slot: string;
  held: boolean;
  alert: boolean;
}

export interface OwnerFaultInput {
  nowMs: number;
  /** Null when the incident store cannot be read. */
  incidents: readonly IncidentRecord[] | null;
  /** Null when the store cannot be read; a null value means never stamped. */
  heartbeats: Record<string, number | null> | null;
  emails: readonly EmailStatus[];
  /** Key pages that failed twice in a row, with why. */
  probes: ReadonlyArray<{ path: string; why: string }>;
}

const emailName = (key: string) => EMAIL_CRONS[key]?.name ?? `${key} email`;
const hoursAgo = (ms: number, nowMs: number) => Math.floor((nowMs - ms) / HOUR);

/** Pure: what is broken right now that Isaiah should hear about. */
export function ownerFaults(input: OwnerFaultInput): OwnerFault[] {
  const { nowMs } = input;
  const faults = new Map<string, string>();
  const add = (key: string, line: string) => {
    if (!faults.has(key)) faults.set(key, line);
  };

  if (input.incidents === null || input.heartbeats === null) {
    add("store", "The error log cannot be read, so other faults may be hidden.");
  }

  for (const p of input.probes) add(`page:${p.path}`, `The page ${p.path} is not loading (${p.why}).`);

  for (const inc of input.incidents ?? []) {
    if (nowMs - inc.last_seen > LOOKBACK_HOURS * HOUR) continue;
    if (inc.source === "cron" && (RED_CRONS.has(inc.key) || inc.key in EMAIL_CRONS)) {
      add(`email:${inc.key}`, `The ${emailName(inc.key)} job failed: ${inc.message.slice(0, 160)}.`);
    } else if (inc.source === "logged_error" && SEND_FAILURE.test(inc.key)) {
      const m = SEND_FAILURE.exec(inc.key)!;
      const job = m[1] ?? m[3];
      add(`email:${job}`, `The ${emailName(job)} did not reach at least one person (${inc.key}).`);
    } else if (inc.source === "server_error" && inc.count >= MIN_PAGE_ERRORS && RED_PATHS.some((re) => re.test(inc.key))) {
      add(`errors:${inc.key}`, `${inc.key} is failing for visitors (${inc.count} errors logged).`);
    }
  }

  for (const [key, job] of Object.entries(EMAIL_CRONS)) {
    const last = input.heartbeats?.[key];
    if (typeof last === "number" && nowMs - last > job.maxGapHours * HOUR) {
      add(`email:${key}`, `The ${job.name} job has not finished cleanly for ${hoursAgo(last, nowMs)} hours.`);
    }
  }

  for (const e of input.emails) {
    if (e.held || !e.alert) continue;
    add(`notice:${e.email}:${e.slot}`, e.email === "welcome"
      ? "A new signup has waited over 2 days for the welcome email."
      : `The ${emailName(e.email)} has no preview sent for ${e.slot}, so it will not go out to users.`);
  }

  const watch = input.heartbeats?.["incident-watch"];
  if (typeof watch === "number" && nowMs - watch > WATCH_QUIET_HOURS * HOUR) {
    add("watch", `The backup check on GitHub has not run for ${hoursAgo(watch, nowMs)} hours.`);
  }

  return [...faults].map(([key, line]) => ({ key, line }));
}

export function ownerAlertEmail(faults: readonly OwnerFault[]): { subject: string; text: string } {
  const n = faults.length;
  return {
    subject: `Dynasty General: ${n === 1 ? "1 thing is" : `${n} things are`} broken`,
    text: [
      ...faults.map((f) => `- ${f.line}`),
      "",
      "Nothing fixes this on its own. Paste this email into your DynastyGeneral project chat and ask Claude to fix it.",
      "You get this once a day for each fault while it lasts.",
    ].join("\n"),
  };
}

export const TEST_EMAIL = {
  subject: "Dynasty General: test of the outage alert",
  text: [
    "This is a test. Nothing is broken.",
    "",
    "From now on you get an email like this when a scheduled email fails, the site stops loading, or the backup check stops for a day.",
    "It runs without any Claude agents. It cannot tell you if Vercel, the host, is down.",
  ].join("\n"),
};

export interface OwnerAlertDeps {
  nowMs: number;
  faults: readonly OwnerFault[];
  /** True = taken now, false = already taken, null = store unavailable. */
  claim: (key: string, ttlSeconds: number) => Promise<boolean | null>;
  release: (key: string) => Promise<void>;
  /** Resolves true only when the mail provider accepted the email. */
  send: (mail: { subject: string; text: string }) => Promise<boolean>;
}

export type OwnerAlertResult = { faults: number; sent: number; test: "sent" | "already" | "failed" | "no_store"; capped?: boolean };

const PREFIX = "ops:owner-alert:";
/** v1 (2026-12-22) went to an address he does not read; v2 sends the test again. */
const TEST_KEY = `${PREFIX}test:v2`;

/** Sends the one-time test, then at most one email for the faults not yet reported today. */
export async function runOwnerAlert(deps: OwnerAlertDeps): Promise<OwnerAlertResult> {
  const out: OwnerAlertResult = { faults: deps.faults.length, sent: 0, test: "already" };

  const testClaim = await deps.claim(TEST_KEY, 400 * 24 * 60 * 60);
  if (testClaim === null) out.test = "no_store";
  else if (testClaim) {
    out.test = (await deps.send(TEST_EMAIL)) ? "sent" : "failed";
    if (out.test === "failed") await deps.release(TEST_KEY);
  }

  if (deps.faults.length === 0) return out;

  const claimed: string[] = [];
  const fresh: OwnerFault[] = [];
  let storeDown = false;
  for (const f of deps.faults) {
    const key = `${PREFIX}fault:${f.key}`;
    const got = await deps.claim(key, REPEAT_AFTER_SECONDS);
    if (got === null) storeDown = true;
    if (got !== true) continue;
    claimed.push(key);
    fresh.push(f);
  }

  // Nothing can remember what was sent, so fall back to the clock: one email
  // a day, at 14:00 UTC.
  if (storeDown) {
    if (new Date(deps.nowMs).getUTCHours() === 14 && (await deps.send(ownerAlertEmail(deps.faults)))) out.sent = 1;
    return out;
  }
  if (fresh.length === 0) return out;

  const day = new Date(deps.nowMs).toISOString().slice(0, 10);
  let slot: string | null = null;
  for (let i = 1; i <= DAILY_CAP && !slot; i++) {
    const key = `${PREFIX}day:${day}:${i}`;
    if ((await deps.claim(key, 2 * REPEAT_AFTER_SECONDS)) === true) slot = key;
  }
  if (!slot) {
    // Give the faults back so tomorrow's first run reports them.
    await Promise.all(claimed.map(deps.release));
    return { ...out, capped: true };
  }
  if (await deps.send(ownerAlertEmail(fresh))) out.sent = 1;
  else await Promise.all([...claimed, slot].map(deps.release));
  return out;
}

/** A key page that fails twice in a row. Anything under 500 counts as up. */
export async function probePages(base: string, fetchImpl: typeof fetch = fetch): Promise<Array<{ path: string; why: string }>> {
  const once = async (path: string): Promise<string | null> => {
    try {
      const res = await fetchImpl(`${base}${path}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
      return res.status >= 500 ? `error ${res.status}` : null;
    } catch (err) {
      return err instanceof Error && err.name === "TimeoutError" ? "no answer in 20 seconds" : "no connection";
    }
  };
  const all = await Promise.all(PROBE_PATHS.map(async (path) => {
    const why = (await once(path)) && (await once(path));
    return why ? { path, why } : null;
  }));
  return all.filter((p) => p !== null);
}
