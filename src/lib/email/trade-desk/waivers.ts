/**
 * "Worth claiming": the weekly brief's waiver pickups (Isaiah, 2026-12-01:
 * "the section about trades includes waiver wire / players to pick up
 * analysis"; spec email-redesign/BUILD_SPEC.md "waiver claims").
 *
 * A claim fires only from facts the engine already has:
 *  - a need at a position: fewer healthy players than the league starts
 *    there (an empty slot, always claimed), one of the user's top starters
 *    is Out / IR / PUP / suspended, or fewer startable players
 *    (startable_counts, the canonical depth) than the league starts;
 *  - and an unrostered player at that position, on an NFL team and not
 *    injured. For an upgrade his value must beat the drop's; for an empty
 *    slot any healthy starter beats nobody.
 * The drop follows the ONE drop order (`compareDrops`, roster-room.ts): a
 * veteran who has lost his job first (when the add outvalues him), then the
 * least value; never one the lineup needs this week, never IR or taxi. The
 * three analysts read the same list (`dropVoices`), and the card prints
 * their split in one line, so the email and Coach argue from one call.
 *
 * No points projection and no FAAB amount: the bid is "your call" until
 * bids are graded. Pure: build-brief passes everything in.
 */

import { beforeMark, endSentence } from "@/lib/voice/end-sentence";
import type { Position } from "@/lib/strategy/archetypes/schema";
import type { ProjectedWeeks, RecentProduction } from "@/lib/players/recent-production";
import { compareDrops, dropRoleOf, emptySpotCostLine, projectedPtsLine, wontScoreLine } from "@/lib/roster/roster-room";
import { isStash, keepWord, notLineupFix } from "@/lib/roster/stash-word";
import { ageAheadClause, fadingClause, horizonSeasons, valueAhead, type RosterHorizon } from "@/lib/roster/roster-horizon";
import { dropVoices, type DropVoices } from "@/lib/roster/drop-voices";
import { evenGap } from "@/lib/strategy/verdict/ask";
import { countNoun } from "@/lib/voice/count-noun";
import { pickHoleFreeAgent } from "@/lib/roster/free-agent-pick";
import { SLOT_ELIGIBLE, SLOT_LABEL, SWAP_GAP_PTS, expectedPts, type PpgRead } from "@/lib/email/game-day/lineup";
import { blendInputs, pts1 as sharedPts1 } from "@/lib/email/game-day/expected-words";
import { ordinal } from "@/lib/strategy/posture/plan";
import { chicagoParts } from "@/lib/decisions/week-clock";

export const WAIVER_POSITIONS: Position[] = ["QB", "RB", "WR", "TE"];
/** Injury statuses that keep a player out this week (Sleeper injury_status). */
const OUT = new Set(["OUT", "IR", "PUP", "SUS", "SUSPENDED", "DOUBTFUL", "COV", "NA"]);
export const isOut = (status: string | null | undefined): boolean => !!status && OUT.has(status.toUpperCase());

export interface WaiverPlayerFact {
  id: string;
  name: string;
  position: Position | null;
  team: string | null;
  injury: string | null;
  /** Sleeper player `status` ("Active", "Inactive", ...). */
  status?: string | null;
  /** Sleeper depth chart slot (1 = starter); null when he is not on it. */
  depthOrder?: number | null;
  /** Sleeper years_exp (0 = rookie). */
  yearsExp?: number | null;
  age?: number | null;
  /** His team's ruled-out starter at his position, when he is next up (waiver-pool.ts; free-agent-pick.ts). */
  startsFor?: { id: string; name: string; injury: string } | null;
}

const nameList = (ns: string[]) => (ns.length <= 1 ? ns.join("") : `${ns.slice(0, -1).join(", ")} and ${ns[ns.length - 1]}`);

/**
 * Why a stash claim was withdrawn, from the pool the engine checked. Says
 * "everyone on your bench is projected to score" only when that is true; a
 * young stash projected for nothing, or a player who will not score but is
 * worth more than the add, is named with his own reason (reviewer on #358).
 */
function holdReason(pool: readonly { v: number; lost_role?: boolean; no_return?: boolean; projected?: { weeks: number; of: number } | null; f?: { name?: string; position?: Position | null; age?: number | null } | null; id: string }[], adds = 1): string {
  const name = (p: (typeof pool)[number]) => p.f?.name ?? p.id;
  const plays = (p: (typeof pool)[number]) => !!p.projected && p.projected.weeks > 0;
  const worthMore = pool.filter((p) => !plays(p) && (p.lost_role || p.no_return)).map(name);
  const waiting = pool.filter((p) => !plays(p) && !p.lost_role && !p.no_return);
  const young = waiting.filter((p) => isStash(p.f)).map(name);
  const depth = waiting.filter((p) => !isStash(p.f)).map(name);
  if (!worthMore.length && !waiting.length) return "everyone on your bench is projected to score";
  const parts: string[] = [];
  if (young.length) parts.push(`${nameList(young)} ${young.length > 1 ? "are young stashes" : "is a young stash"} to hold`);
  if (depth.length) parts.push(`${nameList(depth)} ${depth.length > 1 ? "are" : "is"} bench depth to hold`);
  if (worthMore.length) parts.push(`${nameList(worthMore)} will not score but ${worthMore.length > 1 ? "are" : "is"} worth more than ${adds === 1 ? "him" : adds === 2 ? "either of them" : "any of them"}`);
  if (pool.some(plays)) parts.push("everyone else is projected to score");
  return `nobody on your bench should go for ${adds === 1 ? "him" : "them"}: ${parts.join("; ")}`;
}

/**
 * The one reason a stash hold keeps its would-be drop (#818): the line answers
 * with him alone, never with a bench scan that says "nobody should go" and then
 * names who would. He is projected to score, he is a young stash or bench depth (keepWord), or he will
 * not score but is worth more than the add.
 */
type HoldKeep = { name: string; v: number; stash: boolean; lost_role?: boolean; no_return?: boolean; projected?: { weeks: number; of: number; perWeek: number } | null };
function keepReason(keep: HoldKeep, adds: number): string {
  const pts = projectedPtsLine(keep.projected);
  if (pts) return pts;
  if (!keep.lost_role && !keep.no_return) return keepWord(keep.stash);
  // Idle and still kept means he is worth at least the add (else he would be the drop).
  return `who will not score but is worth at least as much as ${adds === 1 ? "him" : adds === 2 ? "either of them" : "any of them"}`;
}

// "Keep X, the would-be drop, projected for 7.2 points a week": the same number the card that cuts him for an empty spot prints.
// `start` is what this week's projections say (startWords); without it the line says only that he is a stash or bench depth (notLineupFix).
// With a keep, his reason is the whole answer (#818); with none, `reason` is the bench scan. When every add is
// worth less than everyone on the bench, the line says only that (no drop to name). `forWeek` names the week the
// check is for when this week has no game (a playoff bye).
type HoldAdd = { name: string; value: number; stash: boolean; start?: { e: StartEdge; pos: string } | null };
const holdLine = (leagueName: string, adds: HoldAdd[], reason: string, keep: HoldKeep | null, forWeek?: number | null) => {
  // "for week 16" bridges a name ending in "." on its own ("No claim in 777. for week 16:").
  const lead = forWeek ? `No claim in ${leagueName.trim()} for week ${forWeek}` : `No claim in ${beforeMark(leagueName)}`;
  // keepProjected is a two-week average and projectedPtsLine always names that window (#868; design-qa: one window per line).
  // The keep is the player the stash would have cut, so the line says so (#798: a bare "Keep X, 1.2 points a
  // week" read as advice nobody had asked for).
  const worthLess = !!keep && adds.every((a) => a.value < keep.v);
  const keepTail = keep && !worthLess ? `. Keep ${keep.name}, the would-be drop, ${keepReason(keep, adds.length)}` : "";
  const why = worthLess ? `${adds.length > 1 ? "they are" : "he is"} worth less than everyone on your bench` : keep ? "" : reason;
  const starts = adds.every((a) => a.start);
  if (starts && adds.length > 1) {
    // Several adds: one short item each, the shared clause once (design-qa: a 92-word Europa line on a phone).
    const none = adds.every((a) => a.start!.e.addPts == null || a.start!.e.gap < SWAP_GAP_PTS);
    const items = adds.map((a) => startItem(a.name, a.start!.e, a.start!.pos)).join("; ");
    const head = none ? "none of them would change your lineup this week, by the engine's expected points" : "the engine's expected points this week against your starters";
    return endSentence(`${lead}: ${head}: ${items}${why ? `. ${why.charAt(0).toUpperCase()}${why.slice(1)}` : ""}${keepTail}`);
  }
  const said = starts
    ? `${adds[0].name} (${valuePts(adds[0].value)}) ${startWords(adds[0].start!.e, adds[0].start!.pos)}`
    : notLineupFix(adds.map((a) => ({ label: `${a.name} (${valuePts(a.value)})`, stash: a.stash })));
  // endSentence: "Keep Gregory Desrosiers Jr." ends on the name's own period, never "Jr.." (#695 class).
  const inputs = starts ? startInputs(adds[0].start!.e) : "";
  return `${endSentence(`${lead}: ${said}${why ? `, and ${why}` : ""}${keepTail}`)}${inputs ? ` ${inputs}` : ""}`;
};

/** One decimal, as Sleeper prints projections. */
const pts1 = sharedPts1;

/**
 * What the engine expects from an add against the lineup he would join: the weakest of the best
 * healthy players at his position by the engine's expected points this week (`expectedPts`, the
 * start/sit measure: 75% Sleeper projection plus 25% season rate on this roster). Null when
 * projections are unknown. "Would not start" is only ever printed from this comparison (QA on #739:
 * the brief said no free agent would start while Geno Smith projected 20.1 over Kirk Cousins's 18.3).
 * One measure for one question (OR39, #860): the claim card and the lineup row read the same number.
 */
