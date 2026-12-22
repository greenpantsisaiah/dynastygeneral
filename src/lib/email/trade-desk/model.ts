/**
 * The Tuesday Trade Desk model: what the email says, decided once, before
 * any HTML. The renderer only lays it out; the content lint reads it.
 * Every decision appears once (Isaiah, 2026-11-25: no abbreviated preview
 * of a card higher up).
 *
 * A trade card exists only when (BUILD_SPEC PR 1, section 3):
 *   - the league's trade window is open (trade_window canonical),
 *   - at least 2 of the 3 analysts lean sell on THIS player (the
 *     candidate's own panel; it is a recommendation to TRY, so a split
 *     panel is not a card),
 *   - a buyer is genuinely short at the position (startable at or below
 *     starter need from rankBuyers' inputs), and
 *   - every value on the card rounds to at least 1, and selling keeps at
 *     least MIN_CARD_VALUE_KEPT value points.
 */

import type { TitleField } from "@/lib/strategy/posture/season-plan";
import { eliminatedRead, type OffseasonDrop } from "./eliminated";
import { tradeReopens } from "@/lib/strategy/verdict/trade-window";
import type { TeamBuild } from "@/lib/strategy/build/classify";
import type { LeagueCharacter } from "@/lib/decisions/character";
import type { ContendOrSellVerdict, SellCandidate } from "@/lib/strategy/verdict/compose";
import type { BuyerRead } from "@/lib/strategy/verdict/buyers";
import type { Panel, Stance, VoiceName } from "@/lib/strategy/verdict/voices";
import { DEFAULT_SIMS } from "@/lib/strategy/verdict/season-sim";
import type { LeagueWeek } from "./league-week";
import type { PlayoffResult, PlayoffStatus } from "@/lib/sleeper/playoff-status";
import { tradeByAt, tradeBy, type TradeBy } from "./deadline";
import type { CallReceipt, CheckedCall, LineupLookBack } from "./look-back";
import { claimTiming, openClaims, rankedOutLine, topClaims, type ClaimHold, type WaiverClaim } from "./waivers";
import { printedPct } from "@/lib/strategy/verdict/format-odds";
import { nextGameDayLabel } from "@/lib/email/brief-schedule";
import type { PlanRead } from "@/lib/strategy/posture/plan-read";
import { buildPlansSection, type PlansSection } from "./plans";
import { buildBuildsSection, type BuildsSection } from "./builds";
import type { TradeWindow } from "@/lib/strategy/verdict/trade-window";

export type LeagueKind = "dynasty" | "keeper" | "redraft" | "best_ball";
export type BriefTier = "free" | "pro";

