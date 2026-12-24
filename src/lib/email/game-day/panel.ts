/**
 * Copy and layout for the Sunday lineup panel (mockup:
 * email-redesign/sunday-lineup-panel.html). The lineup model decides; this
 * file writes each analyst's read, the agree/split box and the action row
 * in kickoff order. Nothing is explained twice: the Strategist owns holes,
 * the Moneyballer owns rate swaps, the Gambler owns the swing game.
 */

import { endSentence } from "@/lib/voice/end-sentence";
import { VOICE_COLOR } from "@/lib/email/trade-desk/model";
import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";
import { esc } from "@/lib/email/trade-desk/render";
import { CANT_PLAY, byLock, stakesWeight, ctWhen, isSameCtDay, slotLabel, swingSize, type LeagueLineup, type LineupPanel, type LineupPlayer, type CloseCall, INACTIVES_LEAD_MIN, type MatchupCall, type MoneyballSwap, SWAP_GAP_PTS, MIN_GAMES, type RoleHold, type FullRosterHold, type StrategistFix, nothingToSet, expectedPts, valuePair } from "./lineup";
import { SCORED_WEEK_PTS, SCORED_WEEKS_FOR_ROLE, RECENT_WEEKS } from "@/lib/players/recent-production";
import { rankPhrase, type DefenseRead } from "./matchup";
import { blendInputs, pts1 } from "./expected-words";
import { bareSurname, shortNamer } from "@/lib/players/short-name";
import { countNoun, joinList } from "@/lib/voice/count-noun";
import { decisionTotal } from "@/lib/decisions/home-headline";
import { LIVE_PLAYOFF_TIER, playoffGameLeads, rankLead, type LeadKey } from "@/lib/decisions/lead-stakes";
import { canStillSet, decidedGame, hasStarted, type GameClock } from "@/lib/decisions/game-clock";
import { decidedLine } from "@/lib/decisions/settled-game";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", goldBg: "#FFF3DB", gold: "#F2A93B" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";

/** Swing games smaller than this (playoff-chance points) are not worth naming. */
export const MIN_SWING = 0.05;
/** Most Moneyballer swaps written out; the rest are counted. */
export const MAX_SWAPS_SHOWN = 4;
/**
 * Hero headline budget: 3 lines at 390 px in the Game Day hero (22px Georgia bold, 330 px wide). Measured in
 * Chromium on 2026-11-30: real moves of 91 to 98 code points ran 3 lines and 99 to 109 ran 4, so 92 keeps a margin for wide names (#243).
 */
export const HEADLINE_MAX_CHARS = 92;
/** The /home lineup row budget: one short line per league (evals/scenario-matrix.test.ts holds the same bound). */
export const ROW_MAX_CHARS = 260;
/** Counted in code points, so a league's emoji counts once. */
export const fitsHeadline = (h: string) => [...h].length <= HEADLINE_MAX_CHARS;

// One formatter for points everywhere a lineup line prints them (design-qa on #865: 3.65 read 3.6 and 3.7).
const fmt1 = pts1;
const inLeague = (l: LeagueLineup) => l.leagueName;
type Namer = (full: string) => string;
const namers = new WeakMap<LeagueLineup, Map<boolean, Namer>>();
/**
 * The league's short namer (#530): "Brian Thomas Jr." -> "Thomas Jr." only when no other player on this roster
 * (starters, bench, IR, taxi) shares the surname; two Williamses keep their full names. `suffix: false` drops
 * the suffix ("Kenneth Walker III" -> "Walker") for a second mention.
 */
export function namerFor(l: LeagueLineup, opts: { suffix?: boolean } = {}): Namer {
  const key = opts.suffix !== false;
  const byOpt = namers.get(l) ?? new Map<boolean, Namer>();
  namers.set(l, byOpt);
  let nm = byOpt.get(key);
  if (!nm) {
    const scope = l.rosterNames ?? [
      ...(l.startersAtSend ?? []).map((s) => s.name),
      ...(l.benchAtSend ?? []).map((b) => b.name),
      ...l.fixes.flatMap((f) => [f.starter?.name, f.replacement?.name]),
      ...l.swaps.flatMap((x) => [x.starter.name, x.bench.name]),
    ];
    // A free agent a move adds joins the roster: "Sanders" is ambiguous once Raheim joins Shedeur (design-qa on #681).
    const added = l.fixes.map((f) => f.freeAgent?.name).filter((n): n is string => !!n);
    nm = shortNamer([...scope.filter((n): n is string => !!n), ...added], opts);
    byOpt.set(key, nm);
  }
  return nm;
}
/** The namer for the league a check or move names; a league not in the panel compares against nobody. */
const namerIn = (p: { leagues: LeagueLineup[] }, league: string | undefined): Namer => {
  const l = p.leagues.find((x) => x.leagueName === league);
  return l ? namerFor(l) : shortNamer([]);
};
const kick = (p: LineupPlayer, asOf: Date) => (p.kickoff ? ctWhen(p.kickoff.at, asOf) : "");
/** A game-time starter the user must decide on before his news (the fallback kicks off first) and keeps. */
export const isEarlyHold = (f: StrategistFix) => f.kind === "game_time" && !!f.earlyCall && !f.earlyCall.start && !!f.replacement && !!f.starter;
/** A game-time starter still waiting on his inactives: no early call. */
const isPendingCheck = (f: StrategistFix) => f.kind === "game_time" && !f.startFallback && !f.earlyCall;
const fmtAvg = (n: number) => fmt1(Math.round(n * 10) / 10);
/** "a 7 in 10 chance he plays", and why it is lower when he sat out practice: "a 4 in 10 chance he plays after missing practice". */
const playChance = (rate: number, p: { injury: string | null; missedPractice?: boolean }) =>
  `a ${Math.max(1, Math.round(rate * 10))} in 10 chance he plays${p.injury === "Questionable" && p.missedPractice ? " after missing practice" : ""}`;
/**
 * The reason for an early game-time call in one sentence (design-qa round 3 on #468, the mockup's
 * "Monangai averages 14.2 points a game; Price averages 8.6." shape). "Averages" is only ever a raw
 * average; every other number is labeled "expected" and is the number the engine compared.
 * Projections: "Price's news comes after Bryant kicks off: Price 6.8 points expected counting a 7 in 10 chance
 * he plays, Bryant 8.5 points expected, Monangai 8.4 next best." Rate only: "Monangai averages 14.2 points a game;
 * Price averages 8.6, and his news comes after Monangai kicks off."
 */
export function earlyReason(f: StrategistFix, surname: Namer): string {
  const c = f.earlyCall!, st = f.starter!, r = f.replacement!;
  const S = surname(st.name), R = surname(r.name), ru = c.runnerUp ?? null;
  // The raw averages carry the reason only when they make the call by themselves; otherwise the expected
  // sentence below, which shows the chance he plays, so the line never reads against its own call.
  const rawAgrees = !!st.ppg && !!r.ppg && (c.start ? r.ppg.raw > st.ppg.raw : st.ppg.raw * c.playRate >= r.ppg.raw) && (ru?.raw == null || ru.raw <= r.ppg.raw);
  if (c.basis === "rate" && st.ppg && r.ppg && rawAgrees) {
    const [a, b] = c.start ? [[R, r.ppg.raw], [S, st.ppg.raw]] as const : [[S, st.ppg.raw], [R, r.ppg.raw]] as const;
    const third = ru && ru.raw != null ? `; ${surname(ru.name)} averages ${fmtAvg(ru.raw)}` : "";
    const clock = c.start && !third ? "and his news comes" : `and ${S}'s news comes`;
    return `${a[0]} averages ${fmtAvg(a[1])} points a game; ${b[0]} averages ${fmtAvg(b[1])}${third}, ${clock} after ${R} kicks off.`;
  }
  if (c.thinFallbackGames != null && !c.start) {
    const n = c.thinFallbackGames;
    return `${S}'s news comes after ${R} kicks off: ${S} ${fmt1(c.starterIfPlays)} points expected counting ${playChance(c.playRate, st)}; ${R} has ${n === 1 ? "1 game" : `${n} games`} to measure, too few to start over him.`;
  }
  const third = ru ? `, ${surname(ru.name)} ${fmt1(ru.value)} next best` : "";
  return `${S}'s news comes after ${R} kicks off: ${S} ${fmt1(c.starterIfPlays)} points expected counting ${playChance(c.playRate, st)}, ${R} ${fmt1(c.fallback)} points expected${third}.`;
}
/** The early hold, said as a decision with both numbers: never an if-out check whose news comes too late. */
export function earlyHoldLine(f: StrategistFix, l: LeagueLineup, inL = true): string {
  return `${inL ? `In ${inLeague(l)}, k` : "K"}eep ${f.starter!.name} in over ${endSentence(f.replacement!.name)} ${earlyReason(f, namerFor(l))}`;
}
/**
 * A full roster's hole with no bench fit, held (design-qa round 3 on #939): who is out (or the empty slot), and why
 * no pickup clears the drop gate. A hold with its reason, never a counted change. `tight` (the /home row over
 * ROW_MAX_CHARS) keeps the call and drops the values.
 */
export function fullHoldLine(h: FullRosterHold, l: LeagueLineup, opts: { inL?: boolean; nm?: (n: string) => string; tight?: boolean } = {}): string {
  const nm = opts.nm ?? ((n: string) => n);
  const where = opts.inL === false ? "" : ` in ${inLeague(l)}`;
  const who = h.starter
    ? `${nm(h.starter.name)} is ${h.kind === "bye" ? "on bye" : "out"}${where} and no bench player fits`
    : `${opts.inL === false ? "Your" : `In ${inLeague(l)}, your`} empty ${slotLabel(h.slot)} has no bench fit`;
  if (opts.tight) return h.pass.overBy ? `${who}, and your roster is ${h.pass.overBy} over the limit.` : `${who}, and no player you can cut is worth less than free agent ${nm(h.pass.name)}.`;
  return `${who}, but ${cutClause(h.pass, `free agent ${nm(h.pass.name)}`, nm)}.`;
}
/** The same early hold in one /home row. */
export function earlyHoldShort(f: StrategistFix, l: LeagueLineup, nm: (n: string) => string = (n) => n, tight = false): string {
  if (tight) {
    // Over ROW_MAX_CHARS the row keeps the call and both numbers the engine compared, without the clock story
    // (scenario matrix, Dec 12 snapshot: Europa's Meyers hold ran a /home row to 294 characters).
    const c = f.earlyCall!;
    if (c.thinFallbackGames != null) return `Keep ${nm(f.starter!.name)} in over ${nm(f.replacement!.name)}: ${fmt1(c.starterIfPlays)} points expected with ${playChance(c.playRate, f.starter!)}; ${nm(f.replacement!.name)} has too few games to measure.`;
    return `Keep ${nm(f.starter!.name)} in over ${nm(f.replacement!.name)}: ${fmt1(c.starterIfPlays)} points expected with ${playChance(c.playRate, f.starter!)}, to ${fmt1(c.fallback)}.`;
  }
  return `Keep ${nm(f.starter!.name)} in over ${nm(f.replacement!.name)}. ${earlyReason(f, namerFor(l))}`;
}
// ---------- close calls (held start/sits, said with both numbers) ----------
/** A close call whose printed chance is under 55%: either player is fine. Keyed on the printed number. */
export const isCoinFlip = (c: CloseCall) => printedPct(c.p_higher) < 0.55;
/** The close call's chance as printed ("55%"), from the one odds formatter. */
export const closeCallPct = (c: CloseCall) => formatOdds(c.p_higher);
/** "Cameron starts at 8.5 points expected, Barkley is on your bench at 10.3" ("if he plays" for a Questionable bench player). */
export function closeCallTitle(c: CloseCall, l: LeagueLineup): string {
  const nm = namerFor(l);
  // Who is in the lineup now comes first: without it the reader cannot tell "do nothing" from "consider a swap" (design-qa on #661, AI1).
  // Each number sits beside its own player, in the order they are named (design-qa on #681).
  return `${nm(c.starter.name)} starts at ${fmt1(c.starterExp)} points expected, ${nm(c.bench.name)} is on your bench at ${fmt1(c.benchExp)}${c.playRate < 1 ? " if he plays" : ""}`;
}
/**
 * Why the engine held it, in plain words: what its numbers were built from (blendInputs), then the chance and the bar, or the
 * status that kept it a call. "It blends Sleeper's projections (14.6 and 13.1) with the engine's season rates (12.9 and 11.4 a game). Richardson scores more
 * 55% of the time. The 1.5-point edge is under the 2 points the engine needs to call a move." With
 * `chance: false` (the email, whose bar prints the chance) the chance sentence is left out.
 */
export function closeCallWhy(c: CloseCall, l: LeagueLineup, opts: { chance?: boolean } = {}): string {
  const base = closeCallReason(c, l, opts);
  const blind = blindSpotLine(c, namerFor(l));
  return blind ? `${base} ${blind}` : base;
}
function closeCallReason(c: CloseCall, l: LeagueLineup, opts: { chance?: boolean }): string {
  const withChance = opts.chance !== false;
  // The title's name form, so one player reads one way in the card ("Richardson Sr." both times, design-qa on #681).
  const nm = namerFor(l), B = nm(c.bench.name), S = nm(c.starter.name);
  // The engine's expected points lead in the title; Sleeper's projections are named as the input they are (Isaiah 2026-12-19).
  // blendInputs names what each expected number was built from (Sleeper's projection, and his rate when he has MIN_GAMES).
  // Starter first, the order the title names them (design-qa on #865).
  const sleeper = blendInputs({ name: S, proj: c.starter.proj ?? c.starterExp, ppg: c.starter.ppg }, { name: B, proj: c.bench.proj ?? c.benchExp, ppg: c.bench.ppg });
  if (c.playRate < 1) {
    // His inactives come out after the slot locks when the starter kicks off first: a status check then
    // changes nothing, so say the call is made now (QA 2026-12-15: Nabers locked at 12:00 PM while the
    // card said check Lamb's status at 1:55 PM).
    const checkAt = c.bench.kickoff ? new Date(c.bench.kickoff.at.getTime() - INACTIVES_LEAD_MIN * 60_000) : null;
    const check = !checkAt
      ? ""
      : checkAt.getTime() < c.lock.getTime()
        ? ` Check his status ${atWhen(checkAt, l.asOf)} CT.`
        : ` ${S} locks ${atWhen(c.lock, l.asOf)} CT, before ${B} is ruled in or out, so this call is made now.`;
    const verdict = c.benchCounted < c.starterExp
      ? `so ${S} stays in`
      : isCoinFlip(c) ? "a coin flip, either is fine" : `${B} ahead ${closeCallPct(c)} of the time, under the ${SWAP_GAP_PTS} points the engine needs for a move`;
    return `${sleeper} ${B} is ${c.bench.injury}: counting ${playChance(c.playRate, c.bench)}, he is worth ${fmt1(c.benchCounted)}, ${verdict}.${check}`;
  }
  if (isCoinFlip(c)) return `${sleeper} A coin flip (${closeCallPct(c)}). Either is fine.`;
  const edge = `The ${fmt1(Math.round(c.benchExp * 10) / 10 - Math.round(c.starterExp * 10) / 10)}-point edge is under the ${SWAP_GAP_PTS} points the engine needs to call a move`;
  return withChance ? `${sleeper} ${B} scores more ${closeCallPct(c)} of the time. ${edge}.` : `${sleeper} ${edge}.`;
}
/** The slot as a reader says it ("FLEX", "Superflex", "RB"). */
export const slotName = (slot: string) => slotLabel(slot);
/**
 * The one-line close call on /home and in Coach: "Close call at FLEX: Cameron starts, Barkley on your bench is ahead 10.3 points expected to 8.5 (60%), your call."
 * A tagged bench player prints the counted number the engine compared and closeCallReason's verdict: "Close call at FLEX: Cameron starts at 8.4 points
 * expected, Barkley on your bench is Questionable: 10.8 if he plays, 7.6 counting a 7 in 10 chance he plays, so Cameron stays in."
 */
