/**
 * "Who is this team" for one league, read for /home (Isaiah 2026-11-28:
 * the app's origin is characterizing my teams; home should characterize
 * each team, then call the first decisions). A thin adapter over existing
 * canonicals, never a re-derivation:
 *   - posture (contender / rebuilder / title window): `classifyRosterPosture`
 *     with `rosterValueRank`, the same inputs the league page's banner uses;
 *   - strongest and weakest room: the build's own rooms (`roomCalls`: the Elite lead, the worst light room);
 *   - top rival and how far behind: the contend-or-sell verdict's one
 *     simulator run (`league_odds`) plus Sleeper records.
 * The wording lives here (`characterLine`, `rivalLine`) so every surface
 * that shows a team's character says it the same way.
 */

import { postureSeason } from "@/lib/strategy/posture/season";
import type { PlayoffStatus } from "@/lib/sleeper/playoff-status";
import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import type { RankedArchetype } from "@/lib/strategy/archetypes/schema";
import type { ContendOrSellVerdict } from "@/lib/strategy/verdict/compose";
import type { ChampionHistory, PostureCategory, RosterPosture } from "@/lib/strategy/posture/types";
import { classifyRosterPosture, rosterValueRank } from "@/lib/strategy/posture/detect";
import { planName } from "@/lib/strategy/posture/plan";
import { roomCalls, type TeamBuild } from "@/lib/strategy/build/bands";
import { fmtPct, printedPct } from "@/lib/email/trade-desk/league-week";
import { gameChancePhrase } from "@/lib/strategy/verdict/format-odds";
import { BEFORE_GAMES } from "@/lib/strategy/verdict/playoff-path";
import { hasStarted, scoreWords, type GameClock } from "@/lib/decisions/game-clock";
import type { LeagueKind } from "@/lib/email/trade-desk/model";
import { managerLabel } from "@/lib/coach/league-identity";
import { isContending, titleRace, type TitleRace } from "@/lib/strategy/verdict/title-race";

export interface RoomRead {
  position: string;
  rank: number;
  total: number;
}

export interface LeagueCharacter {
  kind: LeagueKind;
  /** Dynasty and keeper only: the multi-year posture. */
  posture: { category: PostureCategory; headline: string } | null;
  strongest: RoomRead | null;
  weakest: RoomRead | null;
  me: { wins: number; losses: number; ties: number; title_pct: number; playoff_pct: number } | null;
  /** The other team with the best chance to win the league. */
  rival: { manager: string; wins: number; losses: number; ties: number; title_pct: number } | null;
  /**
   * In a fantasy playoff week the season verdict stands down (`me` is null),
   * so the bracket carries the team's read: its record, where it sits, and
   * its live-bracket title odds while it is still on the title path. Without
   * it a redraft or best-ball team with no standout room had no read at all
   * and the welcome email for a playoff-time signup was blocked (#324).
   */
  bracket?: {
    kind: "alive" | "bye" | "consolation" | "eliminated" | "champion";
    wins: number;
    losses: number;
    ties: number;
    /** Bracket round being played this week. */
    round: number;
    title_pct: number | null;
    /**
     * This week's bracket game (`playoffStatusLine`), with the live-bracket
     * chance to win it on the title path (`matchup_win_odds@v2`). Null when
     * the team has no game this week (out, champion).
     */
    game: { line: string; win_pct: number | null } | null;
    /** Set once this week's game is played (`settleLeague`): the chance it carried before, for the tile order only. */
    decided?: { title_pct: number | null };
  } | null;
}