export interface DeskLeague {
  leagueId: string;
  leagueName: string;
  kind: LeagueKind;
  verdict: ContendOrSellVerdict | null;
  week: LeagueWeek | null;
  /** Why the league has no verdict / no week (shown, never hidden). */
  note?: string;
  /** The league has not drafted (isUndraftedLeague): it has no team, so nothing about it is a failed read. */
  undrafted?: true;
  /** Who this team is (posture, rooms, top rival). App only; the email does not read it. */
  character?: LeagueCharacter | null;
  /**
   * Fantasy playoffs (the week ahead is a bracket week): where this team
   * stands and, after a played round, its result. Replaces the season odds
   * and trade shifts for this league (#238, design-qa PR #241).
   */
  playoff?: DeskPlayoff | null;
  /** The results week in hindsight: lineup points left, last brief's calls checked (look-back.ts). */
  lookBack?: DeskLookBack | null;
  /** "Worth claiming": waiver pickups for this league (waivers.ts): every empty starting slot, else the best upgrade. */
  waivers?: WaiverClaim[];
  /** Stash claims the engine checked and withdrew (every drop projected to score): one "no claim" line each. */
  waiverHolds?: ClaimHold[];
  /** Every player on any roster in this league now, so /home can drop an emailed claim someone already made (emailed-claims.ts). */
  rosteredIds?: string[];
  /** The user's own player ids in this league (taxi and reserve included). */
  myPlayerIds?: string[];
  /**
   * True when this week's waiver check ran to the end for this league (it also
   * counts a league the check skips on purpose: best ball, a finished season).
   * /home re-checks an emailed claim against `waivers` only then; a failed check
   * keeps the email's claim (emailed-claims.ts).
   */
  waiversChecked?: boolean;
  /** League settings turn waiver adds off (#410): the hold says so, never "no claim named". */
  addsOff?: boolean;
  /** Every roster's players (taxi and reserve included) by its managerLabel, so /home can re-check an emailed trade's buyer side (emailed.ts). */
  playersByManager?: Record<string, string[]>;
  /** Dynasty and keeper only: the facts behind this team's plan (plan-read.ts). */
  plan?: PlanRead | null;
  /** How every roster in the league is built (classifyLeagueBuilds); the brief's map and /home read the same list. */
  builds?: TeamBuild[];
  /** The league's playoff calendar, for the date a closed trade window reopens (tradeReopens). */
  playoffRules?: { playoffWeekStart: number; playoffTeams: number; playoffRoundType: number } | null;
  /**
   * Whether trades are open this week, from the canonical `tradeWindow` over the league's own
   * format rules. Set whether or not a verdict loaded, so the plan card never loses the trade
   * window when the contend-or-sell verdict stands down in the fantasy playoffs (#587).
   * Null only when the league's rules did not load.
   */
  tradeWindow?: TradeWindow | null;
  /**
   * After the NFL regular season (nfl_state season_type "post" or "off"): the
   * season's result and next season's facts, read by the offseason brief
   * (offseason-brief.ts, issue #264). Null during the regular season.
   */
  offseason?: DeskOffseason | null;
  /**
   * Where this team's title chance ranks among the teams still able to win,
   * and who leads the rest (season-plan.ts titleField): the bracket sim in the
   * playoffs, the season sim before them. The one-season plan reads it.
   */
  titleField?: TitleField | null;
}

/** One league after the regular season: how it ended and what is next (issue #264). */
export interface DeskOffseason {
  /** Final regular-season record ("0-13"); null when no game was played (a renewed league). */
  record: string | null;
  /** Place by the canonical standings sort (sortedStandings), null with no games. */
  standing: number | null;
  teams: number;
  /** The title game's winner from the Sleeper winners bracket (p 1), null until it is played. */
  champion: { label: string; isMe: boolean } | null;
  /** Dynasty and keeper: veterans with the largest drop by August (offseasonDrops). Empty otherwise. */
  drops: OffseasonDrop[];
  /** The offseason trade window (seasonPhase): open unless best ball, or a redraft league whose rosters reset. */
  tradesOpen: boolean;
  /** Your own next 1st: where it projects by final record and who holds it (null holder = you). */
  ownFirst: { season: string; holder: string | null; slot: { lo: number; hi: number } | null } | null;
}

export interface DeskLookBack {
  lineup: LineupLookBack | null;
  calls: CallReceipt[];
  /** Every call from last week's emails, graded (trade calls included). */
  checked?: CheckedCall[];
  /** Calls not graded because you'd have made them anyway ("start Henry if he plays"). */
  notGraded?: string[];
}

export interface DeskPlayoff {
  /** Bracket state for the week ahead. */
  status: PlayoffStatus;
  /** playoffStatusLine for the week ahead. */
  line: string;
  /** This week's bracket game for the team tiles (alive, bye, consolation): the plain playoffStatusLine and the title-path win chance. */
  game?: { line: string; win_pct: number | null } | null;
  /** Regular-season seed (1 = top, bracketSeeds, Sleeper's order), the one the bye and the path read. */
  seed?: number | null;
  /** This week's opponent as managerLabel prints it; null on a bye, an open reseed slot or no game. */
  opponent?: string | null;
  /** The playoff game played in the results week, when there was one. */
  result: PlayoffResult | null;
  /**
   * Eliminated teams only (#265): the facts behind the eliminated read
   * (eliminated.ts). `hold` is the read without its "Out of the playoffs."
   * lead, for rows whose result already says so.
   */
  eliminated?: { drops: OffseasonDrop[]; tradesOpen: boolean; deadlineWeek: number | null; record: string | null; hold: string; when?: string | null } | null;
  /**
   * title_odds@v3 from the live bracket (loadPlayoffOdds, #324): this team's
   * chance to win the title and, when it plays a title-path game in the week
   * ahead, its chance to win that game. Null when the bracket sim declined.
   */
  odds?: { title_pct: number; alive: boolean; game_win_pct: number | null } | null;
  /** The outcome of a playoff game that is played but not posted by Sleeper yet (`settleLeague`, #979). */
  decided?: string | null;
}