export function closeCallShort(c: CloseCall, l: LeagueLineup, nm: (n: string) => string = namerFor(l)): string {
  const slot = slotLabel(c.slot);
  const S = nm(c.starter.name), B = nm(c.bench.name);
  if (isCoinFlip(c) && c.playRate === 1) return `Close call at ${slot}: ${S} starts, ${B} on your bench, a coin flip (${fmt1(c.starterExp)} to ${fmt1(c.benchExp)} points expected), either is fine.`;
  if (c.playRate < 1) {
    // A tagged bench player: print the number the engine compared (benchCounted), and the same verdict as
    // closeCallReason. "Ahead 10.2 if he plays to 5.5 (60%)" read the 60% as his play chance and hid the 7.1 the
    // engine weighed; with a counted number under the starter's it called the bench player "ahead" while the
    // email said the starter stays in (QA 2026-12-20, 12 Man. Gordon II vs Cameron).
    const counted = `${B} on your bench is ${c.bench.injury}: ${fmt1(c.benchExp)} if he plays, ${fmt1(c.benchCounted)} counting ${playChance(c.playRate, c.bench)}`;
    const verdict = c.benchCounted < c.starterExp
      ? `so ${S} stays in`
      : isCoinFlip(c) ? "a coin flip, either is fine" : `${B} ahead ${closeCallPct(c)} of the time, your call`;
    return `Close call at ${slot}: ${S} starts at ${fmt1(c.starterExp)} points expected, ${counted}, ${verdict}.`;
  }
  return `Close call at ${slot}: ${S} starts, ${B} on your bench is ahead ${fmt1(c.benchExp)} points expected to ${fmt1(c.starterExp)} (${closeCallPct(c)}), your call.`;
}

/** "at 3:25 PM" today, "Sun at 12:00 PM" on another day. */
export const atWhen = (d: Date, asOf: Date) => {
  const w = ctWhen(d, asOf);
  return /^[A-Z][a-z]{2} /.test(w) ? `${w.slice(0, 3)} at ${w.slice(4)}` : `at ${w}`;
};
const plays = (p: LineupPlayer, asOf: Date) => (p.kickoff ? `${atWhen(p.kickoff.at, asOf)} CT` : "");
/** League names can end in a period ("12 Man."): never print "12 Man..". */
export const tidy = (t: string) => t.replace(/([^.\s])\.\.(?=\s|$)/g, "$1.");
export { endSentence };

/**
 * The league name every lineup button prints ("Fix {name} lineup"). The
 * renderers and the lineup-link check (links.ts lintLineupLinks) both read it
 * here, so the check compares a button against exactly what was printed.
 */
export const buttonLeagueName = (leagueName: string) => tidy(leagueName.trim());

/** "about 8 in 10" style odds for a chance, capped so it never reads as certain. */
export function inTen(p: number): string {
  if (p >= 0.95) return "better than 9 in 10";
  return `about ${Math.round(p * 10)} in 10`;
}

// ---------- the three reads ----------

export interface VoiceRead {
  title: string;
  lines: string[];
  source: string;
}

/** "free agent Kenneth Gainwell (PIT RB, 21.8 last week)", or "a free agent" when nobody with a role is in the pool. */
export function faName(fa: StrategistFix["freeAgent"]): string {
  return fa ? `free agent ${faTag(fa)}` : "a free agent";
}
/** "free agent Kenneth Gainwell": the headline's tight form; the tag and reasons ride in the order box. */
export function faShort(fa: StrategistFix["freeAgent"]): string {
  return fa ? `free agent ${fa.name}${dropTail(fa, { why: false })}` : "a free agent";
}
/** Why a bench fit stands over a free agent projected higher: the roster is full and no cut clears the gate (#837, OR16). */
const val1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
/** "the lowest-value player you can cut, Jalen McMillan (12.4), is worth more than him (8.1) by the engine's trade values" (OR39: the measure and both numbers). */
function cutClause(full: { name: string; addValue: number | null; cheapest: { name: string; value: number } | null; overBy?: number }, him: string, surname: Namer): string {
  if (full.overBy && full.overBy > 0) return `your roster is ${full.overBy} over the limit, so adding ${him} takes ${full.overBy + 1} cuts`;
  const c = full.cheapest;
  if (!c) return `your roster is full and nobody outside this week's lineup can be cut for ${him}`;
  if (full.addValue == null) return `your roster is full and the lowest-value player you can cut, ${surname(c.name)} (${val1(c.value)}), is worth more than ${him} by the engine's trade values`;
  const [cv, av] = valuePair(c.value, full.addValue);
  // Equal at two decimals: say so, never "worth more" beside two equal numbers.
  if (cv === av) return `your roster is full and the lowest-value player you can cut, ${surname(c.name)} (${cv}), is worth about the same as ${him} (${av}) by the engine's trade values`;
  return `your roster is full and the lowest-value player you can cut, ${surname(c.name)} (${cv}), is worth more than ${him} (${av}) by the engine's trade values`;
}
const PASSED = (p: NonNullable<StrategistFix["faPassed"]>, surname: Namer = (n) => n) => {
  const proj = p.points != null ? ` is projected ${fmt1(p.points)} points to ${surname(p.benchName)}'s ${fmt1(p.benchPoints)}, but` : " is projected higher, but";
  return `Free agent ${surname(p.name)}${proj} ${cutClause(p, "him", surname)}.`;
};
/** ", dropping Will Howard (no projected points in his next 2 weeks)": the drop a full roster's add carries (#837, OR21: with its reason). The headline's tight form drops the reason. */
export function dropTail(fa: NonNullable<StrategistFix["freeAgent"]>, opts: { why?: boolean } = {}): string {
  if (!fa.drop) return "";
  return opts.why === false || !fa.drop.why ? `, dropping ${fa.drop.name}` : `, dropping ${fa.drop.name} (${fa.drop.why})`;
}
/**
 * The fact a line prints when a hole needs a free agent and nobody was named (#460, OR16): the position that was
 * checked and the floor a free agent has to clear (`hasRecentRole`: starts for his team, or scored in
 * SCORED_WEEKS_FOR_ROLE of the last RECENT_WEEKS weeks). One sentence for every surface; never "a free agent" with no name.
 */
export function noFaFact(n: NonNullable<StrategistFix["faNone"]>, opts: { floor?: boolean } = {}): string {
  // A full roster: the free agent with a role is not worth any player you can cut (#837, OR16).
  if (n.full) return cutClause(n.full, `free agent ${n.full.name}`, (x) => x);
  const floor = opts.floor ? `: none starts for his team or scored ${SCORED_WEEK_PTS}+ points in ${SCORED_WEEKS_FOR_ROLE} of his last ${RECENT_WEEKS} weeks` : "";
  return `no free-agent ${n.pos} has a role${floor}`;
}
/** The tail of a hole move once the clock is known: "with free agent X by 12:00 PM CT" or "by 12:00 PM CT, but no free-agent RB has a role". */
function faTail(f: StrategistFix, by: string, tight: boolean): string {
  // A drop gets its own comma, so the clock never reads as the dropped player's ("dropping Will Howard, by Sun").
  if (f.freeAgent || !f.faNone) return ` with ${tight ? faShort(f.freeAgent) : faName(f.freeAgent)}${f.freeAgent?.drop && by ? "," : ""}${by}`;
  return `${by}, ${tight ? "" : "but "}${noFaFact(f.faNone)}`;
}

/**
 * The claim card's line when this week's lineup fix passes over the brief's
 * claim add (pickHoleFreeAgent `prefer` could not keep him): "This week's
 * lineup fix starts free agent Mason Rudolph instead: Marcus Mariota is listed
 * Out." Null when the fix took the claim's add or no fix weighed him (#476).
 */
export function claimLineupNote(c: { leagueId: string; add: { name: string } }, leagues: readonly LeagueLineup[] | null | undefined): string | null {
  const l = leagues?.find((x) => x.leagueId === c.leagueId);
  // The add fills a hole in this league (any fix): the claim and the lineup agree, nothing to say.
  if (l?.fixes.some((x) => x.freeAgent?.name === c.add.name)) return null;
  const f = l?.fixes.find((x) => x.claimSkip?.name === c.add.name);
  if (!f?.claimSkip) return null;
  const lead = f.freeAgent ? `This week's lineup fix starts free agent ${f.freeAgent.name} instead` : "This week's lineup fix cannot use him";
  return `${lead}: ${c.add.name} ${f.claimSkip.why}.`;
}

/** "Kenneth Gainwell (PIT RB, 21.8 last week)": the reason he has a role rides with the name (design-qa on #332). */
export function faTag(fa: NonNullable<StrategistFix["freeAgent"]>): string {
  // The role once (OR7, design-qa on #454): a depth-chart starter reads "(TEN TE1)", not "(TEN TE, TEN's starting TE)".
  // A depth-chart spot prints as the approved tag "(MIA TE2)", never "(NYG RB, Cam Skattebo's backup)" (design-qa round 4).
  if (fa.reason === `${fa.team}'s starting ${fa.pos}`) return `${fa.name} (${fa.team} ${fa.pos}1)${dropTail(fa)}`;
  if (fa.reason.endsWith("'s backup") && fa.depth) return `${fa.name} (${fa.team} ${fa.pos}${fa.depth})${dropTail(fa)}`;
  return `${fa.name} (${fa.team} ${fa.pos}${fa.reason ? `, ${fa.reason}` : ""})${dropTail(fa)}`;
}

/**
 * Why the fix is a free agent and not the bench, in the parentheses after the move: "no bench fit", or, when
 * the free agent beat a healthy bench fit on this week's projection (holeFill, #494 Finders Keepers),
 * the numbers. A backup stepping in has no Sleeper projection of his own, so the number is named as the
 * starter's, never printed as his (design-qa on #494).
 */
export function benchWhy(f: StrategistFix, surname: Namer = (n) => n): string {
  const o = f.freeAgent?.overBench;
  if (!o) return "no bench fit";
  if (o.faPointsFrom) return `Sleeper still projects ${surname(o.faPointsFrom)} for ${fmt1(o.faPoints)} points and has no projection for ${surname(f.freeAgent!.name)}, to ${o.name}'s ${fmt1(o.points)}`;
  // One projection clause per move, with its subject named (design-qa on #681: "(he can't play; projected 9.2 ...)"
  // read as the hurt starter's number, right after the tag already said "projected 9.2 points this week").
  if (/projected/.test(f.freeAgent!.reason ?? "")) return `your best bench fit, ${o.name}, is projected ${fmt1(o.points)}`;
  return `${surname(f.freeAgent!.name)} is projected ${fmt1(o.faPoints)} points to ${o.name}'s ${fmt1(o.points)}`;
}

/** The free agent over the bench player as a sentence (benchWhy's numbers). */
export function benchSentence(f: StrategistFix, named = false, surname: Namer = (n) => n): string {
  const fa = f.freeAgent!, o = fa.overBench!;
  const bench = named ? `${o.name}, your best healthy fit on the bench,` : o.name;
  if (o.faPointsFrom) return `${surname(fa.name)} takes ${surname(o.faPointsFrom)}'s job. Sleeper still projects ${surname(o.faPointsFrom)} for ${fmt1(o.faPoints)} points and has no projection for ${surname(fa.name)}. ${bench} is projected ${fmt1(o.points)}.`;
  // The free agent's tag already printed his projection ("projected 9.2 points this week"): say only the bench side (design-qa on #681).
  if (named && /projected/.test(fa.reason ?? "")) return `${surname(o.name)}, your best healthy fit on the bench, is projected ${fmt1(o.points)}.`;
  return named ? `${surname(fa.name)} is projected ${fmt1(o.faPoints)} points to ${surname(o.name)}'s ${fmt1(o.points)}, your best healthy fit on the bench.` : `${surname(fa.name)} is projected ${fmt1(o.faPoints)} points to ${o.name}'s ${fmt1(o.points)}.`;
}

function repClause(f: StrategistFix, asOf: Date): string {
  const r = f.replacement;
  // After a drop the last name is the dropped player's, so "start him" names the add (round 3 on #939).
  const him = (fa: NonNullable<StrategistFix["freeAgent"]>) => (fa.drop ? fa.name : "him");
  if (!r && f.freeAgent?.overBench) return `${f.freeAgent.overBench.name} is your best healthy fit on the bench, but ${benchSentence(f)} Pick up ${faName(f.freeAgent)}${f.freeAgent.drop ? "," : ""} and start ${him(f.freeAgent)} by ${ctWhen(f.freeAgent.kickoff, asOf)} CT, when his game kicks off.`;
  if (!r && f.freeAgent) return `Nobody healthy on that bench fits the slot. Pick up ${faName(f.freeAgent)}${f.freeAgent.drop ? "," : ""} and start ${him(f.freeAgent)} by ${ctWhen(f.freeAgent.kickoff, asOf)} CT, when his game kicks off.`;
  if (!r && f.faNone) return `Nobody healthy on that bench fits the slot, and ${noFaFact(f.faNone, { floor: true })}.`;
  if (!r) return `Nobody healthy on that bench fits the slot, so it takes a free agent${f.lock ? `, picked up and started by ${ctWhen(f.lock, asOf)} CT, before the next games lock` : ""}.`;
  const rate = r.ppg && r.ppg.games >= 3 ? ` (${fmt1(r.ppg.raw)} points a game)` : "";
  const passed = f.faPassed ? ` ${PASSED(f.faPassed)}` : "";
  return `${r.name}${rate} is your best healthy fit on the bench, and he plays ${plays(r, asOf)}.${passed}`;
}

/**
 * "(he can't play)" after a move. The starter is named when the line ends on someone else: no free agent
 * (design-qa on #939), or a drop, which puts the dropped player last (round 3 on #939: "dropping Jalen McMillan
 * (...), by Sun (he can't play" read as McMillan).
 */
/**
 * The status a lineup line prints beside a starter who cannot play ("bye" or "out"), the one word every
 * swap and free-agent form uses, so "start P. Washington for St. Brown (out)" never reads as a benching (#1044).
 */
export const cantPlayTag = (f: Pick<StrategistFix, "kind">): string => (f.kind === "bye" ? "bye" : "out");

/**
 * THE "start X for/over Y" phrase for a fix with a bench replacement, shared by the /home row (`lineupMoves`) and the
 * email (`collectMoves`). "for Y (out)" only when Sleeper rules him out or he is on bye; a game-time call (he is
 * Questionable, his fallback kicks off first) keeps "over" with no status, the email's word (design-qa on #1071).
 */
export function swapPhrase(f: StrategistFix, nm: (n: string) => string): string {
  const r = f.replacement!;
  return f.kind === "cant_play" || f.kind === "bye" ? `start ${nm(r.name)} for ${nm(f.starter!.name)} (${cantPlayTag(f)})` : `start ${nm(r.name)} over ${nm(f.starter!.name)}`;
}

function outWhy(f: StrategistFix, noFa: boolean, nm: Namer): string {
  const who = noFa || f.freeAgent?.drop ? nm(f.starter!.name) : "he";
  return f.kind === "bye" ? `${who} is on bye` : `${who} can't play`;
}

/** "A", "A and B", "A, B and C". */
export function andList(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  // Items that carry their own commas ("(he is on bye, no bench fit)", "(SF RB, McCaffrey's backup)") are separated by
  // semicolons, so a reader and a parser can tell where one item ends.
  if (xs.some((x) => x.includes(","))) return `${xs.slice(0, -1).join("; ")}; and ${xs[xs.length - 1]}`;
  return joinList(xs);
}

function holeLine(f: StrategistFix, league: string, asOf: Date): string {
  const s = f.starter;
  if (f.kind === "empty") return `Your ${league} lineup has an empty ${slotLabel(f.slot)} slot. ${repClause(f, asOf)}`;
  if (f.kind === "bye") return `${s!.name} is on bye and still in your ${league} lineup. ${repClause(f, asOf)}`;
  const what = s!.injury === "Out" ? "Out" : s!.injury === "IR" ? "on IR" : s!.injury === "Sus" ? "suspended" : s!.injury === "PUP" ? "on the PUP list" : s!.offRoster ?? "inactive";
  return `${s!.name} is ${what} and still in your ${league} lineup. ${repClause(f, asOf)}`;
}

type Fx = { f: StrategistFix; l: LeagueLineup };

