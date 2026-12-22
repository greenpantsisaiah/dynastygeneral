/**
 * The season plan for a one-season league (redraft, best ball). Isaiah,
 * 2026-12-15, on a one-league redraft reader's brief: "missing some oomph
 * around strategy or strategic thinking into the season or next season, or
 * positioning." Dynasty and keeper teams get a plan (plan-card.ts); a
 * one-season team got "no plan to track" and a build map whose age axis does
 * not apply to it. This is that team's plan, written once here and printed by
 * the brief ("Your season plan") and the league page (SeasonPlanCardView).
 *
 * Every fact is read from canonicals the brief already built, never derived
 * here: the bracket path (`playoffPath`), title odds and their rank
 * (`titleStanding` over the bracket sim or the season sim), the rooms
 * (the build's own room ranks, `classifyLeagueBuilds`), and this week's claim
 * or checked-waivers line (`waiverClaims`). The read joins those facts
 * (readLine): the game ahead, the thinnest room and whether waivers fix it.
 */

import { playoffPath } from "@/lib/strategy/verdict/playoff-path";
import { titleStanding, titleRankWords, type TitleStanding } from "@/lib/strategy/verdict/title-race";
import { placementName } from "@/lib/sleeper/playoff-status";
import { printedPct } from "@/lib/email/trade-desk/league-week";
import { GAME_DAY_WEEKDAY, gameDayEmailSent } from "@/lib/email/brief-schedule";
import { BUILD_POSITIONS, type TeamBuild } from "@/lib/strategy/build/bands";
import { ordinal } from "@/lib/strategy/posture/plan";
import { canStillSet, hasStarted, scoreWords, type GameClock } from "@/lib/decisions/game-clock";
import { endSentence } from "@/lib/voice/end-sentence";
import type { DeskLeague, LeagueKind } from "@/lib/email/trade-desk/model";
import type { WaiverClaim, ClaimHold } from "@/lib/email/trade-desk/waivers";

export const isOneSeasonKind = (k: LeagueKind): boolean => k === "redraft" || k === "best_ball";

/** Where a team's title chance ranks among the teams that can still win, and who leads the rest. */
export interface TitleField {
  /** Teams that can still win the title (alive in the bracket, or every team in the regular season). */
  teams: number;
  standing: TitleStanding;
  /** The other team with the best title chance, as managerLabel prints it. */
  favorite: { label: string; title_pct: number } | null;
  /** The other live teams whose printed title chance equals this team's (titleStanding's tie), as managerLabel prints them. */
  tiedWith?: string[];
}

/**
 * The title field from one simulator run (the bracket sim in the playoffs,
 * the season sim before them). `others` is every other roster's title chance;
 * a roster with `alive: false` is out of the race and not counted.
 */
export function titleField(args: {
  myTitlePct: number;
  others: Array<{ label: string; title_pct: number; alive?: boolean }>;
}): TitleField {
  const live = args.others.filter((o) => o.alive !== false);
  const favorite = [...live].sort((a, b) => b.title_pct - a.title_pct)[0] ?? null;
  return {
    teams: live.length + 1,
    standing: titleStanding(args.myTitlePct, live.map((o) => o.title_pct)),
    favorite: favorite ? { label: favorite.label, title_pct: favorite.title_pct } : null,
    tiedWith: live.filter((o) => printedPct(o.title_pct) === printedPct(args.myTitlePct)).map((o) => o.label),
  };
}

/**
 * THE title-rank clause for both lines of a card (leadLine, fieldLine), one
 * rule for a tie at any place (#773: "you have the tied for the 2nd-best
 * title chance"): "you are tied for the 2nd-best title chance with X; Y has
 * the best", "you have the best title chance; Y has the next best".
 */