export const MAX_CARDS = 3;
/**
 * A sale worth trying must keep at least this many value points (0 to 100
 * scale) by selling before the offseason. 2026-11-26 render: a 0-11 card
 * selling a player to keep "about 1 value point" read as thin.
 * FIXME: hardcoded, no canonical yet. It is a product floor, not a model
 * output; register it with the stats steward when the card hit rate is logged.
 */
export const MIN_CARD_VALUE_KEPT = 3;
const SELL_LEANING: Stance[] = ["sell", "lean_sell"];

export interface TradeCard {
  leagueId: string;
  leagueName: string;
  deadlineWeek: number | null;
  /** The safe moment to trade by (first kickoff of the deadline week). */
  tradeBy: TradeBy | null;
  sellLeaning: number;
  /** One player per card (desk1 review); other package pieces live in the app. */
  lead: SellCandidate;
  /**
   * Playoff chance shown on the card. The week row's number when there is
   * one, so the card and the league's row never print two numbers for the
   * same league (2026-11-26: card 15%, row 13%).
   */
  playoffPct: number;
  /** The analysts on selling this player alone. */
  panel: Panel;
  buyer: BuyerRead;
  fallbackBuyers: BuyerRead[];
  verdict: ContendOrSellVerdict;
}

/** The buyer has at least one named return (player or pick) in the fairness band. */
export function hasNamedAsk(b: BuyerRead): boolean {
  return !!(b.ask && (b.ask.fair || b.ask.floor || b.ask.great));
}
/** A buyer the email may name: short at the position, not merely deep. One test, in buyers.ts. */
import { isShortAt } from "@/lib/strategy/verdict/buyers";
export { isShortAt };

export function sellLeaningCount(p: Panel): number {
  return p.voices.filter((x) => SELL_LEANING.includes(x.stance)).length;
}

function cardFor(l: DeskLeague, seasonStartDate: string | null | undefined, now?: Date): TradeCard | null {
  const v = l.verdict;
  if (!v || !v.trade_window.open) return null;
  const by = tradeBy(v.trade_window.deadline_week, seasonStartDate);
  // A send after the safe trade-by time never asks for a trade by then
  // (2026-11-26 preview went out at 2:23 PM CT saying "before 11:30 AM CT").
  if (by && now && new Date(by.iso).getTime() <= now.getTime()) return null;
  for (const c of v.candidates) {
    const n = sellLeaningCount(c.panel);
    if (n < 2) continue;
    // Only buyers with a named return (their players or picks, ask.ts):
    // "what would I trade Warren for? This seems arbitrary without suggested
    // trades" (Isaiah, 2026-11-27). No concrete ask, no trade card.
    const priced = (b: BuyerRead) => (b.ask?.fair ? 2 : hasNamedAsk(b) ? 1 : 0);
    const buyers = c.buyers.filter((b) => isShortAt(b) && hasNamedAsk(b)).sort((a, b) => priced(b) - priced(a));
    if (buyers.length === 0) continue;
    if (Math.round(c.decay.value_now) < 1 || Math.round(c.decay.value_lost) < MIN_CARD_VALUE_KEPT) continue;
    return {
      leagueId: l.leagueId,
      leagueName: l.leagueName,
      deadlineWeek: v.trade_window.deadline_week,
      tradeBy: by,
      sellLeaning: n,
      lead: c,
      panel: c.panel,
      playoffPct: l.week?.playoff_now ?? v.odds.playoff_pct,
      buyer: buyers[0],
      fallbackBuyers: buyers.slice(1, 3),
      verdict: v,
    };
  }
  return null;
}

