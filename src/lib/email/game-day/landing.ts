/**
 * The per-league lineup page every Game Day button opens (/lineup/{id}).
 * When the lineup needs a change ("Fix", the email's "Fix X lineup" button),
 * the page is the fix step: the changes as short steps, the league-name check,
 * and Sleeper as the main button. Every other state leads with our own league
 * page; Sleeper is a secondary link. No Sleeper label names a league.
 * Pure: turns one league's lineup read into the copy the page shows, from
 * the same functions the email uses, so the page and the email never word
 * a lineup call differently.
 */

import type { LeagueLineup } from "./lineup";
import { actionVerb, hasTooLate, ifOutClause, lineupMoves, lineupVerdict, pendingChecks, tidy, tooLateSentence } from "./panel";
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
  /**
   * The main next step: our own league page for this league, where the
   * whole week (lineup, waivers, trades, odds) is read. Never Sleeper:
   * Sleeper has no link that opens a chosen league in its phone app, it opens
   * the last league viewed (Isaiah, 2026-12-04, 12 Man.).
   */
  leagueHref: string;
  leagueLabel: string;
  /** Coach opened on this lineup, or null when the link has no username to read the team. */
  coachHref: string | null;
  /** Secondary only. Its label never names a league: we can't promise which one Sleeper opens. */
  sleeperHref: string;
  sleeperLabel: string;
  /** How to land on this league in the Sleeper app on a phone. */
  handoff: string;
  /**
   * The changes to make, one sentence each, in the order they lock. Non-empty
   * only for "Fix": then the page is the fix step itself (Isaiah, 2026-12-05:
   * a "Fix lineup" button must land where the fix happens, not on more advice),
   * so it lists these, checks the league name and makes Sleeper the main button.
   */
  steps: string[];
  /** If-ruled-out moves still waiting on inactives, one sentence each. */
  watch: string[];
}

/**
 * The Sleeper link's labels. Neither names a league (Sleeper picks which league
 * it opens). "Make the change" only when the call above has a change to make;
 * every other state (already optimal, best ball, kicked off, could not read)
 * just opens Sleeper (design-qa on #400, 2026-12-05).
 */
export const SLEEPER_CHANGE_LABEL = "Make the change in Sleeper";
export const SLEEPER_OPEN_LABEL = "Open Sleeper";

export const SLEEPER_CHANGES_LABEL = "Make these changes in Sleeper";

export function sleeperLabelFor(verb: LineupLanding["verb"], steps = 1): string {
  if (verb !== "Fix") return SLEEPER_OPEN_LABEL;
  return steps > 1 ? SLEEPER_CHANGES_LABEL : SLEEPER_CHANGE_LABEL;
}

const sentence = (t: string) => tidy(`${t.charAt(0).toUpperCase()}${t.slice(1)}.`);

export function handoffLine(leagueName: string, verb: LineupLanding["verb"] = "Fix"): string {
  const n = tidy(leagueName.trim());
  const q = `"${n.replace(/\.+$/, "")}"`;
  if (verb !== "Fix") return `Sleeper opens whichever league you looked at last, not always this one. If the name at the top isn't ${q}, pick it from your league list.`;
  return `Sleeper opens the league you looked at last. Before you change anything, check that the top of Sleeper says ${q}; if not, pick it from your league list.`;
}

/** Our league page for this league, read as this user when the link has a username. */
export function leaguePageHref(leagueId: string, username?: string | null): string {
  const u = (username ?? "").trim();
  return `/leagues/${encodeURIComponent(leagueId)}${u ? `?${new URLSearchParams({ username: u })}` : ""}`;
}

/** Coach opened on this league's lineup call. */
export function lineupCoachHref(a: { leagueId: string; leagueName: string; week: number | null; username: string; season?: string | null }): string {
  const ask = `Walk me through my ${a.week ? `week ${a.week} ` : ""}lineup in ${tidy(a.leagueName.trim()).replace(/\.+$/, "")}.`;
  const q = new URLSearchParams({ username: a.username, ...(a.season ? { season: a.season } : {}), ask });
  return `/leagues/${encodeURIComponent(a.leagueId)}/coach?${q}`;
}

/** Why the page could not read a lineup, when it could not. */
export type LandingMiss = "no_username" | "unknown_username" | "not_member" | "unreadable";

function callFor(l: LeagueLineup | null, name: string, week: number | null, skipped: string | null | undefined, miss: LandingMiss | undefined): string {
  // A starter who never played is said here too: the league card's "Locked with 1 starter Out" opens this page (#979).
  if (l?.allKickedOff && hasTooLate(l)) return `Every starter in ${name} has kicked off${week ? ` for week ${week}` : ""}. ${tooLateSentence(l)}`;
  if (l?.allKickedOff) return `Every starter in ${name} has kicked off${week ? ` for week ${week}` : ""}, and Sleeper locks each player at his kickoff, so this lineup is set.`;
  // The short form is the exact line the email row shows for this league.
  if (l) return lineupVerdict(l, true);
  if (skipped) return `Nothing to do here: Dynasty General does not check this lineup (${skipped}).`;
  if (miss === "no_username") return `This link is missing your Sleeper username, so Dynasty General can't read your lineup here. Use the button in your Game Day email, or check your ${name} lineup for anyone marked Out, on bye or Questionable.`;
  if (miss === "unknown_username") return `Sleeper didn't return the username in this link (it may be mistyped, or Sleeper may be slow right now), so Dynasty General can't read your lineup here. Use the button in your Game Day email, or check your ${name} lineup for anyone marked Out, on bye or Questionable.`;
  if (miss === "not_member") return `The Sleeper username in this link isn't in ${name}, so Dynasty General can't read your lineup here. Use the button in your Game Day email.`;
  return `This lineup could not be read right now. Check your ${name} lineup for anyone marked Out, on bye or Questionable.`;
}

export function buildLineupLanding(a: { leagueId: string; leagueName: string; week: number | null; lineup: LeagueLineup | null; skipped?: string | null; miss?: LandingMiss; username?: string | null; season?: string | null }): LineupLanding {
  const l = a.lineup;
  const name = tidy((l?.leagueName ?? a.leagueName).trim());
  const g = l?.game ?? null;
  const verb: LineupLanding["verb"] = l && !l.allKickedOff ? actionVerb(l) : "Open";
  // A could-not-read link has no trusted username, so the page is the league's, not "your" breakdown.
  const missed = !l && !a.skipped;
  const steps = verb === "Fix" && l ? lineupMoves(l).map(sentence) : [];
  const watch = verb === "Fix" && l ? pendingChecks({ leagues: [l] }).map((c) => sentence(ifOutClause(c))) : [];
  return {
    leagueId: a.leagueId,
    leagueName: name,
    week: a.week,
    matchup: g ? `${g.myTeam} (${g.myRecord}) vs ${g.opponent} (${g.oppRecord})` : null,
    stakes: g && !l?.allKickedOff ? stakesLine(g, { live: true }) : null,
    call: callFor(l, name, a.week, a.skipped, a.miss),
    verb,
    leagueHref: leaguePageHref(a.leagueId, a.miss === "unknown_username" || a.miss === "not_member" ? null : a.username),
    leagueLabel: missed ? `See the ${name} league page` : `See your full ${name} breakdown`,
    coachHref: l && a.username ? lineupCoachHref({ leagueId: a.leagueId, leagueName: name, week: a.week, username: a.username, season: a.season }) : null,
    sleeperHref: sleeperWebLineupHref(a.leagueId),
    sleeperLabel: sleeperLabelFor(verb, steps.length),
    handoff: handoffLine(name, verb),
    steps,
    watch,
  };
}