/** Game-time decisions grouped by kickoff, one player named once across leagues. */
function gameTimeLines(gt: Fx[]): string[] {
  const groups = new Map<string, Fx[]>();
  for (const x of [...gt].sort((a, b) => a.f.inactives!.at.getTime() - b.f.inactives!.at.getTime())) {
    const k = x.f.inactives!.label;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  const out: string[] = [];
  for (const [label, xs] of groups) {
    // No status recital (Isaiah, 2026-12-02: the "X (Questionable, league), Y (Questionable, league) are listed
    // for ... Inactives come out ..." paragraph was "useless fluff" that read as AI). Each player is named once,
    // inside the move that matters: "By Sun 10:30 AM CT: if X sits, start Y in League". Lint: statusRecital in
    // src/lib/voice/tagline-rules.ts, checked by evals/game-day.test.ts.
    const none: PendingCheck[] = [];
    const early: string[] = [];
    for (const { f, l } of xs) {
      const r = f.replacement;
      if (!r) none.push(checkOf(f, l));
      else if (r.kickoff && r.kickoff.at.getTime() < f.inactives!.at.getTime()) {
        // Decided before the news (earlyCall): one measure on both sides, the starter's at the chance he plays (design-qa on #468).
        const s = f.starter!;
        early.push(
          f.startFallback
            ? `In ${inLeague(l)}, start ${r.name} over ${s.name} by ${kick(r, l.asOf)} CT. ${f.earlyCall ? earlyReason(f, namerFor(l)) : ""}`.trim()
            : earlyHoldLine(f, l),
        );
      }
      else none.push(checkOf(f, l));
    }
    const tail: string[] = [];
    // One wording for every "if he sits" move ("if X is ruled out by T CT, start Y" / "pick up free agent Z"),
    // each league named once (design-qa on #329 and #330: two wordings in one card, and the league named twice).
    // Each starter keeps his own fallback (#243: Derrick Henry had a different one in each league).
    tail.push(...ifOutLines(none));
    tail.push(...early);
    out.push(tail.join(" "));
  }
  return out.filter(Boolean);
}

/**
 * Leagues playing this week with a slot nobody can change any more: an empty
 * slot whose bench fits have all kicked off, or a starter who can't play whose
 * own game has kicked off. One test for every surface (email, /home, the
 * league page, Coach), so none of them calls such a lineup set (#239, #293, #474).
 */
export const hasTooLate = (l: LeagueLineup) => (l.missedSlots ?? []).length > 0 || (l.lockedOut ?? []).length > 0;
export const missedLeagues = (leagues: LeagueLineup[]) => leagues.filter(hasTooLate);

export interface LineupHeader {
  /** change: a move is still possible. check: waits on inactives. locked: a hole nobody can fill any more, and nothing else to set. late: the same hole with other starters still to play. held: an Out starter kept, no pickup worth a cut. done: no hole, and no starter left to compare (`nothingLeft`). */
  state: "change" | "check" | "locked" | "late" | "held" | "done" | "no_swap" | "unread" | "optimal";
  label: string;
}

/**
 * The one header over a league's lineup, read by the league page, /home and
 * the emails (#979). "Already optimal" only when no starter is Out and no
 * bench player is ahead; a hole too late to fill says so with its count.
 */
export function lineupHeader(l: LeagueLineup): LineupHeader {
  const n = lineupMoves(l).length;
  if (n) return { state: "change", label: `Change before kickoff: ${n}` };
  if (pendingChecks({ leagues: [l] }).length) return { state: "check", label: "Check inactives before kickoff" };
  const holes = holeWords((l.lockedOut ?? []).map((x) => x.why), l.missedSlots ?? []);
  // "Locked" only when the whole lineup is: with starters still to play it is one slot that is too late (design-qa round 4 on #1028).
  if (holes) return settable(l) ? { state: "late", label: `${capFirst(holes)}, too late to change` } : { state: "locked", label: `Locked with ${holes}` };
  const held = (l.fullHolds ?? []).filter((h) => h.kind !== "bye");
  if (held.length) {
    const outs = held.flatMap((h) => (h.starter ? [h.starter.injury ?? h.starter.offRoster ?? ""] : []));
    return { state: "held", label: `No pickup worth a cut, ${holeWords(outs, held.filter((h) => !h.starter).map((h) => h.slot))}` };
  }
  if (l.fullHolds?.length) return { state: "held", label: "No pickup worth a cut" };
  if (l.scheduleKnown === false) return { state: "unread", label: "Byes and kickoffs not checked" };
  if (l.closeCalls?.length || l.fixes.some(isEarlyHold) || seasonLeaders(l).length) return { state: "no_swap", label: "No clear swap" };
  if (nothingLeft(l)) return { state: "done", label: "Nothing left to change" };
  return { state: "optimal", label: "Already optimal" };
}

/**
 * No hole, but the games are on and no skill starter is left to compare, so the engine can only say what is locked:
 * a swap missed before kickoff is not "optimal" (#979, Imaginary Football: Nabers sat behind Allgeier).
 */
const nothingLeft = (l: LeagueLineup) => l.checkedSlots === 0 && !settable(l) && !hasTooLate(l);
const settable = (l: LeagueLineup) => !l.allKickedOff && canStillSet(l.clock);
/** Every lineup read is past changing: the desk's lines say that, never a pregame "nothing is wrong" (design-qa round 3 on #1028). */
export const nothingSettable = (leagues: LeagueLineup[]) => leagues.length > 0 && !leagues.some(settable);
const NO_CHANGE_LEFT = "No lineup change is left to make.";

/**
 * "1 starter Out": the starters a full roster keeps because no pickup is worth a cut, in these leagues ("" when none).
 * A held Out starter is never "set": the /home count and the email summary both say it (#1038).
 */
function heldWords(leagues: LeagueLineup[]): string {
  const outs = leagues.flatMap((l) => (l.fullHolds ?? []).filter((h) => h.kind !== "bye"));
  return holeWords(outs.flatMap((h) => (h.starter ? [h.starter.injury ?? h.starter.offRoster ?? ""] : [])), outs.filter((h) => !h.starter).map((h) => h.slot));
}
/** "1 starter Out, no pickup worth a cut", or "" when no league holds one: the email summary's hold with its reason. */
export const heldSummary = (leagues: LeagueLineup[]): string => {
  const w = heldWords(leagues);
  return w ? `${w}, no pickup worth a cut` : "";
};

/**
 * The send lint for the two #1038 / #1044 classes, read against the panel the copy came from:
 * a swap for a starter who cannot play that prints no status, and "every lineup is set" beside a held Out starter.
 */
export function lintLineupStatus(text: string, leagues: LeagueLineup[]): string[] {
  const out: string[] = [];
  const re = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const l of leagues) {
    const nm = namerFor(l);
    for (const f of l.fixes) {
      if (!f.starter) continue;
      const cant = f.kind === "cant_play" || f.kind === "bye";
      for (const name of new Set([f.starter.name, nm(f.starter.name)])) {
        if (cant && new RegExp(`\\bstart [^.;,]+ for ${re(name)}(?! \\()`).test(text)) out.push(`"start ... for ${name}" in ${l.leagueName.trim()} prints no status, but he cannot play (#1044)`);
        if (!cant && new RegExp(`${re(name)} \\((out|bye)\\)`).test(text)) out.push(`"${name} (out)" in ${l.leagueName.trim()}, but Sleeper has not ruled him out (#1044)`);
      }
    }
  }
  if (heldWords(leagues) && /every lineup is set|lineups? (is|are) set\b/i.test(text.replace(/\b\d+ (is|are) set\b/g, ""))) out.push(`"every lineup is set" while a lineup holds an Out starter with no pickup worth a cut (#1038)`);
  return [...new Set(out)];
}

/** "2 starters Out and an empty K": "Out" only when Sleeper says Out for every one of them. */
function holeWords(whys: string[], slots: string[]): string {
  const outs = whys.length ? (whys.every((w) => w === "Out") ? `${countNoun(whys.length, "starter")} Out` : `${countNoun(whys.length, "starter")} who can't play`) : "";
  const empty = slots.length ? `an empty ${andList(slots.map(slotLabel))}` : "";
  return [outs, empty].filter(Boolean).join(" and ");
}

/** What the header lint finds wrong in a built desk: a "nothing to change" line over a league with an Out starter (#979). */
export function headerFindings(p: LineupPanel, desk: Pick<LineupDesk, "settledRows" | "settled">): string[] {
  // The names right after "No changes needed:", read off the printed line; a league name can hold a period ("12 Man.").
  const listed = new Set<string>();
  let rest = (desk.settled ?? "").split("No changes needed: ")[1] ?? "";
  const names = p.leagues.map((l) => l.leagueName.trim()).sort((a, b) => b.length - a.length);
  for (let n = names.find((x) => rest.startsWith(x)); n; n = names.find((x) => rest.startsWith(x))) {
    listed.add(n);
    rest = rest.slice(n.length).replace(/^(, and |, | and )/, "");
  }
  return p.leagues.flatMap((l) => {
    const holes = (l.startersAtSend ?? []).filter((s) => s.id == null || s.offRoster || (s.injury != null && CANT_PLAY[s.injury]));
    const row = desk.settledRows?.find((r) => r.leagueId === l.leagueId);
    if (!holes.length || !row) return [];
    const quiet = /^(already optimal|no change)/i;
    return quiet.test(row.when) || listed.has(l.leagueName.trim()) ? [`${l.leagueName.trim()}: "${row.when}" over ${countNoun(holes.length, "starter")} who can't play`] : [];
  });
}

/** The too-late facts, without the league name: "the empty K has no bench fit left to play; Jayden Daniels (Out) and ... have kicked off". */
function tooLateFacts(l: LeagueLineup): string[] {
  const out: string[] = [];
  const m = l.missedSlots ?? [];
  if (m.length) out.push(`every bench fit for the empty ${andList(m.map(slotLabel))} has kicked off`);
  const lo = l.lockedOut ?? [];
  if (lo.length) {
    // "Jayden Daniels and Michael Penix Jr. are Out and locked in": the status is the reason, stated in words,
    // never a "Name (Out)" roll call (OR20; the Dec 7 capture put four Out starters in one headline).
    const groups = new Map<string, string[]>();
    for (const x of lo) groups.set(x.why, [...(groups.get(x.why) ?? []), x.name]);
    const parts = [...groups].map(([why, ns]) => `${andList(ns)} ${ns.length === 1 ? "is" : "are"} ${why}`);
    const since = `since ${lo.length === 1 ? "his game has" : "their games have"} kicked off`;
    out.push(parts.length === 1 ? `${parts[0]} and locked in, ${since}` : `${parts.join(" and ")}, all locked in ${since}`);
  }
  return out;
}

/** "777. plays without a K: every bench fit has kicked off." A too-late hole is a fact, never "every lineup is set" (#239, #243, #293). */
export function missedLine(l: LeagueLineup): string {
  const m = l.missedSlots ?? [];
  const lo = l.lockedOut ?? [];
  const empty = m.length ? `${l.leagueName} plays without a ${andList(m.map(slotLabel))}: every bench fit has kicked off.` : "";
  if (!lo.length) return empty;
  const locked = tooLateFacts({ ...l, missedSlots: [] })[0];
  // One clause per league, so every locked fact sits under its league's name (design-qa on #694: a second
  // sentence after "Dynasty Disasters plays without a QB" read as nobody's).
  return empty ? `${empty.slice(0, -1)}; ${locked}.` : `${l.leagueName}: ${locked}.`;
}

/** The verdict's too-late sentence for one league ("Too late to change: ..."), or "". */
export function tooLateSentence(l: LeagueLineup): string {
  const m = l.missedSlots ?? [];
  const lo = l.lockedOut ?? [];
  if (m.length && !lo.length) return `Too late to fill the empty ${andList(m.map(slotLabel))}: every bench fit has kicked off.`;
  if (!m.length && !lo.length) return "";
  const f = tooLateFacts(l).join("; ");
  return `Too late to change: ${f}.`;
}

export function strategistRead(leagues: LeagueLineup[]): VoiceRead {
  const all: Fx[] = byLock(leagues).flatMap((l) => l.fixes.map((f) => ({ f, l })));
  const holes = all.filter((x) => x.f.kind !== "game_time").sort((a, b) => (a.f.lock?.getTime() ?? Infinity) - (b.f.lock?.getTime() ?? Infinity));
  const gt = all.filter((x) => x.f.kind === "game_time");
  const missed = missedLeagues(leagues);
  // A full roster's hole with no pickup is a hold with its reason, after the moves (design-qa round 3 on #939).
  const fullHeld = byLock(leagues).flatMap((l) => (l.fullHolds ?? []).map((h) => fullHoldLine(h, l)));
  const lines = [...holes.map(({ f, l }) => holeLine(f, inLeague(l), l.asOf)), ...gameTimeLines(gt), ...fullHeld, ...missed.map((l) => `${missedLine(l)} Too late to change.`)];
  const title = holes.length > 1 ? "Fill the holes first" : holes.length ? "Fill the hole first" : gt.some((x) => x.f.startFallback) ? "Swap before the news" : gt.length ? "Watch the inactives" : fullHeld.length ? "No pickup worth a cut" : missed.length ? "Too late to change" : nothingSettable(leagues) ? "Nothing left to change" : "No holes to fill";
  return {
    title,
    lines: lines.length ? lines : [nothingSettable(leagues) ? NO_CHANGE_LEFT : `No starter${leagues.some((l) => hasStarted(l.clock)) ? " still to play" : ""} is Out, on IR, on bye or Questionable, and every slot is filled.`],
    source: "From Sleeper injury status and this week's kickoff times.",
  };
}

const calls = (l: LeagueLineup): MatchupCall[] => l.matchups ?? [];
const posPts = (m: MatchupCall) => `${m.starter.pos} points`;
/** "SF, which has allowed the fewest RB points in this league this season" */
export const defClause = (team: string, pos: string | null, d: DefenseRead) =>
  `${team}, which has allowed ${rankPhrase(d)} ${pos} points in this league this season`;

/** A matchup call with a better bench play, as a sentence. */
export function matchupMove(m: MatchupCall, l: LeagueLineup): string {
  const s = m.starter;
  const a = m.alt!;
  return `In ${inLeague(l)}, start ${a.name} over ${s.name}${m.lock ? ` by ${ctWhen(m.lock, l.asOf)} CT` : ""}. ${s.name} faces ${defClause(s.kickoff!.opponent, s.pos, m.def)}. ${a.name} scores as much or more (${fmt1(a.ppg!.raw)} points a game to ${fmt1(s.ppg!.raw)}) and faces ${defClause(a.kickoff!.opponent, a.pos, m.altDef!)}.`;
}

/** Tough matchups with no better bench play, compact. */
function toughList(ms: MatchupCall[]): string {
  return andList(ms.map((m) => `${m.starter.name} vs ${m.starter.kickoff!.opponent} (${rankPhrase(m.def)} ${posPts(m)} allowed in this league)`));
}

/**
 * Is this league's lineup already the best one for this week? (Isaiah,
 * 2026-11-28: "at least have the first analyst conclude if my lineup is best
 * optimized for this key moment".) Names the move when it is not, and backs
 * "already your best" with the facts that were checked.
 */
/**
 * THE order of lineup moves on every surface (#844): earliest lock first, then fixes before game-time fallbacks before
 * swaps and matchup calls. `lineupMoves` (the /home and league-page row, `lineupVerdict`, Coach `lineup_call`) and
 * `collectMoves` (the Game Day moves list and order box) both sort with it, so no surface prints a 3:05 PM move first
 * and "Then" the one that locks at noon.
 */
export const moveOrder = (a: { at: number; kind: number }, b: { at: number; kind: number }) => a.at - b.at || a.kind - b.kind;

/** The named lineup moves for one league, lowercase, in the order they lock (`moveOrder`). */
export function lineupMoves(l: LeagueLineup, opts: { nm?: (n: string) => string; row?: boolean; tightFa?: boolean } = {}): string[] {
  const nm = opts.nm ?? ((n: string) => n);
  const moves: { at: number; kind: number; text: string }[] = [];
  const push = (at: Date | null | undefined, kind: number, text: string) => moves.push({ at: at?.getTime() ?? Infinity, kind, text });
  for (const f of l.fixes) {
    if (f.kind === "game_time" && !f.startFallback) continue;
    const r = f.replacement;
    const at = f.kind === "game_time" ? r?.kickoff?.at : f.lock ?? r?.kickoff?.at;
    const kind = f.kind === "game_time" ? 1 : 0;
    const by = at ? ` by ${ctWhen(at, l.asOf)} CT` : "";
    // A /home row keeps a short reason on a free-agent move ("(bye)", "(out)"); the card and box say the long one.
    const noFa = !f.freeAgent && !!f.faNone;
    if (f.kind === "empty") push(at, kind, r ? `put ${nm(r.name)} in the empty ${slotLabel(f.slot)} slot${by}` : `fill the empty ${slotLabel(f.slot)}${faTail(f, by, !!opts.tightFa)}${opts.row || noFa ? "" : ` (${benchWhy(f, nm)})`}`);
    else if (r) push(at, kind, `${swapPhrase(f, nm)}${by}`);
    else if (opts.row) push(at, kind, `replace ${nm(f.starter!.name)} (${cantPlayTag(f)})${faTail(f, by, !!opts.tightFa)}`);
    else push(at, kind, `replace ${nm(f.starter!.name)}${faTail(f, by, !!opts.tightFa)} (${outWhy(f, noFa, nm)}${noFa ? "" : `; ${benchWhy(f, nm)}`})`);
  }
  for (const sw of l.swaps) push(sw.lock, 2, `start ${nm(sw.bench.name)} over ${nm(sw.starter.name)} by ${ctWhen(sw.lock, l.asOf)} CT`);
  for (const m of calls(l)) if (m.alt) push(m.lock, 2, `start ${nm(m.alt.name)} over ${nm(m.starter.name)}${opts.row ? "" : " (matchup)"}${m.lock ? ` by ${ctWhen(m.lock, l.asOf)} CT` : ""}`);
  return moves.sort(moveOrder).map((m) => m.text);
}

