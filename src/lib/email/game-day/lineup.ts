/**
 * Sunday lineup panel (BUILD_SPEC "Sunday lineup panel", approved by
 * Isaiah 2026-11-26 with the Moneyballer's points-per-game swaps kept).
 * The three analysts each judge every lineup from facts Dynasty General
 * can prove today, and nobody predicts what a player scores today:
 *
 *  - Strategist: holes. Starters who are Out, on IR, suspended or on bye,
 *    empty slots, and Questionable starters (with the inactives time).
 *  - Moneyballer: this season's scoring rate, shrunk toward the position
 *    mean, starter vs bench. A swap shows only when the bench player's
 *    shrunk rate beats the starter's by one combined standard error.
 *  - Gambler: the game this week with the largest playoff-chance swing
 *    between a win and a loss, from the season simulator.
 *
 * Pure: callers fetch leagues, matchups, players and the schedule. Each
 * fix is explained once (a slot the Strategist owns is never a
 * Moneyballer swap, and a bench player is used at most once).
 */

import { readAutoSubPolicy } from "@/lib/sleeper/auto-sub";
import { nextBriefDayLabel } from "@/lib/email/brief-schedule";
import { playerPosition, type Position } from "@/lib/strategy/archetypes/schema";
import { buildSimInputFromSleeper } from "@/lib/strategy/verdict/from-sleeper";
import { scoreModel, simulateSeason } from "@/lib/strategy/verdict/season-sim";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import type { SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperPlayer, SleeperRoster } from "@/lib/sleeper/schemas";
import type { PlayoffStatus } from "@/lib/sleeper/playoff-status";
import { stakesTier } from "@/lib/decisions/lead-stakes";
import { leagueGameClock, type GameClock } from "@/lib/decisions/game-clock";
import { playoffOddsSentence } from "@/lib/strategy/verdict/format-odds";
import { lineupGameRead, type LineupGameRead } from "@/lib/strategy/verdict/lineup-game";

/** One team's playoff odds as teamPlayoffOdds returns them. */
export type PlayoffTeamOdds = { title_pct: number; alive: boolean; game_win_pct: number | null };
import type { Kickoff, WeekSchedule } from "./schedule";
import { buildDefenseTable, defenseFor, SOFT_RANK, TOUGH_RANK, type DefenseRead } from "./matchup";
import { managerLabel } from "@/lib/coach/league-identity";
import { MIN_PROJECTED_ENTRIES, recentProductionReader } from "@/lib/players/recent-production";
import { pickHoleFreeAgent, whyNotHolePick } from "@/lib/roster/free-agent-pick";
import { activeRosterSpots, dropCandidates, rosterRoom, wontScoreLine } from "@/lib/roster/roster-room";
import type { ProjectedWeeks } from "@/lib/players/recent-production";
import { shortNamer } from "@/lib/players/short-name";

// ---------- the Moneyballer's threshold (stats steward, 2026-11-26) ----------

/**
 * Per position: sd of a player's weekly points, k = pseudo-games of the
 * position mean blended in, mean = position mean points per game.
 * INTERNAL_HEURISTIC: estimated by the stats steward from the 2026
 * snapshot's started weeks; re-estimate on each snapshot refresh.
 */
export const PPG_PRIOR: Record<"QB" | "RB" | "WR" | "TE", { sd: number; k: number; mean: number }> = {
  QB: { sd: 9.4, k: 2.4, mean: 18.8 },
  RB: { sd: 7.5, k: 3.1, mean: 10.8 },
  WR: { sd: 6.7, k: 4.4, mean: 9.3 },
  TE: { sd: 7.0, k: 5.5, mean: 9.1 },
};
/** Fewest scored games before a player's rate is compared at all. */
export const MIN_GAMES = 3;
/** Bench must beat starter by this many combined standard errors (season-rate path, no projection). */
export const SWAP_Z = 1;
/**
 * Start/sit with Sleeper's weekly projection (Isaiah, 2026-12-06, 12 Man.:
 * the engine held Barkley on season rate while Sleeper projected him above
 * both FLEX options). Backtest scripts/backtest-start-sit.ts, PR #467, weeks
 * 4 to 17 of 2024 to 2026, every same-group pair projected within 6 points:
 * the season rate alone picks the higher scorer 58.4% of the time, 75%
 * projection plus 25% season rate 61.8% (+3.4 pts, 95% CI +2.9 to +3.9),
 * stable in each season. Where the two disagree the season rate was right
 * 42.8% of the time, the blend 57.2%.
 */
export const PROJ_BLEND = 0.75;
/**
 * P(bench outscores starter this week) = normCdf(gap / scale), fit on the
 * same backtest (FLEX 8 points, QB 10.5): a 1-point gap is 53%, 2 points 58%,
 * 3 points 63%, 4 points 67%.
 */
export const PROBIT_SCALE = { QB: 10.5, FLEX: 8 } as const;
/**
 * The blended gap a swap needs. Under 2 points the call is close to a coin
 * flip (53% at a 1-point gap): the starter stays and the call is shown as a
 * close hold with both numbers, never silently.
 */
export const SWAP_GAP_PTS = 2;
/** NFL teams submit inactives 90 minutes before kickoff (league rule). */
export const INACTIVES_LEAD_MIN = 90;

const SKILL = new Set(["QB", "RB", "WR", "TE"]);
const NFL_TEAMS = new Set(
  "ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS".split(" "),
);
/** Statuses that keep a player off the field this week. */
export const CANT_PLAY: Record<string, string> = { Out: "Out", IR: "on IR", PUP: "on the PUP list", Sus: "suspended", NA: "not active" };
/** Game-time decisions. */
const GAME_TIME = new Set(["Questionable", "Doubtful"]);
/**
 * Share of players with this tag who play that week, QB/RB/WR/TE, 2017 to
 * 2024 (Footballguys injury index, 2,000+ cases): Questionable 70.7%,
 * Doubtful 6.9%. Used only when the call has to be made before the
 * starter's inactives (the fallback kicks off first), so the starter's
 * points are counted at the chance he plays.
 */
export const PLAY_RATE: Record<string, number> = { Questionable: 0.707, Doubtful: 0.069 };

/** Which player positions a starting slot takes. */
export const SLOT_ELIGIBLE: Record<string, Position[]> = {
  QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"], K: ["K"], DEF: ["DST"], DST: ["DST"],
  FLEX: ["RB", "WR", "TE"], SUPER_FLEX: ["QB", "RB", "WR", "TE"], REC_FLEX: ["WR", "TE"], WRRB_FLEX: ["WR", "RB"],
};
export const SLOT_LABEL: Record<string, string> = {
  FLEX: "FLEX", SUPER_FLEX: "superflex", REC_FLEX: "WR/TE flex", WRRB_FLEX: "WR/RB flex", DEF: "DEF", DST: "DEF",
};
const slotLabel = (s: string) => SLOT_LABEL[s] ?? s;

// ---------- types ----------

export interface PpgRead {
  games: number;
  raw: number;
  shrunk: number;
  /** Variance of the shrunk rate. */
  var: number;
}

export interface LineupPlayer {
  id: string;
  name: string;
  pos: Position | null;
  team: string | null;
  injury: string | null;
  /**
   * Why he cannot play this week beyond injury_status: Sleeper status
   * "Inactive" (practice squad, reserve lists, retired) or no NFL team
   * (released). Null when he is on an active NFL roster.
   */
  offRoster: string | null;
  kickoff: Kickoff | null;
  /** True only when the team is a known NFL team with no game this week. */
  bye: boolean;
  locked: boolean;
  ppg: PpgRead | null;
  /** Sleeper's projection for this week, this league's reception scoring. Null when Sleeper has none. */
  proj?: number | null;
  /**
   * Set when some of his games came while a teammate ahead of him at his
   * position was out, and that teammate plays this week. `ppg` then counts
   * only the games the teammate played (Isaiah, 2026-12-02: Emmett Johnson's
   * 31.1 a game came in the 3 games Kenneth Walker III missed).
   */
  roleShift?: RoleShift | null;
  /**
   * Set when a teammate ahead of him at his position is out now and has not
   * played since a week before some of his games: the engine's number reads
   * his whole season, so it does not weigh the bigger role on its own (OR39,
   * #861). Printed beside a start/sit he is in; never changes the call.
   */
  roleGrowth?: RoleGrowth | null;
}

/** A role opened by a teammate's absence (see LineupPlayer.roleGrowth). */
export interface RoleGrowth {
  /** The teammate who is out. */
  lead: string;
  /** His tag now ("on IR", "Out"). */
  leadStatus: string;
  /** The last week the teammate scored. */
  leadLastWeek: number;
  /** His last ROLE_GROWTH_GAMES games for this roster, in week order, and his points in each (league scoring). */
  weeks: number[];
  points: number[];
  /** His scoring games before them (the season rate counts them too). */
  gamesBefore: number;
  /** His season rate for this roster (points a game, league scoring). */
  rate: number;
}

/** A sample split by a returning teammate (see LineupPlayer.roleShift). */
export interface RoleShift {
  /** The teammate who is back this week. */
  lead: string;
  /**
   * Set when the lead is Questionable: his inactives time ("Thu 5:45 PM").
   * The hold is then conditional, never "he is back" (design-qa on #329).
   */
  leadQuestionableBy: string | null;
  /** His games (on this roster) while the lead was out; dropped from `ppg`. */
  fillInGames: number;
  /** His full sample before the split. */
  gamesAll: number;
  rawAll: number;
}

/**
 * A bench player whose full-season rate would have cleared the swap bar,
 * held because that rate came while a starter ahead of him was out.
 */
export interface RoleHold {
  slot: string;
  starter: LineupPlayer;
  bench: LineupPlayer;
}

/** The cut a full roster's add needs (#837): the first player in the shared drop order (dropCandidates, with the
 *  inputs Coach's me.drop_candidates reads) who is outside this week's lineup and worth less than the add. */
export type LineupDrop = {
  id: string;
  name: string;
  /** The drop order's reason: wontScoreLine for a player who will not score, else his value against the add's. */
  why: string;
  value: number | null;
  addValue: number | null;
};
/** A free agent a full roster passed over: no player you can cut is worth less than him. */
export type FullRosterPass = {
  name: string;
  points: number | null;
  addValue: number | null;
  /** The lowest-value player you could have cut, worth more than the add (null: nobody can be cut). */
  cheapest: { name: string; value: number } | null;
  /** Players over the roster limit already: one cut frees no spot, so no add is a move Sleeper accepts. */
  overBy?: number;
};

/**
 * Two trade values printed side by side with enough decimals that the printed numbers differ in the
 * same direction as the real ones (design-qa round 3 on #939: "Dowdle (12.7) is worth more than
 * Pacheco (12.7)" for 12.731 and 12.651). One decimal, then two; equal at two prints both the same.
 */
export function valuePair(a: number, b: number): [string, string] {
  for (const d of [1, 2]) {
    const sa = a.toFixed(d);
    const sb = b.toFixed(d);
    if (sa !== sb) return [sa, sb];
  }
  return [a.toFixed(2), b.toFixed(2)];
}

/** A hole the full roster cannot fill: who is out (null for an empty slot), the slot, and the pass that explains it. */
export type FullRosterHold = { kind: "cant_play" | "bye" | "empty"; slot: string; starter: LineupPlayer | null; pos: string; pass: FullRosterPass };

