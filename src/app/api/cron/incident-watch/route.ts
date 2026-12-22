/**
 * Hourly incident-watch kick (issue #522). GitHub drops scheduled runs, so a
 * Vercel cron dispatches the same workflow when no watch run covered this
 * hour, and logs `[incident-watch:gap]` when the watch missed over 2 hours.
 * Rules: src/lib/ops/watch-kick.ts.
 *
 * The same run emails Isaiah about a failed send, a page that is down or a
 * watch gone quiet, without GitHub or an agent: src/lib/ops/owner-alert.ts.
 */

import { NextResponse } from "next/server";
import { sendOwnerEmail } from "@/lib/ops/alert";
import { CRON_NAMES, claimOnce, readCronHeartbeats, readIncidents, releaseClaim, withCronIncidents } from "@/lib/ops/incidents";
import { LOOKBACK_HOURS, ownerFaults, probePages, runOwnerAlert, type EmailStatus, type OwnerAlertResult } from "@/lib/ops/owner-alert";
import { WATCH_HEARTBEAT, WATCH_KICK_HEARTBEAT, dispatchWatch, runWatchKick } from "@/lib/ops/watch-kick";
import { SITE_ORIGIN } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const REPO = "greenpantsisaiah/dynastygeneral";

/** Send state per email; one off for the season is never a fault. Empty when unreadable, which its own route logs. */
async function emailStatuses(): Promise<EmailStatus[]> {
  try {
    const res = await fetch(`${SITE_ORIGIN}/api/ops/email-approvals`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return [];
    const body = (await res.json()) as { emails?: Array<EmailStatus & { standing_down?: string }> };
    return (body.emails ?? []).filter((e) => !e.standing_down);
  } catch (err) {
    console.warn("[owner-alert:email-status]", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Never throws: a fault here must not stop the watch kick. */
async function alertOwner(nowMs: number): Promise<OwnerAlertResult | null> {
  if (process.env.VERCEL_ENV !== "production") return null;
  try {
    const [incidents, heartbeats, emails, probes] = await Promise.all([
      readIncidents(nowMs - LOOKBACK_HOURS * 3_600_000),
      readCronHeartbeats(CRON_NAMES),
      emailStatuses(),
      probePages(SITE_ORIGIN),
    ]);
    return await runOwnerAlert({
      nowMs,
      faults: ownerFaults({ nowMs, incidents, heartbeats, emails, probes }),
      claim: claimOnce,
      release: releaseClaim,
      send: sendOwnerEmail,
    });
  } catch (err) {
    console.error("[owner-alert:run]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

async function handleCron(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const beats = await readCronHeartbeats([WATCH_HEARTBEAT]);
  const lastRunMs = beats?.[WATCH_HEARTBEAT] ?? null;
  const out = await runWatchKick({
    lastRunMs,
    nowMs: Date.now(),
    dispatch: () => dispatchWatch({ token: process.env.GH_WATCH_TOKEN, repo: process.env.GITHUB_REPOSITORY ?? REPO }),
  });
  const owner_alert = await alertOwner(Date.now());
  console.log("[cron:incident-watch:result]", JSON.stringify({ last_run: lastRunMs, ...out, owner_alert }));
  return NextResponse.json({ ok: true, heartbeat: WATCH_KICK_HEARTBEAT, last_run: lastRunMs, ...out, owner_alert });
}

export const GET = withCronIncidents(WATCH_KICK_HEARTBEAT, handleCron);