/** `vs` is the weakest of the best healthy players at the position by expected points this week. */
export type StartEdge = {
  addPts: number | null;
  /** Inputs the expected points were built from, for the sentence that names them (blendInputs). */
  add?: { name: string; proj: number | null; ppg?: Pick<PpgRead, "games" | "shrunk"> | null };
  /** `slot` / `pos` when the weakest spot is a flex spot another position holds ("superflex", "WR"). */
  vs: { id: string; name: string; pts: number; rank: number; proj?: number; ppg?: Pick<PpgRead, "games" | "shrunk"> | null; slot?: string; pos?: string };
  gap: number;
};
/** "is expected to score 8.6 points this week, under your best TE, Chig Okonkwo (9.3), so he would not start for you". The bar is the engine's expected points on both sides. */
export function startWords(e: StartEdge, pos: string): string {
  // Never "your starting": the bar is the expected-points lineup, which can differ from the lineup the user set
  // (design-qa round 2: Bryce Young read as "your starting QB" while Kirk Cousins started).
  const vs = e.vs.slot
    ? `your ${e.vs.slot}, ${e.vs.name} (${e.vs.pos ? `${e.vs.pos}, ` : ""}${pts1(e.vs.pts)})`
    : `your ${e.vs.rank > 1 ? `${ordinal(e.vs.rank)}-best` : "best"} ${pos}, ${e.vs.name} (${pts1(e.vs.pts)})`;
  if (e.addPts == null) return `has no Sleeper projection this week, so the engine has no number for him against ${vs}; he would not start for you`;
  const proj = `is expected to score ${pts1(e.addPts)} points this week`;
  // The word follows the printed numbers (#919: "7.9, under your best TE, Sam LaPorta (7.9)").
  if (e.gap === 0) return `${proj}, level with ${vs}, so he would not start for you`;
  if (e.gap < 0) return `${proj}, under ${vs}, so he would not start for you`;
  if (e.gap < SWAP_GAP_PTS) return `${proj}, ${pts1(e.gap)} over ${vs}, under the ${SWAP_GAP_PTS}-point edge a lineup change needs`;
  return `${proj}, ${pts1(e.gap)} over ${vs}`;
}
/** The short form for a line naming several adds: "Pat Freiermuth (TE) 8.6 vs your Chig Okonkwo 9.3". */
export function startItem(name: string, e: StartEdge, pos: string): string {
  return `${name} (${pos}) ${e.addPts == null ? "no projection" : pts1(e.addPts)} vs your ${e.vs.name} ${pts1(e.vs.pts)}`;
}
/**
 * The sentence naming what the two expected numbers were built from (the shared blendInputs builder,
 * the one the start/sit swap reason prints). Empty when the add has no projection or inputs are missing.
 */
export function startInputs(e: StartEdge): string {
  if (e.addPts == null || !e.add || e.add.proj == null || e.vs.proj == null) return "";
  // A dropped player re-added has games for this roster; only a player with none reads as a free agent.
  const addPpg = e.add.ppg ?? null;
  const none = !addPpg || addPpg.games === 0;
  return blendInputs({ name: e.add.name, proj: e.add.proj, ppg: addPpg, freeAgent: none, wasYours: !none }, { name: e.vs.name, proj: e.vs.proj, ppg: e.vs.ppg ?? null });
}
/** The gap a reader computes from the two printed numbers, never from unrounded ones (design-qa: 19.4 - 17.8 printed as 1.5). */
export const printedGap = (add: number, vs: number) => Math.round((Number(pts1(add)) - Number(pts1(vs))) * 10) / 10;

/**
 * A claim the engine checked and withdrew: the add would only be a stash and
 * no lineup-safe drop will not score and is worth less (Isaiah, Dec 3: keep Jalen
 * McMillan). Printed as one line so the brief and /home say what was checked.
 */
export interface ClaimHold {
  leagueId: string;
  leagueName: string;
  position: Position;
  /** `stash`: his case is future value (isStash). Absent on claims saved before #983. */
  add: { id: string; name: string; team: string | null; value: number; stash?: boolean };
  /** Other stashes withdrawn in the same league; one line names them all. */
  alsoAdds?: { id: string; name: string; team: string | null; value: number; stash?: boolean }[];
  keep: { id: string; name: string } | null;
  line: string;
  /** /home only: the emailed claim this replaces ("add X, drop Y"), when the brief said otherwise. */
  changedFrom?: string | null;
  /** "stash": a claim the engine withdrew. "checked": no claim fired, and the line says what was checked (OR16). */
  kind?: "stash" | "checked";
  /** The line answers for the seasons ahead (OR38), a different question from this week's lineup, so a lineup change never hides it. */
  nextSeason?: boolean;
}

export interface WaiverClaim {
  leagueId: string;
  leagueName: string;
  position: Position;
  /** `stash`: his case is future value (isStash). Absent on claims saved before #983. */
  add: { id: string; name: string; team: string | null; value: number; stash?: boolean };
  drop: { id: string; name: string; value: number; position?: Position | null } | null;
  /** Why this is the drop (or why none is needed). */
  dropWhy?: string | null;
  /** A second bench player within CLOSE_DROP value points: the drop is a judgment call. */
  dropAlt?: { name: string; value: number } | null;
  /** The three analysts on this drop (dropVoices over the same ordered pool). */
  dropVoices?: DropVoices | null;
  /** /home only: the drops the brief named, when the engine's drop order has since changed (pinEmailedClaims). */
  dropChangedFrom?: string[] | null;
  /** More drops when the roster is over its limit: one add then needs overLimit + 1 cuts. */
  extraDrops?: { id: string; name: string; value: number; position?: Position | null }[];
  /** Active players over the league's roster spots (0 when at or under). */
  overLimit?: number;
  /** Why the claim fires, as a plain fact. */
  reason: string;
  /** Empty slot: why this add is the one to start this week (pickHoleFreeAgent reason, "Jayden Daniels's backup"). */
  pickReason?: string | null;
  /** empty_slot: nobody healthy to start. stash: a starter is out but healthy players cover the spot, so the add is a value upgrade. thin: no starter-tier depth. */
  reasonKind: "empty_slot" | "stash" | "thin";
  /** The league's team is still in this season's title race (set by the model, rankableClaims). A thin-room fix for such a team ranks above a stash. */
  inTitleRace?: boolean;
  /**
   * thin only: Sleeper projects the add above a current starter at his position this week, the
   * same starts-check that turns a thin upgrade into a stash (#750). Only such a claim ranks as a
   * lineup fix (claimRank); unknown projections read false (incident #752: Mayfield 17.3 under
   * Bryce Young's 19.1 was ranked as a title-race lineup fix).
   */
  startsThisWeek?: boolean;
  /** "next_season": the add and the drop are judged on the coming seasons (`rosterHorizon`). Absent: this season. */
  /** Next-season claims: the sentence that says the add was too close to call, and the seasons it is for ("2027 and 2028"). */
  closeCall?: string | null;
  forSeasons?: string;
  horizon?: RosterHorizon;
  /** Value the add has over the drop (0-100 scale). */
  gain: number;
  /** "Waivers run Wed" style label, or null when the league does not say. After this week's run (claimTiming): "Waivers ran Wed". */
  runsLabel: string | null;
  /** FAAB league and the bid still counts for this week (false once this week's run is over). */
  faab: boolean;
  /** Sleeper waiver_day_of_week (0..6, Mon..Sun), null for daily or unknown. Older saved claims lack it (waiverDayOf reads the label). */
  waiverDay?: number | null;
  /** This week's waiver run is over: the add is a free-agent add now, not a bid (claimTiming, issue #796). */
  addNow?: boolean;
  /**
   * The add was dropped inside the league's waiver_clear_days: he stays on waivers until this day
   * (onWaiversMap, #849), so claimTiming never turns the claim into "add now" before it, and the
   * chip says he clears then.
   */
  onWaiversUntil?: { at: string; label: string } | null;
  /**
   * The add's kickoff in the week the claim is for (nflverse schedule, the one Game Day reads):
   * ISO time and "Sun 12:00 PM CT". Null when his team has no game or the schedule was down.
   * Claims saved before it read it from the schedule at render (claimTiming's kickoffOf).
   */
  addKickoff?: { at: string; label: string } | null;
  /** His game has kicked off: Sleeper locks him, so this week's add is gone and the card is not shown (claimTiming). */
  locked?: boolean;
}

// Sleeper counts waiver_day_of_week from Monday: its default 2 clears Wednesday.
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Sleeper waiver settings to a label. waiver_type 2 = FAAB; waiver_day_of_week 0..6 (Mon..Sun). */
export function waiverRuns(settings: Record<string, unknown> | null | undefined): { label: string | null; faab: boolean; day: number | null } {
  const s = settings ?? {};
  const faab = Number(s.waiver_type) === 2;
  const d = Number(s.waiver_day_of_week);
  const daily = Number(s.daily_waivers) === 1;
  if (daily) return { label: "Waivers run daily", faab, day: null };
  const known = Number.isInteger(d) && d >= 0 && d <= 6;
  return { label: known ? `Waivers run ${DAY[d]}` : null, faab, day: known ? d : null };
}

/**
 * Sleeper processes a league's waivers overnight on its waiver day; by this
 * hour (Chicago time) that day the run is over. A schedule fact, not a model.
 */
export const WAIVER_RUN_DONE_HOUR_CT = 6;

/** The claim's waiver day: the stored field, else read back from its label (claims saved before #796). */
export function waiverDayOf(c: Pick<WaiverClaim, "waiverDay" | "runsLabel">): number | null {
  if (c.waiverDay != null) return c.waiverDay;
  const m = /^Waivers run (\w{3})$/.exec(c.runsLabel ?? "");
  const i = m ? DAY.indexOf(m[1]) : -1;
  return i >= 0 ? i : null;
}

/**
 * THE claim clock (issue #796): is this week's claim still a waiver bid, or
 * has this week's run already happened, so the add is a free agent now?
 *
 * The claim week starts Tuesday (the brief's day, Chicago time). A weekly
 * run on day d is over once the clock passes d at WAIVER_RUN_DONE_HOUR_CT
 * inside that week (Tuesday through Monday). After the run a bid would
 * process next week, so every surface says "add now" instead of "bid". Daily or
 * unknown waivers keep the claim as it is. Once the add's own game has kicked
 * off (`addKickoff`, filled from `kickoffOf` for claims saved without it) the
 * claim is `locked`: surfaces drop it through `openClaims`. Idempotent.
 */