export function buildLeagueCharacter(args: {
  kind: LeagueKind;
  snap: LeagueSnapshot;
  ranked: RankedArchetype[];
  valuesById: Record<string, number>;
  nameOf: (id: string) => { name: string; position: string | null } | null;
  verdict: ContendOrSellVerdict | null;
  championHistory?: ChampionHistory | null;
  /** Bracket state in a fantasy playoff week (the verdict declines then). */
  bracket?: PlayoffStatus | null;
  /** This team's live-bracket title odds (title_odds@v3) when the bracket sim ran (#615). */
  bracketTitlePct?: number | null;
  /** This week's bracket game line (`playoffStatusLine`) and its win chance, when the team plays. */
  bracketGame?: { line: string; win_pct: number | null } | null;
  /** The classifier's read when the caller already ran it (build-brief does, for the plan section). */
  posture?: RosterPosture | null;
  /** This team's build (classifyLeagueBuilds): the rooms the build line is written from. Null prints no room call. */
  build?: TeamBuild | null;
}): LeagueCharacter | null {
  const { snap } = args;
  const mine = snap.rosters.find((r) => r.is_me);
  if (!mine) return null;
  const valueOf = (id: string) => args.valuesById[id];

  let posture: LeagueCharacter["posture"] = null;
  if (args.kind === "dynasty" || args.kind === "keeper") {
    const p =
      args.posture ??
      classifyRosterPosture({
        snap,
        myRosterId: mine.roster_id,
        myCurrentValueRank: rosterValueRank({ snap, rosterId: mine.roster_id, valueOf }),
        totalTeams: snap.total_teams,
        championHistory: args.championHistory ?? null,
        season: postureSeason({ verdict: args.verdict, teams: snap.total_teams, bracket: args.bracket ?? null, bracketTitlePct: args.bracketTitlePct ?? null }),
      });
    posture = { category: p.category, headline: p.headline };
  }

  // The room calls come from the build's own rooms, so the tile, the brief and the league page never rank rooms two ways.
  const calls = args.build ? roomCalls(args.build) : { strongest: null, weakest: null };
  const strongest = calls.strongest ? { position: calls.strongest.pos, rank: calls.strongest.rank, total: calls.strongest.of } : null;
  const weakest = calls.weakest ? { position: calls.weakest.pos, rank: calls.weakest.rank, total: calls.weakest.of } : null;

  const v = args.verdict;
  let me: LeagueCharacter["me"] = null;
  let rival: LeagueCharacter["rival"] = null;
  if (v) {
    me = { wins: mine.wins, losses: mine.losses, ties: mine.ties, title_pct: v.odds.title_pct, playoff_pct: v.odds.playoff_pct };
    const best = Object.values(v.league_odds)
      .filter((o) => o.roster_id !== mine.roster_id)
      .sort((a, b) => b.title_pct - a.title_pct)[0];
    const r = best ? snap.rosters.find((x) => x.roster_id === best.roster_id) : undefined;
    if (best && r) rival = { manager: managerLabel(r), wins: r.wins, losses: r.losses, ties: r.ties, title_pct: best.title_pct };
  }
  let bracket: LeagueCharacter["bracket"] = null;
  const b = args.bracket;
  if (!v && b && b.kind !== "unknown") {
    const onPath = b.kind === "alive" || b.kind === "bye";
    bracket = {
      kind: b.kind,
      wins: mine.wins,
      losses: mine.losses,
      ties: mine.ties,
      round: b.round,
      title_pct: onPath && args.bracketTitlePct != null ? args.bracketTitlePct : null,
      game: b.kind === "alive" || b.kind === "bye" || b.kind === "consolation" ? (args.bracketGame ?? null) : null,
    };
  }
  return { kind: args.kind, posture, strongest, weakest, me, rival, bracket };
}

const ord = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};
const rec = (x: { wins: number; losses: number; ties: number }) => `${x.wins}-${x.losses}${x.ties ? `-${x.ties}` : ""}`;

/**
 * The chip: posture in dynasty and keeper, this season's playoff odds
 * otherwise. The odds, not the range label: "Favorite" read as "favorite to
 * win the league" beside a rival line that says otherwise (design-qa, #171).
 */
export function characterChip(c: LeagueCharacter): string | null {
  if (c.posture) return planName(c.posture.category);
  if (c.me) return `Playoffs ${fmtPct(c.me.playoff_pct)}`;
  return null;
}

/**
 * "Title window opens 2028. Deep QB room (2nd of 12), weakest RB room in the league: a 3-9 long shot."
 * Redraft drops the multi-year posture: a redraft team is this season only.
 */
export function characterLine(c: LeagueCharacter): string | null {
  const parts: string[] = [];
  const head = factualPostureHeadline(c);
  if (head) parts.push(head);
  const s = characterSentence(c);
  if (s) parts.push(s);
  return parts.length ? parts.join(" ") : null;
}

/**
 * The multi-year fact the tile adds: "Title window opens 2028." for a
 * rebuilder or teardown. The posture headline itself (ranks, future
 * firsts) belongs to the league page banner; on the tile the chip plus
 * the fact sentence carry it, and other postures are about this season.
 */