/** The first named lineup move as a sentence ("Start X over Y by 12:00 PM CT."), or null. Feeds the /home team tile. */
export function firstLineupMove(l: LeagueLineup): string | null {
  const m = lineupMoves(l)[0];
  return m ? tidy(`${m.charAt(0).toUpperCase()}${m.slice(1)}.`) : null;
}

/**
 * The move for a starter waiting on inactives, with its deadline, never a
 * bare "check the inactives" (OR20, design-qa on #329). `where` adds the
 * league ("in 777."); leave it off inside a card that already names it.
 */
export function ifOutClause(c: PendingCheck, where = false): string {
  const inL = where ? ` in ${c.inLeague}` : "";
  return `if ${c.starter} is ruled out by ${c.by} CT, ${ifOutMove(c)}${inL}`;
}

/** ifOutMove's short form: the free agent by name only ("start free agent Emanuel Wilson"). */
export function ifOutMoveShort(c: PendingCheck): string {
  if (c.replacement) return ifOutMove(c);
  if (c.freeAgentName) return `start free agent ${c.freeAgentName}`;
  return c.faNone ? noFaMove(c) : `start a free-agent ${c.pos ?? "player"}`;
}

/** What to do if he is ruled out: start the bench fit, pick up the named free agent, or any free agent at his position. */
export function ifOutMove(c: PendingCheck, many = false): string {
  if (c.replacement) return `start ${c.replacement}`;
  // A drop tail ends the free agent name, so "and start" gets its own comma (design-qa round 3 on #939).
  if (c.freeAgent) return `pick up free agent ${c.freeAgent}${c.startWho && c.startWho !== "him" ? "," : ""} and start ${c.startWho ?? "him"}`;
  if (c.faNone) return noFaMove(c);
  // The pool failed to load (logged, opens an incident): the only path that still hands the search back.
  return many ? `pick up the best free-agent ${c.pos ?? "player"} for each one and start them` : `pick up the best free-agent ${c.pos ?? "player"} and start him`;
}

/** A starter waits on the news, no bench player fits and the pool had nobody with a role: say what was checked, never "the best free agent". */
function noFaMove(c: PendingCheck): string {
  return `${noFaFact(c.faNone!)} either, so there is nothing to add`;
}

/**
 * Clauses for one league, merging starters who share the deadline and the move
 * ("if Ollie Gordon II or Saquon Barkley is ruled out by Sun 1:35 PM CT, pick up the best free-agent RB for each and start him").
 */
