/**
 * Server read for the homepage season (issue #808). One Sleeper state read per
 * page revalidate, the same test the weekly brief cron uses
 * (`isOffseasonType`). Flag `landing_season_lead` off, or Sleeper unreadable,
 * reads in-season: today's homepage.
 */

import { flagOn } from "@/lib/flags/server";
import { getNflState } from "@/lib/sleeper/client";
import { isOffseasonType } from "@/lib/email/offseason-brief";
import { LAST_REAL_WEEK } from "@/lib/strategy/verdict/trade-window";
import type { LandingRead, LandingSeason } from "@/lib/landing/season-lead";

export function landingSeasonFor(seasonType: string | null | undefined, flag: boolean): LandingSeason {
  return flag && isOffseasonType(seasonType) ? "offseason" : "in_season";
}

/**
 * Whether the offseason card leads the hero. C-062/C-063 are true only while
 * the card renders on a reader's own league (`loadLeagueScout`: Sleeper's NFL
 * week past the league's trade deadline, `tradeWindow`). From the final
 * regular-season week every deadline before it has passed; Sleeper's
 * offseason rollover resets the week and hides the card, so the homepage
 * hides it the same day (design-qa on #808).
 */
export function offseasonCardShows(season: LandingSeason, nflWeek: number | null | undefined): boolean {
  return season === "offseason" && typeof nflWeek === "number" && nflWeek >= LAST_REAL_WEEK;
}

export function landingReadFor(state: { season_type?: string | null; week?: number | null } | null | undefined, flag: boolean): LandingRead {
  const season = landingSeasonFor(state?.season_type, flag);
  return { season, offseasonCard: offseasonCardShows(season, state?.week) };
}

export async function loadLandingSeason(): Promise<LandingRead> {
  const flag = flagOn("landing_season_lead", "homepage");
  if (!flag) return { season: "in_season", offseasonCard: false };
  try {
    return landingReadFor(await getNflState(), true);
  } catch (err) {
    const e = err as Error;
    console.error("[landing:season]", e?.message, e?.stack);
    return { season: "in_season", offseasonCard: false };
  }
}