export function claimTiming<C extends Pick<WaiverClaim, "waiverDay" | "runsLabel" | "faab" | "addNow"> & Partial<Pick<WaiverClaim, "add" | "addKickoff" | "locked" | "onWaiversUntil">>>(
  c0: C,
  now: Date | null | undefined,
  opts: { kickoffOf?: (team: string) => { at: string; label: string } | null | undefined } = {},
): C {
  if (!now) return c0;
  let c = c0;
  // The add's own clock: read from the schedule when the saved claim predates it.
  if (c.addKickoff === undefined && c.add?.team && opts.kickoffOf) {
    const k = opts.kickoffOf(c.add.team);
    if (k) c = { ...c, addKickoff: k };
  }
  // Once his game kicks off Sleeper locks him: no add, bid or start fills this week's spot with him (AI7).
  if (!c.locked && c.addKickoff && now.getTime() >= Date.parse(c.addKickoff.at)) c = { ...c, locked: true };
  // Dropped inside the clear period: still on waivers after the run, so a claim, not an add (#849).
  if (c.onWaiversUntil && now.getTime() < Date.parse(c.onWaiversUntil.at)) return c.addNow ? { ...c, addNow: false } : c;
  if (c.addNow) return c;
  const d = waiverDayOf(c);
  if (d == null) return c;
  const { weekday, hour } = chicagoParts(now);
  const today = DAY.indexOf(weekday);
  if (today < 0) return c;
  // Offsets from Tuesday (0) through Monday (6).
  const sinceTue = (today - 1 + 7) % 7;
  const runAt = (d - 1 + 7) % 7;
  const over = runAt < sinceTue || (runAt === sinceTue && hour >= WAIVER_RUN_DONE_HOUR_CT);
  if (!over) return c;
  return { ...c, waiverDay: d, runsLabel: `Waivers ran ${DAY[d]}`, faab: false, addNow: true };
}

/**
 * The action chip a claim card prints beside its waiver label: a bid before the
 * run, an add after it with the add's kickoff as its by-when ("Add by Sun
 * 12:00 PM CT, PIT kickoff", one line at 390). With no schedule read the add
 * prints without a clock rather than a guessed one.
 */
export function claimActionChip(c: Pick<WaiverClaim, "faab" | "addNow"> & Partial<Pick<WaiverClaim, "add" | "addKickoff" | "onWaiversUntil">>): string | null {
  if (!c.addNow && c.onWaiversUntil) {
    // FAAB leagues keep the clear day too (design-qa on #956: 12 Man. read only "Bid: your call").
    const verb = c.faab ? "bid on him" : "claim him";
    // Clears after his game: only a stash keeps such a player (a lineup claim moves to the next free agent in build-brief).
    if (c.addKickoff && Date.parse(c.onWaiversUntil.at) > Date.parse(c.addKickoff.at)) return `On waivers until ${c.onWaiversUntil.label}, after his game: ${verb} ${c.add?.stash ? "as a stash" : "for bench depth"}`;
    return `On waivers until ${c.onWaiversUntil.label}: ${verb}`;
  }
  if (c.addNow) {
    return c.addKickoff && c.add?.team ? `Add by ${c.addKickoff.label}, ${c.add.team} kickoff` : "Free agent: add now";
  }
  return c.faab ? "Bid: your call" : null;
}

/** Claims a surface still shows: a claim whose add has kicked off is past its window (claimTiming). */
export function openClaims<C extends Pick<WaiverClaim, "locked">>(claims: readonly C[]): C[] {
  return claims.filter((c) => !c.locked);
}

/** Sleeper team -> kickoff in a week's schedule, in the claim's saved shape. */
export function kickoffLookup(schedule: { byTeam: Map<string, { at: Date; label: string; day: string }> } | null | undefined): (team: string) => { at: string; label: string } | null {
  return (team) => {
    const k = schedule?.byTeam.get(team);
    return k ? { at: k.at.toISOString(), label: `${k.day} ${k.label} CT` } : null;
  };
}

/** A player of another position holding a flex spot that a position's starter count includes. */
export type FlexCover<T> = { player: T; slot: string };

/**
 * Who holds the flex spots a position's starter count includes (getHardStarterReqs counts a
 * SUPER_FLEX as a QB spot) when that position is short of healthy players. Fills the league's
 * lineup slots (league.roster_positions) the way a lineup is set: single-position slots first, then
 * the narrowest flex first, each with the best remaining eligible player by `order`. Returns, per
 * position, the players of OTHER positions in those spots. A spot one of them holds is not empty
 * (#817, 12 Man.: George Pickens held the superflex while the brief said "a QB spot in your lineup
 * is empty, and an empty spot scores 0").
 */
export function flexCovers<T>(args: {
  rosterPositions: readonly string[];
  /** Healthy players who can start this week. */
  players: readonly T[];
  posOf: (p: T) => Position | null | undefined;
  idOf: (p: T) => string;
  need: Partial<Record<Position, number>>;
  /** Higher starts first (this week's projection when known, else value). */
  order: (p: T) => number;
}): Partial<Record<Position, FlexCover<T>[]>> {
  const slots = args.rosterPositions.map((s) => (s === "DEF" ? "DST" : s)).filter((s) => (SLOT_ELIGIBLE[s]?.length ?? 0) > 0);
  const sorted = [...args.players].sort((a, b) => args.order(b) - args.order(a));
  const used = new Set<string>();
  const take = (eligible: readonly Position[]) => {
    const p = sorted.find((x) => !used.has(args.idOf(x)) && eligible.includes(args.posOf(x) as Position));
    if (p) used.add(args.idOf(p));
    return p ?? null;
  };
  const hard = slots.filter((s) => SLOT_ELIGIBLE[s].length === 1);
  hard.forEach((s) => take(SLOT_ELIGIBLE[s]));
  // Narrowest flex first (FLEX before SUPER_FLEX), so a QB-eligible spot is filled last.
  const flex = slots.filter((s) => SLOT_ELIGIBLE[s].length > 1).sort((a, b) => SLOT_ELIGIBLE[a].length - SLOT_ELIGIBLE[b].length);
  const filled = flex.map((slot) => ({ slot, player: take(SLOT_ELIGIBLE[slot]) }));
  const out: Partial<Record<Position, FlexCover<T>[]>> = {};
  for (const pos of WAIVER_POSITIONS) {
    const extra = (args.need[pos] ?? 0) - hard.filter((s) => SLOT_ELIGIBLE[s][0] === pos).length;
    if (extra <= 0) continue;
    // The spots the count includes: the widest flex spots that take this position (SUPER_FLEX for QB).
    const counted = filled.filter((f) => SLOT_ELIGIBLE[f.slot].includes(pos)).sort((a, b) => SLOT_ELIGIBLE[b.slot].length - SLOT_ELIGIBLE[a.slot].length).slice(0, extra);
    const covers: FlexCover<T>[] = counted.flatMap((f) => (f.player != null && args.posOf(f.player) !== pos ? [{ slot: f.slot, player: f.player }] : []));
    if (covers.length) out[pos] = covers;
  }
  return out;
}