function mergedClauses(cs: PendingCheck[]): string[] {
  const out: string[] = [];
  const groups = new Map<string, PendingCheck[]>();
  for (const c of cs) {
    const k = `${c.by}|${ifOutMove(c)}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  for (const g of groups.values()) {
    if (g.length === 1) out.push(ifOutClause(g[0]));
    else out.push(`if ${orList(g.map((c) => c.starter))} is ruled out by ${g[0].by} CT, ${ifOutMove(g[0], true)}`);
  }
  return out;
}

/** "A", "A or B", "A, B or C". */
const orList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/** "Nobody on that bench fits." once, after the clauses that need a free agent. */
const noFitNote = (cs: PendingCheck[]) => (cs.some((c) => !c.replacement) ? " Nobody on that bench fits." : "");

/** Pending checks as sentences, each league named once ("In 12 Man.: if A ...; if B ..."). */
export function ifOutLines(checks: PendingCheck[]): string[] {
  const byLeague = new Map<string, PendingCheck[]>();
  for (const c of checks) byLeague.set(c.inLeague, [...(byLeague.get(c.inLeague) ?? []), c]);
  return [...byLeague].map(([where, cs]) => tidy(`In ${where}: ${mergedClauses(cs).join("; ")}.${noFitNote(cs)}`));
}

/** The same moves inside one league's card (the league is already named). */
export function ifOutSentence(cs: PendingCheck[]): string {
  if (!cs.length) return "";
  const t = mergedClauses(cs).join("; ");
  return tidy(`${t.charAt(0).toUpperCase()}${t.slice(1)}.${noFitNote(cs)}`);
}

/**
 * Bench players whose season average beats the starter they could replace while the engine left the lineup alone
 * (#293, OR11): a lineup with one of these is never "already optimal", it is "no clear swap" and says why. A
 * player counts only when he is playable this week (healthy, on a game, unlocked) with at least MIN_GAMES games,
 * and his raw points a game beat the weakest starter he fits. Largest gap first, one per league (the widest gap).
 */
export interface SeasonLeader { bench: string; starter: string; benchPpg: number; starterPpg: number; games: number; starterGames: number; benchRate: number | null; starterRate: number | null; benchProj: number | null; starterProj: number | null; benchExp: number | null; starterExp: number | null }
export function seasonLeaders(l: LeagueLineup): SeasonLeader[] {
  const out: SeasonLeader[] = [];
  for (const b of l.benchAtSend ?? []) {
    const v = b.vs;
    if (!v || v.clears || !b.playable || b.injury || b.offRoster || b.ppg == null || v.starterPpg == null || b.games < MIN_GAMES || b.ppg <= v.starterPpg) continue;
    if (lineupMoves(l).some((m) => m.includes(b.name))) continue;
    // A close call already names this bench player with his chance; one pair is said once.
    if (l.closeCalls?.some((c) => c.bench.name === b.name)) continue;
    // So does a role hold ("Where the analysts split"): the same pair is never also a no-clear-swap line (design-qa on #694).
    if (l.roleHolds?.some((h) => h.bench.name === b.name)) continue;
    out.push({ bench: b.name, starter: v.starter, benchPpg: b.ppg, starterPpg: v.starterPpg, games: b.games, starterGames: v.starterGames ?? 0, benchRate: b.rate ?? null, starterRate: v.starterRate ?? null, benchProj: b.proj ?? null, starterProj: v.starterProj ?? null, benchExp: b.exp ?? null, starterExp: v.starterExp ?? null });
  }
  return out.sort((a, b) => b.benchPpg - b.starterPpg - (a.benchPpg - a.starterPpg)).slice(0, 1);
}
/**
 * "Skattebo averages 10.7 a game to Douglas's 7.4 (Skattebo 10.1 and Douglas 7.6 adjusted for sample size); the engine expects
 * Skattebo 8.9 and Douglas 7.6 this week from Sleeper's 8.3 and 7.5, under the 2 points a move needs." With the starter
 * ahead: "..., so it has Douglas ahead" (#872). Raw averages and the shrunk rates are said once,
 * together, with what separates them (design-qa on #865), and every number sits in the order the names do.
 * The engine's numbers lead; Sleeper's are named as the input (OR39, #860).
 */
export function seasonLeaderLine(x: SeasonLeader, l: LeagueLineup): string {
  const nm = namerFor(l);
  const B = nm(x.bench), S = nm(x.starter);
  if (x.benchProj != null && x.starterProj != null && x.benchExp != null && x.starterExp != null) {
    // The raw averages and the shrunk rates are said once, together, with what separates them, so no
    // player reads as two numbers with no word on why (design-qa on #865: "averages 12.4" then "rate 11.2").
    const bRated = x.benchRate != null && x.games >= MIN_GAMES, sRated = x.starterRate != null && x.starterGames >= MIN_GAMES;
    const noRate = (name: string, games: number) => `${name} has ${games > 0 ? countNoun(games, "game") : "no games"} for you`;
    // Every number beside its own name: "B 10.1 and S 7.6", never "10.1 to 7.6" (it read as one player's range, #872).
    // Each side prints its rate or why it has none, so no branch drops a fact (#873).
    const counts = bRated && sRated
      ? `${B} ${fmt1(x.benchRate!)} and ${S} ${fmt1(x.starterRate!)} adjusted for sample size`
      : bRated
        ? `${B} ${fmt1(x.benchRate!)} adjusted for sample size; ${noRate(S, x.starterGames)}`
        : sRated
          ? `${noRate(B, x.games)}; ${S} ${fmt1(x.starterRate!)} adjusted for sample size`
          : `${noRate(B, x.games)}; ${noRate(S, x.starterGames)}`;
    // When the engine has the starter ahead this week, say so plainly; "under the bar" fits only a bench edge.
    const verdict = x.benchExp < x.starterExp ? `so it has ${S} ahead` : `under the ${SWAP_GAP_PTS} points a move needs`;
    // The trailing period is the caller's (lines are joined with ". ").
    return `${B} averages ${fmt1(x.benchPpg)} a game to ${S}'s ${fmt1(x.starterPpg)} (${counts}); the engine expects ${B} ${fmt1(x.benchExp)} and ${S} ${fmt1(x.starterExp)} this week from Sleeper's ${fmt1(x.benchProj)} and ${fmt1(x.starterProj)}, ${verdict}`;
  }
  return `${B} averages ${fmt1(x.benchPpg)} points a game to ${S}'s ${fmt1(x.starterPpg)}, but over ${x.games} games that gap is not enough for the engine to call a move`;
}

/**
 * `ifOut: false` leaves the if-ruled-out moves out (the Gambler card, which
 * points at the Strategist card instead: each move is said once, design-qa on #330).
 */
export function lineupVerdict(l: LeagueLineup, short = false, opts: { ifOut?: boolean; lean?: boolean } = {}): string {
  const moves = lineupMoves(l);
  const pend = pendingChecks({ leagues: [l] });
  const watch = pend.map((c) => c.starter);
  const tough = calls(l).filter((m) => !m.alt);
  const bm = l.bestMatchup;
  // `lean` (the /home row over ROW_MAX_CHARS) drops the two notes that are not a decision: the best matchup and the
  // tough-matchup line. The call, its numbers, a too-late starter and every if-out check stay (#854, Europa Dec 19).
  const best = !opts.lean && bm && !moves.some((t) => t.includes(bm.starter.name)) ? `Best matchup: ${bm.starter.name} vs ${bm.starter.kickoff!.opponent} (${rankPhrase(bm.def)} ${bm.starter.pos} points allowed in this league).` : "";
  // An empty slot nobody can fill any more is not "already optimal" (design-qa, 2026-11-29: the page after kickoff).
  // A starter who can't play and is locked in is not "already optimal" either (#293, #474: 12 Man., Sunday night).
  const late = tooLateSentence(l);
  const extra = [
    late,
    best,
    opts.ifOut === false ? "" : ifOutSentence(pend),
    tough.length && !opts.lean ? `Tough matchup${tough.length > 1 ? "s" : ""}: ${toughList(tough)}${short ? "; no better bench play." : ", with no bench player who scores more and has a softer game."}` : "",
  ].filter(Boolean).join(" ");
  const fullHeld = (l.fullHolds ?? []).map((h) => fullHoldLine(h, l, { inL: false }));
  if (moves.length) {
    // Every move opens with a verb (lineupMoves), so it needs no case change (design-qa on #244: "evan McPherson").
    // A full-roster hold is said after the moves, never counted as one (design-qa round 3 on #939).
    return tidy(`Make ${countNoun(moves.length, "change")}: ${moves[0]}.${moves.length > 1 ? ` Then ${andList(moves.slice(1))}.` : ""}${fullHeld.length ? ` ${fullHeld.join(" ")}` : ""}${extra ? ` ${extra}` : ""}`);
  }
  const held = l.fixes.filter(isEarlyHold);
  if (held.length || fullHeld.length) return tidy(`No change: ${[...held.map((f) => earlyHoldLine(f, l, false)), ...fullHeld].join(" ")}${extra ? ` ${extra}` : ""}`);
  if (watch.length) return tidy(`No change yet. ${extra}`);
  if (late) return tidy(extra);
  if (l.scheduleKnown === false) return tidy(`Check it in Sleeper: the NFL schedule did not load, so byes and kickoffs were not checked.${extra ? ` ${extra}` : ""}`);
  // "Optimal" is never printed over a bench player whose season average beats a starter (#293, OR11): that is a
  // no-clear-swap call, and it names the player and why the engine held.
  const leaders = seasonLeaders(l);
  if (leaders.length) {
    const lines = leaders.map((x) => seasonLeaderLine(x, l)).join(". ");
    if (short) return tidy(`No clear swap: ${lines}.${extra ? ` ${extra}` : ""}`);
    return tidy(`No clear swap: no starter still to play is on bye or carries an injury tag in Sleeper. ${lines}.${extra ? ` ${extra}` : ""}`);
  }
  if (nothingLeft(l)) return tidy(`Nothing left to change: ${l.allKickedOff ? "every starter has kicked off" : "no starter still to play is Out or on bye"}.${extra ? ` ${extra}` : ""}`);
  const head = l.checkedSlots > 0 ? "no bench player clearly beats a starter" : "no injury or bye holes";
  // A league with a close call is not "already optimal": a bench player is ahead, just under the bar (design-qa on #661).
  const lead = l.closeCalls?.length ? "No change" : "Already optimal";
  if (short) return tidy(`${lead}: ${head}.${extra ? ` ${extra}` : ""}`);
  const facts = ["no starter still to play is on bye or carries an injury tag in Sleeper"];
  if (l.checkedSlots > 0) facts.push("no bench player clearly outscores one");
  if (!tough.length) facts.push("no QB, RB, WR or TE starter faces a top-3 defense at his position");
  return tidy(`${lead}: ${andList(facts)}.${extra ? ` ${extra}` : ""}`);
}

/**
 * A hold with why (Isaiah, 2026-12-02): the raw rate says swap, but it came
 * while the starter ahead of him was out, and that starter plays this week.
 * A Questionable starter makes it a conditional move, not "he is back".
 */
export function roleHoldLine(h: RoleHold, l: LeagueLineup): string {
  const b = h.bench;
  const rs = b.roleShift!;
  const lead = rs.lead;
  const lastName = namerFor(l, { suffix: false });
  const why = rs.fillInGames >= rs.gamesAll
    // The sample is his games on THIS roster, in this league's scoring: say so, or one email gives one
    // player two different game counts (QA 2026-12-15: Emmett Johnson "13 games" in 12 Man., "5 games" in 777.).
    ? `${b.name}'s ${fmt1(rs.rawAll)} points a game for you came in the ${countNoun(rs.gamesAll, "game")} ${lead} missed`
    : `${rs.fillInGames} of ${b.name}'s ${rs.gamesAll} games for you came while ${lead} was out; with ${lead} playing he averages ${fmt1(b.ppg!.raw)} points a game for you over ${countNoun(rs.gamesAll - rs.fillInGames, "game")}`;
  const tail = rs.leadQuestionableBy
    ? `. ${lastName(lead)} is Questionable: if he is ruled out by ${rs.leadQuestionableBy} CT, start ${b.name} over ${h.starter.name} instead.`
    : `, and ${lastName(lead)} is back this week.`;
  return `In ${inLeague(l)}, keep ${h.starter.name} in over ${endSentence(b.name)} ${why}${tail}`;
}

/**
 * THE reason a projection-basis swap prints, on every surface (the Moneyballer card, the moves
 * rows that feed /home, the league page and Coach `lineup_call.moves`): the engine's own expected
 * points and chance first, then the inputs it blended (Sleeper's projections, the season rates on
 * this roster). Null off the projection basis. Isaiah 2026-12-19, Imaginary Football: "Sleeper
 * projects Nabers for 11.5 points, Allgeier for 7.3" read as advice that just repeats Sleeper,
 * while the engine had computed 11.6 to 8.1 and a 65% chance and printed neither.
 */
export function projectionSwapReason(s: MoneyballSwap, B: string, S: string): string | null {
  const b = s.bench, st = s.starter;
  // A backup QB has no projection to blend, so the reason is his job, not a 0 credited to Sleeper (#1110).
  if (st.idleBackup && b.proj != null) {
    const them = `it projects ${B} for ${fmt1(b.proj)} points.`;
    if (!st.injury) return `Sleeper lists ${S} as ${st.idleBackup.replace(" ", "'s ")} and projects no points for him; ${them}`;
    // A tagged QB may have been the starter until he was hurt (Joe Milton, PHI, weeks 12 to 15): never call him a
    // third-stringer, and say what happens if he plays (OR39, design-qa on #1122).
    return `${S} is ${st.injury} and Sleeper projects no points for him; ${them} ${b.pos === "QB" && b.team === st.team ? `If ${S} is named the starter, start him.` : `${S} could still be named the starter.`}`;
  }
  if (s.basis !== "projection" || b.proj == null || st.proj == null) return null;
  const eb = expectedPts(b), es = expectedPts(st);
  if (eb == null || es == null) return null;
  // The inputs named are the inputs used, per player (design-qa on #858: a 1-game player read as blended).
  const inputs = blendInputs({ name: B, proj: b.proj, ppg: b.ppg }, { name: S, proj: st.proj, ppg: st.ppg });
  return `The engine expects ${B} to score ${fmt1(eb)} points and ${S} ${fmt1(es)}, so ${B} outscores him ${formatOdds(s.p_higher)} of the time. ${inputs}`;
}

/**
 * What the engine cannot see in this pair (OR39, #861): a player whose last games came with the lead at his
 * position out (`LineupPlayer.roleGrowth`, `vacatedLead`). One sentence, his numbers and the absent lead's, then
 * which part of the engine's number misses it. Empty when neither player has one. It never changes the call.
 */
export function blindSpotLine(pair: { bench: LineupPlayer; starter: LineupPlayer }, nm: Namer = (n) => n): string {
  const p = [pair.bench, pair.starter].find((x) => x.roleGrowth);
  const g = p?.roleGrowth;
  if (!p || !g) return "";
  const P = nm(p.name);
  const pts = joinList(g.points.map(fmt1));
  // The rate the engine blends (shrunk, as blendInputs prints it), so one player reads one number in the card.
  const rate = p.ppg?.shrunk ?? g.rate;
  // His expected points blend Sleeper's projection when he has one (expectedPts), else they are his rate alone.
  const part = p.proj != null
    ? `a quarter of its number is his season rate of ${fmt1(rate)} a game, which counts ${countNoun(g.gamesBefore, "game")} before them`
    : `its number is his season rate of ${fmt1(rate)} a game, which counts ${countNoun(g.gamesBefore, "game")} before them`;
  return `${P} scored ${pts} in his last ${countNoun(g.points.length, "game")}, and ${g.lead} (${g.leadStatus}) has not played since week ${g.leadLastWeek}. The engine does not weigh that bigger role on its own: ${part}.`;
}

/** Why a swap, full names (the Moneyballer card): the engine's read, else the season-rate z. */
export function swapWhy(s: MoneyballSwap, _surname: Namer): string {
  const b = s.bench, st = s.starter;
  const reason = projectionSwapReason(s, b.name, st.name)
    ?? `${b.name} averages ${fmt1(b.ppg!.raw)} points a game over ${b.ppg!.games} games to ${st.name}'s ${fmt1(st.ppg!.raw)}; after adjusting for sample size, it is ${inTen(s.p_higher)} that ${b.name}'s rate is the higher one.`;
  const blind = blindSpotLine(s);
  return blind ? `${reason} ${blind}` : reason;
}

export function moneyballRead(leagues: LeagueLineup[]): VoiceRead {
  const swaps = byLock(leagues).flatMap((l) => l.swaps.map((s) => ({ s, l })));
  const checked = leagues.reduce((n, l) => n + l.checkedSlots, 0);
  const shown = swaps.slice(0, MAX_SWAPS_SHOWN);
  const lines = shown.map(({ s, l }) =>
    // Verb and clock first, like the matchup lines beside it (design-qa on #244).
    `In ${inLeague(l)}, start ${s.bench.name} over ${s.starter.name} at ${slotLabel(s.slot)} by ${ctWhen(s.lock, l.asOf)} CT. ${swapWhy(s, namerFor(l))}`,
  );
  const mcalls = byLock(leagues).flatMap((l) => calls(l).filter((m) => m.alt).map((m) => matchupMove(m, l)));
  lines.push(...mcalls);
  lines.push(...byLock(leagues).flatMap((l) => (l.roleHolds ?? []).map((h) => roleHoldLine(h, l))));
  if (swaps.length > shown.length) lines.push(`${countNoun(swaps.length - shown.length, "more swap")} clear${swaps.length - shown.length === 1 ? "s" : ""} the same bar; the buttons below open those lineups.`);
  const other = swaps.length || mcalls.length || leagues.some((l) => l.fixes.length);
  // Per league (design-qa on #468): "by the engine's expected points" (which start from Sleeper's projection) only where that league's projections loaded.
  const checkedLeagues = leagues.filter((l) => l.checkedSlots > 0);
  const unprojected = checkedLeagues.filter((l) => !l.projected).map((l) => l.leagueName.trim());
  const by = unprojected.length === checkedLeagues.length
    ? "by points per game this season"
    : unprojected.length
      ? `by the engine's expected points this week (points per game alone in ${andList(unprojected)}, where projections did not load)`
      : "by the engine's expected points this week";
  if (checked > 0) lines.push(`No bench player clearly outscores ${other ? "any other" : "a"} QB, RB, WR or TE starter, ${by}.`);
  const nMoves = swaps.length + mcalls.length;
  const title = swaps.length ? `${countNoun(nMoves, "slot")} ${nMoves === 1 ? "leaves" : "leave"} points on the bench` : mcalls.length ? `${countNoun(mcalls.length, "matchup swap")}` : "No bench upgrades";
  return { title, lines: lines.length ? lines : [nothingSettable(leagues) ? NO_CHANGE_LEFT : "Not enough games played yet to compare starters with the bench."], source: `Points per game from this season's Sleeper scores, adjusted for how many games each player has played.${mcalls.length ? " Matchups: points each defense has allowed by position, from players rostered in that league." : ""}` };
}

export function swingLeague(leagues: LeagueLineup[]): LeagueLineup | null {
  const ranked = leagues.filter((l) => l.swing).sort((a, b) => swingSize(b.swing) - swingSize(a.swing));
  return ranked[0] && swingSize(ranked[0].swing) >= MIN_SWING ? ranked[0] : null;
}

export function nextLine(top: LeagueLineup, leagues: LeagueLineup[], when: " today" | " this week" = " this week"): string {
  const next = leagues.filter((l) => l !== top && l.swing).sort((a, b) => swingSize(b.swing) - swingSize(a.swing))[0];
  if (!next || swingSize(next.swing) < MIN_SWING) return `No other game${when} moves your playoff chance by 5 percentage points or more.`;
  const n = next.swing!;
  return `Next biggest: ${next.leagueName}. A win takes your playoff chance from ${pctOf(n.playoff_now)} to ${pctOf(n.playoff_if_win)}; a loss drops it to ${pctOf(n.playoff_if_loss)}.`;
}

/** "35%", but "under 2%" / "over 98%" at the ends so nothing reads as certain. */
export function pctOf(p: number): string {
  return formatOdds(p);
}

export function gamblerRead(leagues: LeagueLineup[]): VoiceRead {
  const top = swingLeague(leagues);
  const source = "Odds from 5,000 simulated seasons of each league. Matchups: points each defense has allowed by position, from players rostered in that league.";
  // Fantasy playoff weeks: the simulator stops at the bracket, so the
  // Gambler reads the bracket, never the regular-season swing (#238, design-qa PR #241).
  if (!top && leagues.some((l) => l.playoffWeek)) return playoffGamblerRead(leagues);
  if (leagues.length === 0) return { title: "No game to read", lines: ["No league of yours has a lineup to set this week."], source: "From each league's Sleeper bracket and settings." };
  if (!top) {
    return { title: "No single game swings it", lines: ["None of this week's games moves your playoff chance by more than 5 percentage points. Set lineups for points, not for any one game."], source };
  }
  const s = top.swing!;
  const pendTop = pendingChecks({ leagues: [top] });
  const v0 = lineupVerdict(top, false, { ifOut: false });
  // The if-ruled-out moves live in the Strategist card and the league card; here a pointer, not a third copy.
  const v = pendTop.length ? tidy(`${v0} ${pendTop.length === 1 ? `The move if ${pendTop[0].starter} is ruled out is in the Strategist card.` : `The moves if ${andList(pendTop.map((c) => c.starter))} are ruled out are in the Strategist card.`}`) : v0;
  const best = v.startsWith("Already optimal");
  // The games row gives the playoff swing (with a win / with a loss); this card adds the win odds, not a repeat.
  // Set lineup: the action is who to root for; the odds and stakes are on the league row and in the headline (design-qa, 2026-11-29: stakes said 4 times).
  const root = rootLine(top);
  const odds = `Your biggest game, ${formatOdds(s.win_pct)} to win. Playoffs ${pctOf(s.playoff_now)} now.`;
  // Isaiah, 2026-11-28: the verdict in one beat; the reasons go to the fine print.
  const lines = best ? [root ? `Your lineup there is set, so the job is rooting. ${root}` : odds] : [odds, `${top.leagueName} lineup: ${v}`];
  const why = best ? ` The lineup stays as is: ${v.replace(/^Already optimal: /, "").replace(/\.$/, "")}.` : "";
  const src = best && root ? "Root list: the first of your starters and theirs to kick off in this game, from Sleeper." : `${source}${why}`;
  return { title: `${top.leagueName} vs ${s.opponent}`, lines, source: src };
}

/** Names up to three leagues; past that, a count, so the card never reads as a comma list. */
export const capFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
function leaguesLabel(names: string[]): string {
  return names.length > 3 ? `${names.length} leagues` : andList(names);
}

export function playoffGamblerRead(leagues: LeagueLineup[]): VoiceRead {
  const source = "Playoff games from each league's Sleeper bracket.";
  const withGame = (pred: (g: NonNullable<NonNullable<LeagueLineup["game"]>["playoff"]>) => boolean) =>
    leagues.filter((l) => l.game?.playoff && pred(l.game.playoff)).map((l) => l.leagueName);
  // A game already played, or a lineup already locked, is not one to set for (#979).
  const over = leagues.flatMap((l) => {
    const p = l.game?.playoff;
    const line = p?.kind === "alive" && l.clock ? decidedLine({ round: p.round, final: p.final, opponent: null }, l.clock) : null;
    return line ? [{ name: l.leagueName, line: `${l.leagueName.trim()}: ${line.charAt(0).toLowerCase()}${line.slice(1)}` }] : [];
  });
  const open = (n: string) => !over.some((o) => o.name === n);
  const finals = withGame((p) => p.kind === "alive" && p.final).filter(open);
  const elim = withGame((p) => p.kind === "alive" && !p.final).filter(open);
  // A consolation team whose opponent Sleeper has not named has no game to show, but its week is known (#1029).
  const placement = leagues.filter((l) => l.game?.playoff?.kind === "consolation" || (!l.game && l.playoffWeek?.kind === "consolation")).map((l) => l.leagueName);
  // Only a lineup that can still change is one to set, the test the league's own header uses (design-qa round 2 on #1028).
  const isSettable = (n: string) => leagues.some((l) => l.leagueName === n && settable(l));
  const setClause = (names: string[], all: string) => {
    const left = names.filter(isSettable);
    if (left.length === names.length) return `${all}.`;
    if (!left.length) return NO_CHANGE_LEFT.charAt(0).toLowerCase() + NO_CHANGE_LEFT.slice(1);
    // A league name can end in a period ("777.").
    return `${all.startsWith("so ") ? "so " : ""}set ${leaguesLabel(left)} for points. No lineup change is left in ${leaguesLabel(names.filter((n) => !isSettable(n))).replace(/\.$/, "")}.`;
  };
  if (finals.length || elim.length) {
    const lines: string[] = [];
    if (finals.length) lines.push(`Title ${finals.length === 1 ? "game" : "games"} in ${leaguesLabel(finals)}: win and you are the champion.`);
    if (elim.length) lines.push(`${finals.length ? "Elimination" : "Playoff"} ${elim.length === 1 ? "game" : "games"} in ${leaguesLabel(elim)}: lose and that season is over.`);
    const set = setClause([...finals, ...elim], "so set each lineup for points");
    lines.push(set.startsWith("no ") ? capFirst(set) : `Every point counts, ${set}`);
    lines.push(...over.map((o) => o.line));
    return { title: finals.length ? "Title game" : "Win or go home", lines: [lines.join(" ")], source };
  }
  if (over.length) return { title: over.length === 1 ? "Playoff game played" : "Playoff games played", lines: [over.map((o) => o.line).join(" ")], source: "Scores and playoff games from each league in Sleeper." };
  if (placement.length) {
    return {
      title: "No title on the line",
      lines: [`Your ${placement.length === 1 ? "game is a placement game" : "games are placement games"} in ${leaguesLabel(placement)}: the title is decided elsewhere. ${capFirst(setClause(placement, "set the lineup for points"))}`],
      source,
    };
  }
  const pending = leagues.filter((l) => l.playoffWeek?.kind === "unknown").map((l) => l.leagueName);
  return {
    title: "Bracket not posted",
    lines: [`Sleeper has not posted the bracket${pending.length ? ` in ${leaguesLabel(pending)}` : ""} yet, so there is no opponent to read. ${pending.length && !pending.some(isSettable) ? "No lineup change is left to make" : "Set the lineup for points"}; the game shows in Sleeper once the bracket is up.`],
    source,
  };
}

// ---------- agree / split, headline ----------

/**
 * The order to act in. It never claims the analysts agree on something only
 * one of them named (PM seat, 2026-11-28): holes are the Strategist's,
 * swaps the Moneyballer's, the big game the Gambler's.
 */
/**
 * The order box: every move the headline counts, numbered, in the same order
 * as the headline, with the ordering rule stated (design-qa on #244: "First
 * ... Then" put a 3:25 PM move before a 12:00 PM one with no reason given,
 * and "the other N, in the order above" pointed at no list).
 */
export function orderBox(leagues: LeagueLineup[]): { lead: string; steps: string[]; after: string } {
  const moves = collectMoves({ week: 0, leagues, skipped: [] });
  const gt = leagues.reduce((n, l) => n + l.fixes.filter(isPendingCheck).length, 0);
  // One pending check names the player and the time (#233); several get the count.
  const firstCheck = gt === 1 ? pendingChecks({ leagues })[0] : undefined;
  const cap0 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  // One pending check reads in full (#233); several are a pointer, since the Strategist card above says each move
  // (design-qa on #330: the paragraph here restated every if-out line word for word).
  const pend = pendingChecks({ leagues });
  const after = !gt ? "" : firstCheck
    ? tidy(`${cap0(ifOutClause(firstCheck, true))}.${noFitNote([firstCheck])}`)
    : (() => {
        // One player started in two leagues is one game-time call, named once.
        const names = [...new Set(pend.map((c) => c.starter))];
        return names.length === 1
          ? `${names[0]} is a game-time call in ${pend.length} leagues; the move in each, if he is ruled out, is in the Strategist card.`
          : `${names.length} starters are game-time calls (${andList(names)}); the move for each, if he is ruled out, is in the Strategist card.`;
      })();
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const missed = missedLeagues(leagues);
  if (!moves.length) return { lead: gt ? "No lineup changes." : nothingSettable(leagues) ? "Nothing left to change." : missed.length ? "No bench swap to make among the starters still to play." : "Nothing to change before kickoff.", steps: [], after };
  if (moves.length === 1) return { lead: tidy(`First, ${moves[0].clause}.`), steps: [], after };
  // One ordering rule, shared with the headline (#243): lock time, then stakes, then holes before swaps.
  const tieBroken = moves.some((m, i) => i > 0 && m.at === moves[i - 1].at);
  return {
    lead: `In this order, by lock time${tieBroken ? "; when times tie, bigger stakes first, then empty slots before swaps" : ""}.`,
    steps: moves.map((m) => tidy(`${cap(m.clause)}.`)),
    after,
  };
}

/** The order box as one line of text (/home desk, plain-text email). */
export function agreeLine(leagues: LeagueLineup[]): string {
  // Isaiah, 2026-11-29: "says spend my time on 12 Man., but also says I'm good, so what action am I spending?"
  // The big game's stakes and root-for list live on the Gambler card and the league row; this box only orders the actions.
  const b = orderBox(leagues);
  return [b.lead, ...b.steps.map((t, i) => `${i + 1}. ${t}`), b.after].filter(Boolean).join(" ");
}

/** Who to root for in a league's game: your first two starters to kick off, their first. Empty with no game. */
export function rootLine(l: LeagueLineup): string {
  const g = l.game;
  if (!g) return "";
  const byKick = <T extends { kickoff: { at: Date } }>(xs: T[]) => [...xs].sort((a, b) => a.kickoff.at.getTime() - b.kickoff.at.getTime());
  const fors = byKick(g.mine).slice(0, 2).map((p) => p.name);
  const vs = byKick(g.theirs).slice(0, 1).map((p) => p.name);
  return fors.length ? `Root for ${andList(fors)}${vs.length ? `, against ${vs[0]}` : ""}.` : "";
}

/** Fix (a hole or swap), Check (only inactives to watch) or Open (the swing game). */
export function actionVerb(l: LeagueLineup): "Fix" | "Check" | "Open" {
  if (l.swaps.length || calls(l).some((m) => m.alt) || l.fixes.some((f) => f.kind !== "game_time" || f.startFallback)) return "Fix";
  return l.fixes.length ? "Check" : "Open";
}

/**
 * The subject and hero: the first real named move, in the order moves lock
 * (VOICE RULE 2026-11-28: lead with a named move or the most interesting
 * fact, never a count).
 */

/**
 * `clause` is the move as a lowercase verb phrase (no closing period), shared
 * by the headline and the "First, ... Then ..." box so both say it the same
 * way. It always opens with a verb, never a player name, so nothing ever
 * lowercases a name (live week 16: "Then evan McPherson can't play").
 */

/** 0 = a hole (empty, bye, Out), 1 = a start-the-fallback-now swap, 2 = a rate or matchup swap. */
export type Move = {
  at: number;
  clause: string;
  /** The same move with surnames, for a headline that would run past 3 phone lines. */
  short: string;
  kind: 0 | 1 | 2;
  swing?: number;
  league?: string;
  leagueId?: string;
  by: "strategist" | "moneyball";
  /** The move without its league and clock, for a row that prints both beside it ("Start X for Y"). */
  row: string;
  /** Why, as one plain fact from the same read ("Bigsby is on IR in Sleeper."). */
  why: string;
};

/**
 * Every lineup move the email asks for, in ONE order shared by the headline
 * and the order box (#243): earliest lock first; at the same lock, the bigger
 * stakes first (design-qa on #244: a third-place K fill never leads a title
 * game), then an empty slot before a swap.
 */
/**
 * The day word for a line with no move to anchor it ("No decisions today"):
 * " today" only when one of your starters still to play kicks off on the read's
 * Central day, else " this week". The Saturday send reads Sunday's games, so
 * it never says "today" for them (design-qa #440).
 */
export function slateWhen(p: LineupPanel): " today" | " this week" {
  const asOf = p.leagues[0]?.asOf;
  if (!asOf) return " this week";
  return p.leagues.some((l) => (l.game?.mine ?? []).some((r) => !!r.kickoff && isSameCtDay(r.kickoff.at, asOf))) ? " today" : " this week";
}

/**
 * " today" when the move locks on the same Central day the lineups were read,
 * else " this week". A lock on Thursday read on Tuesday is not a decision
 * "today" (#310). An unknown lock (no kickoff) reads as this week.
 */
function movesWhen(p: LineupPanel, at: number): string {
  const asOf = p.leagues[0]?.asOf;
  if (!asOf || !Number.isFinite(at)) return " this week";
  return isSameCtDay(new Date(at), asOf) ? " today" : " this week";
}

/** Why a hole needs filling, from the Sleeper read the fix came from. */
function fixWhy(f: StrategistFix, surname: Namer): string {
  const st = f.starter;
  // Surnames: the move line right above already names both players in full (option A, Isaiah 2026-12-05).
  const injury = (st?.injury ?? "out").toLowerCase() === "ir" ? "on IR" : `listed ${st?.injury ?? "out"}`;
  const lead = f.kind === "empty" ? `Your ${slotLabel(f.slot)} slot is empty.` : f.kind === "bye" ? `${surname(st!.name)} is on bye.` : `${surname(st!.name)} ${st!.offRoster ? `is ${st!.offRoster}` : `is ${injury}`} in Sleeper.`;
  const r = f.replacement;
  const passed = r && f.faPassed ? ` ${PASSED(f.faPassed, surname)}` : "";
  const fill = r ? ` ${surname(r.name)} is your best healthy ${r.pos ?? "fit"} on the bench.${passed}` : f.freeAgent?.overBench ? ` ${benchSentence(f, true, surname)}` : f.freeAgent || f.faNone ? " Nobody on your bench fits." : "";
  return `${lead}${fill}`;
}
const ppgOf = (p: LineupPlayer) => (p.ppg ? `${fmt1(p.ppg.raw)} a game` : null);
function fallbackWhy(f: StrategistFix, surname: Namer): string {
  const st = f.starter!, r = f.replacement!;
  const a = ppgOf(r), b = ppgOf(st);
  if (f.earlyCall) return earlyReason(f, surname);
  return `${st.name} is ${st.injury ?? "a game-time call"} and ${r.name} plays first${a && b ? `; ${r.name} averages ${a} to his ${b}` : ""}.`;
}
/** The moves-panel why for a swap: the engine's read when it used projections (projectionSwapReason), else the rates. */
function swapRowWhy(s: MoneyballSwap, surname: Namer): string {
  const reason = projectionSwapReason(s, surname(s.bench.name), surname(s.starter.name)) ?? rateWhy(s.bench, s.starter, surname);
  const blind = blindSpotLine(s, surname);
  return blind ? `${reason} ${blind}` : reason;
}

function rateWhy(bench: LineupPlayer, starter: LineupPlayer, surname: Namer): string {
  const a = ppgOf(bench), b = ppgOf(starter);
  return a && b ? `${surname(bench.name)} averages ${fmt1(bench.ppg!.raw)} points a game; ${surname(starter.name)} averages ${fmt1(starter.ppg!.raw)}.` : `${bench.name} has the higher scoring rate this season.`;
}

export function collectMoves(p: LineupPanel): Move[] {
  const moves: Move[] = [];
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const add = (l: LeagueLineup, at: number, kind: Move["kind"], by: Move["by"], why: string, mk: (nm: (n: string) => string, tight: boolean, bare: boolean) => string) =>
    moves.push({ at, kind, by, league: l.leagueName, leagueId: l.leagueId, clause: mk((n) => n, false, false), short: mk(namerFor(l), true, false), row: tidy(cap(mk((n) => n, false, true))), why: tidy(why) });
  for (const l of p.leagues) {
    const by = (d: Date | null) => (d ? ` by ${ctWhen(d, l.asOf)} CT` : "");
    const where = (bare: boolean, d: Date | null) => (bare ? "" : ` in ${l.leagueName}${by(d)}`);
    for (const f of l.fixes) {
      if (f.kind === "game_time") continue;
      const r = f.replacement;
      add(l, f.lock?.getTime() ?? Infinity, 0, "strategist", fixWhy(f, namerFor(l)), (nm, tight, bare) => f.kind === "empty"
        ? r ? `put ${nm(r.name)} in your empty ${slotLabel(f.slot)}${where(bare, f.lock)}` : `fill the empty ${slotLabel(f.slot)}${bare ? "" : ` in ${l.leagueName}`}${faTail(f, bare ? "" : by(f.lock), tight)}${tight || bare || (!f.freeAgent && f.faNone) ? "" : ` (${benchWhy(f, nm)})`}`
        : r ? `${swapPhrase(f, nm)}${where(bare, f.lock)}` : `replace ${nm(f.starter!.name)}${bare ? "" : ` in ${l.leagueName}`}${faTail(f, bare ? "" : by(f.lock), tight)}${tight || bare ? "" : ` (${outWhy(f, !f.freeAgent && !!f.faNone, nm)}${!f.freeAgent && f.faNone ? "" : `; ${benchWhy(f, nm)}`})`}`);
    }
    for (const f of l.fixes) {
      const r = f.replacement;
      if (f.startFallback && r) add(l, r.kickoff!.at.getTime(), 1, "strategist", fallbackWhy(f, namerFor(l)), (nm, _t, bare) => `${swapPhrase(f, nm)}${where(bare, r.kickoff!.at)}`);
    }
    for (const s of l.swaps) add(l, s.lock.getTime(), 2, "moneyball", swapRowWhy(s, namerFor(l)), (nm, _t, bare) => `start ${nm(s.bench.name)} over ${nm(s.starter.name)}${where(bare, s.lock)}`);
    for (const m of calls(l)) if (m.alt) add(l, m.lock?.getTime() ?? Infinity, 2, "moneyball", `${m.starter.name} faces the defense allowing ${rankPhrase(m.def)} points to his position; ${m.alt.name} has a softer matchup and scores at least as much a game.`, (nm, tight, bare) => `start ${nm(m.alt!.name)} over ${nm(m.starter.name)}${where(bare, m.lock)}${tight || bare ? "" : " (better matchup)"}`);
  }
  for (const m of moves) m.swing = stakesWeight(p.leagues.find((x) => x.leagueName === m.league));
  moves.sort((a, b) => a.at - b.at || (b.swing ?? 0) - (a.swing ?? 0) || moveOrder(a, b));
  return moves;
}

/**
 * The hero headline (Isaiah, 2026-11-29: "it doesn't tell me the decision",
 * "it says I need to make a decision then recommends no changes", "states 12
 * Man. twice"). Rules, locked by evals/game-day.test.ts:
 *   - It opens with the decision count (OR6), and when the count is 1 or more
 *     the same sentence names the first move: player in, player out, league,
 *     lock time. A count never stands alone.
 *   - "No changes" language appears only when the count is zero, so the
 *     headline never asks for a decision and then says nothing changes.
 *   - Each league name appears at most once.
 */
export interface PendingCheck {
  starter: string;
  /** His position, for the free-agent move when no bench player fits. */
  pos: string | null;
  replacement: string | null;
  /** No bench fit: the free agent to pick up ("Kenneth Gainwell (PIT RB)"), from the waiver pool. */
  freeAgent?: string | null;
  /** The same free agent, name only, for a line that has to fit a phone headline or a short row. */
  freeAgentName?: string | null;
  /** Who "start ..." names after the pickup: "him", or the add by name once a drop puts another player last (round 3 on #939). */
  startWho?: string;
  /** No bench fit and no free agent named: the position checked and whether the pool was read (noFaFact). */
  faNone?: StrategistFix["faNone"];
  league: string;
  /** "in 777." form of the league, as the Strategist card writes it. */
  inLeague: string;
  /**
   * The starter's own inactives time, e.g. "1:55 PM". A call whose fallback kicks off before that is
   * decided now (StrategistFix.earlyCall) and is never a pending check (design-qa on #468).
   */
  by: string;
  at: number;
}

/**
 * Questionable starters waiting on inactives with no move to make yet: who, the swap if he sits, and the DEADLINE.
 * The deadline is the earlier of the starter's inactives time and the replacement's kickoff: if the fallback plays
 * first, news after his kickoff can no longer be acted on (design-qa, 2026-11-29: "ruled out at 1:55 PM" with the
 * fallback locked at 12:00 PM). The Strategist card reads the same two times. Soonest deadline first.
 */
/** One game-time fix as a pending check (the deadline rule above). */
function checkOf(f: StrategistFix, l: LeagueLineup): PendingCheck {
  const by = f.inactives!.label.replace(/^at /, "").replace(/ at /, " ");
  const fa = !f.replacement && f.freeAgent ? faTag(f.freeAgent) : null;
  return { starter: f.starter!.name, pos: f.starter!.pos, replacement: f.replacement?.name ?? null, freeAgent: fa, freeAgentName: fa ? `${f.freeAgent!.name}${dropTail(f.freeAgent!)}` : null, startWho: f.freeAgent?.drop ? f.freeAgent.name : "him", faNone: !f.replacement && !f.freeAgent ? f.faNone ?? null : null, league: l.leagueName, inLeague: inLeague(l), by, at: f.inactives!.at.getTime() };
}

/** Ids of starters this league's moves already sit (a swap, a matchup call, a fix that starts a fallback). */
export function benchedByMove(l: LeagueLineup): Set<string> {
  const ids = new Set<string>();
  for (const sw of l.swaps) ids.add(sw.starter.id);
  for (const m of calls(l)) if (m.alt) ids.add(m.starter.id);
  for (const f of l.fixes) if (f.starter && f.replacement && (f.kind !== "game_time" || f.startFallback)) ids.add(f.starter.id);
  return ids;
}

export function pendingChecks(p: { leagues: LeagueLineup[] }): PendingCheck[] {
  const out: PendingCheck[] = [];
  for (const l of p.leagues) {
    for (const f of l.fixes) {
      if (!isPendingCheck(f) || !f.inactives || !f.starter) continue;
      // A starter the same row already benches has nothing left to wait on: no "if he is ruled out" clause, one clock per player (design-qa on #681).
      if (benchedByMove(l).has(f.starter.id)) continue;
      out.push(checkOf(f, l));
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** A pending check's lead key: its league's stakes, and whether it carries a move (a bench start or an add). */
function pendingLeadKey(p: LineupPanel, c: PendingCheck): LeadKey {
  return { tier: stakesWeight(p.leagues.find((l) => l.leagueName === c.league)), form: c.replacement || c.freeAgent ? "move" : "contingency" };
}

/** Leagues with a winners-bracket game this week still to decide, title game first. */
export function liveLeagues(leagues: readonly LeagueLineup[]): LeagueLineup[] {
  return leagues.filter((l) => stakesWeight(l) >= LIVE_PLAYOFF_TIER && decidedGame(l.clock) == null).sort((a, b) => stakesWeight(b) - stakesWeight(a));
}

/** "No lineup change left in your playoff games: Imaginary Football and 777. are set." */
export function livePlayoffSetLine(live: readonly LeagueLineup[]): string {
  const title = live.length === 1 && live[0].game?.playoff?.final;
  const what = live.length === 1 ? (title ? "your title game" : "your playoff game") : "your playoff games";
  const names = joinList(live.map((l) => l.leagueName.trim()));
  return `No lineup change left in ${what}: ${names} ${live.length === 1 ? "is" : "are"} set.`;
}

export function panelHeadline(p: LineupPanel): string {
  if (nothingToSet(p)) return "No lineups to set this week: every league is on a bye, out of the playoffs or best ball.";
  if (p.leagues.length === 0) return "Sleeper did not return your lineups this week.";
  const moves = collectMoves(p);
  const top = swingLeague(p.leagues);
  const stakes = top ? `playoffs ${pctOf(top.swing!.playoff_if_win)} with a win, ${pctOf(top.swing!.playoff_if_loss)} with a loss` : "";
  if (!moves.length) {
    // A Questionable starter is an if-then move waiting on the inactives (2026-11-29 /home: "0 decisions ... every lineup is already your best"
    // sat above "1 to check after inactives"). The headline leads with that move; it never claims a clean slate.
    // The lead ranking shared with the brief subject (#977): the bigger game first, and a check with a move
    // before one with nothing to add. Soonest deadline stays the tie-break (pendingChecks' own order).
    const pending = rankLead(pendingChecks(p), (c) => pendingLeadKey(p, c));
    // A contingency with no move never leads while a playoff game is live (council run 5: "If Douglas is
    // ruled out ..., nothing to add" in a 0-14 consolation league above two round-1 games).
    const live = liveLeagues(p.leagues);
    const playoffLeads = pending.length > 0 && live.length > 0 && playoffGameLeads(pendingLeadKey(p, pending[0]), p.leagues.map(stakesWeight));
    // An unfillable slot still leads over "set" (#239): the missed line below says it.
    if (playoffLeads && !missedLeagues(p.leagues).length) return tidy(livePlayoffSetLine(live));
    if (pending.length && !playoffLeads) {
      // Only the move, with the computed inactives time; the big game and the count live on the line below (heroSubLine).
      const first = pending[0];
      const surname = namerIn(p, first.league);
      // Full names first; surnames when the line would run past 3 phone lines (a long league name plus a clock).
      const moveOf = (nm: (n: string) => string, short = false) => !first.replacement
        ? `If ${nm(first.starter)} is ruled out ${/^\d/.test(first.by) ? "at " : ""}${first.by} CT, nobody on your bench in ${first.league} fits: ${short ? ifOutMoveShort(first) : ifOutMove(first)}.`
        : `If ${nm(first.starter)} is ruled out ${/^\d/.test(first.by) ? "at " : ""}${first.by} CT, start ${nm(first.replacement)} in ${first.league}.`;
      // Tightest: no bench clause, the free agent by name (the row and the lineup page carry the rest).
      const bare = !first.replacement && first.freeAgentName
        ? `If ${surname(first.starter)} is ruled out ${/^\d/.test(first.by) ? "at " : ""}${first.by} CT in ${first.league}, add ${endSentence(first.freeAgentName ?? "")}`
        : null;
      const tries = [tidy(moveOf((n) => n)), tidy(moveOf(surname)), tidy(moveOf(surname, true)), ...(bare ? [tidy(bare)] : [])];
      return tries.find(fitsHeadline) ?? tries[tries.length - 1];
    }
    // A slot nobody can fill any more is stated, never covered by "every lineup is set" (#239).
    const missed = missedLeagues(p.leagues);
    if (missed.length) return tidy(`No decisions left today. ${missed.length === 1 ? missedLine(missed[0]) : `${joinList(missed.map((l) => l.leagueName), { conjunction: null })} each have a slot too late to change.`}`);
    const day = slateWhen(p);
    // An Out starter kept because no pickup is worth a cut is not "already your best" (design-qa round 4 on #1028).
    const short = p.leagues.flatMap((l) => {
      const outs = (l.fullHolds ?? []).filter((h) => h.kind !== "bye");
      const words = holeWords(outs.flatMap((h) => (h.starter ? [h.starter.injury ?? h.starter.offRoster ?? ""] : [])), outs.filter((h) => !h.starter).map((h) => h.slot));
      return words ? [`${l.leagueName.trim()} has ${words}`] : [];
    });
    if (short.length) return tidy(`No decisions${day}: ${short.length > 2 ? `${short.length} lineups have a hole` : andList(short)}, and no pickup is worth a cut.`);
    if (p.leagues.every((l) => l.allKickedOff)) return "No decisions left this week: every starter has kicked off.";
    if (!top) return `No decisions${day}: every lineup is already your best.`;
    const v = lineupVerdict(top);
    const state = v.startsWith("No change yet") ? ", so check its inactives before kickoff" : "";
    return tidy(`No decisions${day}: every lineup is set. ${top.leagueName} is your big game, ${stakes}${state}.`);
  }
  const first = moves[0];
  // Count plus the first move with its lock time, nothing else (#243: a 9-line headline at 390 px). Every other move is
  // named in the order box, in the same order (collectMoves); the big game and its stakes sit on the line below (heroSubLine).
  const firstBig = top && top.leagueName === first.league ? ", your big game" : "";
  // "today" only when the first move locks today (#310: "13 decisions today" when the first lock was Thursday).
  const when = movesWhen(p, first.at);
  const head = (clause: string, big: string, today = when) => tidy(moves.length === 1 ? `1 decision${today}: ${clause}${big}.` : `${moves.length} decisions${today}. First: ${clause}${big}.`);
  // Fit 3 lines at 390 px: full names first, then surnames, then without the big-game tag (it is on the line below
  // too), then without "today" / "this week". The count and the first move with its lock time always stay.
  // Last resort: the free agent by surname ("with free agent Sanders"); the order box right below names him in full.
  // The league namer keeps the full name when the surname is shared on that roster (Shedeur and Raheim Sanders).
  const faLeague = p.leagues.find((l) => l.leagueName === first.league);
  const faSur = first.short.replace(/free agent (.+?)(?= by |,|$)/, (_m, n: string) => `free agent ${faLeague ? namerFor(faLeague)(n) : bareSurname(n)}`);
  // Tightest: without the drop (#837); the order box right below names it with the add.
  const noDrop = faSur.replace(/, dropping [^,()]+?,?(?= by |$)/, "");
  const tries = [head(first.clause, firstBig), head(first.short, firstBig), head(first.short, ""), head(first.short, "", ""), head(faSur, "", ""), head(noDrop, "", "")];
  return tries.find(fitsHeadline) ?? tries[tries.length - 1];
}

/** The first move the headline names (and the order box lists first). */
export function headlineMove(p: LineupPanel): { clause: string; short: string } | null {
  const m = collectMoves(p)[0];
  return m ? { clause: m.clause, short: m.short } : null;
}

/**
 * Inbox subject (Isaiah, 2026-11-29, picked "1 decision today. 12 Man. is
 * your playoff game."). Count first, then the game that moves the season
 * most; with no playoff swing, the biggest game by win odds closest to a coin flip.
 */
/**
 * The subject counts every decision the email lists (design-qa on #694): the
 * lineup moves plus the brief's open claims and trades, through the same
 * `decisionTotal` the /home headline uses. Never "No decisions" while a claim
 * or trade is listed below.
 */
export function gameDaySubject(p: LineupPanel, open: { claims?: number; trades?: number } = {}): string {
  if (nothingToSet(p)) return "No lineups to set this week.";
  if (p.leagues.length === 0) return "Sleeper did not return your lineups this week.";
  const all = collectMoves(p);
  const n = all.length;
  const extra = (open.claims ?? 0) + (open.trades ?? 0);
  const total = decisionTotal({ lineupMoves: n, claims: open.claims ?? 0, trades: open.trades ?? 0 });
  const pend = n === 0 ? pendingChecks(p) : [];
  const count =
    n > 0
      ? `${countNoun(total, "decision")}${movesWhen(p, all[0].at)}.`
      : pend.length
        ? `Decide on ${pend.length === 1 ? namerIn(p, pend[0].league)(pend[0].starter) : countNoun(pend.length, "starter")} by ${pend[0].by} CT.${extra ? ` ${countNoun(extra, "more decision")} this week.` : ""}`
        : extra
          ? `${countNoun(extra, "decision")} this week.`
          : `No decisions${slateWhen(p)}.`;
  const top = swingLeague(p.leagues);
  if (top) return `${count} ${top.leagueName} is your big game.`;
  const big = p.leagues.filter((l) => l.swing).sort((a, b) => swingSize(b.swing) - swingSize(a.swing) || Math.abs(a.swing!.win_pct - 0.5) - Math.abs(b.swing!.win_pct - 0.5))[0];
  return big ? `${count} ${big.leagueName} is your big game.` : count;
}

// ---------- layout ----------

const kicker = (t: string) => `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${t}</div>`;
const VOICES = [
  { key: "strategist" as const, name: "The Strategist", letter: "S" },
  { key: "moneyball" as const, name: "The Moneyballer", letter: "M" },
  { key: "gambler" as const, name: "The Gambler", letter: "G" },
];

export interface PanelArgs {
  panel: LineupPanel;
  /** Print the "open each lineup" button row (off when the games section carries a button per league). */
  buttons?: boolean;
  /** Sleeper lineup link for a league. */
  lineupHref: (leagueId: string) => string;
}

/**
 * Analysts in the order their read matters today (customer seats,
 * 2026-11-28): the Gambler leads whenever one game swings the season,
 * because its read now ends in a verdict on that lineup (Isaiah,
 * 2026-11-28).
 */
export function voiceOrder(p: LineupPanel): typeof VOICES {
  // The analyst who owns the headline's decision leads (reviewer, 2026-11-29: a "1 decision" headline
  // followed by the Gambler's "no change" card read as a contradiction). The Gambler leads only when
  // there is no decision, or the first decision is in the big game.
  const top = swingLeague(p.leagues);
  const first = collectMoves(p)[0];
  const owner = first ? (first.by === "strategist" ? VOICES[0] : VOICES[1]) : null;
  const order = !top || !first
    ? top ? [VOICES[2], VOICES[0], VOICES[1]] : VOICES
    : first.league === top.leagueName ? [VOICES[2], owner!, ...VOICES.slice(0, 2).filter((v) => v !== owner)] : [owner!, ...VOICES.filter((v) => v !== owner && v !== VOICES[2]), VOICES[2]];
  // An analyst with nothing to add is dropped rather than shown saying so (Isaiah's seats, 2026-11-28).
  const moneyballEmpty = !p.leagues.some((l) => l.swaps.length || l.matchups.some((m) => m.alt));
  const kept = order.filter((v) => !(v.key === "moneyball" && moneyballEmpty));
  return kept.length >= 2 ? kept : order;
}

export function reads(p: LineupPanel): VoiceRead[] {
  const by = { strategist: strategistRead, moneyball: moneyballRead, gambler: gamblerRead };
  return voiceOrder(p).map((v) => by[v.key](p.leagues)).map((r) => ({ ...r, title: tidy(r.title), lines: r.lines.map(tidy) }));
}

/** Leagues with something to do (Fix or Check), in the order they lock. A set league, big game or not, gets no button here; its games row still links to its lineup page. */
/**
 * The /home line under the action rows: leagues with nothing to change, then each settled league's top close call.
 * A league with a close call is never in "No changes needed" without it: a bench player is ahead there, just under
 * the bar (design-qa on #661).
 */
export function settledLine(settled: LeagueLineup[]): string | null {
  // A full-roster hold prints its own row ("In Europa, no change: Sione Vaki is out ..."), never "No changes needed"
  // beside a starter Sleeper shows Out (design-qa round 4 on #939). The row is rowLine, the string Coach reads.
  const held = settled.filter((l) => l.fullHolds?.length);
  const heldLines = held.map((l) => {
    const r = rowLine(l);
    return `In ${l.leagueName.trim()}, ${r.charAt(0).toLowerCase()}${r.slice(1)}`;
  });
  // A hole too late to fill is its own fact, never "No changes needed" (#979).
  const late = settled.filter((l) => hasTooLate(l) && !l.fullHolds?.length).map((l) => `${l.leagueName.trim()} has ${holeWords((l.lockedOut ?? []).map((x) => x.why), l.missedSlots ?? [])}, too late to change.`);
  const quietLeagues = settled.filter((l) => !l.closeCalls?.length && !l.fullHolds?.length && !hasTooLate(l));
  // A league holding a season leader reads "No clear swap" (the email's verdict, from `seasonLeaders`), never "No changes needed".
  const swap = quietLeagues.filter((l) => seasonLeaders(l).length).map((l) => l.leagueName.trim());
  const done = quietLeagues.filter((l) => lineupHeader(l).state === "done").map((l) => l.leagueName.trim());
  const quiet = quietLeagues.filter((l) => !seasonLeaders(l).length && !done.includes(l.leagueName.trim())).map((l) => l.leagueName.trim());
  const calls = settled.filter((l) => l.closeCalls?.length && !l.fullHolds?.length).map((l) => {
    const c = [...l.closeCalls!].sort((a, b) => Number(isCoinFlip(a)) - Number(isCoinFlip(b)))[0];
    const short = closeCallShort(c, l);
    return `In ${l.leagueName.trim()}, ${short.charAt(0).toLowerCase()}${short.slice(1)}`;
  });
  const parts = [swap.length ? `No clear swap: ${andList(swap)}.` : "", quiet.length ? `No changes needed: ${andList(quiet)}.` : "", done.length ? `Nothing left to change: ${andList(done)}.` : "", ...late, ...heldLines, ...calls].filter(Boolean);
  return parts.length ? tidy(parts.join(" ")) : null;
}
export function actionLeagues(p: LineupPanel): LeagueLineup[] {
  // A button is an action: a league whose lineup needs nothing gets none, big game or not (Isaiah, 2026-11-29).
  return byLock(p.leagues).filter((l) => actionVerb(l) !== "Open");
}

export function renderPanelHtml(a: PanelArgs): string {
  const rs = reads(a.panel);
  const rows = voiceOrder(a.panel).map((v, i) => {
    const r = rs[i];
    const color = VOICE_COLOR[v.key];
    const body = r.lines.map((t) => `<p style="margin:5px 0 0;font:14px/1.55 ${SANS};color:${C.ink2};">${esc(t)}</p>`).join("");
    return `<tr><td valign="top" width="40" style="padding:14px 12px 14px 0;border-top:1px solid ${C.rule};"><div style="width:32px;height:32px;border-radius:16px;background-color:${color};color:#fff;font:700 13px/32px ${SANS};text-align:center;">${v.letter}</div></td>
<td style="padding:14px 0;border-top:1px solid ${C.rule};"><div style="font:700 14px ${SANS};color:${C.ink};">${v.name} <span style="font-weight:400;color:${C.mute};">·</span> <span style="color:${color};">${esc(r.title)}</span></div>${body}<p style="margin:5px 0 0;font:11px/1.4 ${SANS};color:${C.mute};">${esc(r.source)}</p></td></tr>`;
  }).join("");
  const ob = orderBox(a.panel.leagues);
  const steps = ob.steps.map((t, i) => `<div style="margin-top:4px;padding-left:18px;text-indent:-18px;">${i + 1}.&nbsp;${esc(t)}</div>`).join("");
  const box = `<table role="presentation" width="100%" style="margin-top:12px;background-color:${C.goldBg};border-radius:8px"><tr><td style="padding:12px 14px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink}">${esc(ob.lead)}</b>${steps}${ob.after ? `<div style="margin-top:4px;">${esc(ob.after)}</div>` : ""}</td></tr></table>`;
  const acts = a.buttons === false ? [] : actionLeagues(a.panel);
  // Inline blocks, not table cells, so seven leagues wrap on a phone.
  const buttons = acts.length
    ? `<div style="margin-top:14px">${kicker("Open each lineup, in kickoff order")}</div><div style="margin-top:8px">${acts
        .map((l) => {
          const verb = actionVerb(l);
          const sub = l.lock ? `locks ${ctWhen(l.lock, l.asOf)}` : "check inactives before kickoff";
          return `<div style="display:inline-block;vertical-align:top;margin:0 8px 10px 0;"><a href="${esc(a.lineupHref(l.leagueId))}" style="display:inline-block;font:700 12px ${SANS};color:#fff;background-color:${C.ink};padding:8px 11px;border-radius:7px;text-decoration:none;white-space:nowrap;">${verb} ${esc(buttonLeagueName(l.leagueName))} &rarr;</a><div style="font:11px ${SANS};color:${C.mute};margin-top:3px;">${sub}</div></div>`;
        })
        .join("")}</div>`
    : "";
  return `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.card};border-radius:10px;"><tr><td style="padding:22px;">${kicker(`Before kickoff · your ${voiceOrder(a.panel).length === 3 ? "three" : "two"} analysts`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${rows}</table>${box}${buttons}</td></tr></table></td></tr>`;
}

export function renderPanelText(a: PanelArgs): string {
  const rs = reads(a.panel);
  const out: string[] = [`BEFORE KICKOFF · YOUR ${voiceOrder(a.panel).length === 3 ? "THREE" : "TWO"} ANALYSTS`];
  voiceOrder(a.panel).forEach((v, i) => {
    out.push(`${v.name} · ${rs[i].title}`);
    for (const l of rs[i].lines) out.push(`  ${l}`);
    out.push(`  (${rs[i].source})`);
  });
  const ob = orderBox(a.panel.leagues);
  out.push("", ob.lead, ...ob.steps.map((t, i) => `  ${i + 1}. ${t}`), ...(ob.after ? [ob.after] : []), "");
  const acts = a.buttons === false ? [] : actionLeagues(a.panel);
  if (acts.length) {
    out.push("OPEN EACH LINEUP, IN KICKOFF ORDER");
    for (const l of acts) out.push(`  ${actionVerb(l)} ${buttonLeagueName(l.leagueName)}${l.lock ? ` (locks ${ctWhen(l.lock, l.asOf)})` : ""}: ${a.lineupHref(l.leagueId)}`);
  }
  return out.join("\n");
}

// ---------- the app's copy of the panel (/home) ----------

/**
 * The same lineup panel the Game Day email renders, as plain data for the
 * app. Every sentence comes from the functions above, so /home and the
 * email never word a lineup call differently.
 */
export interface LineupDesk {
  week: number;
  headline: string;
  sub: string;
  reads: Array<VoiceRead & { voice: "strategist" | "moneyball" | "gambler"; name: string; letter: string }>;
  agree: string;
  /** Leagues to open in Sleeper, in kickoff order. */
  actions: Array<{ leagueId: string; leagueName: string; verb: "Fix" | "Check" | "Open"; when: string }>;
  /** Per league, the first named lineup move (`firstLineupMove`), for the /home team tile. */
  firstMoves?: Record<string, string>;
  /** Per league, the plain-fact reason for each move, in move order (`collectMoves` `why`, the Game Day email's line), for surfaces that print the move beside its reason. */
  whys?: Record<string, string[]>;
  /** True when a hole or a swap is on the table (not just a swing game to watch). */
  hasFix: boolean;
  skipped: string | null;
  /** Named lineup moves this week (the "N decisions today" count), for the /home short headline. */
  count: number;
  /** "today" only when the first move locks today (CT), as the email headline says (movesWhen; #310). */
  countWhen?: "today" | "this week";
  /** The first move as a sentence ("Put X in your empty K in 777. by 12:00 PM CT."), or null. */
  first: string | null;
  /** One row per league that needs a look, in kickoff order: the short verdict beside its button (/home). */
  rows: Array<{ leagueId: string; leagueName: string; verb: "Fix" | "Check"; when: string; verdict: string; /** `lineupHeader`: "Change before kickoff: 2". */ header?: string }>;
  /** Every other read league, named in one line, so no league goes unaccounted for ("No changes: A, B and C."), or null. */
  settled: string | null;
  /** One row per league with nothing to change, carrying its verdict ("Already optimal: ..."), for the league page (QA on #395). */
  settledRows?: Array<{ leagueId: string; leagueName: string; verb: "Set"; when: string; verdict: string; state?: LineupHeader["state"] }>;
  /** Each league's game against the clock (`leagueGameClock`), read through `gameClockFor` (#979). */
  clocks?: Record<string, GameClock>;
  /** Holes whose fix passed over the brief's claim add, with the line for that claim's card (claimLineupNote). */
  claimNotes?: Array<{ leagueId: string; addName: string; note: string }>;
  /** Per league, every player the lineup plays this week (playingThisWeek), so a drop analyst never argues to cut one (OR35). */
  playing?: Record<string, string[]>;
  /** Per league, who no claim may cut this week (lineupKeeps, #1036). */
  keeps?: Record<string, LineupKeeps>;
}

/**
 * Who plays this week in one league: Sleeper's starters at send, minus the
 * starters the lineup moves take out, plus the players those moves start
 * (bench fits, free agents, Moneyballer swaps, and the fallback for a
 * game-time call, who may play). The drop analysts read it (lineupVoices).
 */
export function playingThisWeek(l: LeagueLineup): string[] {
  const out = new Set((l.startersAtSend ?? []).map((s) => s.id).filter((id): id is string => !!id));
  for (const f of l.fixes) {
    if (f.kind !== "game_time" && f.starter && (f.replacement || f.freeAgent)) out.delete(f.starter.id);
    if (f.replacement) out.add(f.replacement.id);
    if (f.freeAgent) out.add(f.freeAgent.id);
  }
  for (const sw of l.swaps) {
    out.delete(sw.starter.id);
    out.add(sw.bench.id);
  }
  return [...out];
}

/**
 * Who no claim beside the lineup card may cut (claimsAroundLineup, #1036): `starts`, the bench players the card
 * moves in (a fix, a swap, the fallback for a game-time call), and `set`, the starters already in the lineup who
 * play this week. A starter who can't play holds no points, so he may go.
 */
export interface LineupKeeps {
  starts: string[];
  set: string[];
}
export function lineupKeeps(l: LeagueLineup): LineupKeeps {
  const atSend = new Map((l.startersAtSend ?? []).map((s) => [s.id, s]));
  const playing = playingThisWeek(l);
  return {
    starts: playing.filter((id) => !atSend.has(id)),
    set: playing.filter((id) => {
      const s = atSend.get(id);
      return !!s && !s.offRoster && !(s.injury != null && CANT_PLAY[s.injury]);
    }),
  };
}

/**
 * The line under the headline, shared by the Game Day email and /home: how
 * today's games stack up, from the simulator. Facts only.
 */
/** "1 of 7 lineups needs a change; 6 are set." Isaiah, 2026-11-28: the headline must say how many moves. */
export function moveCountLine(p: LineupPanel): string {
  if (!p.leagues.length) return "";
  const n = p.leagues.length;
  // Every lineup lands in one bucket: a change first (a league with a live move is counted as needing a
  // change even when another slot is too late: #494 QA, Finders' Mariota move went uncounted), then waiting
  // on inactives, then too late only, then set. The parts add up to n; a too-late slot in a league that
  // also needs a change is said after the count.
  const allMissed = missedLeagues(p.leagues);
  const changeL = p.leagues.filter((l) => lineupVerdict(l).startsWith("Make "));
  const wait = p.leagues.filter((l) => !changeL.includes(l) && lineupVerdict(l).startsWith("No change yet"));
  const missed = allMissed.filter((l) => !changeL.includes(l) && !wait.includes(l));
  // A too-late slot in a league counted as a change or a wait, said inside that part.
  const alsoLate = (ls: LeagueLineup[]) => {
    const k = ls.filter((l) => allMissed.includes(l)).length;
    return k ? ` (${k === ls.length ? (k === 1 ? "it also has" : "each also has") : `${k} also ${k === 1 ? "has" : "have"}`} a slot too late to change)` : "";
  };
  // A league that keeps an Out starter because no pickup is worth a cut is held, never counted as set (#1038).
  const held = p.leagues.filter((l) => !changeL.includes(l) && !wait.includes(l) && !missed.includes(l) && heldWords([l]));
  const change = changeL.length;
  const fine = n - change - wait.length - missed.length - held.length;
  const late = missed.length ? `${change || wait.length || held.length || fine ? missed.length : `${missed.length} of ${countNoun(n, "lineup")}`} ${missed.length === 1 ? "has a slot" : "have slots"} too late to change` : "";
  // Stated positively from the same count (#310: "0 of 7 lineups need no changes" read as a bug).
  const verb = (k: number, one: string, many: string) => (k === 1 ? one : many);
  if (change === 0 && !wait.length && !allMissed.length && !held.length) return n === 1 ? "Your lineup is set." : `All ${countNoun(n, "lineup")} are set.`;
  if (n === 1 && held.length) return `Your lineup has ${heldWords(held)} and no pickup worth a cut.`;
  // A count with no subject ("1 has a slot too late to change.") read as a fragment (design-qa on #1071).
  if (n === 1 && missed.length) return "Your lineup has a slot too late to change.";
  const parts = [
    change ? `${change} of ${countNoun(n, "lineup")} ${verb(change, "needs", "need")} a change${alsoLate(changeL)}` : "",
    wait.length ? `${change ? wait.length : countNoun(wait.length, "lineup")} ${verb(wait.length, "waits", "wait")} on inactives${alsoLate(wait)}` : "",
    held.length ? `${change || wait.length ? held.length : `${held.length} of ${countNoun(n, "lineup")}`} ${verb(held.length, "has", "have")} ${heldWords(held)} and no pickup worth a cut` : "",
    fine ? `${change || wait.length || held.length ? fine : `${fine} of ${countNoun(n, "lineup")}`} ${verb(fine, "is", "are")} set` : "",
    late,
  ].filter(Boolean);
  return `${parts.join("; ")}.`;
}

export function heroSubLine(p: LineupPanel): string {
  if (nothingToSet(p)) return p.skipped.map((s) => `${s.leagueName}: ${s.reason}.`).join(" ");
  const mc = moveCountLine(p);
  const odds = oddsLine(p);
  // The headline is only the count and the first move (or the pending move), so the big game's stakes live here,
  // unless the headline already names the big game (zero moves, or the first move is in the big game).
  const top = swingLeague(p.leagues);
  // Keyed on the phrase, not the league name: a long first move in the big-game league drops ", your big game"
  // to fit 3 phone lines, and the stakes must then show here (design-qa on #283).
  const big = top && !/\byour big game\b/.test(panelHeadline(p)) ? `${top.leagueName} is your big game: playoffs ${pctOf(top.swing!.playoff_if_win)} with a win, ${pctOf(top.swing!.playoff_if_loss)} with a loss.` : "";
  return [mc, big, odds].filter(Boolean).join(" ");
}

// Favored / coin flip / underdog is counted on the printed chance, so the count never disagrees with the
// "40% to win" the game line prints under it (design-qa on #356: Europa at 41.9% printed 40% but counted as a flip).
export function oddsLine(p: LineupPanel): string {
  const games = p.leagues.map((l) => l.game).filter((g): g is NonNullable<LeagueLineup["game"]> => !!g && g.win_pct != null);
  if (!games.length) return p.leagues.length ? `${countNoun(p.leagues.length, "lineup")} read as of this morning.` : "Sleeper did not return your leagues.";
  const fav = games.filter((g) => printedPct(g.win_pct!) >= 0.6).length;
  const dog = games.filter((g) => printedPct(g.win_pct!) <= 0.4).length;
  const flip = games.length - fav - dog;
  const parts = [fav && `favored in ${fav}`, flip && `a coin flip in ${flip}`, dog && `the underdog in ${dog}`].filter(Boolean) as string[];
  return `${countNoun(games.length, "matchup")} this week: you're ${andList(parts)}.`;
}

/**
 * One short line per league for the /home lineup list: the move, or what it
 * waits on. The matchup notes stay in the analysts' read (Isaiah, 2026-12-01:
 * the per-league paragraphs read as a wall of text).
 */
/**
 * The /home row for a league: the moves and checks (baseRowLine), then the league's top close call when the
 * row still fits ROW_MAX_CHARS. A close call never pushes a move or a check out of the row; the email and
 * Coach carry every close call.
 */
export function rowLine(l: LeagueLineup): string {
  const base = baseRowLine(l);
  const calls = [...(l.closeCalls ?? [])].sort((a, b) => Number(isCoinFlip(a)) - Number(isCoinFlip(b)));
  // What the engine cannot see in a move (OR39, #861) comes before a held close call; a blind spot on the
  // close call itself rides with it.
  const swapBlind = l.swaps.find((x) => x.bench.roleGrowth || x.starter.roleGrowth);
  const callBlind = calls[0] && (calls[0].bench.roleGrowth || calls[0].starter.roleGrowth) ? calls[0] : null;
  const tries: ((nm: Namer) => string[])[] = [
    (nm) => [base, swapBlind ? blindSpotShort(swapBlind, nm) : "", calls[0] ? closeCallShort(calls[0], l, nm) : "", callBlind ? blindSpotShort(callBlind, nm) : ""],
    (nm) => [base, swapBlind ? blindSpotShort(swapBlind, nm) : "", calls[0] ? closeCallShort(calls[0], l, nm) : ""],
    (nm) => [base, swapBlind ? blindSpotShort(swapBlind, nm) : ""],
    (nm) => [base, calls[0] ? closeCallShort(calls[0], l, nm) : ""],
  ];
  for (const t of tries) {
    for (const nm of [(n: string) => n, namerFor(l)]) {
      const line = tidy(t(nm).filter(Boolean).join(" "));
      if ([...line].length <= ROW_MAX_CHARS) return line;
    }
  }
  return base;
}
/** The row form of blindSpotLine: "Blind spot: Allgeier scored 16.1 and 20.3 his last 2 games with Love on IR; the engine does not weigh that." */
export function blindSpotShort(pair: { bench: LineupPlayer; starter: LineupPlayer }, nm: Namer): string {
  const p = [pair.bench, pair.starter].find((x) => x.roleGrowth);
  const g = p?.roleGrowth;
  if (!p || !g) return "";
  return `Blind spot: ${nm(p.name)} scored ${joinList(g.points.map(fmt1))} his last ${countNoun(g.points.length, "game")} with ${nm(g.lead)} ${g.leadStatus}; the engine does not weigh that.`;
}
function baseRowLine(l: LeagueLineup): string {
  // Cut in this order, and only while the row is over ROW_MAX_CHARS (a row that fits keeps every move, check and
  // fallback, design-qa on #383 and the #319 AI7 rule): full names, surnames, counted checks, then tight moves.
  const build = (nm: (n: string) => string, tight: boolean, countChecks: boolean, shortChecks = false): string => {
    const moves = lineupMoves(l, { nm, row: true, tightFa: tight });
    // Each waiting starter keeps its clock and its fallback: the same if-then the headline prints (pendingChecks).
    const all = pendingChecks({ leagues: [l] }).map((c) =>
      !c.replacement
        ? `If ${nm(c.starter)} is ruled out ${/^\d/.test(c.by) ? "at " : ""}${c.by} CT, ${tight ? "" : "nobody on your bench fits: "}${tight ? ifOutMoveShort(c) : ifOutMove(c)}.`
        : `If ${nm(c.starter)} is ruled out ${/^\d/.test(c.by) ? "at " : ""}${c.by} CT, start ${nm(c.replacement)}.`,
    );
    // shortChecks: the waiting starters by name and clock only ("Check Meyers after inactives, Mon 5:45 PM CT."), so a
    // full-roster add keeps its tag and drop reason, the decision, before any move is cut to its tight form (round 3 on #939).
    const pend = pendingChecks({ leagues: [l] });
    const checks = shortChecks && pend.length
      ? [`Check ${orList(pend.map((c) => nm(c.starter)))} after inactives${pend.length === 1 ? `, ${pend[0].by} CT` : ""}.`]
      : countChecks && all.length > 1 ? [all[0], `${all.length - 1} more to check after inactives.`] : all;
    // OR10: a league that auto-subs swaps an inactive starter itself; say so beside the check.
    // Only when a bench player fits: with no bench fit, an auto-sub has nobody to swap in (QA on #395, 12 Man.).
    const auto = checks.length && l.autoSub && pendingChecks({ leagues: [l] }).some((c) => c.replacement) ? (tight ? " Auto-subs are on." : " Auto-subs are on here, so Sleeper can swap in a bench player if he is ruled inactive.") : "";
    const head = moves.length ? `Make ${countNoun(moves.length, "change")}: ${moves[0]}.${moves.length > 1 ? ` Then ${andList(moves.slice(1))}.` : ""}` : "";
    // An early hold is a decision, said once with both numbers (design-qa round 2 on #468), never an if-out check.
    const holds = l.fixes.filter(isEarlyHold).map((f) => earlyHoldShort(f, l, nm, tight));
    // A full roster's hole with no pickup: a hold said with its reason, after any moves (design-qa round 3 on #939).
    const fullHeld = (l.fullHolds ?? []).map((h) => fullHoldLine(h, l, { inL: false, nm, tight }));
    return tidy([head || (holds.length || fullHeld.length ? "No change:" : ""), ...holds, ...fullHeld, ...checks].filter(Boolean).join(" ") + auto);
  };
  if (!lineupMoves(l).length && !pendingChecks({ leagues: [l] }).length && !l.fixes.some(isEarlyHold) && !l.fullHolds?.length) {
    const settled = lineupVerdict(l, true);
    return [...settled].length <= ROW_MAX_CHARS ? settled : lineupVerdict(l, true, { lean: true });
  }
  const surname = namerFor(l);
  const full = (n: string) => n;
  const ladder: Array<[(n: string) => string, boolean, boolean, boolean]> = [
    [full, false, false, false],
    [full, false, true, false],
    [surname, false, true, false],
    [full, false, true, true],
    [surname, false, true, true],
    [surname, true, false, false],
    [surname, true, true, false],
  ];
  let last = "";
  for (const [nm, tight, count, short] of ladder) {
    last = build(nm, tight, count, short);
    if ([...last].length <= ROW_MAX_CHARS) return last;
  }
  return last;
}

export function buildLineupDesk(p: LineupPanel): LineupDesk | null {
  if (p.leagues.length === 0) return null;
  const rs = reads(p);
  const moves = collectMoves(p);
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const claimNotes = p.leagues.flatMap((l) =>
    l.fixes.flatMap((f) => {
      const note = f.claimSkip ? claimLineupNote({ leagueId: l.leagueId, add: { name: f.claimSkip.name } }, [l]) : null;
      return note ? [{ leagueId: l.leagueId, addName: f.claimSkip!.name, note }] : [];
    }),
  );
  const desk: LineupDesk = {
    claimNotes,
    playing: Object.fromEntries(p.leagues.map((l) => [l.leagueId, playingThisWeek(l)])),
    keeps: Object.fromEntries(p.leagues.map((l) => [l.leagueId, lineupKeeps(l)])),
    week: p.week,
    count: moves.length,
    countWhen: moves[0] ? (movesWhen(p, moves[0].at) === " today" ? "today" : "this week") : "this week",
    first: moves[0] ? tidy(`${cap(moves[0].clause)}.`) : null,
    rows: actionLeagues(p).map((l) => ({
      leagueId: l.leagueId,
      leagueName: l.leagueName,
      verb: actionVerb(l) as "Fix" | "Check",
      when: l.lock ? `locks ${ctWhen(l.lock, l.asOf)}` : "check inactives before kickoff",
      verdict: rowLine(l),
      header: lineupHeader(l).label,
    })),
    clocks: Object.fromEntries(p.leagues.flatMap((l) => (l.clock ? [[l.leagueId, l.clock] as const] : []))),
    settledRows: p.leagues.filter((l) => !actionLeagues(p).includes(l)).map((l) => ({
      leagueId: l.leagueId,
      leagueName: l.leagueName,
      verb: "Set" as const,
      when: lineupHeader(l).label.replace(/^./, (c) => c.toLowerCase()),
      state: lineupHeader(l).state,
      verdict: rowLine(l),
    })),
    settled: settledLine(p.leagues.filter((l) => !actionLeagues(p).includes(l))),
    headline: panelHeadline(p),
    sub: heroSubLine(p),
    reads: voiceOrder(p).map((v, i) => ({ ...rs[i], voice: v.key, name: v.name, letter: v.letter })),
    agree: agreeLine(p.leagues),
    actions: actionLeagues(p).map((l) => ({
      leagueId: l.leagueId,
      leagueName: l.leagueName,
      verb: actionVerb(l),
      when: l.lock ? `locks ${ctWhen(l.lock, l.asOf)}` : "check inactives before kickoff",
    })),
    firstMoves: Object.fromEntries(p.leagues.flatMap((l) => {
      const m = firstLineupMove(l);
      return m ? [[l.leagueId, m] as const] : [];
    })),
    whys: moves.reduce<Record<string, string[]>>((acc, m) => {
      if (m.leagueId && m.why) (acc[m.leagueId] ??= []).push(m.why);
      return acc;
    }, {}),
    hasFix: p.leagues.some((l) => l.swaps.length || l.fixes.some((f) => f.kind !== "game_time" || f.startFallback)),
    skipped: p.skipped.length ? `Not read: ${p.skipped.map((s) => `${s.leagueName} (${s.reason})`).join(", ")}.` : null,
  };
  const wrong = headerFindings(p, desk);
  if (wrong.length) console.error("[lineup:header-state]", wrong.join("; "));
  return desk;
}