export interface TradeDeskModel {
  ownerName: string;
  /**
   * The reader's Sleeper username. Every league link carries it as
   * ?username= so the page identifies the roster even when the reader is
   * signed out (2026-11-26: a signed-out click landed on "Roster not found").
   */
  sleeperUsername: string | null;
  tier: BriefTier;
  resultsWeek: number;
  aheadWeek: number;
  /** Simulated seasons per league, read from the simulator constant. */
  sims: number;
  cards: TradeCard[];
  leagues: DeskLeague[];
  recsByLeague: Record<string, number>;
  record: { wins: number; losses: number; ties: number };
  rose: number;
  fell: number;
  /**
   * Leagues that would have had a trade card but whose safe trade-by time had
   * passed at `now`, keyed by league id to the trade-by label. cardFor drops their cards; the league call reads
   * this so its reason names the closed window instead of a later gate.
   */
  tradeByPassed?: Record<string, string>;
  /** "Worth claiming": the email's waiver pickups across leagues (empty slots first, waivers.ts topClaims). */
  claims?: WaiverClaim[];
  /** Leagues where a stash claim was checked and withdrawn: "No claim in Europa: ... Keep Jalen McMillan." (OR16) */
  claimHolds?: ClaimHold[];
  /** "Dec 6": the next game-day email, for the look-back's empty state. Null without a send time. */
  nextGameDay?: string | null;
  /** "Your dynasty plans": one card per dynasty or keeper team (plans.ts). Null when the reader has none. */
  plans?: PlansSection | null;
  /** "How your teams are built": the build map and one row per team (builds.ts). Null when no team has a build. */
  builds?: BuildsSection | null;
}