export type FixKind = "cant_play" | "bye" | "empty" | "game_time";
export interface StrategistFix {
  kind: FixKind;
  slot: string;
  starter: LineupPlayer | null;
  /** The best healthy, unlocked bench player who fits the slot, if any. */
  replacement: LineupPlayer | null;
  /**
   * Set when `replacement` does not take this slot himself: `player`, a healthy starter in the `from` slot
   * (a flex), moves here and the replacement starts in the spot he left (#1041: "If Bijan Robinson is ruled
   * out, start DJ Herman" at 0.7 a game, with Rashee Rice on the bench and two backs in FLEX). Every line
   * names both steps (slideTail in panel.ts).
   */
  slide?: { player: LineupPlayer; from: string } | null;
  /** When this fix stops being possible. */
  lock: Date | null;
  /** Game-time decisions: when the inactives come out (CT label). */
  inactives?: { at: Date; label: string };
  /**
   * Game-time only: the fallback plays before the inactives come out AND is
   * the better bet on one measure (earlyCall). Red team 2026-11-28: never tell
   * a user to keep a Questionable 4.6-a-game starter over a healthy
   * 8.2-a-game fallback.
   */
  startFallback?: boolean;
  /**
   * Game-time only: the starter clearly outscores the fallback (isStudKeep),
   * so "keep him in" is not a real call: the look-back never grades it (OR18, #316).
   * The email still prints the early hold with both numbers (earlyHoldLine).
   */
  studKeep?: boolean;
  /**
   * Game-time only, the fallback kicks off before the starter's inactives:
   * the call is made now, before the news, on expectedPts (else the shrunk
   * rate) on both sides, the starter's counted at PLAY_RATE. `start` is
   * startFallback. Design-qa on #468: the fallback used to compare season
   * rates while the bench was ranked on projections.
   */
  earlyCall?: {
    starter: number; starterIfPlays: number; fallback: number; playRate: number; start: boolean; basis: "projection" | "rate";
    /** The next bench fit when he is within SWAP_GAP_PTS of the fallback on the same measure, so a switch between them is explained. */
    runnerUp?: { name: string; value: number; raw: number | null } | null;
    /**
     * Rate basis only: the fallback has fewer than MIN_GAMES games to measure (a backup whose games
     * while the starter ahead of him was out are dropped, OR19), so his shrunk rate cannot bench the
     * starter. The count is printed in the reason. Scenario matrix, Dec 12 snapshot: 777. started
     * Emmett Johnson (1 game beside Walker, 6.3 points) over Rico Dowdle on a shrunk 9.7.
     */
    thinFallbackGames?: number | null;
  } | null;
  /**
   * No bench fit: the best free agent who fits the slot and plays after the
   * clock (now, or the inactives for a game-time call), from the same
   * value-ranked pool as the brief's "Worth claiming" (waiver-pool.ts).
   */
  freeAgent?: FreeAgentPick | null;
  /**
   * Set when this fix needs a free agent, the pool WAS read and nobody cleared the role floor: the position
   * that was checked. Copy says "no free-agent RB has a role", never a nameless "a free agent" (#460). A pool
   * that failed to load leaves it null (that logs `[game-day:free-agents]` and opens an incident).
   */
  faNone?: { pos: string; full?: FullRosterPass } | null;
  /** A free agent this week's projection favored, passed over because the roster is full and no drop is worth less than him (#837). */
  faPassed?: (FullRosterPass & { benchName: string; benchPoints: number }) | null;
  /** The brief's claim fits this slot but is not the pickup, and why (claim card and fix never disagree in silence). */
  claimSkip?: ClaimSkip | null;
}

export interface FreeAgentPick {
  id: string;
  name: string;
  pos: Position;
  team: string;
  /** His game: the pickup must be in the lineup by then. */
  kickoff: Date;
  /** Why him, in a few words: "Saquon Barkley's backup", "21.8 last week", "DAL's starting RB". */
  reason: string;
  /** His spot on the team's depth chart (1 = starter), when Sleeper lists one: prints as "(NYG RB2)". */
  depth?: number | null;
  /** He is the add the last brief's "Worth claiming" named for this league (pinned claim). */
  fromClaim?: boolean;
  /** The projection he was ranked on (his own, or the Out starter's he steps in for); null when unknown. */
  points?: number | null;
  /** `points` is this ruled-out starter's projection, the job he steps into (Sleeper has none for him). */
  pointsFrom?: string | null;
  /** Named over a healthy bench fit: the bench player and both projections (holeFill, SWAP_GAP_PTS). */
  overBench?: { name: string; points: number; faPoints: number; faPointsFrom?: string | null } | null;
  /**
   * The player he replaces on a full roster (#837): the first lineup-safe drop in THE drop order
   * (`dropCandidates` / `compareDrops`) worth less than him (OR16). Null when a spot is open.
   */
  drop?: LineupDrop | null;
}

/** The brief's claim add fits a hole but is not its pick, and why ("is listed Out"). */
export interface ClaimSkip {
  name: string;
  why: string;
}

/** An unrostered player in this league, best first (loadWaiverPool). */
export interface FreeAgentCandidate {
  id: string;
  name: string;
  position: Position | null;
  team: string | null;
  injury: string | null;
  status?: string | null;
  /** Sleeper depth chart slot (1 = starter). */
  depthOrder?: number | null;
  /** His team's ruled-out starter at his position, when he is next up (waiver-pool.ts). */
  startsFor?: { id: string; name: string; injury: string } | null;
}

export interface MoneyballSwap {
  slot: string;
  starter: LineupPlayer;
  bench: LineupPlayer;
  /**
   * With basis "projection": chance the bench player outscores the starter
   * this week (calibrated, PROBIT_SCALE). With basis "rate": chance his true
   * scoring rate is the higher one (normal approximation, no projection).
   */
  p_higher: number;
  basis?: "projection" | "rate";
  lock: Date;
}

/**
 * A start/sit the engine compared and held: Sleeper projects the bench player
 * ahead of an unlocked starter, but by less than the swap bar (or only if a
 * Questionable bench player plays). Printed with both numbers so a close call
 * is never silent (Isaiah, 2026-12-06, 12 Man.: Barkley sat at FLEX, Sleeper
 * had him above Cameron and Fields, and nothing said a comparison was made).
 */
export interface CloseCall {
  slot: string;
  starter: LineupPlayer;
  bench: LineupPlayer;
  /** expectedPts for each side; the bench number is "if he plays" when playRate < 1. */
  benchExp: number;
  starterExp: number;
  /** PLAY_RATE for the bench player's tag (1 when he has none). */
  playRate: number;
  /** The bench player's points counted at playRate: the number the engine compared. */
  benchCounted: number;
  /** Chance the bench player outscores the starter, on benchCounted (calibrated, PROBIT_SCALE). */
  p_higher: number;
  lock: Date;
}
/** At most this many close calls per league, the largest edges first. */
export const MAX_CLOSE_CALLS = 2;

/** One start/sit comparison: the bench player's expected edge over the starter. */
export interface SwapEdge {
  basis: "projection" | "rate";
  /** Expected points this week (projection basis) or shrunk points a game (rate basis). */
  bench: number;
  starter: number;
  p_higher: number;
  /** True when the edge clears the swap bar (SWAP_GAP_PTS, or SWAP_Z on the rate path). */
  clears: boolean;
}

/**
 * A starter facing one of the stingiest defenses at his position (league
 * scoring, this season). `alt` is a healthy bench fit who scores at least as
 * much per game and faces a softer defense; null means no better play.
 */
export interface MatchupCall {
  slot: string;
  starter: LineupPlayer;
  def: DefenseRead;
  alt: LineupPlayer | null;
  altDef: DefenseRead | null;
  lock: Date | null;
}

export interface SwingGame {
  opponent: string;
  /** 0..1 */
  win_pct: number;
  playoff_now: number;
  playoff_if_win: number;
  playoff_if_loss: number;
}

/** A starter in a game that has not kicked off, for root for / root against. */
export interface RootPlayer {
  id: string;
  name: string;
  team: string;
  kickoff: Kickoff;
}

/** This week's head-to-head in one league, for the "your games" rows. */
export interface WeekGame {
  /** This game against the clock (`leagueGameClock`); `stakesLine` with `live` reads it (#979). */
  clock?: GameClock;
  myTeam: string;
  myRecord: string;
  /** "Team name (handle)", never a roster number. */
  opponent: string;
  oppRecord: string;
  /** Sleeper roster ids of the two sides, so a saved game line can be scored against final points (#536). */
  rosterId?: number;
  oppRosterId?: number;
  /** Null when the simulator declined (too few scored weeks). */
  win_pct: number | null;
  playoff_now: number | null;
  playoff_if_win: number | null;
  playoff_if_loss: number | null;
  /** Team points per game this season (weeks before this one); null with none scored. */
  myPpg: number | null;
  oppPpg: number | null;
  /** The league also plays everyone against the weekly median. */
  medianGame: boolean;
  /** Earlier meetings this season (weeks before this one), oldest first. */
  h2h: Array<{ week: number; mine: number; theirs: number }>;
  /** Fantasy playoff game (bracket state), when this week is a playoff week. */
  playoff?: {
    kind: "alive" | "consolation";
    round: number;
    final: boolean;
    placement?: number | null;
    /** Title odds off the live bracket (loadPlayoffOdds, title_odds@v3), title-path games only; null when the sim declined. */
    odds?: PlayoffTeamOdds | null;
    /**
     * This week's two lineups as set against Sleeper's projections
     * (lineupGameRead, matchup_win_odds@v3, registered and not printed).
     * Title-path games with projections only. The printed game chance is by
     * season strength; this names the starters it does not count.
     */
    lineups?: LineupGameRead | null;
  } | null;
  /** Unplayed starters on each side. */
  mine: RootPlayer[];
  theirs: RootPlayer[];
}

export interface LeagueLineup {
  leagueId: string;
  leagueName: string;
  fixes: StrategistFix[];
  swaps: MoneyballSwap[];
  /** True when Sleeper's projections for this week were read (start/sit uses PROJ_BLEND). */
  projected?: boolean;
  /** Swaps the raw rate asked for, held because the rate came while a teammate ahead was out. */
  roleHolds?: RoleHold[];
  /**
   * A hole (an empty slot, or a starter out or on bye) with no bench fit, on a full roster where no player
   * you can cut is worth less than the free agent: a hold with its reason, never a change (design-qa round 3
   * on #939: "Make 1 change ... but your roster is full" counted in "3 lineup changes" with a Fix button).
   */
  fullHolds?: FullRosterHold[];
  /** Start/sits compared and held under the swap bar, with both numbers (closeCallsFor). */
  closeCalls?: CloseCall[];
  /** Starters facing a bottom-3 defense at their position (league scoring). */
  matchups: MatchupCall[];
  /** The kept starter with the softest matchup, when it sits in the generous half of the league. */
  bestMatchup?: { starter: LineupPlayer; def: DefenseRead } | null;
  /** Unlocked skill starters the Moneyballer compared and left alone. */
  checkedSlots: number;
  /** Sleeper auto-sub is on (canonical: readAutoSubPolicy). */
  autoSub?: boolean;
  /** False when the NFL schedule did not load, so byes and kickoffs are unknown. */
  scheduleKnown?: boolean;
  /** Empty slots whose bench fits have all kicked off: too late to fill. */
  missedSlots?: string[];
  /**
   * Starters who can't play (Out, IR, suspended, off a roster) whose game has
   * kicked off: Sleeper has locked them in, so the slot is too late to change.
   * `why` is the CANT_PLAY phrase ("Out", "on IR").
   */
  lockedOut?: Array<{ slot: string; name: string; why: string }>;
  /** Every starter's game has kicked off (or he has no game): Sleeper has locked the lineup. */
  allKickedOff?: boolean;
  /** This league's game against the clock, with Sleeper's points once it has some (`leagueGameClock`, #979). */
  clock?: GameClock;
  swing: SwingGame | null;
  game: WeekGame | null;
  /** Earliest time any fix or swap in this league locks. */
  lock: Date | null;
  /**
   * Every player on this roster (starters, bench, IR, taxi) by name. The scope for short names (#530): a line
   * says "Williams" only when no other player here is a Williams (`shortNamer`, src/lib/players/short-name.ts).
   */
  rosterNames?: string[];
  /** Full roster only: THE drop order (dropCandidates, Coach's inputs) gated on the best free agent by value (#837). */
  dropOrder?: { against: { name: string; value: number }; names: string[] };
  /** The starting lineup as read at send time, slot by slot (null id = empty slot). Saved with the emailed calls. */
  startersAtSend?: Array<{ slot: string; id: string | null; name: string | null; injury?: string | null; offRoster?: string | null }>;
  /**
   * The bench as read now (not starting, not IR or taxi), each healthy skill
   * player with his points a game and the engine's read against the weakest
   * unlocked starter he fits: `clears` is true only when the gap reaches the
   * swap bar (SWAP_Z). Coach reads it so a bench player is never called a
   * starter (Isaiah 2026-12-06, 12 Man.: Coach said Barkley "is starting at
   * RB" while Sleeper had him on the bench behind Ollie Gordon II).
   */
  benchAtSend?: Array<{ id: string; name: string; pos: Position | null; injury: string | null; offRoster: string | null; /** Healthy, on a game this week and not yet locked: he could be started. */ playable?: boolean; ppg: number | null; proj?: number | null; games: number; /** The engine's expected points this week (expectedPts). */ exp?: number | null; vs: { slot: string; starter: string; starterPpg: number | null; starterGames?: number; /** Shrunk rate, the number expectedPts blends. */ starterRate?: number | null; starterProj?: number | null; starterExp?: number | null; clears: boolean } | null; /** Shrunk rate, the number expectedPts blends. */ rate?: number | null }>;
  /** Bracket state when this is a fantasy playoff week (null in the regular season). */
  playoffWeek?: PlayoffStatus | null;
  /** When the read was made; times on another day print with the weekday. */
  asOf: Date;
}