export function titleRankClause(f: TitleField, where?: string): string {
  const words = `${titleRankWords(f.standing).replace(/chance$/, "title chance")}${where ? ` ${where}` : ""}`;
  const ties = f.standing.tied > 0 ? (f.tiedWith ?? []) : [];
  // The tie comes first, right after "tied" (design-qa on #777): "you are tied with X for the 2nd-best title chance".
  const mine = f.standing.tied > 0
    ? `you are ${ties.length ? words.replace(/^tied\b/, `tied ${tiedWithWords(ties)}`) : words}`
    : `you have the ${words}`;
  const fav = f.favorite;
  const rival = !fav || (f.standing.rank === 1 && f.standing.tied > 0) ? "" : f.standing.rank === 1 ? `; ${fav.label} has the next best` : `; ${fav.label} has the best`;
  return `${mine}${rival}`;
}

/**
 * "with X", "with X and Y", or, when a manager label holds its own "and"
 * (so "X and Y and Z" would misread) or more than two teams tie,
 * "with 2 other teams (X; Y)" / "with 4 other teams".
 */
function tiedWithWords(ties: string[]): string {
  if (ties.length === 1) return `with ${ties[0]}`;
  if (ties.length === 2 && !ties.some((t) => /\band\b/i.test(t))) return `with ${ties[0]} and ${ties[1]}`;
  const n = `with ${ties.length} other teams`;
  return ties.length <= 3 ? `${n} (${ties.join("; ")})` : n;
}

/** Playoff chance at or above this reads as a playoff team; below LONG_SHOT it is a long shot. Same cutoffs as the /home tile (character.ts). */
const PLAYOFF_TEAM_PCT = 0.5;
const LONG_SHOT_PCT = 0.15;

export type SeasonPlanName = "Title run" | "Title game" | "Champion" | "Playoff team" | "Bubble" | "Long shot" | "Out of the race" | "Season over";

export interface SeasonPlanCard {
  name: SeasonPlanName;
  /** The team's read: the game ahead, the thinnest room and whether waivers fix it (readLine). */
  means: string;
  /** The email's section headline for this league: a fact (title-race rank, or the season over at a record), never the chip. */
  lead: string;
  /** Where the team stands: the bracket path or the season odds, and the title field. Null when no read loaded. */
  standing: string | null;
  /** The bracket path alone ("Seed 3, round 1 vs X."), for the one-league email whose headline already gives the title field (lead). Null outside the bracket. */
  path: string | null;
  /** Best and thinnest starting room, ranked in the league. Null without a build. */
  rooms: string | null;
  /** The one move this week, or the hold and what the reader does next. */
  move: { kind: "move" | "hold"; text: string };
}

type SeasonLeague = Pick<DeskLeague, "kind" | "leagueName" | "playoff" | "verdict" | "builds" | "week" | "waiverHolds" | "addsOff"> & { titleField?: TitleField | null };

/**
 * Whether anything was read for this league. A league that failed to load, or
 * never drafted, has no plan: with no odds the card said "A playoff spot is
 * likely" (#1059). Its row in the week table says why.
 */
export const hasSeasonRead = (l: Pick<DeskLeague, "playoff" | "verdict" | "week" | "builds">): boolean => !!(l.playoff || l.verdict || l.week || l.builds?.length);

function planName(l: SeasonLeague): SeasonPlanName {
  const st = l.playoff?.status.kind;
  if (st === "champion") return "Champion";
  if (st === "alive") return l.playoff!.status.final ? "Title game" : "Title run";
  if (st === "bye") return "Title run";
  // Out of the title race with a game and a lineup this week is not "over" (OR38); best ball sets itself, so nothing is left to do there.
  if (st === "consolation" && l.kind !== "best_ball") return "Out of the race";
  if (st === "eliminated" || st === "consolation") return "Season over";
  if (st === "unknown") return l.playoff!.odds?.alive === false ? "Season over" : "Title run";
  const pct = l.verdict?.odds.playoff_pct ?? l.week?.playoff_now ?? null;
  if (pct == null) return "Playoff team";
  const printed = printedPct(pct);
  if (printed >= PLAYOFF_TEAM_PCT) return "Playoff team";
  return printed >= LONG_SHOT_PCT ? "Bubble" : "Long shot";
}

