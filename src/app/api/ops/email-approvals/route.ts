/**
 * Pre-send email approval check (follow-up to #281), read by the hourly
 * incident watch (scripts/ops/incident-watch.mjs). For each guarded email:
 * the deployed template version, whether it matches the approved one, the
 * next scheduled send, and `alert` when users would get only a preview at
 * a send inside the next 48 hours (welcome: any time, it sends on signup).
 *
 * Public on purpose: it holds only version labels and booleans, and the
 * watch must still see it when HEALTH_TOKEN is not configured.
 */

import { NextResponse } from "next/server";
import { emailApprovalStatus } from "@/lib/email/send-guard";
import { BRIEF_CRON, GAME_DAY_CRON, nextWeeklySend } from "@/lib/email/brief-schedule";
import { WEEKLY_BRIEF_TEMPLATE_VERSION } from "@/lib/email/weekly-brief";
import { GAME_DAY_TEMPLATE_VERSION } from "@/lib/email/game-day/email";
import { WELCOME_BRIEF_TEMPLATE_VERSION } from "@/lib/email/welcome-brief";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  const emails = emailApprovalStatus({
    now,
    rows: [
      { email: "weekly-brief", env: "EMAIL_BRIEF_APPROVED_VERSION", deployed: WEEKLY_BRIEF_TEMPLATE_VERSION, approved: process.env.EMAIL_BRIEF_APPROVED_VERSION, nextSend: nextWeeklySend(BRIEF_CRON, now) },
      { email: "game-day", env: "EMAIL_GAME_DAY_APPROVED_VERSION", deployed: GAME_DAY_TEMPLATE_VERSION, approved: process.env.EMAIL_GAME_DAY_APPROVED_VERSION, nextSend: nextWeeklySend(GAME_DAY_CRON, now) },
      { email: "welcome", env: "EMAIL_WELCOME_APPROVED_VERSION", deployed: WELCOME_BRIEF_TEMPLATE_VERSION, approved: process.env.EMAIL_WELCOME_APPROVED_VERSION, nextSend: null },
    ],
  });
  for (const e of emails) if (e.alert) console.warn("[email:approval-pending]", e.email, e.deployed, e.approved ?? "none");
  return NextResponse.json({ ok: true, emails }, { headers: { "Cache-Control": "no-store" } });
}