/** Sleeper's playoff_round_type: 0 one week a round, 1 a two-week final, 2 two weeks a round. */
const weekDecidesRound = (roundType: number, final: boolean) => roundType === 0 || (roundType === 1 && !final);

export interface LineupPanel {
  week: number;
  leagues: LeagueLineup[];
  /**
   * Leagues skipped, with why (best ball, no lineup found). `settled` marks a
   * league with nothing to set this week by design (best ball, a playoff bye,
   * out of the playoffs, season won), as opposed to a read that failed.
   */
  skipped: Array<{ leagueName: string; reason: string; settled?: boolean }>;
}

/**
 * True when no league has a lineup to read and every league is settled by
 * design (best ball, bye, out, champion). Common by playoff week 16: the
 * Game Day send skips this user cleanly instead of tripping the content lint.
 */
export function nothingToSet(p: LineupPanel): boolean {
  return p.leagues.length === 0 && p.skipped.length > 0 && p.skipped.every((s) => s.settled);
}

// ---------- helpers ----------

/** Shrink a raw scoring rate toward the position mean (normal-normal). */
export function shrinkPpg(pos: string, games: number, raw: number): PpgRead | null {
  const prior = PPG_PRIOR[pos as keyof typeof PPG_PRIOR];
  if (!prior || games < 1) return null;
  const shrunk = (games * raw + prior.k * prior.mean) / (games + prior.k);
  return { games, raw, shrunk, var: (prior.sd * prior.sd) / (games + prior.k) };
}

export { normCdf } from "@/lib/strategy/verdict/norm-cdf";
import { normCdf } from "@/lib/strategy/verdict/norm-cdf";

/**
 * Expected points this week: PROJ_BLEND of Sleeper's projection plus the rest
 * of the shrunk season rate. Under MIN_GAMES on this roster (a pickup, a
 * rookie), the projection alone: the backtest scores projection alone 61.9%,
 * level with the blend, and the season rate cannot be read at all. 12 Man.,
 * 2026-12-06: Josh Cameron (1 game) and Malachi Fields (0) were never
 * compared with Barkley because neither had a rate.
 */
export function expectedPts(p: { ppg: PpgRead | null; proj?: number | null }): number | null {
  if (p.proj == null || !Number.isFinite(p.proj)) return null;
  if (!p.ppg || p.ppg.games < MIN_GAMES) return p.proj;
  return PROJ_BLEND * p.proj + (1 - PROJ_BLEND) * p.ppg.shrunk;
}

/**
 * THE start/sit comparison. Both projected: expectedPts on each side, a
 * calibrated chance and the SWAP_GAP_PTS bar. Otherwise the season-rate z
 * (swapZ, SWAP_Z), null when either lacks MIN_GAMES.
 */
export function swapEdge(
  starter: { pos: string | null; ppg: PpgRead | null; proj?: number | null },
  bench: { pos: string | null; ppg: PpgRead | null; proj?: number | null },
): SwapEdge | null {
  const es = expectedPts(starter), eb = expectedPts(bench);
  if (es != null && eb != null) {
    const scale = starter.pos === "QB" || bench.pos === "QB" ? PROBIT_SCALE.QB : PROBIT_SCALE.FLEX;
    return { basis: "projection", bench: eb, starter: es, p_higher: normCdf((eb - es) / scale), clears: eb - es >= SWAP_GAP_PTS };
  }
  const z = swapZ(starter.ppg, bench.ppg);
  if (z == null) return null;
  return { basis: "rate", bench: bench.ppg!.shrunk, starter: starter.ppg!.shrunk, p_higher: normCdf(z), clears: z >= SWAP_Z };
}

/**
 * THE close-call read. A pair qualifies when both players carry Sleeper's
 * projection (the projection basis of swapEdge), neither game has started,
 * the bench player is healthy or only Questionable, his expected points and
 * Sleeper's projection both beat the starter's, and the swap still did not clear: the gap is under
 * SWAP_GAP_PTS, or it clears only if a Questionable player plays (his points
 * counted at PLAY_RATE fall short). One call per starter and per bench
 * player, the largest edge first, at most MAX_CLOSE_CALLS.
 */
export function closeCallsFor(args: {
  starters: Array<{ slot: string; p: LineupPlayer }>;
  bench: LineupPlayer[];
  fits: (slot: string, p: LineupPlayer) => boolean;
}): CloseCall[] {
  const ready = (p: LineupPlayer) => !p.offRoster && !p.bye && !p.locked && !!p.kickoff;
  const cands: CloseCall[] = [];
  for (const s of args.starters) {
    if (!s.p.pos || !SKILL.has(s.p.pos) || !ready(s.p) || s.p.injury) continue;
    for (const b of args.bench) {
      if (!b.pos || !ready(b) || !args.fits(s.slot, b)) continue;
      if (b.injury && b.injury !== "Questionable") continue;
      const e = swapEdge(s.p, b);
      // Ahead on both numbers: our expected points and Sleeper's own projection.
      if (!e || e.basis !== "projection" || e.bench <= e.starter || (b.proj ?? 0) <= (s.p.proj ?? 0)) continue;
      const playRate = PLAY_RATE[b.injury ?? ""] ?? 1;
      const counted = e.bench * playRate;
      if (counted - e.starter >= SWAP_GAP_PTS) continue; // a real move: the swap path names it
      const scale = s.p.pos === "QB" || b.pos === "QB" ? PROBIT_SCALE.QB : PROBIT_SCALE.FLEX;
      cands.push({
        slot: s.slot, starter: s.p, bench: b, benchExp: e.bench, starterExp: e.starter, playRate, benchCounted: counted,
        p_higher: normCdf((counted - e.starter) / scale), lock: new Date(Math.min(s.p.kickoff!.at.getTime(), b.kickoff!.at.getTime())),
      });
    }
  }
  cands.sort((x, y) => (y.benchExp - y.starterExp) - (x.benchExp - x.starterExp));
  const out: CloseCall[] = [];
  const slotUsed = new Set<string>(), benchUsed = new Set<string>();
  for (const c of cands) {
    const key = `${c.slot}:${c.starter.id}`;
    if (slotUsed.has(key) || benchUsed.has(c.bench.id)) continue;
    slotUsed.add(key);
    benchUsed.add(c.bench.id);
    out.push(c);
    if (out.length >= MAX_CLOSE_CALLS) break;
  }
  return out;
}

/**
 * A game-time call made before the news (the fallback kicks off before the
 * starter's inactives). One measure on both sides, the one bestFor ranks the
 * bench on: expectedPts, else the shrunk rate (role-adjusted when a lead back
 * is back). The starter's points count at PLAY_RATE for his tag. Start the
 * fallback when it is worth more. With no read on either side, Doubtful
 * still starts the fallback and Questionable keeps the starter.
 */
export function earlyCallFor(
  starter: { injury: string | null; ppg: PpgRead | null; proj?: number | null },
  fallback: { ppg: PpgRead | null; proj?: number | null },
): NonNullable<StrategistFix["earlyCall"]> {
  const playRate = PLAY_RATE[starter.injury ?? ""] ?? 1;
  const es = expectedPts(starter), ef = expectedPts(fallback);
  const s = es ?? starter.ppg?.shrunk ?? null, f = ef ?? fallback.ppg?.shrunk ?? null;
  const basis = es != null || ef != null ? "projection" : "rate";
  if (s == null || f == null) return { starter: s ?? 0, starterIfPlays: (s ?? 0) * playRate, fallback: f ?? 0, playRate, basis, start: starter.injury === "Doubtful" };
  // A fallback with too few games to measure, and no projection, never benches the starter on his shrunk rate alone.
  const thin = ef == null && (fallback.ppg?.games ?? 0) < MIN_GAMES;
  if (thin) return { starter: s, starterIfPlays: s * playRate, fallback: f, playRate, basis, start: starter.injury === "Doubtful", thinFallbackGames: fallback.ppg?.games ?? 0 };
  return { starter: s, starterIfPlays: s * playRate, fallback: f, playRate, basis, start: f > s * playRate };
}

/** z of bench over starter on shrunk rates; null when either lacks MIN_GAMES. */
export function swapZ(starter: PpgRead | null, bench: PpgRead | null): number | null {
  if (!starter || !bench || starter.games < MIN_GAMES || bench.games < MIN_GAMES) return null;
  return (bench.shrunk - starter.shrunk) / Math.sqrt(bench.var + starter.var);
}

/**
 * A keep-your-stud call (OR18, #316): the starter clearly outscores his
 * fallback, by the same bar a swap must clear the other way (SWAP_Z combined
 * standard errors on shrunk rates). "Keep Jaxon Smith-Njigba in" proves
 * nothing, so the game-day email names only the fallback and the look-back
 * neither grades nor lists it. Unknown (under MIN_GAMES either side) is not
 * a stud: the call stays.
 */
export function isStudKeep(starter: PpgRead | null, fallback: PpgRead | null): boolean {
  const z = swapZ(starter, fallback);
  return z != null && z <= -SWAP_Z;
}

function pointsMap(row: SleeperMatchup | undefined): Record<string, number> {
  const raw = (row as Record<string, unknown> | undefined)?.players_points;
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  return out;
}

/**
 * This season's games for a player on this roster: weeks before `week`
 * where he was on the roster and scored nonzero (a zero is a bye or a
 * DNP, which says nothing about his rate).
 */
export function seasonPpg(
  matchupsByWeek: Record<number, SleeperMatchup[]>,
  rosterId: number,
  playerId: string,
  week: number,
): { games: number; raw: number; weeks: number[]; points: number[] } {
  let total = 0;
  const weeks: number[] = [];
  const points: number[] = [];
  for (const [wk, rows] of Object.entries(matchupsByWeek)) {
    if (Number(wk) >= week) continue;
    const row = rows.find((r) => r.roster_id === rosterId);
    if (!row || !(row.players ?? []).includes(playerId)) continue;
    const pts = pointsMap(row)[playerId];
    if (pts == null || pts === 0) continue;
    total += pts;
    weeks.push(Number(wk));
    points.push(pts);
  }
  const games = weeks.length;
  return { games, raw: games > 0 ? total / games : 0, weeks, points };
}

/**
 * Every rostered player's points by week across ALL rosters in the league
 * (league scoring), before `week`. A 0 for a rostered player means he did
 * not score that week; a missing week means nobody rostered him.
 */
export function leagueWeekPoints(
  matchupsByWeek: Record<number, SleeperMatchup[]>,
  week: number,
): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  for (const [wk, rows] of Object.entries(matchupsByWeek)) {
    const w = Number(wk);
    if (w >= week) continue;
    for (const row of rows) {
      const pts = pointsMap(row);
      for (const id of row.players ?? []) {
        if (isEmpty(id)) continue;
        const m = out.get(id) ?? new Map<number, number>();
        m.set(w, pts[id] ?? 0);
        out.set(id, m);
      }
    }
  }
  return out;
}

const depthOrder = (p: SleeperPlayer | undefined): number | null => {
  const v = (p as Record<string, unknown> | undefined)?.depth_chart_order;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};

/** Positions with one lead job that a backup inherits when the starter is out. WR is left out: three receivers
 * start, so one missing does not hand a backup the lead role, and Sleeper's WR depth order is per slot
 * (LWR / RWR / SWR), so "ahead on the depth chart" says little (design-qa on #329: Jeudy over Bond). */
