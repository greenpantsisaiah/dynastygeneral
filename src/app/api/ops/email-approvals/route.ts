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
import { readSendGate } from "@/lib/email/holds";
import { getAdminClient } from "@/lib/supabase/admin";
import { oldestWaitingWelcome } from "@/lib/email/welcome-send";
import { getNflState } from "@/lib/sleeper";
import { approvalSlots } from "@/lib/email/approval-slots";
import { GAME_DAY_OFF_SEASON_NOTE } from "@/lib/email/game-day/season";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  // An unreadable NFL state keeps the in-season check: a missed alert is worse than a false one.
  const nfl = await getNflState().catch((err: unknown) => {
    console.warn("[ops:email-approvals:nfl-state]", err instanceof Error ? err.message : err);
    return null;
  });
  const { slots, gameDayOff } = approvalSlots(now, nfl);
  const db = getAdminClient();
  try {
    const [gates, waitingSince] = await Promise.all([Promise.all(slots.map((s) => readSendGate(db, s))), oldestWaitingWelcome(db)]);
    const emails = emailSendStatus({
      now,
      rows: slots.map((s, i) => ({ email: s.email, deployed: s.version, slot: s.slot, nextSend: s.nextSend, noticeSentAt: gates[i].noticeSentAt, held: gates[i].held, waitingSince: s.email === "welcome" ? waitingSince : null })),
    });
    for (const e of emails) if (e.alert) console.warn("[email:notice-missing]", e.email, e.deployed, e.slot, e.waiting_since ?? "");
    const out = emails.map((e) => (e.email === "game-day" && gameDayOff ? { ...e, standing_down: GAME_DAY_OFF_SEASON_NOTE } : e));
    return NextResponse.json({ ok: true, emails: out }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[ops:email-approvals]", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "send_gate_unreadable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