export function buildTradeDeskModel(args: {
  ownerName: string;
  sleeperUsername?: string | null;
  tier: BriefTier;
  resultsWeek: number;
  leagues: DeskLeague[];
  /** nfl_state.season_start_date, for the trade-by day. */
  seasonStartDate?: string | null;
  /** Send time: cards whose trade-by time has passed are dropped. */
  now?: Date;
}): TradeDeskModel {
  const cards = args.leagues
    .map((l) => cardFor(l, args.seasonStartDate, args.now))
    .filter((c): c is TradeCard => c != null)
    .sort(
      (a, b) =>
        (a.deadlineWeek ?? 99) - (b.deadlineWeek ?? 99) ||
        b.lead.decay.value_lost - a.lead.decay.value_lost,
    )
    .slice(0, MAX_CARDS);
  const tradeByPassed: Record<string, string> = {};
  for (const l of args.leagues) {
    const v = l.verdict;
    if (!v || !v.trade_window.open || !args.now) continue;
    const by = tradeBy(v.trade_window.deadline_week, args.seasonStartDate);
    // Only a league that would have had a card: a league with no trade
    // keeps its own reason (design-qa, PR #161: 12 Man. read "this week's
    // trade is off" though it never had one).
    if (by && new Date(by.iso).getTime() <= args.now.getTime() && cardFor(l, args.seasonStartDate) != null) tradeByPassed[l.leagueId] = by.label;
  }
  // Every seller line ends with a trade-by from the same clock as the cards
  // (issue #326): "Send it before Thu Dec 10, 7:15 PM CT, the week 14 deadline."
  const leagues = args.leagues.map((l0) => {
    const l = withReopenDate(l0, args.seasonStartDate);
    const by = l.verdict?.trade_window.open ? tradeByAt(l.verdict.trade_window.deadline_week, args.seasonStartDate, args.now) : null;
    if (!by || !l.week?.shifts.some((s) => s.role === "seller" && s.action)) return l;
    // Past the safe trade-by: the cards already stand down, so the seller lines carry no offer either.
    if (by.passed) return { ...l, week: { ...l.week, shifts: l.week.shifts.map((s) => (s.role === "seller" && s.action ? { ...s, action: null, action_players: [] } : s)) } };
    // Once per league, on the first seller line: two seller lines in one
    // league each carrying it rendered the same sentence twice and blocked the
    // brief (2026-12-02 Send now).
    const first = l.week.shifts.findIndex((s) => s.role === "seller" && s.action);
    const shifts = l.week.shifts.map((s, i) =>
      i === first ? { ...s, action: `${s.action} Send it before ${by.label}, ${/^the\s/i.test(l.leagueName.trim()) ? "" : "the "}${l.leagueName.trim()} week ${by.week} deadline.` } : s,
    );
    return { ...l, week: { ...l.week, shifts } };
  });
  const ranked = topClaims(rankableClaims(args.leagues));
  const rankedOut = rankedOutHolds(args.leagues, ranked);
  // A bid only while this week's waiver run is still ahead; after it, an add now before his
  // kickoff; once his game has kicked off the claim is gone (#796).
  const claims = openClaims(ranked.map((c) => claimTiming(c, args.now)));
  const recsByLeague: Record<string, number> = {};
  for (const c of cards) recsByLeague[c.leagueId] = (recsByLeague[c.leagueId] ?? 0) + 1;

  const record = { wins: 0, losses: 0, ties: 0 };
  let rose = 0;
  let fell = 0;
  for (const l of args.leagues) {
    const pr = l.playoff?.result;
    if (pr) {
      if (pr.won === true) record.wins++;
      else if (pr.won === false) record.losses++;
      else record.ties++;
      continue;
    }
    const r = l.week?.result;
    if (r?.kind === "h2h") {
      if (r.won === true) record.wins++;
      else if (r.won === false) record.losses++;
      else record.ties++;
    }
    const d = playoffDelta(l.week);
    if (d != null && d > 0) rose++;
    if (d != null && d < 0) fell++;
  }
  return {
    ownerName: args.ownerName,
    sleeperUsername: args.sleeperUsername?.trim() || null,
    tier: args.tier,
    resultsWeek: args.resultsWeek,
    aheadWeek: args.resultsWeek + 1,
    sims: DEFAULT_SIMS,
    cards,
    claims,
    claimHolds: [...args.leagues.flatMap((l) => l.waiverHolds ?? []), ...rankedOut],
    leagues,
    recsByLeague,
    record,
    rose,
    fell,
    tradeByPassed,
    nextGameDay: args.now ? nextGameDayLabel(args.now) : null,
    builds: buildBuildsSection(leagues),
    plans: buildPlansSection({ leagues, cards, seasonStartDate: args.seasonStartDate, aheadWeek: args.resultsWeek + 1, now: args.now ?? null, claims, rankedOut }),
  };
}

/**
 * An eliminated team's read with the date trades reopen (tradeReopens), which
 * needs the season start date only the model has. The bracket line and the
 * note (/home prints it) both carry it (#265).
 */
function withReopenDate(l: DeskLeague, seasonStartDate: string | null | undefined): DeskLeague {
  const e = l.playoff?.eliminated;
  if (!e || !l.playoff) return l;
  const rules = l.playoffRules;
  const reopen = rules && !e.tradesOpen ? tradeReopens({ ...rules, seasonStartDate }) : null;
  const read = eliminatedRead({ kind: l.kind, drops: e.drops, tradesOpen: e.tradesOpen, deadlineWeek: e.deadlineWeek, reopenLabel: reopen?.label ?? null, record: e.record });
  return {
    ...l,
    note: l.note === l.playoff.line ? read.line : l.note,
    playoff: { ...l.playoff, line: read.line, eliminated: { ...e, hold: read.hold, when: read.when } },
  };
}

/** Change in the PRINTED playoff chance (rounded to 5), so the arrow never
 * disagrees with the two numbers a reader can see. */