export const ROLE_POSITIONS = new Set(["QB", "RB", "TE"]);

/**
 * Role check (Isaiah, 2026-12-02): a backup's points while the starter ahead
 * of him is out do not carry over once that starter is back. For a QB, RB or
 * TE on `team` with games in `weeks`, find the teammate at his position who
 * (a) is the STARTER: first on Sleeper's depth chart while the player is not
 * (when either depth is unknown: an established scorer, MIN_GAMES scoring
 * games at a rate no lower than the player's), (b) can play this week (no Out
 * / IR / PUP / suspended / Doubtful tag, on an active roster; Questionable
 * counts, and the caller says so), and (c) missed at least one of the
 * player's games: rostered in this league that week and scored 0 while the
 * player scored. A 0 is read as "did not play"; for a starting QB, RB or TE
 * a true 0.0 game is rare, and (a) keeps deep backups (who score 0 while
 * active) from counting as the lead (design-qa on #329: Kaytron Allen read as
 * DJ Herman's lead). Returns the lead and the weeks to drop, or null.
 */
export function returningLead(args: {
  playerId: string;
  pos: string;
  team: string;
  weeks: number[];
  rawAll: number;
  players: Map<string, SleeperPlayer>;
  leaguePoints: Map<string, Map<number, number>>;
  /** Teams with a game this week; a lead whose team is idle is not "back". */
  playsThisWeek: (team: string) => boolean;
}): { lead: { id: string; name: string; injury: string | null }; dropWeeks: number[] } | null {
  if (!ROLE_POSITIONS.has(args.pos) || !args.weeks.length || !args.playsThisWeek(args.team)) return null;
  const me = args.players.get(args.playerId);
  const myDepth = depthOrder(me);
  let best: { id: string; name: string; injury: string | null; dropWeeks: number[] } | null = null;
  for (const [id, byWeek] of args.leaguePoints) {
    if (id === args.playerId) continue;
    const p = args.players.get(id);
    if (!p) continue;
    const r = p as Record<string, unknown>;
    if (r.team !== args.team || playerPosition(p) !== args.pos) continue;
    const inj = (r.injury_status as string | null | undefined) || null;
    if (inj && (CANT_PLAY[inj] || inj === "Doubtful")) continue;
    if (typeof r.status === "string" && r.status !== "Active") continue;
    const dropWeeks = args.weeks.filter((w) => byWeek.get(w) === 0);
    if (!dropWeeks.length) continue;
    const theirDepth = depthOrder(p);
    const played = [...byWeek.values()].filter((v) => v > 0);
    const established = played.length >= MIN_GAMES && played.reduce((a, b) => a + b, 0) / played.length >= args.rawAll;
    const starter = myDepth != null && theirDepth != null ? theirDepth === 1 && myDepth > 1 : established;
    if (!starter) continue;
    if (!best || dropWeeks.length > best.dropWeeks.length) best = { id, name: playerName(id, p) ?? id, injury: inj, dropWeeks };
  }
  return best ? { lead: { id: best.id, name: best.name, injury: best.injury }, dropWeeks: best.dropWeeks } : null;
}

/** The recent games a role-growth read compares (#861: "the last 2 weeks"). */
export const ROLE_GROWTH_GAMES = 2;

/**
 * The role-growth read (OR39, #861; Isaiah, 2026-12-19, Imaginary Football: Tyler Allgeier had 21 and 29
 * carries since Jeremiyah Love went on IR, and the engine's number did not say it could not see that). The
 * mirror of `returningLead`, for a QB, RB or TE:
 *   (a) his last ROLE_GROWTH_GAMES scoring games for this roster are the latest weeks played, and at least
 *       as many games came before them, so his season rate mostly predates the change;
 *   (b) a teammate at his position cannot play this week (Out / IR / PUP / suspended, or off an active
 *       roster), had MIN_GAMES scoring games at a rate no lower than the player's earlier games, and has not
 *       scored since before those recent games (he is the lead whose absence opened the role);
 *   (c) the jump is big enough to matter: the season-rate share of the engine's number
 *       (1 - PROJ_BLEND with a projection, all of it without) would move by at least SWAP_GAP_PTS if his
 *       recent games replaced his season rate.
 * Returns null otherwise. A read of what the engine does not weigh, never an input to the call.
 */
export function vacatedLead(args: {
  playerId: string;
  pos: string;
  team: string;
  weeks: number[];
  points: number[];
  /** The week being set: recent games must reach the last finished week before it, give or take a bye. */
  week: number;
  projected: boolean;
  players: Map<string, SleeperPlayer>;
  leaguePoints: Map<string, Map<number, number>>;
}): RoleGrowth | null {
  const n = args.weeks.length;
  if (!ROLE_POSITIONS.has(args.pos) || n < 2 * ROLE_GROWTH_GAMES) return null;
  if (args.weeks[n - 1] < args.week - 2) return null;
  const recentW = args.weeks.slice(-ROLE_GROWTH_GAMES), recentP = args.points.slice(-ROLE_GROWTH_GAMES);
  const earlier = args.points.slice(0, -ROLE_GROWTH_GAMES);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const rate = mean(args.points), earlierRate = mean(earlier), recentRate = mean(recentP);
  const share = args.projected ? 1 - PROJ_BLEND : 1;
  if (share * (recentRate - rate) < SWAP_GAP_PTS) return null;
  let best: RoleGrowth | null = null;
  for (const [id, byWeek] of args.leaguePoints) {
    if (id === args.playerId) continue;
    const p = args.players.get(id);
    if (!p) continue;
    const r = p as Record<string, unknown>;
    if (r.team !== args.team || playerPosition(p) !== args.pos) continue;
    const inj = (r.injury_status as string | null | undefined) || null;
    const out = inj && CANT_PLAY[inj] ? CANT_PLAY[inj] : typeof r.status === "string" && r.status !== "Active" ? "off the active roster" : null;
    if (!out) continue;
    const played = [...byWeek].filter(([, v]) => v > 0);
    if (played.length < MIN_GAMES) continue;
    const last = Math.max(...played.map(([w]) => w));
    if (last >= recentW[0]) continue;
    if (mean(played.map(([, v]) => v)) < earlierRate) continue;
    if (!best || last > best.leadLastWeek) {
      best = { lead: playerName(id, p) ?? id, leadStatus: out, leadLastWeek: last, weeks: recentW, points: recentP, gamesBefore: earlier.length, rate };
    }
  }
  return best;
}

function playerName(id: string, p: SleeperPlayer | undefined): string | null {
  if (!p) return /^[A-Z]{2,3}$/.test(id) ? id : null;
  const r = p as Record<string, unknown>;
  if (r.position === "DEF") return `${String(r.first_name ?? id)} defense`.trim();
  const full = (r.full_name as string | undefined) ?? [r.first_name, r.last_name].filter(Boolean).join(" ");
  return full || null;
}

const isEmpty = (id: string | undefined | null) => !id || id === "0";

/**
 * Who plays once this league's own moves are made: the starters as set, minus the ones the moves bench, plus the
 * ones they start (a game-time fallback counts, he may play). The full-roster cut (`dropFor`) and the drop
 * analysts (`playingThisWeek`) both read it, so a card never starts a player and names him as the cut (#1042).
 */
export function playsAfterMoves(
  starterIds: Iterable<string>,
  l: { fixes: StrategistFix[]; swaps: MoneyballSwap[]; matchups?: MatchupCall[] },
): Set<string> {
  const out = new Set(starterIds);
  const start: string[] = [];
  for (const f of l.fixes) {
    if (f.starter && (f.kind === "game_time" ? f.startFallback : f.replacement || f.freeAgent)) out.delete(f.starter.id);
    if (f.replacement) start.push(f.replacement.id);
    if (f.freeAgent) start.push(f.freeAgent.id);
  }
  for (const sw of l.swaps) {
    out.delete(sw.starter.id);
    start.push(sw.bench.id);
  }
  for (const m of l.matchups ?? []) {
    if (!m.alt) continue;
    out.delete(m.starter.id);
    start.push(m.alt.id);
  }
  // Added last: a starter a swap benches can still be the fallback for a game-time call.
  for (const id of start) out.add(id);
  return out;
}

// ---------- the build ----------

export interface LineupLeagueInput {
  league: SleeperLeague;
  rosters: SleeperRoster[];
  users: SleeperLeagueUser[];
  matchupsByWeek: Record<number, SleeperMatchup[]>;
}