export function waiverClaims(args: {
  leagueId: string;
  leagueName: string;
  settings: Record<string, unknown> | null | undefined;
  /** The user's rostered ids (taxi and reserve included). */
  myPlayerIds: readonly string[];
  /** Ids on the user's IR / reserve (they hold no bench spot, so they are never the drop). */
  reserveIds: readonly string[];
  taxiIds: readonly string[];
  /** Realistic starters per position (canonical effectiveStarterReqs). */
  starterReqs: Partial<Record<Position, number>>;
  /** Canonical startable depth (annotateStartableDepth). */
  startable: Partial<Record<Position, number>> | undefined;
  /** Unrostered players, best first, with facts resolved. */
  available: WaiverPlayerFact[];
  facts: (id: string) => WaiverPlayerFact | undefined;
  valueOf: (id: string) => number | undefined;
  /** Active roster spots (league.roster_positions length). Unknown means assume full. */
  rosterSpots?: number | null;
  /** Recent weeks per player (recentProductionReader), so a veteran who lost his job reads as the drop. */
  recentOf?: (id: string) => RecentProduction | null;
  /** Sleeper projections for the coming weeks (loadProjectedReader). */
  projectedOf?: (id: string) => ProjectedWeeks | null;
  /**
   * This season's rate on this roster (seasonPpg + shrinkPpg, the lineup panel's read), so a rostered
   * player's expected points blend his rate exactly as start/sit does. Omitted: projection alone.
   */
  ppgOf?: (id: string, pos: Position) => PpgRead | null;
  /** A stash claim withdrawn because every drop is projected to score: the line that says what was checked (OR16). */
  onHold?: (h: ClaimHold) => void;
  /** Sleeper's current starting lineup (snapshot `starter_player_ids`): the drop analysts never argue to cut one (OR35). */
  lineupIds?: readonly string[];
  /**
   * False when this team's game this week does not count toward a title (a bracket bye, out of the
   * bracket, a consolation or placement game). No "starts for you this week" claim and no
   * this-week comparison then (design-qa: The Final Countdown was compared on its bye week).
   */
  thisWeekCounts?: boolean;
  /** On a playoff bye: the week of the next game, so a hold says which week it checked (#818). */
  forWeek?: number | null;
  /**
   * Which season the move is for (`rosterHorizon`, OR38). "next_season": a dynasty or keeper team whose
   * season is decided. The add is then the free agent worth the most for the coming seasons at any
   * position, the drop is the bench player worth the least for them, and no line argues from this
   * season's weeks. Omitted: this season.
   */
  horizon?: RosterHorizon;
  /** This season's label ("2026"), to name the seasons a next-season move is for. */
  season?: string;
  /** Keeper leagues: how many players carry over. A next-season add must be one of them. */
  maxKeepers?: number | null;
  /** The trade market's own price per player: breaks a tie between adds the engine cannot separate (next-season claims). */
  marketOf?: (id: string) => number | null | undefined;
  /**
   * The league's lineup slots (league.roster_positions). With them, a flex spot a position's count
   * includes (a SUPER_FLEX in the QB count) that another healthy player holds is not empty (#817).
   */
  rosterPositions?: readonly string[] | null;
}): WaiverClaim[] {
  const nextSeason = args.horizon === "next_season" && !!args.season;
  if (nextSeason) {
    // An empty starting spot that an open roster spot can fill costs nobody, so it is filled either way.
    const free = waiverClaims({ ...args, horizon: "this_season", onHold: undefined }).filter((c) => c.reasonKind === "empty_slot" && !c.drop);
    if (free.length) return free;
  }
  const runs = waiverRuns(args.settings);
  const reserve = new Set(args.reserveIds);
  const taxi = new Set(args.taxiIds);
  const all = args.myPlayerIds.map((id) => {
    const f = args.facts(id);
    const v = args.valueOf(id) ?? 0;
    const role = dropRoleOf({ injury: f?.injury, yearsExp: f?.yearsExp, projected: args.projectedOf?.(id), recent: args.recentOf?.(id) });
    // Next season: who scores in the coming weeks is no reason to cut anyone, so only the value ahead orders the cuts.
    return nextSeason
      ? { id, f, v, ...role, lost_role: false, no_return: false, value_ahead: valueAhead({ position: f?.position ?? "", value: v, age: f?.age }) }
      : { id, f, v, ...role, value_ahead: undefined as number | undefined };
  });
  const healthy = (p: (typeof all)[number]) => !isOut(p.f?.injury) && !reserve.has(p.id) && !taxi.has(p.id);
  // This week's projection read answered (projectedReader.next): the hole picker ranks on it.
  const weekProjKnown = !!args.projectedOf && args.available.some((p) => args.projectedOf!(p.id)?.next != null);
  const projNext = (id: string) => args.projectedOf?.(id)?.next ?? 0;
  // Flex spots a position's count includes that a healthy player of another position holds (#817).
  const coversBy = args.rosterPositions?.length
    ? flexCovers({
        rosterPositions: args.rosterPositions,
        players: all.filter(healthy),
        posOf: (p) => p.f?.position,
        idOf: (p) => p.id,
        need: args.starterReqs,
        order: (p) => (weekProjKnown ? projNext(p.id) : p.v),
      })
    : {};
  const coverIds = Object.values(coversBy).flatMap((cs) => (cs ?? []).map((c) => c.player.id));
  // Players a lineup needs this week: the best healthy ones up to the starter count at each position.
  const needed = new Set<string>();
  for (const pos of WAIVER_POSITIONS) {
    const n = args.starterReqs[pos] ?? 0;
    all.filter((p) => p.f?.position === pos && healthy(p)).sort((a, b) => b.v - a.v).slice(0, n).forEach((p) => needed.add(p.id));
  }
  // A player holding a flex spot the count includes starts this week too: never the drop.
  coverIds.forEach((id) => needed.add(id));
  // The drop comes from anywhere on the bench (2026-12-01: in 12 Man. both TEs were Out, so a
  // TE-only drop would cut the other hurt TE or nobody). K / DST carry no value scale, so they never drop.
  const droppable = all
    .filter((p) => !needed.has(p.id) && !reserve.has(p.id) && !taxi.has(p.id) && p.f?.position != null && WAIVER_POSITIONS.includes(p.f.position))
    .sort((a, b) => a.v - b.v);
  const active = all.filter((p) => !reserve.has(p.id) && !taxi.has(p.id)).length;
  // Roster slack: an open spot covers one add; over the limit (e.g. a returning IR player), the first add
  // also clears the overage (2026-12-01: 12 Man. was 1 over, so Dulcich needed two drops and the email named
  // one). Unknown spots means assume full. Drops are assigned only to the claims that make the cut, so a
  // claim that is dropped never spends the slack or a bench player.
  const startSlack = args.rosterSpots != null ? args.rosterSpots - active : 0;
  type P = (typeof all)[number];
  const holdKeepOf = (k: P): HoldKeep => ({ name: k.f?.name ?? k.id, v: k.v, stash: isStash(k.f), lost_role: k.lost_role, no_return: k.no_return, projected: k.projected });
  const drafts: { claim: Omit<WaiverClaim, "drop" | "extraDrops" | "overLimit" | "dropWhy" | "dropAlt" | "gain">; pool: P[]; addV: number; empty: boolean; proj?: boolean; benched?: string }[] = [];
  const usedAdds = new Set<string>();
  const holds: ClaimHold[] = [];
  const holdPools: P[][] = [];
  const holdKeeps: (P | undefined)[] = [];
  // No row in this week's projections is "no projection", never 0.0 (design-qa: Mac Jones printed as projecting 0.0).
  const projListed = (id: string) => {
    const pj = args.projectedOf?.(id);
    return !!pj && pj.next != null && (pj.listed ?? true);
  };
  // The engine's expected points this week (expectedPts, the start/sit measure). A player with no row in this
  // week's projections expects 0 (a bye, not a blend of his rate). Free agents have no games for this roster.
  const ppgAt = (id: string, pos: Position) => args.ppgOf?.(id, pos) ?? null;
  const expNext = (id: string, pos: Position) => (projListed(id) ? expectedPts({ ppg: ppgAt(id, pos), proj: projNext(id) }) ?? 0 : 0);
  // The best healthy players at a position by expected points this week (the lineup the engine would set).
  const projLineupAt = (pos: Position) =>
    all.filter((p) => p.f?.position === pos && healthy(p)).sort((a, b) => expNext(b.id, pos) - expNext(a.id, pos)).slice(0, args.starterReqs[pos] ?? 0);
  // The lineup an add would join: the best healthy players at his position by this week's projection.
  const startEdge = (addId: string, pos: Position): StartEdge | null => {
    if (!weekProjKnown || args.thisWeekCounts === false) return null;
    const need = args.starterReqs[pos] ?? 0;
    // The lineup Sleeper's projections would set at his position. The lineup the user has set can be
    // wrong this week (the lineup card fixes it), so it is never the bar, and the label says which it is.
    // A flex spot the count includes that another position holds is part of that lineup (#817: the
    // add is measured against George Pickens in the superflex, never against an "empty" spot).
    const covers = (coversBy[pos] ?? []).slice(0, Math.max(0, need - projLineupAt(pos).length));
    const lineup = [...projLineupAt(pos).map((p) => ({ p, slot: null as string | null })), ...covers.map((c) => ({ p: c.player, slot: c.slot }))].sort(
      (a, b) => expNext(b.p.id, (b.p.f?.position ?? pos) as Position) - expNext(a.p.id, (a.p.f?.position ?? pos) as Position),
    );
    const low = lineup[lineup.length - 1];
    if (!low || lineup.length < need) return null;
    // A free agent's expected points are Sleeper's projection alone (no games for this roster), as start/sit reads a pickup.
    const addPts = projListed(addId) ? expNext(addId, pos) : null;
    const lowPos = (low.p.f?.position ?? pos) as Position;
    const vsPts = expNext(low.p.id, lowPos);
    const addName = args.available.find((p) => p.id === addId)?.name ?? args.facts(addId)?.name ?? addId;
    return {
      addPts,
      add: { name: addName, proj: projListed(addId) ? projNext(addId) : null, ppg: ppgAt(addId, pos) },
      vs: {
        id: low.p.id,
        name: low.p.f?.name ?? low.p.id,
        pts: vsPts,
        rank: lineup.length,
        proj: projNext(low.p.id),
        ppg: ppgAt(low.p.id, lowPos),
        ...(low.slot ? { slot: SLOT_LABEL[low.slot] ?? low.slot, pos: low.p.f?.position ?? undefined } : {}),
      },
      gap: addPts == null ? -Infinity : printedGap(addPts, vsPts),
    };
  };
  const holdStart = (id: string, pos: Position) => {
    const e = startEdge(id, pos);
    return e ? { e, pos } : null;
  };
  const holdStarts: ({ e: StartEdge; pos: string } | null)[] = [];
  const healthyFa = (p: WaiverPlayerFact) => !!p.team && !isOut(p.injury) && (p.status == null || p.status === "Active");
  if (nextSeason) {
    const plan = nextSeasonPick({ ...args, season: args.season! }, { roster: all, droppable, startSlack, healthy });
    if ("hold" in plan) {
      if (plan.hold) args.onHold?.(plan.hold);
      return [];
    }
    drafts.push({
      claim: {
        leagueId: args.leagueId,
        leagueName: args.leagueName,
        position: plan.add.position!,
        add: { id: plan.add.id, name: plan.add.name, team: plan.add.team, value: Math.round(plan.addV), stash: isStash(plan.add) },
        reason: plan.reason,
        closeCall: plan.closeCall,
        forSeasons: horizonSeasons(args.season!),
        reasonKind: "stash",
        startsThisWeek: false,
        horizon: "next_season",
        pickReason: null,
        runsLabel: runs.label,
        faab: runs.faab,
        waiverDay: runs.day,
      },
      pool: plan.pool,
      addV: plan.addV,
      empty: false,
    });
  }
  for (const pos of nextSeason ? [] : WAIVER_POSITIONS) {
    const need = args.starterReqs[pos] ?? 0;
    if (need <= 0) continue;
    const mine = all.filter((p) => p.f?.position === pos).sort((a, b) => b.v - a.v);
    const fit = mine.filter(healthy);
    // A flex spot the count includes that another healthy player holds is not empty (#817).
    const cover = fit.length < need ? coversBy[pos] ?? [] : [];
    const empty = Math.max(0, need - fit.length - cover.length);
    const starters = mine.slice(0, need);
    const hurt = starters.find((p) => isOut(p.f?.injury) || reserve.has(p.id));
    const startable = args.startable?.[pos];
    const thin = startable != null && startable < need;
    // A free agent Sleeper projects at least SWAP_GAP_PTS over a lineup starter here is a lineup
    // upgrade this week, whatever his trade value (QA on #739: "would not start" was never checked).
    // A hurt starter's cover is measured the same way (#805, 777.: TE1 hurt, Brevyn Spann-Ford covering
    // at 1.1 while Chig Okonkwo projected 9.3 on waivers, and the stash path never compared the two).
    // With a flex cover the lineup question is the add against him, hurt starter or not (#817).
    // A thin room with every starter healthy keeps its own starts-check below.
    const projUp = !empty && (cover.length > 0 || !!hurt || !thin) && weekProjKnown
      ? args.available
          .filter((p) => p.position === pos && healthyFa(p) && !usedAdds.has(p.id))
          .map((p) => ({ p, e: startEdge(p.id, pos) }))
          .filter((x): x is { p: WaiverPlayerFact; e: StartEdge } => !!x.e && x.e.gap >= SWAP_GAP_PTS)
          .sort((a, b) => b.e.gap - a.e.gap)[0] ?? null
      : null;
    if (!empty && !hurt && !thin && !projUp) continue;
    const candidates = droppable.filter((p) => p.f?.position !== pos);
    // An upgrade takes a lineup spot at its own position, so the weakest player there may go.
    const sameSpot = (empty ? droppable : mine.filter((p) => !reserve.has(p.id) && !taxi.has(p.id))).filter((p) => p.f?.position === pos);
    let pool = [...new Map([...candidates, ...sameSpot].map((p) => [p.id, p])).values()].sort((a, b) => a.v - b.v);
    // A claim made for this week's lineup never cuts a player who starts this week, in the lineup the user set
    // or the one projections would set (the replay once cut Kirk Cousins, Imaginary Football's starting QB).
    const playing = () => new Set([...(args.lineupIds ?? []), ...coverIds, ...WAIVER_POSITIONS.flatMap((q) => projLineupAt(q).map((p) => p.id))]);
    if (projUp) {
      const on = playing();
      // The hurt starter whose slot this claim covers is never its drop (he is the reason for it).
      const hurtHere = new Set(starters.filter((p) => !healthy(p)).map((p) => p.id));
      const before = pool.filter((p) => !hurtHere.has(p.id));
      // The player whose lineup spot the add takes (the weakest of the projection lineup at this position)
      // moves to the bench, so he may go: dropping him costs this week's lineup nothing (#805, 777.: Brevyn
      // Spann-Ford, 1.1, covering a hurt TE1, for Chig Okonkwo, 9.3). Every other starter stays protected.
      on.delete(projUp.e.vs.id);
      pool = before.filter((p) => !on.has(p.id));
      if (!pool.length && startSlack < 1) continue; // no drop that keeps this week's lineup: no claim
    }
    const floor = empty ? -1 : startSlack >= 1 ? 0 : (pool[0]?.v ?? 0); // pool is value-ordered here
    // An empty starting slot is a lineup hole this week: THE hole picker names the add, so the Game Day
    // fix, /home and Coach name the same player (pickHoleFreeAgent; Dec 7: Mariota vs Rudolph for one QB hole).
    // Upgrades (stash, thin) stay ranked by value: they are not this week's lineup.
    const hole = empty
      ? pickHoleFreeAgent(args.available, {
          positions: [pos],
          starter: hurt ? { name: hurt.f?.name ?? hurt.id, team: hurt.f?.team ?? null, pos, depthOrder: hurt.f?.depthOrder ?? null } : null,
          recentOf: args.recentOf,
          projectionOf: weekProjKnown ? (id) => args.projectedOf?.(id)?.next ?? 0 : null,
          used: usedAdds,
        })
      : null;
    const add =
      hole?.c ??
      projUp?.p ??
      args.available.find(
        (p) => p.position === pos && !!p.team && !isOut(p.injury) && (p.status == null || p.status === "Active") && !usedAdds.has(p.id) && (args.valueOf(p.id) ?? 0) > floor,
      );
    if (!add) continue;
    const addV = args.valueOf(add.id) ?? 0;
    if (!empty && !projUp && addV < 1) continue;
    // A value stash never costs a player who will score (Isaiah, Dec 3: "add Mac
    // Jones, drop Jalen McMillan" cut a WR projected back this week for a QB who
    // would not start). With projections known and no open spot, the drop must
    // be someone Sleeper projects for none of the coming weeks, worth less than
    // the add; if nobody fits, the stash is not worth a roster spot.
    // A "thin" upgrade the add would not start this week is a stash too (QA 2026-12-15: Imaginary
    // Football, a redraft team in a playoff game, was told "add Baker Mayfield, drop Raheim Sanders"
    // while Sleeper projected Mayfield 17.3 under Bryce Young's 19.1 and Sanders started at FLEX).
    const addNext = weekProjKnown ? args.projectedOf?.(add.id)?.next ?? 0 : null;
    // "Starts" is the same bar the hold lines print (startEdge): SWAP_GAP_PTS over the weakest player in
    // the projection lineup. Jayden Daniels, 19.7 against Bryce Young's 19.1, is no lineup fix.
    const addEdge = addNext != null ? startEdge(add.id, pos) : null;
    const startsNow = !!addEdge && addEdge.addPts != null && addEdge.gap >= SWAP_GAP_PTS;
    // A claim made for this week's lineup never cuts a player who starts this week.
    if (thin && startsNow) {
      const on = playing();
      pool = pool.filter((p) => !on.has(p.id));
      if (!pool.length && startSlack < 1) continue; // no drop that keeps this week's lineup: no claim
    }
    const stash = !empty && !projUp && (!!hurt || (thin && !startsNow));
    const projKnown = pool.some((p) => p.projected && p.projected.of > 0);
    if (stash && projKnown && startSlack < 1) {
      const idlePool = pool.filter((p) => (p.lost_role || p.no_return) && p.v < addV);
      if (!idlePool.length) {
        // Say what was checked (OR16): the add, why it is a stash, and who stays.
        // The keep is the stash's would-be drop. When he is the starter this week's projections measure the add
        // against, the line is about the lineup, so he is not named as a keep anywhere (#798, 777.: "Keep Brevyn
        // Spann-Ford" beside "3.8 over ... Brevyn Spann-Ford (1.1)").
        const lowest = [...pool].sort((a, b) => a.v - b.v)[0];
        const keep = lowest && holdStart(add.id, pos)?.e.vs.id !== lowest.id ? lowest : undefined;
        usedAdds.add(add.id);
        holds.push({
          leagueId: args.leagueId,
          leagueName: args.leagueName,
          position: pos,
          add: { id: add.id, name: add.name, team: add.team, value: Math.round(addV), stash: isStash(add) },
          // Worth less than everyone on the bench: the line names no drop, so the hold keeps nobody (#818).
          keep: keep && !(addV < keep.v) ? { id: keep.id, name: keep.f?.name ?? keep.id } : null,
          line: holdLine(args.leagueName, [{ name: add.name, value: addV, stash: isStash(add), start: holdStart(add.id, pos) }], holdReason(pool), keep ? holdKeepOf(keep) : null, args.forWeek),
        });
        holdKeeps.push(keep);
        holdStarts.push(holdStart(add.id, pos));
        holdPools.push([...pool]);
        continue;
      }
      pool.splice(0, pool.length, ...idlePool);
    }
    usedAdds.add(add.id);
    // A healthy taxi player is "on taxi", never "Out": a missing injury tag is not an injury
    // (Isaiah, 2026-12-07: the brief called Shedeur Sanders, on his taxi squad, Out).
    const statusOf = (p: P) =>
      isOut(p.f?.injury) ? p.f!.injury! : reserve.has(p.id) ? "IR" : taxi.has(p.id) ? "on taxi" : (p.f?.injury ?? "not active");
    const best = starters[0]?.f?.name;
    const out_ = mine.filter((p) => !healthy(p));
    // "Loveland and Strange are both Out." / "Bowers (Out) and Kraft (IR) are out."
    const names = out_.map((p) => p.f?.name ?? p.id);
    const statuses = [...new Set(out_.map(statusOf))];
    const hurtText = !out_.length
      ? ""
      : statuses.length === 1
        ? `${joinNames(names)} ${out_.length === 1 ? "is" : out_.length === 2 ? "are both" : "are all"} ${statuses[0]}.`
        : `${out_.map((p, i) => `${names[i]} (${statusOf(p)})`).join(out_.length === 2 ? " and " : ", ")} can't start.`;
    const reason = empty
      ? `${empty === need ? "No healthy" : `Only ${fit.length} healthy`} ${pos}${empty === need ? `${need > 1 ? "s" : ""} to start` : `${fit.length !== 1 ? "s" : ""} for ${need} starting spots`}${hurtText ? `: ${hurtText}` : "."}`
      : projUp
        ? `${hurt && hurtText ? `${hurtText} ` : ""}${add.name} ${startWords(projUp.e, pos)}, so he starts for you this week.${startInputs(projUp.e) ? ` ${startInputs(projUp.e)}` : ""}`
        : hurt && cover.length
        ? // A flex cover holds the spot: it is not empty, and the add did not clear the lineup edge over him (#817).
          `${hurtText ? `${hurtText} ` : ""}${joinNames(cover.map((c) => `${c.player.f?.name ?? c.player.id} (${c.player.f?.position})`))} ${cover.length > 1 ? "hold" : "holds"} your ${SLOT_LABEL[cover[0].slot] ?? cover[0].slot}, so ${notLineupFix([{ label: add.name, stash: isStash(add) }])}.`
        : hurt
        ? // Healthy players still fill every slot, so this is a value upgrade, not a hole (design-qa #317).
          // The reason counts the cover and names no one: who starts is the lineup engine's call
          // (projection blend), and naming the top-value players here contradicted it (#626,
          // Dynasty Disasters Game Day Dec 12: "Marks and Washington Jr. start either way" while
          // the same email benched both).
          `${hurt.f?.name ?? "A starter"} is ${statusOf(hurt) === "IR" ? "on IR" : statusOf(hurt)}, but you still have ${countNoun(fit.length, "healthy " + pos)} for ${countNoun(need, "starting spot")}, so ${notLineupFix([{ label: add.name, stash: isStash(add) }])}.`
        : `${startable === 0 ? "None" : `Only ${startable}`} of your ${pos}s rank${startable === 1 ? "s" : ""} among the league's starting ${pos}s by value${best ? ` (your best is ${best})` : ""}.`;
    drafts.push({
      claim: {
        leagueId: args.leagueId,
        leagueName: args.leagueName,
        position: pos,
        add: { id: add.id, name: add.name, team: add.team, value: Math.round(addV), stash: isStash(add) },
        reason,
        // A hurt starter's cover beaten by SWAP_GAP_PTS is this week's lineup fix, not a stash (#805).
        reasonKind: empty ? "empty_slot" : hurt && !projUp ? "stash" : "thin",
        startsThisWeek: !empty && (!!projUp || (!hurt && thin && startsNow)),
        pickReason: hole?.c.id === add.id ? hole.reason : null,
        runsLabel: runs.label,
        faab: runs.faab,
        waiverDay: runs.day,
      },
      pool,
      addV,
      empty: empty > 0,
      proj: !!projUp,
      benched: projUp?.e.vs.id,
    });
  }
  // Every empty starting slot gets its claim; otherwise the league's best upgrade.
  // The gain is the difference of the two PRINTED values, so a line that prints
  // both values and the gain never disagrees with itself (design-qa on #502).
  const gainOf = (d: (typeof drafts)[number]) => Math.round(d.addV) - Math.round(Math.max(0, d.empty ? -1 : startSlack >= 1 ? 0 : (d.pool[0]?.v ?? 0)));
  // The drop order (compareDrops): a veteran without a job goes first, but only when the add outvalues him.
  const dropOrder = (d: (typeof drafts)[number]) =>
    [...d.pool].sort((a, b) =>
      compareDrops(
        { value: a.v, value_ahead: a.value_ahead, id: a.id, lost_role: a.lost_role && a.v < d.addV, no_return: a.no_return && a.v < d.addV },
        { value: b.v, value_ahead: b.value_ahead, id: b.id, lost_role: b.lost_role && b.v < d.addV, no_return: b.no_return && b.v < d.addV },
      ),
    );
  const emptyDrafts = drafts.filter((d) => d.empty);
  // Minimum gain (#321): an upgrade that costs a bench player must clear the
  // claim floor; an open roster spot or an empty starting slot (OR13) always clears.
  const costsADrop = (d: (typeof drafts)[number]) => !d.empty && startSlack < 1;
  // A projection upgrade clears on this week's points (SWAP_GAP_PTS), not on trade value.
  const clears = (d: (typeof drafts)[number]) => !!d.proj || !costsADrop(d) || gainOf(d) >= minClaimGain(d.addV);
  // A claim that starts this week (it clears the lineup edge) goes before a value upgrade, the same order
  // claimRank uses across leagues (#817: Mason Rudolph over a WR in the superflex lost to a TE stash).
  const upgrades = [...drafts].sort((a, b) => Number(!!b.proj) - Number(!!a.proj) || gainOf(b) - gainOf(a));
  const picked = emptyDrafts.length ? emptyDrafts : upgrades.filter(clears).slice(0, 1);
  const tooClose = picked.length ? undefined : upgrades.find((d) => !clears(d));
  let slack = startSlack;
  const usedDrops = new Set<string>();
  const asDrop = (p: P) => ({ id: p.id, name: p.f?.name ?? p.id, value: Math.round(p.v), position: p.f?.position ?? null });
  const why = (p: P) => `${p.f?.name ?? p.id} (${valuePts(p.v)}${isOut(p.f?.injury) ? `, ${p.f?.injury}` : ""})`;
  // What was checked, with this week's projections when they are known: the free agent closest to the
  // lineup, with both numbers ("would not start" is said only from that comparison, QA on #739, Geno
  // Smith 20.1). Without projections, the best by value. One sentence builder for every "no claim" line.
  const checkedHold = (): { hold: ClaimHold; projected: boolean; fixAvailable: boolean } | null => {
    const eligible = args.available.filter(
      (p) => p.position != null && WAIVER_POSITIONS.includes(p.position) && (args.starterReqs[p.position] ?? 0) > 0 && !!p.team && !isOut(p.injury) && (p.status == null || p.status === "Active"),
    );
    const closest = eligible
      .map((p) => ({ p, e: startEdge(p.id, p.position!) }))
      .filter((x): x is { p: WaiverPlayerFact; e: StartEdge } => !!x.e && x.e.addPts != null && x.e.addPts > 0)
      .sort((a, b) => b.e.gap - a.e.gap)[0];
    const best = closest?.p ?? [...eligible].sort((a, b) => (args.valueOf(b.id) ?? 0) - (args.valueOf(a.id) ?? 0))[0];
    if (!best) return null;
    const weakest = droppable[0];
    const bv = args.valueOf(best.id) ?? 0;
    const wName = weakest ? weakest.f?.name ?? weakest.id : null;
    const line = closest
      ? `No claim in ${beforeMark(args.leagueName)}: checked the ${eligible.length} best unrostered players; the closest to your lineup, ${best.name} (${best.position}), ${startWords(closest.e, best.position!)}.${startInputs(closest.e) ? ` ${startInputs(closest.e)}` : ""}`
      : `No claim in ${beforeMark(args.leagueName)}: checked the ${eligible.length} best unrostered players; the best, ${best.name} (${best.position}, ${valuePts(bv)}), ${
          weakest && bv <= weakest.v
            ? `is worth ${Math.round(weakest.v - bv) < 1 ? "no more than" : `${valuePts(weakest.v - bv)} less than`} your weakest bench player, ${wName} (${valuePts(weakest.v)})`
            : "is no lineup fix: no starting spot is empty, hurt or thin"
        }`;
    const hold: ClaimHold = {
      leagueId: args.leagueId,
      leagueName: args.leagueName,
      position: best.position!,
      add: { id: best.id, name: best.name, team: best.team, value: Math.round(bv), stash: isStash(best) },
      // The checked line names no keep: a bench player nobody proposed cutting is not advice (#798).
      keep: closest ? null : weakest ? { id: weakest.id, name: wName! } : null,
      kind: "checked",
      line: endSentence(line),
    };
    return { hold, projected: !!closest, fixAvailable: !!closest && closest.e.gap >= SWAP_GAP_PTS };
  };
  // In a week that counts, with this week's projections, a withdrawn value stash is not the check a
  // manager needs: the free agent closest to his lineup is (#798, Europa led with Mac Jones, no
  // projection, and "Keep Courtland Sutton"). The stash line stays for weeks without projections, and
  // when a free agent clears the lineup edge but no claim could be made (that line would read as a fix).
  const checked = !picked.length && args.onHold ? checkedHold() : null;
  const stashReplaced = !!checked?.projected && !checked.fixAvailable && holds.length > 0;
  if (stashReplaced) holds.length = 0;
  // A withdrawn stash is said out loud only when the league gets no claim at all.
  // One line per league, naming every withdrawn stash (live Dec 4: Europa
  // printed two near-identical lines, Mac Jones and Pat Freiermuth), but only
  // when every hold says the same thing: the reason is measured against each
  // add ("worth more than him") and the keep can differ by position, so a
  // merged line could be false for the second add. Otherwise one line each.
  if (!picked.length && holds.length) {
    const [first, ...rest] = holds;
    const same = rest.every((h, i) => holdReason(holdPools[i + 1]) === holdReason(holdPools[0]) && h.keep?.id === first.keep?.id);
    if (rest.length && same) {
      args.onHold?.({
        ...first,
        alsoAdds: rest.map((h) => h.add),
        line: holdLine(args.leagueName, holds.map((h, i) => ({ name: h.add.name, value: h.add.value, stash: !!h.add.stash, start: holdStarts[i] })), holdReason(holdPools[0], holds.length), holdKeeps[0] ? holdKeepOf(holdKeeps[0]) : null, args.forWeek),
      });
    } else {
      holds.forEach((h) => args.onHold?.(h));
    }
  }
  // An upgrade too close to its drop to spend a claim on: say so with both numbers (OR16).
  if (!picked.length && !holds.length && tooClose && !stashReplaced && args.onHold) {
    const weakest = tooClose.pool[0];
    const wName = weakest ? weakest.f?.name ?? weakest.id : null;
    const add = tooClose.claim.add;
    args.onHold({
      leagueId: args.leagueId,
      leagueName: args.leagueName,
      position: tooClose.claim.position,
      add,
      keep: weakest ? { id: weakest.id, name: wName! } : null,
      kind: "checked",
      line: tooCloseLine({ leagueName: args.leagueName, addName: add.name, position: tooClose.claim.position, addValue: tooClose.addV, dropName: wName, dropValue: weakest?.v ?? 0, gain: gainOf(tooClose) }),
    });
  }
  // No claim and no withdrawn stash: still say what was checked (OR16, QA on #395:
  // The Final Countdown led with "Nothing to trade" and no word on waivers).
  if (!picked.length && !holds.length && (!tooClose || stashReplaced) && checked && args.onHold) args.onHold(checked.hold);
  return picked.map((d) => {
    const dropsNeeded = Math.max(0, 1 - slack);
    slack = slack - 1 + dropsNeeded;
    const overLimit = Math.max(0, dropsNeeded - 1);
    const free = dropOrder(d).filter((p) => !usedDrops.has(p.id));
    const cut = free.slice(0, dropsNeeded);
    cut.forEach((p) => usedDrops.add(p.id));
    const [drop, ...extra] = cut;
    const next = drop ? free[cut.length] : undefined;
    const floor = d.empty ? -1 : (drop?.v ?? 0);
    return {
      ...d.claim,
      drop: drop ? asDrop(drop) : null,
      extraDrops: extra.map(asDrop),
      overLimit,
      dropWhy:
        dropsNeeded === 0
          ? `You have an open roster spot in ${d.claim.leagueName.trim()}, so adding ${d.claim.add.name} needs no drop.`
          : drop && nextSeason
            ? nextSeasonDropWhy([drop, ...extra], args.season!, overLimit, new Set((args.lineupIds ?? []).filter((id) => all.some((p) => p.id === id && healthy(p)))), next)
          : drop && extra.length
            ? endSentence(`You are ${overLimit} over the roster limit, so this add needs ${cut.length} drops: ${joinNames(cut.map(why))}, your lowest-value bench players in ${d.claim.leagueName.trim()}`)
            : drop && (drop.lost_role || drop.no_return) && drop.v < d.addV
              ? `${drop.f?.name ?? drop.id} is ${wontScoreLine({ injury: drop.f?.injury, recent: drop.recent, projected: drop.projected })}: ${drop.projected && drop.projected.of > 0 ? "he will not score for you" : "he has lost his job"}, so he goes before anyone with a role to return to.`
              : drop && drop.id === d.benched
                ? // "In your lineup" only for a player the user has set to start; otherwise the spot he loses is
                  // in Sleeper's projection lineup, and he already sits on the bench (reviewer on #812, 777.:
                  // Spann-Ford was benched behind Darren Waller, Out, whom Game Day replaces).
                  new Set(args.lineupIds ?? []).has(drop.id)
                  ? `${why(drop)} is the player ${d.claim.add.name} replaces in your lineup, and the lowest-value one you can drop.`
                  : // Built from parts, not spliced into why(): the splice lost "ahead of"'s object (design-qa round 3).
                    `${why(drop)} is your lowest-value bench player, and ${d.claim.add.name} passes him at ${d.claim.position} by the engine's expected points, so cutting him costs this week's lineup nothing.`
              : drop
                ? [
                    // The league name ends the sentence, never sits mid-sentence (#828: "your 12 Man. bench" read as
                    // a sentence end on a phone); it stays so the same drop in two leagues reads as two sentences.
                    endSentence(`${why(drop)} is your lowest-value bench player in ${d.claim.leagueName.trim()}`),
                    // A player projected to score goes only to fill an empty starting spot; say so, so this card
                    // and a "Keep him" line elsewhere read as one rule (Isaiah, 2026-12-07, McMillan).
                    d.empty ? emptySpotCostLine(drop, d.claim.position) : null,
                  ]
                    .filter(Boolean)
                    .join(" ")
                : null,
      // Close call is by value; a second option projected to score is no close call against a drop who will not.
      dropAlt:
        // A next-season drop is ranked on value ahead, not the printed value, so the printed gap is no close call.
        nextSeason
          ? null
          : drop && next && !((drop.lost_role || drop.no_return) && drop.v < d.addV) && Math.round(next.v) - Math.round(drop.v) <= CLOSE_DROP && !(projectedPtsLine(next.projected) && drop.projected && drop.projected.of > 0 && !projectedPtsLine(drop.projected))
          ? { name: next.f?.name ?? next.id, value: Math.round(next.v) }
          : null,
      dropVoices:
        dropsNeeded > 0
          ? dropVoices(
              free.map((p) => ({
                id: p.id,
                name: p.f?.name ?? p.id,
                position: (p.f?.position ?? d.claim.position) as Position,
                value: p.v,
                out: p.out,
                lost_role: p.lost_role && p.v < d.addV,
                no_return: p.no_return && p.v < d.addV,
                recent: p.recent,
                projected: p.projected,
                ...(p.value_ahead != null ? { value_ahead: p.value_ahead } : {}),
                age: p.f?.age ?? null,
                injury: p.f?.injury ?? null,
              })),
              dropsNeeded,
              { lineup: new Set(args.lineupIds ?? []) },
            )
          : null,
      gain: d.proj ? Math.max(0, Math.round(d.addV - Math.max(0, floor))) : Math.round(d.addV - Math.max(0, floor)),
    };
  });
}