/** No title left to play for: no rooms and no read of the race, only what is left. */
export const isFinished = (name: SeasonPlanName) => name === "Season over" || name === "Champion" || name === "Out of the race";

/** "third-place game against X", "consolation game": the game an out-of-the-race team still plays. */
function gameLeft(l: SeasonLeague): string {
  const what = `${placementName(l.playoff?.status.placement) ?? "consolation"} game`;
  return l.playoff?.opponent ? `${what} against ${l.playoff.opponent}` : what;
}

/** The thinnest starting room, from the build's own room ranks (null without a build). */
function thinRoom(build: Pick<TeamBuild, "rooms"> | null | undefined) {
  if (!build) return null;
  const rooms = BUILD_POSITIONS.map((p) => build.rooms[p]).filter(Boolean);
  if (rooms.length < 2) return null;
  return [...rooms].sort((a, b) => b.rank - a.rank || a.index - b.index)[0];
}

/**
 * The team's read: what this week's facts mean together. design-qa on #739:
 * "Redraft resets at next season's draft ... every move is for this title"
 * is true of every redraft team; the card already held the facts for a real
 * read (the thinnest room, whether waivers fix it, the game ahead) and never
 * joined them. Every clause here is one of those facts.
 */
function readLine(l: SeasonLeague, name: SeasonPlanName, claim: WaiverClaim | null, hold: ClaimHold | null, rankedOut: ClaimHold | null, clock: GameClock | null): string {
  if (name === "Champion") return "Nothing on this roster carries to next season's draft.";
  if (name === "Out of the race") return endSentence(`Still to play: your ${gameLeft(l)}`);
  if (name === "Season over") return "Nothing on this roster carries over; next season starts at the draft.";
  // A game already won is not the next one to play.
  const opp = l.playoff?.decided ? null : (l.playoff?.opponent ?? null);
  const race =
    name === "Title game" ? (opp ? `One game for the title, against ${opp}.` : "One game left, for the title.")
    : l.playoff && l.playoff.status.kind === "bye" ? "The bye gives you this week to fix a room before your next game."
    : l.playoff ? (opp ? endSentence(`Each game from here is win or go home, starting with ${opp}`) : "Each game from here is win or go home.")
    : name === "Playoff team" ? "A playoff spot is likely, so every move is about the title, not the cut."
    : name === "Bubble" ? "The playoff cut is in doubt, so this week's result outweighs any long-term add."
    : "Only wins in the weeks left reach the playoffs; there is no next year to build for here.";
  const thin = thinRoom(l.builds?.find((b) => b.isMe));
  // A bye has no game and no lineup this week (#717, #780): the lever is the roster for the next game.
  const bye = l.playoff?.status.kind === "bye";
  // Once the game is on, only a starter who has not kicked off can still be set (#979).
  const started = hasStarted(clock);
  const startedLever = clock?.untouched ? "this week's lever is the lineup" : canStillSet(clock) ? "the only lever left is a starter still to play" : clock?.state === "live" ? "no lineup change is left to make" : "the lineup is locked";
  const so = started && !bye && l.kind !== "best_ball" ? "and" : "so";
  const lever = l.kind === "best_ball" ? "Sleeper starts your top scorers, so the only lever is adding one" : bye ? "the roster is the lever this week, not the lineup" : started ? startedLever : "this week's lever is the lineup";
  let room: string;
  if (claim) {
    room = thin && claim.position === thin.pos
      ? `This week's add goes straight to your thinnest room, ${thin.pos}.`
      : thin && claim.position ? `This week's add is for ${claim.position}; ${thin.pos} stays your thinnest room.` : "This week's add is the one roster change worth making.";
  } else if (rankedOut) {
    // The hold below names the add and why it waits; the read says what that means, without naming him twice.
    room = `${thin && thin.pos === rankedOut.position ? `Your thinnest room, ${rankedOut.position},` : `Your ${rankedOut.position} room`} has a waiver upgrade the brief holds back this week, ${so} ${lever}.`;
  } else if (hold?.kind === "checked") {
    // The checked line says what waivers hold (often a free agent just under the 2-point projection edge),
    // so the read claims only what that check proves: no claim clears the bar. Never "no free agent would
    // start" (design-qa on #759: Imaginary Football read that above Geno Smith 1.0 over Bryce Young).
    // Never "ride your starters": the lineup card above this plan can name start/sit changes the same week
    // (QA 2026-12-16, Imaginary Football read "ride your starters" under "Make 2 changes"). A bye week has no
    // lineup to set, so it says when the next game is instead (#780).
    room = `No waiver claim clears the bar this week${thin ? `, ${thin.pos} included` : ""}, ${so} ${l.kind === "best_ball" ? "Sleeper starts your top scorers each week" : bye ? "your roster carries into your next game" : started ? startedLever : "this week's lever is the lineup, not waivers"}.`;
  } else {
    // No claim and no checked line: say only the lever, never a waiver fact the brief did not check.
    room = thin ? `${thin.pos} is your thinnest room; ${lever}${l.kind === "best_ball" ? " there" : ""}.` : `${lever.charAt(0).toUpperCase()}${lever.slice(1)}.`;
  }
  return `${race} ${room}`;
}