export function buildLeagueLineup(args: {
  input: LineupLeagueInput;
  sleeperUserId: string;
  week: number;
  schedule: WeekSchedule;
  players: Map<string, SleeperPlayer>;
  now: Date;
  playoffWeekStart: number;
  playoffTeams: number;
  medianGame: boolean;
  seed?: number;
  /**
   * Bracket state in a fantasy playoff week (playoffStatus canonical). The
   * lineup read runs for any roster with a game; the opponent comes from the
   * bracket, never from the regular-season matchup ids.
   */
  playoff?: PlayoffStatus | null;
  /**
   * This roster's odds off the live bracket (teamPlayoffOdds over
   * loadPlayoffOdds, the brief's read): title chance and this week's
   * title-path game chance. Null or absent: no odds are printed.
   */
  playoffOdds?: PlayoffTeamOdds | null;
  /** This league's unrostered pool, best first (loadWaiverPool). Absent: no free agent is named. */
  freeAgents?: FreeAgentCandidate[];
  /** Sleeper weekly stats for finished weeks, scored for this league (fetchWeekPoints): free agents' recent production. */
  statsByWeek?: Map<number, Map<string, number>>;
  /** Sleeper's projections for this week, scored for this league (fetchWeekProjections). Absent or empty: season rate only. */
  projections?: Map<string, number>;
  /** The last brief's claim adds in this league (ids): a hole one of them fits names him first. */
  claimAdds?: string[];
  /** The scoring value seam (`pricedPool.playerValuesById`): the drop gate on a full roster (#837). Absent: a full roster names no free agent. */
  playerValue?: (id: string) => number | undefined;
  /** The drop order's inputs Coach and the brief pass (#837 round 2): Sleeper's projections for the coming
   *  weeks (loadProjectedReader) and the canonical starter needs (getHardStarterReqs). */
  projectedOf?: (id: string) => ProjectedWeeks | null;
  starterReqs?: Partial<Record<Position, number>>;
}): LeagueLineup | { skip: string; settled?: boolean } {
  const { league, rosters, users, matchupsByWeek } = args.input;
  const settings = (league.settings ?? {}) as Record<string, unknown>;
  if (settings.best_ball === 1) return { skip: "best ball sets itself", settled: true };
  const mine = rosters.find((r) => isRosterOwnedBy(r, args.sleeperUserId));
  if (!mine) return { skip: "no roster of yours" };
  const inPlayoffs = args.week >= args.playoffWeekStart;
  if (inPlayoffs) {
    const k = args.playoff?.kind;
    if (k === "eliminated") {
      // Out of the bracket: no lineup, but dynasty and keeper teams have next season's sells,
      // which the brief names with the date trades reopen (eliminatedRead, #265).
      const type = (settings as { type?: unknown }).type;
      const carries = type === 1 || type === 2;
      return { skip: carries ? `out of the playoffs; the offseason read is in the brief on ${nextBriefDayLabel(args.now)}` : "out of the playoffs; the season is over", settled: true };
    }
    if (k === "champion") return { skip: "season won", settled: true };
    if (k === "bye") {
      const nx = args.playoff?.next;
      const title = playoffOddsSentence(args.playoffOdds ? { ...args.playoffOdds, game_win_pct: null } : null);
      const odds = title ? `; ${title.charAt(0).toLowerCase()}${title.slice(1, -1)}` : "";
      return { skip: `${nx ? `playoff bye; your ${nx.final ? "title game" : `round ${nx.round} game`} is week ${nx.week}` : "playoff bye this week"}${odds}`, settled: true };
    }
  }
  const row = (matchupsByWeek[args.week] ?? []).find((r) => r.roster_id === mine.roster_id);
  const starters = row?.starters ?? (mine.starters as string[] | undefined) ?? [];
  const slots = ((league.roster_positions ?? []) as string[]).filter((s) => s !== "BN" && s !== "TAXI" && s !== "IR");
  if (starters.length === 0 || slots.length === 0) return { skip: "no lineup this week" };
  const rosterIds = (row?.players ?? (mine.players as string[] | undefined) ?? []).filter((id) => !isEmpty(id));
  // A roster with no players is not a team in play (a chopped guillotine
  // team, or a league whose draft never ran). Naming 15 free agents to "fill
  // the empty QB" there is noise (ad funnel audit 2026-12-04, thomas798354,
  // an 18-team guillotine league at 0-0 in week 13).
  if (rosterIds.length === 0) return { skip: "no players on this roster", settled: true };
  const reserve = new Set([...((mine.reserve as string[] | undefined) ?? []), ...((mine.taxi as string[] | undefined) ?? [])]);

  // A projections map with fewer than MIN_PROJECTED_ENTRIES is a failed read: season rate only.
  // A player with no entry has no projection: his pairs fall back to the season rate.
  const projections = args.projections && args.projections.size >= MIN_PROJECTED_ENTRIES ? args.projections : null;
  let lp: Map<string, Map<number, number>> | null = null;
  const leaguePoints = () => (lp ??= leagueWeekPoints(matchupsByWeek, args.week));
  const weekPoints = pointsMap(row);
  const read = (id: string): LineupPlayer | null => {
    const p = args.players.get(id);
    const name = playerName(id, p);
    if (!name) return null;
    const r = (p ?? {}) as Record<string, unknown>;
    const pos = p ? playerPosition(p) : /^[A-Z]{2,3}$/.test(id) ? "DST" : null;
    const team = (r.team as string | null | undefined) ?? (pos === "DST" ? id : null);
    const kickoff = team ? args.schedule.byTeam.get(team) ?? null : null;
    const bye = !!team && !kickoff && NFL_TEAMS.has(team) && args.schedule.byTeam.size > 0;
    const season = seasonPpg(matchupsByWeek, mine.roster_id, id, args.week);
    let s: { games: number; raw: number } = season;
    let roleShift: RoleShift | null = null;
    if (pos && SKILL.has(pos) && team) {
      const shift = returningLead({
        playerId: id, pos, team, weeks: season.weeks, rawAll: season.raw,
        players: args.players, leaguePoints: leaguePoints(), playsThisWeek: (t) => args.schedule.byTeam.has(t),
      });
      if (shift) {
        const drop = new Set(shift.dropWeeks);
        const kept = season.points.filter((_, j) => !drop.has(season.weeks[j]));
        s = { games: kept.length, raw: kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 0 };
        const leadKick = args.schedule.byTeam.get(team);
        const leadBy = shift.lead.injury === "Questionable" && leadKick
          ? inactivesLabel(new Date(leadKick.at.getTime() - INACTIVES_LEAD_MIN * 60_000), args.now).replace(/^at /, "").replace(/ at /, " ")
          : null;
        roleShift = { lead: shift.lead.name, leadQuestionableBy: leadBy, fillInGames: shift.dropWeeks.length, gamesAll: season.games, rawAll: season.raw };
      }
    }
    const roleGrowth = !roleShift && pos && team
      ? vacatedLead({ playerId: id, pos, team, weeks: season.weeks, points: season.points, week: args.week, projected: projections?.get(id) != null, players: args.players, leaguePoints: leaguePoints() })
      : null;
    const status = typeof r.status === "string" ? r.status : null;
    const locked = !!kickoff && kickoff.at.getTime() <= args.now.getTime();
    // Sleeper tags a player who leaves hurt Out too. Points this week prove he played, so he is no hole (#979: Barkley
    // scored 7.6 and read "Out and locked in"). At 0 points the tag stands: Sleeper can't say which it was.
    const played = locked && !!weekPoints[id];
    const offRoster = played || pos === "DST" || !p ? null : !team ? "not on an NFL team" : status && status !== "Active" ? "not on an active NFL roster" : null;
    return {
      id, name, pos, team: team ?? null,
      injury: played ? null : (r.injury_status as string | null | undefined) || null,
      offRoster,
      kickoff, bye,
      locked,
      ppg: pos && SKILL.has(pos) ? shrinkPpg(pos, s.games, s.raw) : null,
      proj: projections?.get(id) ?? null,
      roleShift,
      roleGrowth,
    };
  };

  const starterSet = new Set(starters.filter((s) => !isEmpty(s)));
  const bench = rosterIds
    .filter((id) => !starterSet.has(id) && !reserve.has(id))
    .map(read)
    .filter((p): p is LineupPlayer => !!p);
  const healthy = (p: LineupPlayer) => !p.injury && !p.offRoster && !p.bye && !p.locked && !!p.kickoff;
  const used = new Set<string>();
  const fits = (slot: string, p: LineupPlayer) => !!p.pos && (SLOT_ELIGIBLE[slot] ?? []).includes(p.pos);
  /** Best healthy bench fit; with `after`, a fit whose game starts after that time comes first (red team 2026-11-28). */
  // Expected points (projection blend) when this week is projected, else the shrunk rate.
  const ev = (p: LineupPlayer) => expectedPts(p) ?? p.ppg?.shrunk ?? -1;
  /** Starters this card's swaps bench: free to be a game-time fallback. Empty until the swaps are made. */
  const satDown: LineupPlayer[] = [];
  const rankFor = (slot: string, after?: Date): LineupPlayer[] => {
    const c = [...bench, ...satDown].filter((p) => healthy(p) && !used.has(p.id) && fits(slot, p));
    const late = (p: LineupPlayer) => (after && p.kickoff!.at.getTime() >= after.getTime() ? 1 : 0);
    c.sort((a, b) => late(b) - late(a) || ev(b) - ev(a) || a.kickoff!.at.getTime() - b.kickoff!.at.getTime());
    return c;
  };
  const bestFor = (slot: string, after?: Date): LineupPlayer | null => rankFor(slot, after)[0] ?? null;
  /**
   * Best free agent for a slot with no bench fit, whose game starts after
   * `after` (one pickup per player). THE hole picker (free-agent-pick.ts): the brief's empty-slot claim,
   * /home, /lineup and Coach name the same player. Only a player with a job this week qualifies (design-qa
   * on #332: Kendre Miller, no depth slot and 0 points): the ruled-out starter's own backup first, then this
   * week's projection, then recent points. Nobody qualifies: null.
   */
  const recent = recentProductionReader({ matchupsByWeek, throughWeek: args.week - 1, statsByWeek: args.statsByWeek });
  const usedFa = new Set<string>();
  /** Slots the Strategist owns: a hole, a game-time call, or a starter who slides to cover one. */
  const owned = new Set<number>();
  type SlotRead = { i: number; slot: string; p: LineupPlayer };
  type Slide = { i: number; player: LineupPlayer; from: string };
  /** Every filled slot, as set on Sleeper now. */
  const slotReads: SlotRead[] = slots.flatMap((slot, i) => {
    const p = isEmpty(starters[i]) ? null : read(starters[i]);
    return p ? [{ i, slot, p }] : [];
  });
  let claimSkip: ClaimSkip | null = null;
  // Roster room (#837): an add on a full roster names its drop, through the brief's own drop order and gate.
  const room = rosterRoom({
    myPlayerIds: (mine.players as string[] | undefined) ?? [],
    reserveIds: (mine.reserve as string[] | undefined) ?? [],
    taxiIds: (mine.taxi as string[] | undefined) ?? [],
    spots: activeRosterSpots(league.roster_positions),
  });
  let openSpots = room.open;
  const droppedIds = new Set<string>();
  /**
   * Who a cut may never be: everyone who plays after this card's own moves (`playsAfterMoves`). Null on the first
   * pass, before those moves are known: a full roster then adds nobody (`solve`, below).
   */
  let protect: Set<string> | null = null;
  /** True once a full roster needed a cut, and every player named as one or as the cheapest one in a refusal. */
  let cutAsked = false;
  const cutNamed = new Set<string>();
  /** The last free agent a full roster passed over (no drop worth less than him), for the copy. */
  let fullPass: FullRosterPass | null = null;
  let lastCheapest: { name: string; value: number } | null = null;
  const dropFor = (addId: string, addName: string, covered: LineupPlayer | null): LineupDrop | null => {
    lastCheapest = null;
    cutAsked = true;
    if (!protect) return null;
    // Without a value lookup (a caller with no priced pool) the drop order alone decides; with one, the drop
    // must be worth less than the add, and an add with no value gets no drop.
    const addValue = args.playerValue ? args.playerValue(addId) : undefined;
    if (args.playerValue && addValue == null) return null;
    // The same call Coach makes for me.drop_candidates (build-prompt.ts): the whole roster, the canonical
    // starter needs, projections and recent points. Then everyone who plays once this card's moves
    // are made, a replacement or cut already chosen, and the hurt starter the add covers are skipped, in that
    // order. A player the card benches can be cut; one it starts cannot (#1042, 12 Man.: "start Rice over
    // TeSlaa" beside "the lowest-value player you can cut, Rashee Rice", with Will Howard at 3 protected).
    const keep = new Set([...protect, ...used, ...droppedIds, ...(covered ? [covered.id] : [])]);
    const candidates = dropOrderFor(addValue);
    // A player whose game has kicked off is locked: Sleeper will not drop him, so he is never the cut or the
    // cheapest cut a refusal names (design-qa round 3 on #939: Rico Dowdle at Sun 1:30 PM CT).
    const free = candidates.filter((x) => !keep.has(x.id) && !read(x.id)?.locked);
    const c = addValue == null ? free[0] : free.find((x) => x.value < addValue);
    if (!c) {
      const cheap = free.reduce<(typeof free)[number] | null>((m, x) => (!m || x.value < m.value ? x : m), null);
      lastCheapest = cheap ? { name: cheap.name, value: cheap.value } : null;
      if (cheap) cutNamed.add(cheap.id);
      return null;
    }
    cutNamed.add(c.id);
    droppedIds.add(c.id);
    // A cut player is off the roster: no later pick (bench fallbacks, swaps, close calls) may start him.
    used.add(c.id);
    const why =
      c.lost_role || c.no_return
        ? wontScoreLine(c)
        : addValue != null
          ? (() => {
              // Both players named, so "his" never reads as the dropped player's (design-qa round 3 on #939).
              const nm = shortNamer([...[...rosterIds, ...reserve].map((id) => playerName(id, args.players.get(id))), addName]);
              const [cv, av] = valuePair(c.value, addValue);
              return `the lowest trade value you can cut: ${nm(c.name)} ${cv}, ${nm(addName)} ${av}`;
            })()
          : "first in the drop order";
    return { id: c.id, name: c.name, why, value: c.value ?? null, addValue: addValue ?? null };
  };
  /** THE drop order (dropCandidates) on Coach's inputs for me.drop_candidates; the add's value gates the won't-score tiers. */
  const dropOrderFor = (addValue: number | undefined | null) => {
    const { candidates } = dropCandidates({
      myPlayerIds: (mine.players as string[] | undefined) ?? [],
      reserveIds: (mine.reserve as string[] | undefined) ?? [],
      taxiIds: (mine.taxi as string[] | undefined) ?? [],
      starterReqs: args.starterReqs ?? {},
      facts: (id) => {
        const m = args.players.get(id) as (SleeperPlayer & { years_exp?: number | null }) | undefined;
        const name = playerName(id, m);
        if (!m || !name) return undefined;
        return { id, name, position: playerPosition(m), injury: ((m as Record<string, unknown>).injury_status as string | null | undefined) ?? null, yearsExp: m.years_exp ?? null };
      },
      valueOf: (id) => args.playerValue?.(id),
      recentOf: recent,
      projectedOf: args.projectedOf,
      addValue: addValue ?? undefined,
    });
    return candidates;
  };
  /** A full roster's drop order against its best free agent by value (the gate Coach uses with no add named), for parity checks and Coach. */
  const fullRosterDropOrder = (): LeagueLineup["dropOrder"] => {
    if (room.open > 0 || !args.playerValue || !args.freeAgents?.length) return undefined;
    let best: { name: string; value: number } | null = null;
    for (const f of args.freeAgents) {
      const v = f.team ? args.playerValue(f.id) : undefined;
      if (v != null && (!best || v > best.value)) best = { name: f.name, value: v };
    }
    if (!best) return undefined;
    return { against: best, names: dropOrderFor(best.value).map((c) => c.name) };
  };
  /** A free agent the fix did not use gives back his spot or his drop. */
  const release = (fa: FreeAgentPick) => {
    usedFa.delete(fa.id);
    if (fa.drop) {
      droppedIds.delete(fa.drop.id);
      used.delete(fa.drop.id);
    }
    else openSpots++;
  };
  const freeAgentFor = (slot: string, after: Date, starter?: LineupPlayer | null): FreeAgentPick | null => {
    const starterDepth = starter ? ((args.players.get(starter.id) as { depth_chart_order?: number | null } | undefined)?.depth_chart_order ?? null) : null;
    const pick = pickHoleFreeAgent(args.freeAgents ?? [], {
      positions: SLOT_ELIGIBLE[slot] ?? [],
      starter: starter ? { name: starter.name, team: starter.team ?? null, pos: starter.pos ?? null, depthOrder: starterDepth } : null,
      after,
      kickoffOf: (team) => args.schedule.byTeam.get(team)?.at ?? null,
      recentOf: recent,
      projectionOf: projections ? (id) => projections.get(id) ?? 0 : null,
      week: args.week,
      used: usedFa,
      prefer: args.claimAdds ?? [],
    });
    // The brief's claim fits this hole but is not the pick: say why, so the claim card and the fix never
    // name two players in silence (#476). The first claim add at a position the slot takes.
    claimSkip = null;
    if (pick?.basis !== "preferred") {
      for (const id of args.claimAdds ?? []) {
        const c = (args.freeAgents ?? []).find((x) => x.id === id);
        const meta = args.players.get(id) as (SleeperPlayer & { full_name?: string }) | undefined;
        const pos = c?.position ?? (meta ? playerPosition(meta) : null);
        const why = whyNotHolePick(c, pos, { positions: SLOT_ELIGIBLE[slot] ?? [], after, kickoffOf: (team) => args.schedule.byTeam.get(team)?.at ?? null, used: usedFa });
        // Already this week's pickup for another hole: he is in the lineup, so the claim was not passed over.
        if (why && !usedFa.has(id)) { claimSkip = { name: c?.name ?? meta?.full_name ?? id, why }; break; }
      }
    }
    fullPass = null;
    if (!pick) return null;
    usedFa.add(pick.c.id);
    // A full roster: the add needs a drop the brief would make, or he is not the move (#837).
    let drop: LineupDrop | null = null;
    // Over the limit (Dynasty Disasters, 28 of 27 on the week-14 pin): one cut leaves him still over, so an add
    // with one drop is a move Sleeper refuses. The class Isaiah hit on 2026-12-01 in 12 Man. (two drops needed).
    if (room.over_by > 0) {
      usedFa.delete(pick.c.id);
      fullPass = { name: pick.c.name, points: pick.points ?? null, addValue: args.playerValue?.(pick.c.id) ?? null, cheapest: null, overBy: room.over_by };
      return null;
    }
    if (openSpots <= 0) {
      drop = dropFor(pick.c.id, pick.c.name, starter ?? null);
      if (!drop) {
        usedFa.delete(pick.c.id);
        fullPass = { name: pick.c.name, points: pick.points ?? null, addValue: args.playerValue?.(pick.c.id) ?? null, cheapest: lastCheapest };
        return null;
      }
    } else openSpots--;
    return { drop, id: pick.c.id, name: pick.c.name, pos: pick.c.position!, team: pick.c.team!, kickoff: pick.kickoff!, reason: pick.reason, depth: pick.c.depthOrder ?? null, fromClaim: pick.basis === "preferred", points: pick.points, pointsFrom: pick.pointsFrom };
  };
  /**
   * With projections read, a player Sleeper does not project has no job this week (Kyle McCord, a backup QB, on a
   * season rate of 17): a second step is never built on his season rate alone.
   */
  const counted = (p: LineupPlayer) => !projections || expectedPts(p) != null;
  /**
   * The one-step slide (#1041): a healthy starter who fits `slot` moves there from his own slot, and the best bench
   * fit for the spot he left starts in it. `gain` is what the slide is worth to the lineup:
   *  - a hole (no `after`): the bench player's expected points, or the weakest starter's he could sit instead if
   *    that is less. That swap is there without the slide (the Moneyballer's), so the slide only saves the points
   *    of the starter it would bench.
   *  - a game-time call (`after`, read once the swaps are made): the bench player's points. Both must still be
   *    unlocked when the inactives come out.
   * Highest gain first; the weaker starter moves when two could.
   */
  const slideInto = (i: number, slot: string, lineup: SlotRead[], after?: Date): { rep: LineupPlayer; slide: Slide; gain: number } | null => {
    const open = (p: LineupPlayer) => healthy(p) && counted(p) && (!after || p.kickoff!.at.getTime() >= after.getTime());
    let best: { rep: LineupPlayer; slide: Slide; gain: number } | null = null;
    for (const s of lineup) {
      if (s.i === i || owned.has(s.i) || !open(s.p) || !fits(slot, s.p)) continue;
      const rep = rankFor(s.slot, after).find(open);
      const couldSit = rep && !after ? lineup.filter((x) => x.i !== i && !owned.has(x.i) && healthy(x.p) && fits(x.slot, rep)).map((x) => ev(x.p)) : [];
      const gain = rep ? Math.min(ev(rep), ...couldSit) : 0;
      if (!rep || gain <= 0) continue;
      if (!best || gain > best.gain || (gain === best.gain && ev(s.p) < ev(best.slide.player))) best = { rep, slide: { i: s.i, player: s.p, from: s.slot }, gain };
    }
    return best;
  };
  /**
   * Is a move worth `gain` points better than what the fix has now? Two steps need a real gain (SWAP_GAP_PTS) over a
   * bench fit; a free agent keeps the slot only when he is that much ahead (holeFill's own rule).
   */
  const beatsFix = (gain: number, f: Pick<StrategistFix, "replacement" | "freeAgent">): boolean =>
    f.replacement ? gain - Math.max(0, ev(f.replacement)) >= SWAP_GAP_PTS : f.freeAgent?.points != null ? f.freeAgent.points - gain < SWAP_GAP_PTS : true;
  /**
   * One hole, one answer (#494, Finders Keepers): the bench fit and the hole's free agent are compared on
   * this week's projection, the start/sit measure. The free agent is named over a bench fit only when he
   * is projected SWAP_GAP_PTS or more above it, so the brief's empty-slot claim (same picker) and the
   * lineup fix agree on one player for one hole.
   */
  const holeFill = (slot: string, starter?: LineupPlayer | null): { rep: LineupPlayer | null; fa: FreeAgentPick | null; skip: ClaimSkip | null; passed: StrategistFix["faPassed"] } => {
    const rep = bestFor(slot);
    // The bench fit is weighed against the add, so it is never the add's drop (#939 design-qa).
    const repHeld = !!rep && !used.has(rep.id);
    if (repHeld) used.add(rep!.id);
    const fa = freeAgentFor(slot, args.now, starter);
    if (repHeld) used.delete(rep!.id);
    const skip = claimSkip;
    // Named only when he would have beaten the bench fit (the swap gap), else the bench fit is the call anyway.
    const fp = fullPass as FullRosterPass | null;
    const repPts = rep ? expectedPts(rep) : null;
    const passed = rep && !fa && fp && fp.points != null && repPts != null && fp.points - repPts >= SWAP_GAP_PTS ? { ...fp, benchName: rep.name, benchPoints: repPts } : null;
    const faProj = fa?.points ?? null;
    const repEv = rep ? expectedPts(rep) : null;
    if (rep && fa && faProj != null && repEv != null && faProj - repEv >= SWAP_GAP_PTS) {
      return { rep: null, fa: { ...fa, overBench: { name: rep.name, points: repEv, faPoints: faProj, faPointsFrom: fa.pointsFrom ?? null } }, skip, passed: null };
    }
    if (rep) {
      if (fa) release(fa);
      used.add(rep.id);
      return { rep, fa: null, skip: null, passed };
    }
    return { rep: null, fa, skip, passed: null };
  };
  /** What the copy says when freeAgentFor named nobody: the position checked, and whether a pool was read. */
  const faMiss = (slot: string, starter?: LineupPlayer | null) =>
    args.freeAgents === undefined ? null : { pos: String(starter?.pos ?? ((SLOT_ELIGIBLE[slot] ?? []).join("/") || slot)), ...(fullPass ? { full: fullPass } : {}) };
  const minTime = (...ds: Array<Date | null | undefined>): Date | null => {
    const t = ds.filter((d): d is Date => !!d).map((d) => d.getTime());
    return t.length ? new Date(Math.min(...t)) : null;
  };

  // A hole with no bench fit needs a free agent; the next kickoff is the clock, because after it every
  // free agent in that game is locked too (design-qa on #244: a numbered move with no deadline).
  const nextKick = [...args.schedule.byTeam.values()].map((k) => k.at).filter((d) => d.getTime() > args.now.getTime()).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const defenses = buildDefenseTable({ matchupsByWeek, players: args.players, opponentsByWeek: args.schedule.opponentsByWeek, week: args.week });
  /** One pass over the lineup, with `protect` as it stands. Starts from a clean slate each time. */
  const solve = () => {
    for (const set of [used, usedFa, droppedIds, owned, cutNamed]) set.clear();
    satDown.length = 0;
    openSpots = room.open;
    cutAsked = false;
    // Strategist first: holes, then game-time decisions.
    const fixes: StrategistFix[] = [];
    const fullHolds: FullRosterHold[] = [];
    const missed: string[] = [];
    /** Each hole and its direct answer: a fix, a full roster's hold, or a slot too late to fill. */
    const holes: Array<{ i: number; slot: string; starter: LineupPlayer | null; kind: "cant_play" | "bye" | "empty"; fix?: StrategistFix; hold?: FullRosterHold; missed?: true }> = [];
    const lockedOut: Array<{ slot: string; name: string; why: string }> = [];
    const starterReads: Array<{ i: number; slot: string; p: LineupPlayer }> = [];
    slots.forEach((slot, i) => {
      const id = starters[i];
      if (isEmpty(id)) {
        owned.add(i);
        // Every bench fit has already kicked off: Sleeper has locked them, so there is no move left to ask for.
        if (!bestFor(slot) && bench.some((b) => fits(slot, b) && b.locked)) { holes.push({ i, slot, starter: null, kind: "empty", missed: true }); return; }
        const { rep, fa, skip, passed } = holeFill(slot);
        const none = !rep && !fa ? faMiss(slot) : null;
        if (none?.full) { holes.push({ i, slot, starter: null, kind: "empty", hold: { kind: "empty", slot, starter: null, pos: none.pos, pass: none.full } }); return; }
        holes.push({ i, slot, starter: null, kind: "empty", fix: { kind: "empty", slot, starter: null, replacement: rep, lock: rep ? rep.kickoff?.at ?? null : fa ? fa.kickoff : nextKick, freeAgent: fa, faNone: none, claimSkip: skip, faPassed: passed } });
        return;
      }
      const p = read(id);
      if (!p) return;
      const cant = (p.injury && CANT_PLAY[p.injury]) || p.offRoster;
      // A starter who can't play and whose game has kicked off is locked in by Sleeper: too late to change,
      // and never "already optimal" (#293, #474: 12 Man. Sunday night, Jayden Daniels and Michael Penix Jr.
      // listed Out in both QB slots while /home said "every lineup is set").
      if (p.locked) {
        if (cant) lockedOut.push({ slot, name: p.name, why: cant });
        return;
      }
      if (cant || p.bye) {
        owned.add(i);
        const { rep, fa, skip, passed } = holeFill(slot, p);
        const none = !rep && !fa ? faMiss(slot, p) : null;
        const kind = cant ? "cant_play" : "bye";
        if (none?.full) { holes.push({ i, slot, starter: p, kind, hold: { kind, slot, starter: p, pos: none.pos, pass: none.full } }); return; }
        holes.push({ i, slot, starter: p, kind, fix: { kind, slot, starter: p, replacement: rep, lock: rep ? rep.kickoff?.at ?? null : fa ? fa.kickoff : nextKick, freeAgent: fa, faNone: none, claimSkip: skip, faPassed: passed } });
        return;
      }
      starterReads.push({ i, slot, p });
    });
    // Every hole has its direct answer; now a slide where it is worth more, so two holes the bench fills directly
    // are never answered with an extra step.
    for (const h of holes) {
      const via = slideInto(h.i, h.slot, slotReads);
      if (via && (!h.fix || beatsFix(via.gain, h.fix))) {
        if (h.fix?.replacement) used.delete(h.fix.replacement.id);
        if (h.fix?.freeAgent) release(h.fix.freeAgent);
        used.add(via.rep.id);
        // The starter who moved over is spoken for: no swap, close call or second slide moves him again.
        owned.add(via.slide.i);
        fixes.push({
          kind: h.kind, slot: h.slot, starter: h.starter, replacement: via.rep, slide: { player: via.slide.player, from: via.slide.from },
          lock: minTime(via.rep.kickoff?.at, via.slide.player.kickoff?.at, h.starter?.kickoff?.at),
        });
      } else if (h.fix) fixes.push(h.fix);
      else if (h.hold) fullHolds.push(h.hold);
      else missed.push(h.slot);
    }
    for (const { i, slot, p } of starterReads) {
      if (!p.injury || !GAME_TIME.has(p.injury) || !p.kickoff) continue;
      owned.add(i);
      const at = new Date(p.kickoff.at.getTime() - INACTIVES_LEAD_MIN * 60_000);
      const ranked = rankFor(slot, at);
      const rep = ranked[0] ?? null;
      if (rep) used.add(rep.id);
      const early = !!rep?.kickoff && rep.kickoff.at.getTime() < at.getTime();
      const second = ranked[1];
      const earlyCall = early
        ? {
            ...earlyCallFor(p, rep!),
            runnerUp: second && ev(second) >= 0 && ev(rep!) - ev(second) < SWAP_GAP_PTS ? { name: second.name, value: ev(second), raw: second.ppg?.raw ?? null } : null,
          }
        : null;
      const gtFa = rep ? null : freeAgentFor(slot, at, p);
      fixes.push({
        kind: "game_time", slot, starter: p, replacement: rep,
        lock: minTime(p.kickoff.at, rep?.kickoff?.at),
        inactives: { at, label: inactivesLabel(at, args.now) },
        freeAgent: gtFa,
        faNone: !rep && !gtFa ? faMiss(slot, p) : null,
        claimSkip: rep ? null : claimSkip,
        startFallback: !!earlyCall?.start,
        earlyCall,
        studKeep: !!rep && p.injury !== "Doubtful" && isStudKeep(p.ppg, rep.ppg),
      });
    }

    // Moneyballer: greedy by z over the slots the Strategist left alone.
    const open = starterReads.filter((s) => !owned.has(s.i) && s.p.pos && SKILL.has(s.p.pos));
    const swaps: MoneyballSwap[] = [];
    const taken = new Set<number>();
    for (;;) {
      let best: { s: (typeof open)[number]; b: LineupPlayer; e: SwapEdge } | null = null;
      for (const s of open) {
        if (taken.has(s.i)) continue;
        for (const b of bench) {
          if (used.has(b.id) || !healthy(b) || !fits(s.slot, b)) continue;
          const e = swapEdge(s.p, b);
          if (e?.clears && (!best || e.p_higher > best.e.p_higher)) best = { s, b, e };
        }
      }
      if (!best) break;
      taken.add(best.s.i);
      used.add(best.b.id);
      swaps.push({
        slot: best.s.slot, starter: best.s.p, bench: best.b, p_higher: best.e.p_higher, basis: best.e.basis,
        lock: minTime(best.s.p.kickoff?.at, best.b.kickoff?.at)!,
      });
    }

    // A game-time fallback, once the swaps are known (#1041): the best of the bench left over and the starters the
    // swaps bench, directly or by a slide. After the swaps, so a bench player who should start outright is never
    // held back as somebody's fallback.
    satDown.push(...swaps.map((x) => x.starter));
    const lineupNow: SlotRead[] = open.map((s) => (taken.has(s.i) ? { ...s, p: swaps.find((x) => x.starter.id === s.p.id)!.bench } : s));
    const slid = new Set<number>();
    fixes.forEach((f, k) => {
      if (f.kind !== "game_time" || f.startFallback) return;
      const at = f.inactives!.at;
      const direct = rankFor(f.slot, at).find((p) => p.kickoff!.at.getTime() >= at.getTime() && counted(p) && ev(p) > 0) ?? null;
      const via = slideInto(slotReads.find((s) => s.p.id === f.starter!.id)!.i, f.slot, lineupNow.filter((s) => !slid.has(s.i)), at);
      const pick = direct && (!via || via.gain - ev(direct) < SWAP_GAP_PTS) ? { rep: direct, slide: null, gain: ev(direct) } : via;
      if (!pick || !beatsFix(pick.gain, f)) return;
      if (f.replacement) used.delete(f.replacement.id);
      if (f.freeAgent) release(f.freeAgent);
      used.add(pick.rep.id);
      if (pick.slide) slid.add(pick.slide.i);
      fixes[k] = {
        ...f, replacement: pick.rep, slide: pick.slide ? { player: pick.slide.player, from: pick.slide.from } : null,
        freeAgent: null, faNone: null, claimSkip: null, earlyCall: null,
        lock: minTime(f.starter!.kickoff?.at, pick.rep.kickoff?.at, pick.slide?.player.kickoff?.at),
        studKeep: f.starter!.injury !== "Doubtful" && isStudKeep(f.starter!.ppg, pick.rep.ppg),
      };
    });

    // Holds: a bench player the full-season rate would have swapped in, whose rate came while a teammate
    // ahead of him was out and that teammate is back (Isaiah, 2026-12-02). Said as a hold, with why.
    const roleHolds: RoleHold[] = [];
    for (const b of bench) {
      const rs = b.roleShift;
      if (!rs || used.has(b.id) || !healthy(b) || !b.pos) continue;
      const full = shrinkPpg(b.pos, rs.gamesAll, rs.rawAll);
      let hold: { s: (typeof open)[number]; z: number } | null = null;
      for (const s of open) {
        if (taken.has(s.i) || !fits(s.slot, b)) continue;
        const zFull = swapZ(s.p.ppg, full);
        if (zFull != null && zFull >= SWAP_Z && (!hold || zFull > hold.z)) hold = { s, z: zFull };
      }
      if (hold) roleHolds.push({ slot: hold.s.slot, starter: hold.s.p, bench: b });
    }

    // Close calls: what the Moneyballer compared and held, said with both numbers (closeCallsFor).
    const closeCalls = closeCallsFor({
      starters: open.filter((s) => !taken.has(s.i)).map((s) => ({ slot: s.slot, p: s.p })),
      bench: bench.filter((b) => !used.has(b.id) && !roleHolds.some((h) => h.bench.id === b.id)),
      fits,
    });

    // Matchups: starters left alone who face one of the stingiest defenses at their position.
    const matchups: MatchupCall[] = [];
    for (const o of open) {
      if (taken.has(o.i) || !o.p.kickoff) continue;
      const def = defenseFor(defenses, o.p.pos, o.p.kickoff.opponent);
      if (!def || def.toughRank > TOUGH_RANK) continue;
      let alt: LineupPlayer | null = null;
      let altDef: DefenseRead | null = null;
      // A starter who covers a game-time call keeps his spot: the card never asks him to sit and to slide.
      for (const b of slid.has(o.i) ? [] : bench) {
        if (used.has(b.id) || !healthy(b) || !fits(o.slot, b) || !b.ppg || !o.p.ppg || b.ppg.games < MIN_GAMES) continue;
        if (b.ppg.raw < o.p.ppg.raw) continue;
        const d = defenseFor(defenses, b.pos, b.kickoff?.opponent);
        if (!d || d.toughRank < SOFT_RANK) continue;
        if (!alt || b.ppg.shrunk > alt.ppg!.shrunk) { alt = b; altDef = d; }
      }
      if (alt) used.add(alt.id);
      matchups.push({ slot: o.slot, starter: o.p, def, alt, altDef, lock: alt ? minTime(o.p.kickoff.at, alt.kickoff?.at) : null });
    }
    return { fixes, fullHolds, missed, lockedOut, starterReads, open, swaps, taken, roleHolds, closeCalls, matchups };
  };
  // A cut depends on who the card starts, and the card's moves can depend on the cut. The first pass makes the moves
  // with no cut. The next protects everyone those moves start and cuts from the rest. If a player it names as a cut
  // (or as the cheapest one it refused) still plays, he is protected too and it runs again: the protected set only
  // grows, so this ends.
  let plan = solve();
  if (cutAsked) {
    // A bench player filling in for a hurt starter is left out here: the add may take that spot, and then he can be
    // the cut (Europa: Pat Bryant in for Judkins, Jalen McMillan out). If a cut the next pass names still plays, the
    // loop protects him.
    const fills = new Set(plan.fixes.filter((f) => f.replacement).map((f) => f.replacement!.id));
    protect = new Set([...playsAfterMoves(starterSet, plan)].filter((id) => !fills.has(id)));
    for (;;) {
      plan = solve();
      const plays = playsAfterMoves(starterSet, plan);
      if (![...cutNamed].some((id) => plays.has(id))) break;
      protect = new Set([...protect, ...plays]);
    }
  }
  const { fixes, fullHolds, missed, lockedOut, starterReads, open, swaps, taken, roleHolds, closeCalls, matchups } = plan;

  let bestMatchup: { starter: LineupPlayer; def: DefenseRead } | null = null;
  for (const o of open) {
    if (taken.has(o.i) || !o.p.kickoff || !healthy(o.p)) continue;
    const def = defenseFor(defenses, o.p.pos, o.p.kickoff.opponent);
    if (!def || def.toughRank <= def.of / 2) continue;
    if (!bestMatchup || def.toughRank - def.of > bestMatchup.def.toughRank - bestMatchup.def.of) bestMatchup = { starter: o.p, def };
  }

  // Gambler: this league's game this week, from the season simulator.
  // Playoff weeks: no regular-season simulation (it does not model brackets).
  let swing: SwingGame | null = null;
  const sim = buildSimInputFromSleeper({
    rosterIds: rosters.map((r) => r.roster_id),
    matchupsByWeek,
    firstUnplayedWeek: args.week,
    playoffWeekStart: args.playoffWeekStart,
    playoffTeams: args.playoffTeams,
    medianGame: args.medianGame,
    players: args.players,
  });
  const res = inPlayoffs
    ? ({ ok: false } as const)
    : simulateSeason(sim, { trackWeekOne: mine.roster_id, seed: args.seed });
  if (res.ok && res.week_one) {
    swing = {
      opponent: teamLabel(rosters.find((r) => r.roster_id === res.week_one!.opponent_id), users) ?? "your opponent",
      win_pct: res.week_one.win_pct,
      playoff_now: res.odds[mine.roster_id]?.playoff_pct ?? 0,
      playoff_if_win: res.week_one.playoff_if_win,
      playoff_if_loss: res.week_one.playoff_if_loss,
    };
  }

  // This week's game: the opponent from Sleeper's matchup pairing, odds from the same sim.
  let game: WeekGame | null = null;
  const weekRows = matchupsByWeek[args.week] ?? [];
  const bracketOpp = inPlayoffs ? args.playoff?.opponentRosterId ?? null : null;
  const oppRow = inPlayoffs
    ? bracketOpp != null ? weekRows.find((r) => r.roster_id === bracketOpp) : undefined
    : row?.matchup_id != null ? weekRows.find((r) => r.matchup_id === row.matchup_id && r.roster_id !== mine.roster_id) : undefined;
  const oppRoster = oppRow ? rosters.find((r) => r.roster_id === oppRow.roster_id) : undefined;
  if (oppRow && oppRoster) {
    const live = (ids: string[] | undefined): RootPlayer[] =>
      (ids ?? []).filter((id) => !isEmpty(id)).flatMap((id) => {
        const p = read(id);
        return p && p.team && p.kickoff && !p.locked && !p.bye && !p.offRoster && !(p.injury && (CANT_PLAY[p.injury] || p.injury === "Doubtful"))
          ? [{ id, name: p.name, team: p.team, kickoff: p.kickoff }]
          : [];
      });
    const ok = res.ok && res.week_one && res.week_one.opponent_id === oppRoster.roster_id;
    // The two lineups as set, read against Sleeper's projections (#861 slice 3).
    // Title-path playoff games only; registered as matchup_win_odds@v3, not printed.
    const benchOf = (r: SleeperRoster, set: Array<string | null | undefined>) => {
      const on = new Set(set.filter((id): id is string => !isEmpty(id)));
      const out = new Set([...((r.reserve as string[] | undefined) ?? []), ...((r.taxi as string[] | undefined) ?? [])]);
      return ((r.players as string[] | undefined) ?? []).filter((id) => !on.has(id) && !out.has(id));
    };
    const oppStarters = (oppRow.starters as Array<string | null> | undefined) ?? [];
    const lineups = inPlayoffs && args.playoff?.kind === "alive" && projections
      ? lineupGameRead({
          mine: { starters, bench: benchOf(mine, starters) },
          theirs: { starters: oppStarters, bench: benchOf(oppRoster, oppStarters) },
          projectionOf: (id) => projections.get(id) ?? null,
          positionOf: (id) => {
            const p = args.players.get(id);
            return p ? playerPosition(p) : /^[A-Z]{2,3}$/.test(id) ? "DST" : null;
          },
          nameOf: (id) => playerName(id, args.players.get(id)) ?? id,
          statusOf: (id) => read(id)?.injury ?? null,
          byeOf: (id) => read(id)?.bye ?? false,
          autoSub: readAutoSubPolicy(settings).auto_sub,
          weeklySd: (() => {
            try { return scoreModel(sim).weekly_sd; } catch { return null; }
          })(),
        })
      : null;
    game = {
      myTeam: "You",
      myRecord: recordOf(mine),
      opponent: teamLabel(oppRoster, users) ?? "your opponent",
      oppRecord: recordOf(oppRoster),
      rosterId: mine.roster_id,
      oppRosterId: oppRoster.roster_id,
      win_pct: ok ? res.week_one!.win_pct : null,
      playoff_now: res.ok ? res.odds[mine.roster_id]?.playoff_pct ?? null : null,
      playoff_if_win: ok ? res.week_one!.playoff_if_win : null,
      playoff_if_loss: ok ? res.week_one!.playoff_if_loss : null,
      myPpg: teamPpg(matchupsByWeek, mine.roster_id, args.week),
      oppPpg: teamPpg(matchupsByWeek, oppRoster.roster_id, args.week),
      medianGame: inPlayoffs ? false : args.medianGame,
      playoff: inPlayoffs && (args.playoff?.kind === "alive" || args.playoff?.kind === "consolation")
        ? {
            kind: args.playoff.kind,
            round: args.playoff.round,
            final: args.playoff.final,
            placement: args.playoff.placement ?? null,
            odds: args.playoff.kind === "alive" ? args.playoffOdds ?? null : null,
            lineups,
          }
        : null,
      h2h: Object.entries(matchupsByWeek)
        .map(([wk, rows]) => ({ week: Number(wk), rows }))
        .filter((x) => x.week < args.week)
        .flatMap(({ week, rows }) => {
          const a = rows.find((r) => r.roster_id === mine.roster_id);
          const b = rows.find((r) => r.roster_id === oppRoster.roster_id);
          return a && b && a.matchup_id != null && a.matchup_id === b.matchup_id && typeof a.points === "number" && typeof b.points === "number" && (a.points > 0 || b.points > 0)
            ? [{ week, mine: a.points, theirs: b.points }]
            : [];
        })
        .sort((x, y) => x.week - y.week),
      mine: live(starters),
      theirs: live(oppRow.starters as string[] | undefined),
    };
  }

  const kicks = (ids: Array<string | null | undefined> | undefined) => (ids ?? []).filter((id): id is string => !isEmpty(id)).map((id) => read(id)?.kickoff?.at ?? null);

  const allKickedOff = args.schedule.byTeam.size > 0 && [...starterSet].every((id) => { const p = read(id); return !p || !p.kickoff || p.locked; });
  const clock = leagueGameClock({ mine: kicks(starters), theirs: kicks(oppRow?.starters as Array<string | null> | undefined), points: { mine: row?.points, theirs: oppRow?.points }, now: args.now, decides: inPlayoffs && weekDecidesRound(Number((settings as Record<string, unknown>).playoff_round_type ?? 0), args.playoff?.final === true), settable: !allKickedOff && (open.length > 0 || fixes.length > 0) });
  if (game) game = { ...game, clock };

  return {
    leagueId: league.league_id,
    leagueName: league.name.trim(),
    clock,
    fixes,
    swaps,
    roleHolds,
    fullHolds,
    closeCalls,
    matchups,
    bestMatchup,
    checkedSlots: open.length - swaps.length,
    projected: !!projections,
    scheduleKnown: args.schedule.byTeam.size > 0,
    missedSlots: missed,
    lockedOut,
    allKickedOff,
    autoSub: readAutoSubPolicy(settings).auto_sub,
    swing,
    game,
    lock: minTime(...fixes.map((f) => f.lock), ...swaps.map((s) => s.lock), ...matchups.map((m) => m.lock)),
    asOf: args.now,
    dropOrder: fullRosterDropOrder(),
    rosterNames: [...new Set([...rosterIds, ...reserve])].map((id) => playerName(id, args.players.get(id))).filter((n): n is string => !!n),
    startersAtSend: slots.map((slot, i) => {
      const id = starters[i];
      if (isEmpty(id)) return { slot, id: null, name: null, injury: null, offRoster: null };
      const p = read(id);
      return { slot, id, name: p?.name ?? null, injury: p?.injury ?? null, offRoster: p?.offRoster ?? null };
    }),
    benchAtSend: bench.map((b) => {
      // The weakest unlocked skill starter he could replace, by points a game (the Moneyballer's own rate and bar).
      let vs: { slot: string; starter: string; starterPpg: number | null; starterGames: number; starterRate: number | null; starterProj: number | null; starterExp: number | null; clears: boolean } | null = null;
      if (b.pos && SKILL.has(b.pos)) {
        let worst: (typeof starterReads)[number] | null = null;
        for (const s of starterReads) {
          if (!s.p.pos || !SKILL.has(s.p.pos) || !fits(s.slot, b)) continue;
          if (!worst || (s.p.ppg?.shrunk ?? Infinity) < (worst.p.ppg?.shrunk ?? Infinity)) worst = s;
        }
        if (worst) {
          const e = swapEdge(worst.p, b);
          vs = { slot: worst.slot, starter: worst.p.name, starterPpg: worst.p.ppg ? Math.round(worst.p.ppg.raw * 10) / 10 : null, starterGames: worst.p.ppg?.games ?? 0, starterRate: worst.p.ppg?.shrunk ?? null, starterProj: worst.p.proj != null ? Math.round(worst.p.proj * 10) / 10 : null, starterExp: expectedPts(worst.p), clears: healthy(b) && !!e?.clears };
        }
      }
      return { id: b.id, name: b.name, pos: b.pos, injury: b.injury, offRoster: b.offRoster, playable: healthy(b), ppg: b.ppg ? Math.round(b.ppg.raw * 10) / 10 : null, proj: b.proj != null ? Math.round(b.proj * 10) / 10 : null, games: b.ppg?.games ?? 0, rate: b.ppg?.shrunk ?? null, exp: expectedPts(b), vs };
    }),
    playoffWeek: inPlayoffs ? args.playoff ?? { kind: "unknown", round: 0, opponentRosterId: null, final: false } : null,
  };
}

