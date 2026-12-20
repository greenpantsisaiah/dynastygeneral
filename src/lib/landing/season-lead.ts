/**
 * The homepage's season (issue #808, EXP-M4, flag `landing_season_lead`).
 *
 * In the regular season the signup promises the game-day lineup email and the
 * Tuesday brief, and the hero leads with the in-season team tiles. Once
 * Sleeper's season type is "post" or "off", Game Day stops (its cron exits
 * outside the regular season) and only dynasty and keeper leagues keep a
 * Tuesday brief (the offseason brief, #264), so the homepage says only that
 * and leads with the offseason sample `/offseason` already shows (C-062).
 *
 * Client-safe: words only. The server read is `loadLandingSeason`
 * (season-lead-load.ts).
 */

import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";

export type LandingSeason = "in_season" | "offseason";

/** The line under the email field: what the email address is for. */
export const EMAIL_USE: Record<LandingSeason, string> = {
  in_season: `For your ${GAME_DAY_WEEKDAY} lineup email and Tuesday brief.`,
  offseason: "For the Tuesday offseason brief on your dynasty and keeper leagues.",
};

/** The "You're in" line after a signup. */
export const SIGNUP_DONE: Record<LandingSeason, string> = {
  in_season: `Opening your teams now. Your emails come ${GAME_DAY_WEEKDAY}, before the weekend's games, and Tuesday during the season.`,
  offseason: "Opening your teams now. Your offseason brief comes Tuesday for your dynasty and keeper leagues.",
};

/** The homepage's season read: the email line and body, and whether the offseason card leads. */
export type LandingRead = { season: LandingSeason; offseasonCard: boolean };
