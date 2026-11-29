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
  sleeperHref: string;
  /** How to land on this league in the Sleeper app on a phone. */
  handoff: string;
}

export function handoffLine(leagueName: string): string {
  const n = tidy(leagueName.trim());
  const q = `"${n.replace(/\.+$/, "")}"`;
  return `On a phone, Sleeper opens the last league you looked at. If the league name at the top of Sleeper isn't ${q}, go back to your league list and pick ${q}.`;
}

export function buildLineupLanding(a: { leagueId: string; leagueName: string; week: number | null; lineup: LeagueLineup | null; skipped?: string | null }): LineupLanding {
  const l = a.lineup;
  const name = tidy((l?.leagueName ?? a.leagueName).trim());
  const g = l?.game ?? null;
  return {
    leagueId: a.leagueId,
    leagueName: name,
    week: a.week,
    matchup: g ? `${g.myTeam} (${g.myRecord}) vs ${g.opponent} (${g.oppRecord})` : null,
    stakes: g ? stakesLine(g) : null,
    call: l ? lineupVerdict(l) : a.skipped ? `Dynasty General does not check this lineup (${a.skipped}). Open ${name} in Sleeper to set it.` : `This lineup could not be read right now. Open ${name} in Sleeper and check for anyone marked Out, on bye or Questionable.`,
    verb: l ? actionVerb(l) : "Open",
    sleeperHref: sleeperWebLineupHref(a.leagueId),
    handoff: handoffLine(name),
  };
}
