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

/**
 * The hero's line under the headline, and the page description (meta, Open
 * Graph, JSON-LD). In season they sell picks, trades, lineups and title odds;
 * after the regular season only what the offseason brief and the league
 * scout carry: each team's build, each opponent's build and the plan for each
 * dynasty team (issue #903; claims C-079).
 */
export const HERO_SUBHEAD: Record<LandingSeason, string> = {
  in_season:
    "Advice on picks, trades and lineups across every dynasty league you're in. See how each opponent is building, what kind of team you built, and your chances to win the title, so you can make sharp decisions. Type your Sleeper username to see yours.",
  offseason:
    "Every dynasty league you're in, on one page: how each opponent is building, what kind of team you built, and the plan for each of your dynasty teams. Type your Sleeper username to see yours.",
};

/** The one-line phone version (EXP-M1, flag landing_hero_short_sub). */
export const HERO_SUBHEAD_SHORT: Record<LandingSeason, string> = {
  in_season: "Advice on picks, trades and lineups for every Sleeper league you're in. Type your username to see yours.",
  offseason: "What kind of team you built, in every Sleeper league you're in. Type your username to see yours.",
};

/** The page description before the price line. */
export const PAGE_DESCRIPTION: Record<LandingSeason, string> = {
  in_season:
    "What type of team did you actually build? Advice on picks, trades and lineups across every dynasty league you're in: how each opponent is building, what kind of team you built, and your title odds from 5,000 simulated seasons.",
  offseason:
    "What type of team did you actually build? Every dynasty league you're in, on one page: how each opponent is building, what kind of team you built, and the plan for each of your dynasty teams.",
};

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