/**
 * The section headline for one league in the email: a fact, never the chip repeated.
 * "You are tied for the best title chance of the 8 teams still alive in 777."
 */
function leadLine(l: SeasonLeague, name: SeasonPlanName): string {
  const league = l.leagueName.trim();
  if (name === "Champion") return endSentence(`League champion in ${league}`);
  if (name === "Season over" || name === "Out of the race") {
    const rec = l.playoff?.eliminated?.record ?? (l.week ? `${l.week.record.wins}-${l.week.record.losses}${l.week.record.ties ? `-${l.week.record.ties}` : ""}` : null);
    if (name === "Out of the race") return `${endSentence(`Out of the title race in ${league}${rec ? ` at ${rec}` : ""}`)} ${endSentence(`Your ${gameLeft(l)} is still to play`)}`;
    return `Your season in ${league} is over${rec ? ` at ${rec}` : ""}. Next season starts at the draft.`;
  }
  const f = l.titleField;
  if (f && f.teams >= 2) {
    const who = `of the ${f.teams} teams${l.playoff ? " still alive" : ""} in ${league}`;
    // Before the bracket the card prints no path, so the record rides in the headline.
    const rec = !l.playoff && l.week ? `At ${l.week.record.wins}-${l.week.record.losses}${l.week.record.ties ? `-${l.week.record.ties}` : ""}, ` : "";
    const clause = titleRankClause(f, who);
    return endSentence(rec ? rec + clause : clause.charAt(0).toUpperCase() + clause.slice(1));
  }
  return endSentence(`${name} in ${league}`);
}

/**
 * "Of the 8 teams still alive, you have the 2nd-best title chance; yardmaster9000 has the best."
 * Rank words only: the week table prints the numbers (#644), and ranks and ties follow the printed odds (titleStanding).
 */
function fieldLine(f: TitleField | null | undefined, inBracket: boolean): string | null {
  if (!f || f.teams < 2) return null;
  const who = inBracket ? `Of the ${f.teams} teams still alive` : `Of the ${f.teams} teams`;
  return `${who}, ${titleRankClause(f)}.`;
}

