/**
 * Hourly incident-watch kick (issue #522). GitHub drops scheduled runs, so a
 * Vercel cron dispatches the same workflow when no watch run covered this
 * hour, and logs `[incident-watch:gap]` when the watch missed over 2 hours.
 * Rules: src/lib/ops/watch-kick.ts.
 */

import { NextResponse } from "next/server";
import { readCronHeartbeats, withCronIncidents } from "@/lib/ops/incidents";
import { WATCH_HEARTBEAT, WATCH_KICK_HEARTBEAT, dispatchWatch, runWatchKick } from "@/lib/ops/watch-kick";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REPO = "greenpantsisaiah/dynastygeneral";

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
  console.log("[cron:incident-watch:result]", JSON.stringify({ last_run: lastRunMs, ...out }));
  return NextResponse.json({ ok: true, heartbeat: WATCH_KICK_HEARTBEAT, last_run: lastRunMs, ...out });
}

export const GET = withCronIncidents(WATCH_KICK_HEARTBEAT, handleCron);
