/**
 * Daily welcome preview notice (auto-send unless held, 2026-12-01). When a
 * new welcome version is deployed, sends Isaiah the rendered welcome with a
 * Hold button; signups start getting that version HOLD_LEAD_HOURS later
 * unless he holds it. No-op once the version's notice has gone out.
 */

import { NextResponse } from "next/server";
import { withCronIncidents } from "@/lib/ops/incidents";
import { sendWelcomeNotice } from "@/lib/email/welcome-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

async function handleCron(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const out = await sendWelcomeNotice();
  console.log("[cron:welcome-notice:result]", JSON.stringify(out));
  return NextResponse.json(out, { status: out.ok ? 200 : 503 });
}

export const GET = withCronIncidents("welcome-notice", handleCron);