function standingLine(l: SeasonLeague, named: boolean): string | null {
  const path = playoffPath(l.playoff, { numbers: false });
  if (path) return [path.line, fieldLine(l.titleField, true)].filter(Boolean).join(" ");
  if (l.playoff?.decided) return l.playoff.decided;
  if (l.playoff) {
    const st = l.playoff.status.kind;
    if (st === "champion") return "League champion.";
    if (st === "eliminated" || st === "consolation") return endSentence(`${named ? `Out of the title race in ${l.leagueName.trim()}` : "Out of the title race"}${l.playoff.eliminated?.record ? ` at ${l.playoff.eliminated.record}` : ""}`);
    // Bracket not readable yet (status unknown): the week table already says so, so only the title field the odds still carry.
    return l.playoff.odds?.alive === false ? null : fieldLine(l.titleField, true);
  }
  const rec = l.week ? `${l.week.record.wins}-${l.week.record.losses}${l.week.record.ties ? `-${l.week.record.ties}` : ""}` : null;
  const field = fieldLine(l.titleField, false);
  if (!field) return null;
  const lead = [named ? `In ${l.leagueName.trim()}` : null, rec ? `at ${rec}` : null].filter(Boolean).join(" ");
  if (!lead) return field;
  return `${lead.charAt(0).toUpperCase()}${lead.slice(1)}: ${field.charAt(0).toLowerCase()}${field.slice(1)}`;
}

/** "Strongest room: QB, 4th of 12. Thinnest: TE, 9th of 12." from the build's own room ranks. */
export function roomsLine(build: Pick<TeamBuild, "rooms"> | null | undefined): string | null {
  if (!build) return null;
  const rooms = BUILD_POSITIONS.map((p) => build.rooms[p]).filter(Boolean);
  if (rooms.length < 2) return null;
  const best = [...rooms].sort((a, b) => a.rank - b.rank || b.index - a.index)[0];
  const thin = [...rooms].sort((a, b) => b.rank - a.rank || a.index - b.index)[0];
  if (best.pos === thin.pos) return null;
  return `Strongest room: ${best.pos}, ${ordinal(best.rank)} of ${best.of}. Thinnest: ${thin.pos}, ${ordinal(thin.rank)} of ${thin.of}.`;
}

/** The lineup line once this game has started (#979): the score when Sleeper has one, and what can still be set. */
function startedLine(clock: GameClock, against: string): string {
  const score = scoreWords(clock);
  const game = endSentence(`Your game${against} ${clock.state === "final" ? "is played" : "is in progress"}${score ? ` and ${score}` : ""}`);
  return clock.state === "live" ? `${game} ${clock.untouched ? "Your whole lineup is still open." : canStillSet(clock) ? "Check any starter still to play." : "No lineup change is left to make."}` : clock.state === "locked" ? `${game} Every starter has kicked off, so the lineup is locked.` : game;
}