type HorizonRow = { id: string; v: number; value_ahead?: number; f?: WaiverPlayerFact };
const ahead = (p: HorizonRow) => p.value_ahead ?? p.v;

/**
 * The add and the cut for a dynasty or keeper team whose season is decided (OR38; Isaiah, 2026-12-22,
 * Dynasty Disasters 0-15: "the type of team I have is for 2027 and 2028 ... why are we talking about
 * optimizing for the next two weeks"). Best free agent by value ahead at any position the league starts,
 * against the bench player worth the least ahead. The claim must clear the same floor (`minClaimGain`)
 * on today's value and on value ahead, so a veteran about to fade never reads as a gain. In a keeper
 * league the add must also be one of the players who carry over. Otherwise one hold that says why.
 */
function nextSeasonPick<R extends HorizonRow>(
  args: Pick<Parameters<typeof waiverClaims>[0], "leagueId" | "leagueName" | "starterReqs" | "available" | "valueOf" | "marketOf" | "maxKeepers" | "lineupIds" | "rosterPositions"> & { season: string },
  my: { roster: R[]; droppable: R[]; startSlack: number; healthy: (p: R) => boolean },
): { hold: ClaimHold | null } | { add: WaiverPlayerFact; addV: number; reason: string; closeCall: string | null; pool: R[] } {
  const seasons = horizonSeasons(args.season);
  const cands = args.available
    .filter((p) => p.position != null && WAIVER_POSITIONS.includes(p.position) && (args.starterReqs[p.position] ?? 0) > 0 && !!p.team && (isOut(p.injury) || p.status == null || p.status === "Active"))
    .map((p) => ({ p, v: args.valueOf(p.id) ?? 0, a: valueAhead({ position: p.position!, value: args.valueOf(p.id) ?? 0, age: p.age }) }))
    .sort((x, y) => y.a - x.a || y.v - x.v || x.p.id.localeCompare(y.p.id));
  const best = cands[0];
  if (!best) return { hold: null };
  // A decided season still fields a full lineup: a healthy starter may go only when a healthy bench player can take his spot.
  const starting = new Set(args.lineupIds ?? []);
  const fit = my.roster.filter(my.healthy);
  const full = lineupFill(args.rosterPositions, fit);
  const spare = (p: R) => full != null && lineupFill(args.rosterPositions, fit.filter((x) => x.id !== p.id)) === full;
  const pool = my.droppable.filter((p) => !(starting.has(p.id) && my.healthy(p)) || spare(p)).sort((x, y) => ahead(x) - ahead(y) || x.v - y.v || x.id.localeCompare(y.id));
  const cut = my.startSlack >= 1 ? null : (pool[0] ?? null);
  const label = (p: { name: string; position: Position | null }, v: number) => `${p.name} (${p.position}, ${valuePts(v)})`;
  const hold = (line: string, keep: R | null): { hold: ClaimHold } => ({
    hold: {
      leagueId: args.leagueId,
      leagueName: args.leagueName,
      position: best.p.position!,
      add: { id: best.p.id, name: best.p.name, team: best.p.team, value: Math.round(best.v), stash: isStash(best.p) },
      keep: keep ? { id: keep.id, name: keep.f?.name ?? keep.id } : null,
      kind: "checked",
      line: endSentence(`No claim in ${args.leagueName.trim()} for next season: ${line}`),
      nextSeason: true,
    },
  });
  const k = args.maxKeepers ?? null;
  if (k != null && k > 0 && my.roster.length > k) {
    // Who carries over: the best k by value, the league page's keeper slate. An add outside them is gone before next season.
    const bar = [...my.roster].sort((x, y) => y.v - x.v)[k - 1];
    if (!cands.some((c) => Math.round(c.v) > Math.round(bar.v))) {
      return hold(
        `only ${countNoun(k, "player")} carr${k === 1 ? "ies" : "y"} over, so an add has to beat a keeper. The best free agent for ${seasons}, ${label(best.p, best.v)}, does not: your ${k === 1 ? "keeper" : `${ordinal(k)}-best keeper`}, ${bar.f?.name ?? bar.id}, is at ${valuePts(bar.v)}`,
        null,
      );
    }
  }
  const clears = (c: (typeof cands)[number]) =>
    !cut ? c.v >= 1 : Math.round(c.v) - Math.round(cut.v) >= minClaimGain(c.v) && c.a - ahead(cut) >= minClaimGain(c.a);
  // Adds within CLOSE_DROP of the top one ahead are a tie: the engine's own margin is wider than that. The
  // market price breaks it, and the reason says it was close (design-qa on #1080: Theo Johnson, engine 5.9
  // and market 1.2, printed as "the best" over three players within 2 points).
  const able = cut || my.startSlack >= 1 ? cands.filter(clears) : [];
  const tied = able.filter((c) => able[0].a - c.a < CLOSE_DROP);
  const market = (c: (typeof cands)[number]) => args.marketOf?.(c.p.id) ?? 0;
  const pick = tied.reduce<(typeof cands)[number] | undefined>((m, c) => (!m || market(c) > market(m) ? c : m), undefined);
  if (!pick) {
    if (!cut) return hold(`no free agent has value for ${seasons}`, null);
    const cutAge = fadingClause({ position: cut.f?.position ?? "", age: cut.f?.age }, args.season);
    const gain = Math.round(best.v) - Math.round(cut.v);
    return hold(
      `the best free agent for ${seasons}, ${label(best.p, best.v)}, is ${gain < 1 ? "worth no more than" : "too close to"} the player you would cut, ${cut.f?.name ?? cut.id} (${valuePts(cut.v)})${cutAge ? `, even though he ${cutAge}` : ""}`,
      cut,
    );
  }
  const age = ageAheadClause({ position: pick.p.position!, age: pick.p.age }, args.season);
  const close = closeCall(pick.p.name, tied.filter((c) => c !== pick).map((c) => c.p.name), args.marketOf != null);
  return {
    add: pick.p,
    addV: pick.v,
    pool,
    // Names the player, so two leagues never print the same line twice (the brief cuts repeats).
    reason: `This season is decided, so the add is for ${seasons}: ${pick.p.name} (${pick.p.position}${isOut(pick.p.injury) ? `, ${pick.p.injury} now` : ""})${age ? `, who ${age}` : ""}.${close ? ` ${close}` : ""}`,
    closeCall: close || null,
  };
}