/** Sleeper's record for a roster, "6-5" or "6-5-1". */
export function recordOf(r: SleeperRoster): string {
  const s = (r.settings ?? {}) as Record<string, unknown>;
  const n = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : 0);
  return `${n("wins")}-${n("losses")}${n("ties") ? `-${n("ties")}` : ""}`;
}

/**
 * "Mud Crabs (KnewJack)": the team name standings show plus the handle trade
 * offers show, so a manager never reads as two people (2026-11-28 Coach
 * incident).
 */
export function teamLabel(r: SleeperRoster | undefined, users: SleeperLeagueUser[]): string | null {
  if (!r) return null;
  const u = users.find((x) => x.user_id === r.owner_id);
  const handle = u?.display_name?.trim() || null;
  const meta = (u as Record<string, unknown> | undefined)?.metadata as Record<string, unknown> | undefined;
  const team = typeof meta?.team_name === "string" && meta.team_name.trim() ? meta.team_name.trim() : null;
  if (!team && !handle) return null;
  // One label per roster on every surface: the identity canonical (#187).
  return managerLabel({ roster_id: r.roster_id, team_name: team, manager_name: handle });
}

/** A roster's average weekly points before `week`, over weeks it scored. */
export function teamPpg(matchupsByWeek: Record<number, SleeperMatchup[]>, rosterId: number, week: number): number | null {
  let t = 0;
  let n = 0;
  for (const [wk, rows] of Object.entries(matchupsByWeek)) {
    if (Number(wk) >= week) continue;
    const pts = rows.find((r) => r.roster_id === rosterId)?.points;
    if (typeof pts === "number" && pts > 0) {
      t += pts;
      n++;
    }
  }
  return n ? t / n : null;
}

