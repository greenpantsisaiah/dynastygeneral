/**
 * The per-league lineup page every Game Day button opens (/lineup/{id}).
 * Pure: turns one league's lineup read into the copy the page shows, from
 * the same functions the email uses, so the page and the email never word
 * a lineup call differently.
 */

import type { LeagueLineup } from "./lineup";
import { actionVerb, lineupVerdict, tidy } from "./panel";
import { stakesLine } from "./games";
import { sleeperWebLineupHref } from "./links";

export interface LineupLanding {
  leagueId: string;
  leagueName: string;
  week: number | null;
  /** "You (7-4) vs cocoapuffz (6-5)", null with no game this week. */
  matchup: string | null;
  stakes: string | null;
  /** The league's own lineup call: the moves, or why nothing changes. */
  call: string;
  verb: "Fix" | "Check" | "Open";
  /** False when there is nothing to do in Sleeper (lineup already set, skipped league, every game kicked off): the button is secondary. */
  primary: boolean;
  sleeperHref: string;
  /** How to land on this league in the Sleeper app on a phone. */
  handoff: string;
}

export function handoffLine(leagueName: string): string {
  const n = tidy(leagueName.trim());
  const q = `"${n.replace(/\.+$/, "")}"`;
  return `On a phone, Sleeper opens the last league you looked at. If the league name at the top of Sleeper isn't ${q}, go back to your league list and pick ${q}.`;
}

/** Why the page could not read a lineup, when it could not. */
export type LandingMiss = "no_username" | "unknown_username" | "not_member" | "unreadable";

function callFor(l: LeagueLineup | null, name: string, week: number | null, skipped: string | null | undefined, miss: LandingMiss | undefined): string {
  if (l?.allKickedOff) return `Every starter in ${name} has kicked off${week ? ` for week ${week}` : ""}, and Sleeper locks each player at his kickoff, so this lineup is set.`;
  // The short form is the exact line the email row shows for this league.
  if (l) return lineupVerdict(l, true);
  if (skipped) return `Nothing to do here: Dynasty General does not check this lineup (${skipped}).`;
  if (miss === "no_username") return `This link is missing your Sleeper username, so Dynasty General can't read your lineup here. Use the button in your Game Day email, or open ${name} in Sleeper and check for anyone marked Out, on bye or Questionable.`;
  if (miss === "unknown_username") return `Sleeper didn't return the username in this link (it may be mistyped, or Sleeper may be slow right now), so Dynasty General can't read your lineup here. Use the button in your Game Day email, or open ${name} in Sleeper and check for anyone marked Out, on bye or Questionable.`;
  if (miss === "not_member") return `The Sleeper username in this link isn't in ${name}, so Dynasty General can't read your lineup here. Use the button in your Game Day email, or open ${name} in Sleeper.`;
  return `This lineup could not be read right now. Open ${name} in Sleeper and check for anyone marked Out, on bye or Questionable.`;
}

export function buildLineupLanding(a: { leagueId: string; leagueName: string; week: number | null; lineup: LeagueLineup | null; skipped?: string | null; miss?: LandingMiss }): LineupLanding {
  const l = a.lineup;
  const name = tidy((l?.leagueName ?? a.leagueName).trim());
  const g = l?.game ?? null;
  return {
    leagueId: a.leagueId,
    leagueName: name,
    week: a.week,
    matchup: g ? `${g.myTeam} (${g.myRecord}) vs ${g.opponent} (${g.oppRecord})` : null,
    stakes: g && !l?.allKickedOff ? stakesLine(g) : null,
    call: callFor(l, name, a.week, a.skipped, a.miss),
    verb: l && !l.allKickedOff ? actionVerb(l) : "Open",
    // Primary only when there is something to do in Sleeper: a change, an inactives check, or a lineup we could not read.
    primary: l ? !l.allKickedOff && actionVerb(l) !== "Open" : !a.skipped,
    sleeperHref: sleeperWebLineupHref(a.leagueId),
    handoff: handoffLine(name),
  };
}