/** Says when the add was too close to call, who else was in it, and what decided it. */
function closeCall(name: string, others: string[], byMarket: boolean): string {
  if (!others.length) return "";
  const shown = others.length > 2 ? `${others[0]}, ${others[1]} and ${countNoun(others.length - 2, "other")}` : joinNames(others);
  return `It is a close call: the engine rates ${shown} about even with him${byMarket ? `, and the trade market prices ${name} highest` : ""}.`;
}

/** How many lineup slots these players can fill (single-position slots first, then the narrowest flex). Null when the slots are unknown. */
function lineupFill(rosterPositions: readonly string[] | null | undefined, players: readonly HorizonRow[]): number | null {
  if (!rosterPositions?.length) return null;
  const left = [...players];
  return rosterPositions
    .filter((s) => (SLOT_ELIGIBLE[s]?.length ?? 0) > 0 && SLOT_ELIGIBLE[s].some((x) => WAIVER_POSITIONS.includes(x)))
    .sort((a, b) => SLOT_ELIGIBLE[a].length - SLOT_ELIGIBLE[b].length)
    .reduce((n, s) => {
      const i = left.findIndex((p) => p.f?.position != null && SLOT_ELIGIBLE[s].includes(p.f.position));
      if (i < 0) return n;
      left.splice(i, 1);
      return n + 1;
    }, 0);
}