function moveLine(l: SeasonLeague, name: SeasonPlanName, claim: WaiverClaim | null, hold: ClaimHold | null, named: boolean, holdShown = false, now: Date | null = null, clock: GameClock | null = null): SeasonPlanCard["move"] {
  const here = named ? `in ${l.leagueName.trim()}` : "in this league";
  if (name === "Season over" || name === "Champion") return { kind: "hold", text: `Hold: no move left ${here} this season.` };
  if (claim) {
    const drops = [claim.drop, ...(claim.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => d != null).map((d) => d.name);
    return { kind: "move", text: `Move: add ${claim.add.name}${drops.length ? `, drop ${drops.join(" and ")}` : ""}${claim.position ? `, for your ${claim.position} room` : ""}.` };
  }
  const opp = l.playoff?.opponent;
  // Named in the email, so two leagues never print one sentence twice.
  const where = named ? ` ${here}` : "";
  // A bye has no lineup to set this week (#717, #780); name the next game instead.
  const next = l.playoff?.status.kind === "bye" ? (l.playoff.status.next ?? null) : null;
  const lineup = l.playoff?.status.kind === "bye"
    ? endSentence(`No lineup to set${where} this week${next ? `; your next game is ${next.final ? "the title game" : `round ${next.round}`}, week ${next.week}` : ""}`)
    : l.kind === "best_ball"
    ? endSentence(`Sleeper sets your lineup${where}`)
    : clock && hasStarted(clock) && (clock.state !== "live" || !now || gameDayEmailSent(now))
    ? startedLine(clock, opp ? ` against ${opp}` : where)
    : now && gameDayEmailSent(now)
    // This week's game-day email already went (Saturday to Monday): say the action, not an email that is past (#918).
    ? endSentence(`Set your lineup${opp ? ` against ${opp}` : where} before kickoff`)
    : endSentence(`${GAME_DAY_WEEKDAY}'s game-day email sets your lineup${opp ? ` against ${opp}` : where}`);
  if (name === "Out of the race") return { kind: "hold", text: `Hold: no claim ${here} carries to next season. ${lineup}` };
  // Adds turned off in the league's settings: say so, so the hold never reads like a check that found nothing (#410, OR11).
  if (l.addsOff) return { kind: "hold", text: `Hold: adds are turned off ${here}, so there is no claim to make. ${lineup}` };
  if (hold) {
    // One colon per sentence (design-qa on #759: "Hold: no claim in X: checked ..."): the hold's own
    // "No claim in X: why" becomes "no claim in X. Why".
    const m = /^No claim in (.+?): ([\s\S]*)$/.exec(hold.line);
    // The league page already prints this hold as its own card: say the call, not the paragraph again
    // (QA 2026-12-16: 777. printed the same Mendoza / Parkinson paragraph twice, one above the other).
    // A bye-week hold names the week it checked ("for week 16", #818); say that week, not "this week".
    const wk = m ? / for week (\d+)$/.exec(m[1]) : null;
    if (holdShown) return { kind: "hold", text: `Hold: no waiver claim ${m ? `in ${m[1].replace(/ (this week|for week \d+)$/, "")}` : here} ${wk ? `for week ${wk[1]}` : "this week"}. ${lineup}` };
    const body = m ? `no claim in ${m[1]}. ${m[2].charAt(0).toUpperCase()}${m[2].slice(1)}` : `${hold.line.charAt(0).toLowerCase()}${hold.line.slice(1)}`;
    return { kind: "hold", text: `Hold: ${body.replace(/\.$/, "")}. ${lineup}` };
  }
  return { kind: "hold", text: `Hold: no waiver claim named ${here} this week. ${lineup}` };
}

/**
 * The plan card for one one-season league. `claim` is this league's claim in
 * the email (topClaims) and `hold` its checked-waivers line, so the plan, the
 * claim card and /home name the same move.
 */
export function buildSeasonPlan(l: SeasonLeague, opts: { claim?: WaiverClaim | null; hold?: ClaimHold | null; /** This league's best claim when the cross-league cap left it out (rankedOutHolds): named as the hold. */ rankedOut?: ClaimHold | null; /** The email: generic sentences name the league, so two leagues never print one sentence twice. */ named?: boolean; /** The page already renders `hold` as its own card (HoldCard), so the move names the call without repeating the paragraph. */ holdShown?: boolean; /** The clock: once this week's game-day email has gone, the move no longer points to it. */ now?: Date | null; /** This league's game (`gameClockFor`): once it starts, nothing says "before kickoff" (#979). */ clock?: GameClock | null } = {}): SeasonPlanCard {
  const named = opts.named ?? false;
  const name = planName(l);
  return {
    name,
    means: readLine(l, name, opts.claim ?? null, opts.hold ?? null, opts.claim ? null : (opts.rankedOut ?? null), opts.clock ?? null),
    lead: leadLine(l, name),
    standing: standingLine(l, named),
    path: playoffPath(l.playoff, { numbers: false })?.line ?? null,
    rooms: isFinished(name) ? null : roomsLine(l.builds?.find((b) => b.isMe)),
    // A claim the cross-league cap left out is this league's hold: it names the add and why it waits.
    move: moveLine(l, name, opts.claim ?? null, opts.rankedOut ?? opts.hold ?? null, named, !!opts.holdShown && !opts.rankedOut, opts.now ?? null, opts.clock ?? null),
  };
}

/** The checked-waivers line the brief prints for this league; the league page passes the same one (design-qa on #739: page and brief disagreed). */
export function seasonPlanHold(l: Pick<DeskLeague, "waiverHolds">): ClaimHold | null {
  return l.waiverHolds?.find((h) => h.kind === "checked") ?? l.waiverHolds?.[0] ?? null;
}