/** Your own team: its team name when you set one, else "You" (never your own handle). */
export function myTeamName(r: SleeperRoster, users: SleeperLeagueUser[]): string {
  const u = users.find((x) => x.user_id === r.owner_id);
  const meta = (u as Record<string, unknown> | undefined)?.metadata as Record<string, unknown> | undefined;
  const team = typeof meta?.team_name === "string" ? meta.team_name.trim() : "";
  return team || "You";
}

/** "1:55 PM" in Central time for an instant. */
export function ctTime(d: Date): string {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(d);
  return s.replace(/ /g, " ");
}

const ctDay = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "numeric", day: "numeric" }).format(d);

/** True when d falls on the same Central-time calendar day as asOf. */
export const isSameCtDay = (d: Date, asOf: Date): boolean => ctDay(d) === ctDay(asOf);

/** "3:30 PM" when on the same Central day as asOf, else "Sun 12:00 PM". */
export function ctWhen(d: Date, asOf: Date): string {
  if (ctDay(d) === ctDay(asOf)) return ctTime(d);
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(d);
  return `${wd} ${ctTime(d)}`;
}

/** "at 1:55 PM" today, "Sun at 10:30 AM" on another day. */
function inactivesLabel(at: Date, now: Date): string {
  const w = ctWhen(at, now);
  return /^[A-Z][a-z]{2} /.test(w) ? `${w.slice(0, 3)} at ${w.slice(4)}` : `at ${w}`;
}