/** Why these are the cuts for a next-season move: least value ahead, with what age says. Never this season's weeks. */
function nextSeasonDropWhy(cut: HorizonRow[], season: string, overLimit: number, starting: ReadonlySet<string>, next?: HorizonRow): string {
  const seasons = horizonSeasons(season);
  if (cut.length > 1) {
    return endSentence(`You are ${overLimit} over the roster limit, so this add needs ${cut.length} drops: ${joinNames(cut.map((p) => `${p.f?.name ?? p.id} (${valuePts(p.v)})`))}, the bench players worth the least for ${seasons}`);
  }
  const p = cut[0];
  const age = fadingClause({ position: p.f?.position ?? "", age: p.f?.age }, season);
  const name = p.f?.name ?? p.id;
  // Always a fact, not only the ranking: age and value today, and the next cut's value when it is higher.
  const nextUp = !age && next && Math.round(next.v) > Math.round(p.v) ? `, and the next cut, ${next.f?.name ?? next.id}, is at ${valuePts(next.v)}` : "";
  const fact = `he ${age ?? (p.f?.age != null ? `is ${p.f.age}` : "has little trade value")} and at ${valuePts(p.v)} today${nextUp}`;
  const lineup = starting.has(p.id) ? " He is in your lineup this week, and a healthy bench player can take the spot." : "";
  return `Of the players you can cut, ${name} is worth the least for ${seasons}: ${fact}.${lineup}`;
}

