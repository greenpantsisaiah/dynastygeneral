/**
 * Hourly welcome run (auto-send unless held, 2026-12-01; hourly since #444).
 * 1. Preview notice: when a new welcome version is deployed (a merge or a
 *    flag flip such as the Founder Pro ".fp" suffix), sends Isaiah the
 *    rendered welcome with a Hold button. No-op once it has gone out.
 * 2. Catch-up: signups held while the version waited out its Hold window
 *    are sent their welcome once it clears (sendPendingWelcomes).
 */

import { NextResponse } from "next/server";
import { withCronIncidents } from "@/lib/ops/incidents";
import { sendPendingWelcomes, sendWelcomeNotice } from "@/lib/email/welcome-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

async function handleCron(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const out = await sendWelcomeNotice();
  const pending = await sendPendingWelcomes();
  console.log("[cron:welcome-notice:result]", JSON.stringify({ ...out, pending }));
  return NextResponse.json({ ...out, pending }, { status: out.ok ? 200 : 503 });
}

export const GET = withCronIncidents("welcome-notice", handleCron);
