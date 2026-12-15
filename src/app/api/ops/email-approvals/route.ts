/**
 * Pre-send email check (auto-send unless held, 2026-12-01), read by the
 * hourly incident watch (scripts/ops/incident-watch.mjs). For each guarded
 * email: the deployed template version, the send it is about, whether its
 * preview notice (Hold button) went out, whether it is held, and `alert`
 * when users would miss the send because no notice went out.
 *
 * Public on purpose: it holds only version labels, dates and booleans, and
 * the watch must still see it when HEALTH_TOKEN is not configured.
 */

import { NextResponse } from "next/server";
import { emailSendStatus } from "@/lib/email/send-guard";
import { BRIEF_CRON, GAME_DAY_CRON, nextWeeklySend } from "@/lib/email/brief-schedule";
import { WEEKLY_BRIEF_TEMPLATE_VERSION } from "@/lib/email/weekly-brief";
import { GAME_DAY_TEMPLATE_VERSION } from "@/lib/email/game-day/email";
import { WELCOME_BRIEF_TEMPLATE_VERSION } from "@/lib/email/welcome-brief";
import { WELCOME_SLOT, readSendGate, slotDate, type SendSlot } from "@/lib/email/holds";
import { getAdminClient } from "@/lib/supabase/admin";
import { oldestWaitingWelcome } from "@/lib/email/welcome-send";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  // The next send, not today's when today's has passed: a Tuesday 22:00 read is about next Tuesday.
  const weekly = (slot: { weekdayUtc: number; hourUtc: number }) => {
    const next = nextWeeklySend(slot, now);
    return { next, date: slotDate(slot, next) };
  };
  const b = weekly(BRIEF_CRON);
  const g = weekly(GAME_DAY_CRON);
  const slots: Array<SendSlot & { nextSend: Date | null }> = [
    { email: "weekly-brief", version: WEEKLY_BRIEF_TEMPLATE_VERSION, slot: b.date, nextSend: b.next },
    { email: "game-day", version: GAME_DAY_TEMPLATE_VERSION, slot: g.date, nextSend: g.next },
    { email: "welcome", version: WELCOME_BRIEF_TEMPLATE_VERSION, slot: WELCOME_SLOT, nextSend: null },
  ];
  const db = getAdminClient();
  try {
    const [gates, waitingSince] = await Promise.all([Promise.all(slots.map((s) => readSendGate(db, s))), oldestWaitingWelcome(db)]);
    const emails = emailSendStatus({
      now,
      rows: slots.map((s, i) => ({ email: s.email, deployed: s.version, slot: s.slot, nextSend: s.nextSend, noticeSentAt: gates[i].noticeSentAt, held: gates[i].held, waitingSince: s.email === "welcome" ? waitingSince : null })),
    });
    for (const e of emails) if (e.alert) console.warn("[email:notice-missing]", e.email, e.deployed, e.slot, e.waiting_since ?? "");
    return NextResponse.json({ ok: true, emails }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[ops:email-approvals]", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "send_gate_unreadable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
