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
 * or checked-waivers line (`waiverClaims`). The one sentence of strategy is a
 * rule of the format, not a model: a one-season roster resets at the next
 * draft, so nothing held carries over and every move is for this title.
 */

import { playoffPath } from "@/lib/strategy/verdict/playoff-path";
import { titleStanding, titleRankWords, type TitleStanding } from "@/lib/strategy/verdict/title-race";
import { printedPct } from "@/lib/email/trade-desk/league-week";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";
import { BUILD_POSITIONS, type TeamBuild } from "@/lib/strategy/build/bands";
import { ordinal } from "@/lib/strategy/posture/plan";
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
  };
}

/** Playoff chance at or above this reads as a playoff team; below LONG_SHOT it is a long shot. Same cutoffs as the /home tile (character.ts). */
const PLAYOFF_TEAM_PCT = 0.5;
const LONG_SHOT_PCT = 0.15;

export type SeasonPlanName = "Title run" | "Title game" | "Champion" | "Playoff team" | "Bubble" | "Long shot" | "Season over";

export interface SeasonPlanCard {
  name: SeasonPlanName;
  /** The format's rule, said as the plan: what carries to next season (nothing) and what that means now. */
  means: string;
  /** Where the team stands: the bracket path or the season odds, and the title field. Null when no read loaded. */
  standing: string | null;
  /** Best and thinnest starting room, ranked in the league. Null without a build. */
  rooms: string | null;
  /** The one move this week, or the hold and what the reader does next. */
  move: { kind: "move" | "hold"; text: string };
}

type SeasonLeague = Pick<DeskLeague, "kind" | "leagueName" | "playoff" | "verdict" | "builds" | "week"> & { titleField?: TitleField | null };

function planName(l: SeasonLeague): SeasonPlanName {
  const st = l.playoff?.status.kind;
  if (st === "champion") return "Champion";
  if (st === "alive") return l.playoff!.status.final ? "Title game" : "Title run";
  if (st === "bye") return "Title run";
  if (st === "eliminated" || st === "consolation") return "Season over";
  if (st === "unknown") return l.playoff!.odds?.alive === false ? "Season over" : "Title run";
  const pct = l.verdict?.odds.playoff_pct ?? l.week?.playoff_now ?? null;
  if (pct == null) return "Playoff team";
  const printed = printedPct(pct);
  if (printed >= PLAYOFF_TEAM_PCT) return "Playoff team";
  return printed >= LONG_SHOT_PCT ? "Bubble" : "Long shot";
}

function meansLine(kind: LeagueKind, name: SeasonPlanName): string {
  const resets = kind === "best_ball" ? "Best ball resets at next season's draft" : "Redraft resets at next season's draft";
  if (name === "Season over" || name === "Champion") return `${resets}, so nothing on this roster carries over. Next season starts at that draft.`;
  const lineup = kind === "best_ball" ? " Sleeper starts your top scorers each week, so depth that scores now is the only lever." : "";
  return `${resets}, so nothing on this roster carries over: a player is worth only what he scores in the weeks left. Every move is for this title.${lineup}`;
}

/**
 * "Of the 8 teams still alive, you have the 2nd-best title chance; yardmaster9000 has the best."
 * Rank words only: the week table prints the numbers (#644), and ranks and ties follow the printed odds (titleStanding).
 */
function fieldLine(f: TitleField | null | undefined, inBracket: boolean): string | null {
  if (!f || f.teams < 2) return null;
  const who = inBracket ? `Of the ${f.teams} teams still alive` : `Of the ${f.teams} teams`;
  const words = titleRankWords(f.standing).replace(/chance$/, "title chance");
  const fav = f.favorite;
  if (f.standing.rank === 1 && f.standing.tied > 0) return `${who}, you are ${words}${fav && f.standing.tied === 1 ? ` with ${fav.label}` : ""}.`;
  const mine = `you have the ${words}`;
  if (!fav) return `${who}, ${mine}.`;
  return `${who}, ${mine}; ${f.standing.rank === 1 ? `${fav.label} is next` : `${fav.label} has the best`}.`;
}

function standingLine(l: SeasonLeague, named: boolean): string | null {
  const path = playoffPath(l.playoff, { numbers: false });
  if (path) return [path.line, fieldLine(l.titleField, true)].filter(Boolean).join(" ");
  if (l.playoff) {
    const st = l.playoff.status.kind;
    if (st === "champion") return "League champion.";
    if (st === "eliminated" || st === "consolation") return endSentence(`${named ? `${l.leagueName.trim()}: out` : "Out"} of the title race${l.playoff.eliminated?.record ? ` at ${l.playoff.eliminated.record}` : ""}`);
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

function moveLine(l: SeasonLeague, name: SeasonPlanName, claim: WaiverClaim | null, hold: ClaimHold | null, named: boolean): SeasonPlanCard["move"] {
  const here = named ? `in ${l.leagueName.trim()}` : "in this league";
  if (name === "Season over" || name === "Champion") return { kind: "hold", text: `Hold: no move left ${here} this season.` };
  if (claim) {
    const drops = [claim.drop, ...(claim.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => d != null).map((d) => d.name);
    return { kind: "move", text: `Move: add ${claim.add.name}${drops.length ? `, drop ${drops.join(" and ")}` : ""}${claim.position ? `, for your ${claim.position} room` : ""}.` };
  }
  const opp = l.playoff?.opponent;
  // Named in the email, so two leagues never print one sentence twice.
  const where = named ? ` ${here}` : "";
  const lineup = l.kind === "best_ball"
    ? endSentence(`Sleeper sets your lineup${where}`)
    : endSentence(`${GAME_DAY_WEEKDAY}'s game-day email sets your lineup${opp ? ` against ${opp}` : where}`);
  if (hold) return { kind: "hold", text: `Hold: ${hold.line.charAt(0).toLowerCase()}${hold.line.slice(1).replace(/\.$/, "")}. ${lineup}` };
  return { kind: "hold", text: `Hold: no waiver add clears the bar ${here} this week. ${lineup}` };
}

/**
 * The plan card for one one-season league. `claim` is this league's claim in
 * the email (topClaims) and `hold` its checked-waivers line, so the plan, the
 * claim card and /home name the same move.
 */
export function buildSeasonPlan(l: SeasonLeague, opts: { claim?: WaiverClaim | null; hold?: ClaimHold | null; /** The email: generic sentences name the league, so two leagues never print one sentence twice. */ named?: boolean } = {}): SeasonPlanCard {
  const named = opts.named ?? false;
  const name = planName(l);
  return {
    name,
    means: meansLine(l.kind, name),
    standing: standingLine(l, named),
    rooms: name === "Season over" || name === "Champion" ? null : roomsLine(l.builds?.find((b) => b.isMe)),
    move: moveLine(l, name, opts.claim ?? null, opts.hold ?? null, named),
  };
}