function factualPostureHeadline(c: LeagueCharacter): string | null {
  if (!c.posture || (c.posture.category !== "rebuilder" && c.posture.category !== "teardown")) return null;
  const y = c.posture.headline.match(/(?:window opens|projects|war is in) (20\d\d)/)?.[1];
  return y ? `Title window opens ${y}.` : null;
}

/** "Deep WR room (2nd of 10)" / "Best WR room in the league" / "WR is the strongest room at 6th of 10". */
function strongPhrase(r: RoomRead): string {
  if (r.rank === 1) return `Best ${r.position} room in the league`;
  if (r.rank <= Math.floor(r.total / 3)) return `Deep ${r.position} room (${ord(r.rank)} of ${r.total})`;
  return `${r.position} is the strongest room at ${ord(r.rank)} of ${r.total}`;
}

/** "weakest QB room in the league" / "thin at RB (9th of 12)"; null when the room is mid-pack. */
function weakPhrase(r: RoomRead): string | null {
  if (r.rank === r.total) return `weakest ${r.position} room in the league`;
  if (r.rank > Math.floor((2 * r.total) / 3)) return `thin at ${r.position} (${ord(r.rank)} of ${r.total})`;
  return null;
}

/** "a 7-4 title threat" / "the 8-3 title favorite" / "a 6-5 playoff team" / "a 5-6 bubble team" / "a 3-8 long shot". */
function standingPhrase(me: NonNullable<LeagueCharacter["me"]>, favorite: boolean): string {
  const r = rec(me);
  // "an 8-3", "an 11-11", "an 18-4": the article follows the spoken number.
  const a = /^(8|11|18)\b|^8\d/.test(r) ? "an" : "a";
  if (favorite) return `the ${r} title favorite`;
  // Gate on the printed odds, never the raw ones: two teams that both print
  // "15%" get the same label (design-qa #249 F2).
  const title = printedPct(me.title_pct);
  const playoff = printedPct(me.playoff_pct);
  if (title >= TITLE_THREAT_PCT) return `${a} ${r} title threat`;
  if (playoff >= 0.5) return `${a} ${r} playoff team`;
  if (playoff >= LONG_SHOT_PCT) return `${a} ${r} bubble team`;
  return `${a} ${r} long shot`;
}

/**
 * The chance to win the league that reads as a real title threat: the
 * simulator's odds for a team in a 10 to 12 team league start at about
 * 8-10% for an average team, so 15% is clearly above the field.
 */
const TITLE_THREAT_PCT = 0.15;
/** Under this playoff chance a team is a long shot, not on the bubble. */
const LONG_SHOT_PCT = 0.15;

// The title race read lives with the verdict (buyers.ts reads it too).
export { titleRace, type TitleRace } from "@/lib/strategy/verdict/title-race";

/** Title-odds gap (10 points) past which a same-record rival is "level on record", not "neck and neck". */
const LEVEL_ODDS_GAP = 0.1;

/** "neck and neck with yardmaster9000" / "2 games back of yardmaster9000" / "1 game up on yardmaster9000". */
function rivalPhrase(me: NonNullable<LeagueCharacter["me"]>, r: NonNullable<LeagueCharacter["rival"]>, favorite: boolean): string {
  const gap = r.wins + r.ties / 2 - (me.wins + me.ties / 2);
  const g = (n: number) => (n === 1 ? "1 game" : `${n} games`);
  if (titleRace(me.title_pct, r.title_pct) === "level") {
    const odds = `${fmtPct(me.title_pct)} each to win it all`;
    if (gap === 0) return `neck and neck with ${r.manager} at ${odds}`;
    return gap > 0 ? `${g(gap)} back of ${r.manager}, level at ${odds}` : `${g(-gap)} up on ${r.manager}, level at ${odds}`;
  }
  if (favorite) return gap > 0 ? `though ${r.manager} is ${g(gap)} up at ${rec(r)}` : `${r.manager} closest at ${fmtPct(r.title_pct)}`;
  if (gap === 0) {
    // Same record, very different odds reads as "level", not "neck and neck" (design-qa #227).
    return Math.abs(r.title_pct - me.title_pct) > LEVEL_ODDS_GAP
      ? `level on record with ${r.manager} (${fmtPct(me.title_pct)} vs ${fmtPct(r.title_pct)} to win it all)`
      : `neck and neck with ${r.manager}`;
  }
  return gap > 0 ? `${g(gap)} back of ${r.manager}` : `${g(-gap)} up on ${r.manager}, who has the better odds`;
}

