/**
 * Which send each guarded email's pre-send check is about (issue #264).
 * Read by /api/ops/email-approvals, which the hourly incident watch reads.
 *
 * The season decides what each cron sends: the Tuesday cron sends the
 * offseason brief under its own version once Sleeper reads post or off, and
 * Game Day stands down outside the regular season (`gameDayRuns`), so no
 * Game Day notice is due and none is expected (nextSend null, no alert).
 * Before this, every offseason Saturday opened "the preview notice never
 * went out" for an email that was never due, and the offseason brief's
 * notice was looked for under the in-season version.
 *
 * `nfl` null (Sleeper unreadable) keeps the in-season check.
 */

import { BRIEF_CRON, GAME_DAY_CRON, nextWeeklySend } from "@/lib/email/brief-schedule";
import { WEEKLY_BRIEF_TEMPLATE_VERSION } from "@/lib/email/weekly-brief";
import { OFFSEASON_BRIEF_TEMPLATE_VERSION, isOffseasonType } from "@/lib/email/offseason-brief";
import { GAME_DAY_TEMPLATE_VERSION } from "@/lib/email/game-day/email";
import { WELCOME_BRIEF_TEMPLATE_VERSION } from "@/lib/email/welcome-brief";
import { gameDayRuns } from "@/lib/email/game-day/season";
import { WELCOME_SLOT, slotDate, type SendSlot } from "@/lib/email/holds";

export type ApprovalSlot = SendSlot & { nextSend: Date | null };

export function approvalSlots(now: Date, nfl: { season_type?: string | null; week?: number | null } | null): { slots: ApprovalSlot[]; gameDayOff: boolean } {
  // The next send, not today's when today's has passed: a Tuesday 22:00 read is about next Tuesday.
  const weekly = (slot: { weekdayUtc: number; hourUtc: number }) => {
    const next = nextWeeklySend(slot, now);
    return { next, date: slotDate(slot, next) };
  };
  const b = weekly(BRIEF_CRON);
  const g = weekly(GAME_DAY_CRON);
  const offseason = !!nfl && isOffseasonType(nfl.season_type);
  const gameDayOff = !!nfl && !gameDayRuns(nfl);
  return {
    gameDayOff,
    slots: [
      { email: "weekly-brief", version: offseason ? OFFSEASON_BRIEF_TEMPLATE_VERSION : WEEKLY_BRIEF_TEMPLATE_VERSION, slot: b.date, nextSend: b.next },
      { email: "game-day", version: GAME_DAY_TEMPLATE_VERSION, slot: g.date, nextSend: gameDayOff ? null : g.next },
      { email: "welcome", version: WELCOME_BRIEF_TEMPLATE_VERSION, slot: WELCOME_SLOT, nextSend: null },
    ],
  };
}