export function playoffDelta(w: LeagueWeek | null | undefined): number | null {
  if (!w || w.playoff_now == null || w.playoff_before == null) return null;
  return Math.round((printedPct(w.playoff_now) - printedPct(w.playoff_before)) * 100);
}
/**
 * The week's largest printed playoff swing across non-bracket leagues (at
 * least 5 points), the one fact /home's kicker and the brief's "The biggest
 * swing" line both print (#657). Null when no league moved that much.
 */
export function weekSwing(m: { leagues: DeskLeague[] }): { league: DeskLeague; delta: number; before: number; now: number } | null {
  let best: DeskLeague | null = null;
  let bd = 0;
  for (const l of m.leagues) {
    if (l.playoff) continue;
    const d = playoffDelta(l.week);
    if (d != null && Math.abs(d) > Math.abs(bd)) {
      bd = d;
      best = l;
    }
  }
  if (!best || Math.abs(bd) < 5 || !best.week || best.week.playoff_before == null || best.week.playoff_now == null) return null;
  return { league: best, delta: bd, before: best.week.playoff_before, now: best.week.playoff_now };
}

export function round5(p: number): number {
  return Math.round((p * 100) / 5) * 5;
}

export const VOICE_NAME: Record<VoiceName, string> = {
  strategist: "Strategist",
  moneyball: "Moneyballer",
  gambler: "Gambler",
};
export const VOICE_COLOR: Record<VoiceName, string> = {
  strategist: "#7C5CC4",
  moneyball: "#2A6FB8",
  gambler: "#C76A12",
};
/** Scale stops, left to right. Index = position on the five-stop scale. */
export const STANCE_STOP: Record<Stance, number> = { sell: 0, lean_sell: 1, split: 2, lean_push: 3, push: 4 };
export const STANCE_LABEL: Record<Stance, string> = {
  sell: "Sell now",
  lean_sell: "Lean sell",
  split: "Split",
  lean_push: "Lean keep",
  push: "Keep going",
};

/**
 * A league whose only claims the cross-league cap (topClaims) left out still says what waivers hold (OR16):
 * its best claim, named, with why it is not this week's call. The brief's claim holds, the season plan card
 * and the league page all read this one list (design-qa round 2 on #739: the plan card said "no fix on
 * waivers" for Imaginary Football while the engine had Baker Mayfield for its QB room).
 */
export function rankedOutHolds(leagues: RankLeague[], claims = topClaims(rankableClaims(leagues))): ClaimHold[] {
  if (!claims.length) return [];
  const withClaim = new Set(claims.map((c) => c.leagueId));
  return leagues.flatMap((l) => {
    const raw = withClaim.has(l.leagueId) ? undefined : (l.waivers ?? [])[0];
    const best = raw ? { ...raw, inTitleRace: inTitleRace(l) } : undefined;
    return best
      ? [{ leagueId: best.leagueId, leagueName: best.leagueName, position: best.position, add: best.add, keep: best.drop ? { id: best.drop.id, name: best.drop.name } : null, kind: "checked" as const, line: rankedOutLine(best, claims) }]
      : [];
  });
}

type RankLeague = Pick<DeskLeague, "leagueId" | "waivers" | "playoff" | "verdict">;

/** Still playing for this season's title: alive in the bracket (or a bye), or before the bracket with a printed title chance. */
export function inTitleRace(l: Pick<DeskLeague, "playoff" | "verdict">): boolean {
  const st = l.playoff?.status.kind;
  if (st === "alive" || st === "bye") return true;
  if (st === "eliminated" || st === "consolation" || st === "champion") return false;
  if (st === "unknown") return l.playoff!.odds?.alive !== false;
  return l.verdict ? printedPct(l.verdict.odds.title_pct) >= 0.05 : false;
}

/** Every league's claims, each marked with its team's title-race state, for the email cap (topClaims, claimRank). */
export function rankableClaims(leagues: RankLeague[]): WaiverClaim[] {
  return leagues.flatMap((l) => (l.waivers ?? []).map((c) => ({ ...c, inTitleRace: inTitleRace(l) })));
}
