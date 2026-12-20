/**
 * Server read for the homepage season (issue #808). One Sleeper state read per
 * page revalidate, the same test the weekly brief cron uses
 * (`isOffseasonType`). Flag `landing_season_lead` off, or Sleeper unreadable,
 * reads in-season: today's homepage.
 */

import { flagOn } from "@/lib/flags/server";
import { getNflState } from "@/lib/sleeper/client";
import { isOffseasonType } from "@/lib/email/offseason-brief";
import type { LandingSeason } from "@/lib/landing/season-lead";

export function landingSeasonFor(seasonType: string | null | undefined, flag: boolean): LandingSeason {
  return flag && isOffseasonType(seasonType) ? "offseason" : "in_season";
}

export async function loadLandingSeason(): Promise<LandingSeason> {
  if (!flagOn("landing_season_lead", "homepage")) return "in_season";
  try {
    const state = await getNflState();
    return landingSeasonFor(state?.season_type, true);
  } catch (err) {
    const e = err as Error;
    console.error("[landing:season]", e?.message, e?.stack);
    return "in_season";
  }
}