/** Swing size in playoff-chance points (0..1). */
export const swingSize = (s: SwingGame | null) => (s ? s.playoff_if_win - s.playoff_if_loss : 0);

/** Leagues in the order their first fix locks; leagues with nothing to fix last. */
/**
 * Tie-break weight for leagues and moves that lock at the same time. Playoff weeks: title
 * game, then elimination game, then a placement game. Regular season: the
 * simulated playoff swing (0 to 1, always under the playoff weights).
 */
export function stakesWeight(l: LeagueLineup | undefined): number {
  const g = l?.game?.playoff;
  // The playoff tiers are the shared lead ranking's (#977), so /home and the brief order leagues alike.
  if (g) return stakesTier(g);
  return l?.swing ? swingSize(l.swing) : 0;
}

/**
 * League rows in lock order. At the same lock the bigger stakes lead, the same tie-break
 * as the numbered move order (collectMoves), so the first row is the league of the first move
 * (#953: a 0-14 consolation game listed above a win-or-go-home playoff game). Name last.
 */
export function byLock(leagues: LeagueLineup[]): LeagueLineup[] {
  return [...leagues].sort((a, b) => (a.lock?.getTime() ?? Infinity) - (b.lock?.getTime() ?? Infinity) || stakesWeight(b) - stakesWeight(a) || a.leagueName.localeCompare(b.leagueName));
}

export { slotLabel };