/** Two bench values this close make the drop a judgment call: the email names both and offers Coach. */
export const CLOSE_DROP = 2;

/**
 * The smallest value gain over its drop that makes an upgrade claim (#321).
 * Two existing rules for "these two are even", not a new number: the trade
 * desk's fairness band (evenGap: FAIR_BAND, 15% of the add's value: "about even by the
 * engine's trade values") and the drop judgment-call gap (CLOSE_DROP). A gain
 * inside either is a coin flip, not worth a roster move or waiver priority.
 * FIXME: hardcoded, no canonical yet for value noise; stats-steward to replace
 * with a measured week-to-week value spread (follow-up on #321).
 */
export function minClaimGain(addValue: number): number {
  // Whole value points, rounded up: the floor is compared against a whole-point
  // gain and printed as one, so 15% of 14.6 (2.19) reads and acts as 3.
  return Math.ceil(Math.max(CLOSE_DROP, evenGap(addValue)) - 1e-9);
}

/** The hold line for an upgrade too close to its drop (#321): the decision and the two numbers. */
export function tooCloseLine(a: { leagueName: string; addName: string; position: string; addValue: number; dropName: string | null; dropValue: number; gain: number }): string {
  const vs = a.dropName ? `${a.dropName} (${Math.round(a.dropValue)})` : "your weakest bench player";
  const better = a.gain < 1 ? `is no better than ${vs}` : `is only ${valuePts(a.gain)} better than ${vs}`;
  return `No claim in ${beforeMark(a.leagueName)}: ${a.addName} (${a.position}, ${valuePts(a.addValue)}) ${better}. A claim needs ${minClaimGain(a.addValue)}.`;
}
/**
 * A claim the engine made that the brief's cross-league cap (topClaims) left out. Without this line the
 * league's page said nothing about waivers at all (league-page parity on the Dec 12 snapshot: Imaginary
 * Football and Finders Keepers each had a claim, neither in the top MAX_EMAIL_CLAIMS, and no checked line).
 * It names the add, the drop and the gain, and why it is not this week's call.
 */
export function rankedOutLine(c: Pick<WaiverClaim, "leagueName" | "add" | "drop" | "position" | "gain" | "horizon"> & { closeCall?: string | null; forSeasons?: string; reasonKind?: WaiverClaim["reasonKind"]; inTitleRace?: boolean; startsThisWeek?: boolean }, shown: Array<Pick<WaiverClaim, "leagueName" | "add" | "gain" | "horizon"> & { reasonKind?: WaiverClaim["reasonKind"]; inTitleRace?: boolean; startsThisWeek?: boolean }>): string {
  // A next-season add is worth making whatever the cap: the line names the move, never "No claim".
  if (c.horizon === "next_season") {
    const drop = c.drop ? `, dropping ${c.drop.name} (${valuePts(c.drop.value)})` : ", with an open roster spot";
    return `Also worth adding in ${c.leagueName.trim()} for ${c.forSeasons ?? "next season"}: ${c.add.name} (${c.position}, ${valuePts(c.add.value)})${drop}. ${c.closeCall ? `${c.closeCall} ` : ""}The brief names its ${MAX_EMAIL_CLAIMS} biggest gains each week, and this one was smaller.`;
  }
  const over = c.drop ? ` over ${c.drop.name} (${valuePts(c.drop.value)})` : "";
  // Compare like with like (#643): this gain against the weakest claim the brief names, by league and
  // number. A count of claims after "less than" is not a comparison and never prints.
  const bar = shown.length ? shown.reduce((lo, x) => (x.gain < lo.gain ? x : lo)) : null;
  const gainWords = (g: number) => (Math.round(g) < 1 ? "under 1-point" : `${Math.round(g)}-point`);
  // A claim the brief ranks first by kind (topClaims RANK: an empty spot, then a stash, then a room upgrade)
  // says so, never "the same size" while the gains differ (design-qa round 3 on #739: 5 points "same size" as 4).
  const outranks = bar && bar.reasonKind && c.reasonKind && claimRank(bar as Parameters<typeof claimRank>[0]) > claimRank(c as Parameters<typeof claimRank>[0]) && Math.round(c.gain) > Math.round(bar.gain);
  const first = !bar?.reasonKind ? "" : bar.reasonKind === "empty_slot" ? "an empty starting spot" : claimRank(bar as Parameters<typeof claimRank>[0]) === 2 ? "a lineup fix for a team in the title race" : bar.horizon === "next_season" ? "a player for next season" : "cover for a hurt starter";
  const behind = c.reasonKind === "stash" ? "bench cover" : "a room upgrade";
  const why = !bar
    ? ""
    : outranks
      ? `, more than the ${gainWords(bar.gain)} gain from ${bar.add.name} in ${bar.leagueName.trim()}, but the brief caps its claims and puts ${first} ahead of ${behind}`
      : Math.round(bar.gain) > Math.round(c.gain)
      ? `, less than the ${Math.round(bar.gain) < 1 ? "under 1-point" : `${Math.round(bar.gain)}-point`} gain from claiming ${bar.add.name} in ${bar.leagueName.trim()}`
      : `, and the brief names a claim of the same size first, ${bar.add.name} in ${bar.leagueName.trim()} (${Math.round(bar.gain) < 1 ? "under 1-point" : `${Math.round(bar.gain)}-point`} gain)`;
  return `No claim in ${c.leagueName.trim()} this week: ${c.add.name} (${c.position}, ${valuePts(c.add.value)}) would gain ${valuePts(c.gain)}${over}${why}`.replace(/\.?$/, ".");
}
const joinNames = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** A value that rounds to 0 reads "under 1 value point": "0 value points" looks like a missing number (lint, 2026-12-02 Send now). */
const valuePts = (n: number) => (Math.round(n) < 1 ? "under 1 value point" : countNoun(Math.round(n), "value point"));

/** Email cap (BUILD_SPEC: max 2 claims per email; the full list lives in the app). */
export const MAX_EMAIL_CLAIMS = 2;
/** A starting slot with nobody healthy to fill it always makes the email, past the cap (Isaiah, 2026-12-01: both 12 Man. TEs Out). */
export const MAX_EMPTY_SLOT_CLAIMS = 4;
/**
 * Claim order for the email cap: an empty starting spot, then a starting-room fix for a team still in the
 * title race, then a stash for a hurt starter, then any other room upgrade. A playoff team wins this week's
 * decision; a stash can wait (design-qa on #739: Imaginary Football, seed 1, lost a +5 QB fix to a +4
 * Europa stash).
 */
export function claimRank(c: Pick<WaiverClaim, "reasonKind" | "inTitleRace" | "startsThisWeek">): number {
  if (c.reasonKind === "empty_slot") return 3;
  // A lineup fix changes the lineup: the add must start this week (#752), not only fill a thin room.
  if (c.reasonKind === "thin" && c.inTitleRace && c.startsThisWeek) return 2;
  return c.reasonKind === "stash" ? 1 : 0;
}
export function topClaims(all: WaiverClaim[]): WaiverClaim[] {
  const sorted = [...all].sort((a, b) => claimRank(b) - claimRank(a) || b.gain - a.gain);
  const empty = sorted.filter((c) => c.reasonKind === "empty_slot").slice(0, MAX_EMPTY_SLOT_CLAIMS);
  const rest = sorted.filter((c) => c.reasonKind !== "empty_slot").slice(0, Math.max(0, MAX_EMAIL_CLAIMS - empty.length));
  return [...empty, ...rest];
}
