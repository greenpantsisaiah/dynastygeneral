/**
 * Words for "What kind of dynasty team do you have?" (Isaiah 2026-12-14, go
 * 2026-12-19): the /team-type landing, the "What it means" lines on the
 * league scout's "Your team" card, and the ad set that points at the landing.
 *
 * Each public line is a row in docs/team/claims-register.md: C-073 the
 * landing headline + subhead and the count of builds, C-074 the nine build
 * lines (BUILD_MEANS and buildRead in strategy/build/bands.ts), C-075 the ad lines.
 * evals/team-type.test.tsx fails when a line and its row disagree, and when
 * the counts printed here drift from what the engine produces. Client-safe.
 */

import { BUILD_COUNT } from "@/lib/strategy/build/bands";
import { PLAN_ORDER } from "@/lib/strategy/posture/plan";
import { SITE_ORIGIN } from "@/lib/site-url";

export const TEAM_TYPE_PATH = "/team-type";
export const PLAN_COUNT = PLAN_ORDER.length;

export const TEAM_TYPE_TICKER = "Dynasty and keeper leagues on Sleeper";
export const TEAM_TYPE_HEADLINE = "What kind of dynasty team do you actually have?";
export const TEAM_TYPE_SUBHEAD = `Rosters sort into ${BUILD_COUNT} builds. Every dynasty team is on one of ${PLAN_COUNT} plans. Type your Sleeper username and see which ones are yours, next to every team in your league.`;
/** The button opens the scouted league at your own team's card (CTA promise rule). */
export const TEAM_TYPE_BUTTON = "Name my team";

export const TEAM_TYPE_MEANS_TITLE = "What it means";
export const TEAM_TYPE_SAMPLE_LABEL = "Sample · made-up league";

export const TEAM_TYPE_BUILDS_HEADING = `The ${BUILD_COUNT} builds`;
export const TEAM_TYPE_BUILDS_INTRO = "Two measurements sort a roster: how old the core is, and how much of the value sits in the top 3 players.";
export const TEAM_TYPE_PLANS_HEADING = `The ${PLAN_COUNT} plans`;
export const TEAM_TYPE_PLANS_INTRO = "The build is what you have. The plan is what to do with it, read from where you rank in your own league in roster value and future picks.";
export const TEAM_TYPE_MAP_HEADING = "And where every team in your league lands";
export const TEAM_TYPE_BOTTOM_LINK = "Back up to the username box";
export const TEAM_TYPE_CLOSE_HEADING = "Which one is yours?";

/**
 * The ad set (utm_campaign=team-type-1), one ad per angle. Headline and
 * primary text are C-075 verbatim; `content` is the utm_content tag.
 */
export const TEAM_TYPE_ADS = [
  {
    content: "nine",
    headline: `There are ${BUILD_COUNT} kinds of dynasty team. Which one is yours?`,
    primary: `Dynasty rosters sort into ${BUILD_COUNT} builds, by how old the core is and how much of the value sits in the top 3 players. Type your Sleeper username and see yours.`,
  },
  {
    content: "plan",
    headline: "Contender, rebuild, or stuck in the middle?",
    primary: "Every dynasty team is on one of six plans, read from where you rank in your own league in roster value and future picks. Type your Sleeper username and see which one you are on.",
  },
  {
    content: "card",
    headline: "This is one dynasty team. What's yours?",
    primary: "Prime, WR-led, stars, light at TE. Plan: Contender. Type your Sleeper username and get the same read on your team, next to every team in your league.",
  },
] as const;

export function teamTypeAdUrl(content: string, campaign = "team-type-1"): string {
  return `${SITE_ORIGIN}${TEAM_TYPE_PATH}?utm_source=meta&utm_medium=paid&utm_campaign=${campaign}&utm_content=${content}`;
}