/**
 * Who this team is, in one sentence of facts (Isaiah 2026-11-29: "This
 * season is the w-h-o-l-e story" tagline said nothing). Every clause is read off the
 * character: room ranks, record, simulator odds, the top rival.
 *   "Deep WR room (4th of 10), weakest QB room in the league: a 7-4 title threat, neck and neck with yardmaster9000."
 * Null when there is no fact to state (never a filler line).
 */
/** "a 9-5 playoff team, still in the title race" / "out of the title race at 6-8": the playoff-week standing (#324). */
function bracketPhrase(b: NonNullable<LeagueCharacter["bracket"]>): string {
  const r = rec(b);
  const a = /^(8|11|18)\b|^8\d/.test(r) ? "an" : "a";
  switch (b.kind) {
    case "alive":
    case "bye":
      // The bye itself (round-aware) is the game line's (`playoffStatusLine`), said once.
      return `${a} ${r} playoff team, still in the title race`;
    case "champion":
      return `league champion at ${r}`;
    default:
      return `out of the title race at ${r}`;
  }
}

/**
 * Can this team still act on its rooms? Dynasty and keeper always can (next
 * season starts now). A one-season league only while the team is in the
 * title race: alive or on a bye in the bracket, or, before the playoffs, at
 * or above an average team's title share (`isContending`). Asking an
 * eliminated best-ball team to "fix" its TE room asks for a decision that
 * does not exist (design-qa on #749).
 */
export function roomsActionable(c: LeagueCharacter): boolean {
  if (c.kind === "dynasty" || c.kind === "keeper") return true;
  if (c.bracket) return c.bracket.kind === "alive" || c.bracket.kind === "bye";
  if (!c.me) return false;
  const teams = c.weakest?.total ?? c.strongest?.total ?? 0;
  return teams > 0 && isContending(c.me.title_pct, teams);
}

export function characterSentence(c: LeagueCharacter): string | null {
  const rooms = [c.strongest ? strongPhrase(c.strongest) : null, c.weakest ? weakPhrase(c.weakest) : null].filter((x): x is string => !!x);
  const roomText = rooms.join(", ");
  let standing = "";
  if (c.me) {
    const favorite = !!c.rival && titleRace(c.me.title_pct, c.rival.title_pct) === "lead";
    standing = standingPhrase(c.me, favorite);
    if (c.rival) standing += `, ${rivalPhrase(c.me, c.rival, favorite)}`;
  } else if (c.bracket) {
    standing = bracketPhrase(c.bracket);
  }
  // Whatever phrase leads the sentence starts it with a capital ("Thin at RB", not "thin at RB").
  const cap = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
  if (roomText && standing) return `${cap(roomText)}: ${standing}.`;
  if (roomText) return `${cap(roomText)}.`;
  if (standing) return `${cap(standing)}.`;
  return null;
}

/**
 * "Top rival: Willfredson, 9-2, 35% to win the league. You are 2 games back at 7-4, <2% to win it."
 * When you are the favorite: "You are the favorite to win the league at 35%. Next: X, 8-3, 25%."
 */
export function rivalLine(c: LeagueCharacter): string | null {
  if (!c.me || !c.rival) return null;
  const me = c.me;
  const r = c.rival;
  const myGames = me.wins + me.ties / 2;
  const theirGames = r.wins + r.ties / 2;
  const gap = theirGames - myGames;
  const race = titleRace(me.title_pct, r.title_pct);
  if (race === "level") {
    const games = gap === 0 ? `level on record at ${rec(me)}` : gap > 0 ? `${gap === 1 ? "1 game" : `${gap} games`} back at ${rec(me)}` : `${-gap === 1 ? "1 game" : `${-gap} games`} ahead on record at ${rec(me)}`;
    return `Top rival: ${r.manager}, ${rec(r)}. You are ${games}, and level at ${fmtPct(me.title_pct)} each to win the league.`;
  }
  if (race === "lead") {
    return `You are the favorite to win the league at ${fmtPct(me.title_pct)}. Next: ${r.manager}, ${rec(r)}, ${fmtPct(r.title_pct)}.`;
  }
  const games = gap === 0 ? `level on record at ${rec(me)}` : gap > 0 ? `${gap === 1 ? "1 game" : `${gap} games`} back at ${rec(me)}` : `${-gap === 1 ? "1 game" : `${-gap} games`} ahead on record at ${rec(me)}`;
  return `Top rival: ${r.manager}, ${rec(r)}, ${fmtPct(r.title_pct)} to win the league. You are ${games}, ${fmtPct(me.title_pct)} to win it.`;
}

/**
 * One team, shaped for the /home tile: numbers first, words second
 * (Isaiah 2026-11-28 on the prose tiles: "pure text, not data or fun").
 * Every number is read off `LeagueCharacter`; nothing is re-derived here.
 */
export interface TeamTile {
  leagueId: string;
  leagueName: string;
  /** Posture label (dynasty, keeper) or the league kind (redraft, best ball). */
  chip: string | null;
  /**
   * Who this team is, in facts (`characterSentence`), after the posture
   * headline in dynasty and keeper. Never a fact-free tagline: the
   * tagline lint (evals/tagline-lint.test.ts) fails the build on one.
   */
  note: string | null;
  /** The first named move for this team this week, when there is one ("Start X over Y by 12:00 PM CT."). */
  move?: string | null;
  /** Probabilities 0..1 with display text from `fmtPct`. */
  playoff: { pct: number; label: string } | null;
  /** Printed playoff change since the results week (`playoffDelta`), set by `withPlayoffChange` (#657). */
  playoffChange?: { delta: number; week: number } | null;
  /**
   * In a fantasy playoff week: the tile is a bracket read. Playoff odds are
   * gone (the field is set), title odds show only on the title path, and the
   * sentence carries the record and where the team sits (#324).
   */
  inBracket?: boolean;
  /** This week's bracket game, with the chance to win it when known ("Playoffs, round 1 vs X: win and you advance. 80% to win this game by season strength."). */
  game?: string | null;
  title: { pct: number; label: string } | null;
  best: RoomRead | null;
  thinnest: RoomRead | null;
  /**
   * Which of `best` / `thinnest` the note's sentence already names
   * (`characterSentence`), so a text surface under the note does not print
   * the same room rank twice ("Best WR room in the league" then "Strongest
   * WR, 1st of 10").
   */
  noteRooms?: { best: boolean; thinnest: boolean };
  /** The team can still act on its rooms (`roomsActionable`): the reply ask may name its thinnest room. */
  roomsActionable?: boolean;
  rival: {
    manager: string;
    record: string;
    myRecord: string;
    titleLabel: string;
    myTitleLabel: string;
    titlePct: number;
    myTitlePct: number;
    /** Games behind the rival on record (negative = ahead); ties count half. */
    gamesBack: number;
    /** You have the better printed chance to win the league (`titleRace` is "lead"). */
    favorite: boolean;
    /** Lead, level (same printed odds) or trail in the title race. */
    race: TitleRace;
  } | null;
  /** Sort key: your chance to win the league, best first. */
  order: number;
}

const KIND_CHIP: Record<LeagueKind, string> = { dynasty: "Dynasty", keeper: "Keeper", redraft: "Redraft", best_ball: "Best ball" };

/** "Playoffs, round 1 vs X: win and you advance. 80% to win this game by season strength." The game line is `playoffStatusLine`'s; the chance prints through `fmtPct`. Once the game starts the clock replaces the chance (#979). */
function gameLine(g: { line: string; win_pct: number | null }, clock?: GameClock | null): string {
  if (clock && hasStarted(clock)) {
    const score = scoreWords(clock);
    return `${g.line} ${clock.state === "final" ? "Played" : "In progress"}${score ? `: ${score}` : ""}.${g.win_pct != null ? ` The title chance below is ${BEFORE_GAMES}.` : ""}`;
  }
  return g.win_pct != null ? `${g.line} ${gameChancePhrase(g.win_pct, { style: "symbol" }).replace(/^./, (c) => c.toUpperCase())}.` : g.line;
}

export function teamTile(leagueId: string, leagueName: string, c: LeagueCharacter, clock?: GameClock | null): TeamTile | null {
  const me = c.me;
  if (!me && !c.strongest && !c.posture && !c.bracket) return null;
  const bracketTitle = !me && c.bracket?.title_pct != null ? c.bracket.title_pct : null;
  const pct = (p: number) => ({ pct: p, label: fmtPct(p) });
  // Yearless posture headlines add no read, so only the fact sentence shows.
  const note = [factualPostureHeadline(c), characterSentence(c)].filter(Boolean).join(" ") || null;
  const r = c.rival;
  return {
    leagueId,
    leagueName,
    chip: c.posture ? planName(c.posture.category) : KIND_CHIP[c.kind],
    note,
    move: null,
    playoff: me ? pct(me.playoff_pct) : null,
    inBracket: !me && !!c.bracket,
    game: !me && c.bracket?.game ? gameLine(c.bracket.game, c.bracket.kind === "bye" || c.bracket.decided ? null : clock) : null,
    title: me ? pct(me.title_pct) : bracketTitle != null ? pct(bracketTitle) : null,
    best: c.strongest,
    thinnest: c.weakest,
    noteRooms: { best: !!c.strongest, thinnest: !!c.weakest && weakPhrase(c.weakest) != null },
    roomsActionable: roomsActionable(c),
    rival:
      me && r
        ? {
            manager: r.manager,
            record: rec(r),
            myRecord: rec(me),
            titleLabel: fmtPct(r.title_pct),
            myTitleLabel: fmtPct(me.title_pct),
            titlePct: r.title_pct,
            myTitlePct: me.title_pct,
            gamesBack: r.wins + r.ties / 2 - (me.wins + me.ties / 2),
            favorite: titleRace(me.title_pct, r.title_pct) === "lead",
            race: titleRace(me.title_pct, r.title_pct),
          }
        : null,
    order: me?.title_pct ?? bracketTitle ?? c.bracket?.decided?.title_pct ?? -1,
  };
}

/**
 * The tile's first move: this week's first named lineup move (it locks
 * soonest), else the top trade card's title ("Offer X to Y, who ..."). Only
 * named moves count: the "do nothing" league calls never become a move.
 */
export function attachFirstMove(
  tile: TeamTile,
  args: { lineupMove?: string | null; items: ReadonlyArray<{ kind: string; league_id: string | null; title: string; priority: number }> },
): TeamTile {
  const trade = args.items
    .filter((i) => i.kind === "trade" && i.league_id === tile.leagueId)
    .sort((a, b) => b.priority - a.priority)[0];
  return { ...tile, move: args.lineupMove ?? trade?.title ?? null };
}

/** A league's change in its printed playoff chance since the results week (`playoffDelta`). */
export type PlayoffChange = { delta: number; now: number; week: number };

/**
 * The tile's "Playoffs ▲5 wk 13" (#657). Set only when the change is for the
 * same printed chance the tile shows, so the arrow never disagrees with the
 * number beside it; nothing when the chance is 0% both weeks.
 */
export function withPlayoffChange(t: TeamTile, change: PlayoffChange | null | undefined): TeamTile {
  if (!t.playoff || !change || t.inBracket) return t;
  if (printedPct(t.playoff.pct) !== printedPct(change.now)) return t;
  // No move prints nothing, as in the week table (design-qa on #894).
  if (change.delta === 0) return t;
  return { ...t, playoffChange: { delta: change.delta, week: change.week } };
}


/**
 * /home's team tiles, best order first: one builder for the page and the
 * offline render, so a screenshot and the test read the same tiles (#657).
 */
export function homeTeamTiles(
  leagues: ReadonlyArray<{ leagueId: string; leagueName: string; character?: LeagueCharacter | null }>,
  args: {
    items: ReadonlyArray<{ kind: string; league_id: string | null; title: string; priority: number }>;
    firstMoves?: Record<string, string | null> | null;
    playoffChanges?: Record<string, PlayoffChange | null>;
    /** Each league's game against the clock (`gameClockFor`). */
    clockOf?: (leagueId: string) => GameClock;
  },
): TeamTile[] {
  return leagues
    .flatMap((l) => {
      const t = l.character ? teamTile(l.leagueId, l.leagueName, l.character, args.clockOf?.(l.leagueId)) : null;
      return t ? [attachFirstMove(withPlayoffChange(t, args.playoffChanges?.[l.leagueId]), { lineupMove: args.firstMoves?.[l.leagueId] ?? null, items: args.items })] : [];
    })
    .sort((a, b) => b.order - a.order);
}
