/**
 * One league's week for the Tuesday Trade Desk (BUILD_SPEC PR 1, sections
 * 4 and 5): the user's result in the week that just finished, the record,
 * the playoff chance now vs before that week, and the league shifts
 * (managers whose playoff range moved, or who lost a high-value starter).
 *
 * Playoff change is the season simulator run twice on the same seed:
 * once with every final week, once without the week that just finished.
 * No storage, no new model (CANONICAL_SOURCES "Season simulator").
 */

import { inactiveRosterIds } from "@/lib/sleeper/manager-activity";
import type { SleeperMatchup, SleeperPlayer } from "@/lib/sleeper/schemas";
import { FAIR_BAND, offerablePieces, offerFairness, UNAVAILABLE_STATUSES } from "@/lib/strategy/verdict/ask";
import { buildSimInputFromSleeper } from "@/lib/strategy/verdict/from-sleeper";
import { recentProductionReader, type RecentProduction } from "@/lib/players/recent-production";
import { simulateSeason, type TeamOdds } from "@/lib/strategy/verdict/season-sim";
import { formatOdds, printedPct as printedPctCanonical } from "@/lib/strategy/verdict/format-odds";

export type PlayoffRange = "favorite" | "in_the_hunt" | "bubble" | "long_shot" | "no_chance";

/** Ranges by playoff chance (BUILD_SPEC section 5). */
export function playoffRange(raw: number): PlayoffRange {
  // Classify the PRINTED number (rounded to 5), so "25%" never reads Long shot.
  if (raw < 0.02) return "no_chance";
  const p = Math.round(raw * 20) / 20;
  if (p >= 0.8) return "favorite";
  if (p >= 0.5) return "in_the_hunt";
  if (p >= 0.25) return "bubble";
  if (p >= 0.02) return "long_shot";
  return "no_chance";
}

export const RANGE_LABEL: Record<PlayoffRange, string> = {
  favorite: "Favorite",
  in_the_hunt: "In the hunt",
  bubble: "Bubble",
  long_shot: "Long shot",
  no_chance: "No chance",
};
const RANGE_ORDER: PlayoffRange[] = ["no_chance", "long_shot", "bubble", "in_the_hunt", "favorite"];

export type ShiftRole = "seller" | "buyer" | "rival";

/**
 * What a shifted manager means for you (desk1 review: the labels were
 * undefined and showed even where no trade is possible). The legend in the
 * email prints these same definitions.
 *   Seller: now a Long shot or No chance, so likely to sell veterans.
 *   Rival: rose this week while you are in the hunt or better (50%+).
 *   Buyer: Bubble or better and either lost a key starter or rose into
 *          Favorite or In the hunt, so likely to pay for help.
 * Blank (null) when none apply, and always blank in a league whose trade
 * window is closed.
 */
export const ROLE_DEFINITIONS: Record<ShiftRole, string> = {
  seller: "Seller: now a long shot or out, likely to sell veterans",
  buyer: "Buyer: still alive and lost a key starter or climbed into the hunt, likely to pay for help",
  rival: "Rival: climbed this week while you are 50% or better",
};

export interface LeagueShift {
  roster_id: number;
  manager: string;
  /** null for an injury-only row (no range move). */
  from: PlayoffRange | null;
  to: PlayoffRange | null;
  injury: { player: string; status: string } | null;
  /** The cause first (result, record, injury), then the odds change. */
  why: string;
  /** null where no label applies or trading is closed in this league. */
  role: ShiftRole | null;
  /**
   * What this manager means for you, said concretely (Isaiah, 2026-11-26:
   * "I genuinely don't understand what buyer/seller is telling me").
   * "Offer X (40) for Ja'Marr Chase (42): he would start over your Y", "Rival: 1 game back
   * of you", "Needs a RB with Bijan Robinson out". null with no role.
   * The email may replace a buyer's action with the trade card it ties to.
   */
  action: string | null;
  /** Player names inside `action` (user-supplied names for the copy lint). */
  action_players: string[];
}

export type WeekResult =
  | { kind: "h2h"; my: number; opp: number; opp_label: string; won: boolean | null }
  | { kind: "points_rank"; rank: number; teams: number };

export interface LeagueWeek {
  results_week: number;
  record: { wins: number; losses: number; ties: number };
  result: WeekResult | null;
  playoff_now: number | null;
  playoff_before: number | null;
  shifts: LeagueShift[];
  /** Why there are no odds (simulator declined), never stale numbers. */
  odds_note: string | null;
  /**
   * Every manager label in the league. Any of them can be printed (a shift's
   * "Lost 88.2-131.4 to X"), and they are user-chosen, so the copy lint
   * blanks them all (incident #541: an opponent's team name with "!").
   */
  managers?: string[];
}

export interface WeekRosterInput {
  roster_id: number;
  manager: string;
  is_me: boolean;
  player_ids: string[];
  /** Starters in the week that just finished (results, key-injury rows). */
  starters: string[];
  /** The lineup set for the week ahead: offers come from outside it. Falls back to `starters`. */
  lineup?: string[];
}

/** League-wide value rank cutoff for a "key injury" row. */
const KEY_STARTER_VALUE_RANK = 36;
const OUT_STATUSES = UNAVAILABLE_STATUSES;

const round1 = (n: number) => Math.round(n * 10) / 10;
/** Scores print with one decimal, so a 100.2-100.4 loss never reads as a tie. */
export const fmtScore = (n: number) => n.toFixed(1);

export function buildLeagueWeek(args: {
  rosters: WeekRosterInput[];
  matchupsByWeek: Record<number, SleeperMatchup[]>;
  resultsWeek: number;
  playoffWeekStart: number;
  playoffTeams: number;
  /** Sleeper league_average_match (playoffSettings().medianGame). */
  medianGame?: boolean;
  bestBall: boolean;
  /** Trade window open in this league (tradeWindow canonical). Closed: no for-you labels. */
  tradeOpen?: boolean;
  seed?: number;
  /** Player meta for injury status; values for the top-N cutoff. */
  players?: Map<string, SleeperPlayer>;
  valueById?: Record<string, number>;
  /** Snapshot league_type: what the user may offer a seller (offerablePieces). Defaults to redraft (the strict rule). */
  leagueType?: "redraft" | "keeper" | "dynasty";
  /** Players a seller line never offers: a build plan's young core (plan-read keep), so League shifts and Your dynasty plans agree. */
  protectedIds?: Set<string>;
  /** NFL teams with a game in the week ahead; null or absent skips the bye check. */
  playingTeams?: Set<string> | null;
}): LeagueWeek {
  const me = args.rosters.find((r) => r.is_me);
  const ids = args.rosters.map((r) => r.roster_id);
  const label = new Map(args.rosters.map((r) => [r.roster_id, r.manager]));

  const simFor = (firstUnplayedWeek: number) =>
    simulateSeason(
      buildSimInputFromSleeper({
        rosterIds: ids,
        matchupsByWeek: args.matchupsByWeek,
        firstUnplayedWeek,
        playoffWeekStart: args.playoffWeekStart,
        playoffTeams: args.playoffTeams,
        medianGame: args.medianGame,
        // Today's injuries in both runs, so the week-over-week change is the result, not the news.
        players: args.players,
      }),
      { seed: args.seed },
    );
  const now = simFor(args.resultsWeek + 1);
  const before = simFor(args.resultsWeek);
  const sim = buildSimInputFromSleeper({
    rosterIds: ids,
    matchupsByWeek: args.matchupsByWeek,
    firstUnplayedWeek: args.resultsWeek + 1,
    playoffWeekStart: args.playoffWeekStart,
    playoffTeams: args.playoffTeams,
    medianGame: args.medianGame,
  });
  const mine = me ? sim.teams.find((t) => t.roster_id === me.roster_id) : undefined;
  const record = { wins: mine?.wins ?? 0, losses: mine?.losses ?? 0, ties: mine?.ties ?? 0 };

  // Result of the week that just finished.
  let result: WeekResult | null = null;
  const rows = args.matchupsByWeek[args.resultsWeek] ?? [];
  const myRow = me ? rows.find((r) => r.roster_id === me.roster_id) : undefined;
  if (myRow && rows.length > 0) {
    const my = round1(myRow.points ?? 0);
    const opp = myRow.matchup_id != null
      ? rows.find((r) => r.matchup_id === myRow.matchup_id && r.roster_id !== myRow.roster_id)
      : undefined;
    if (args.bestBall || !opp) {
      const rank = 1 + rows.filter((r) => (r.points ?? 0) > (myRow.points ?? 0)).length;
      result = { kind: "points_rank", rank, teams: rows.length };
    } else {
      const o = round1(opp.points ?? 0);
      result = { kind: "h2h", my, opp: o, opp_label: label.get(opp.roster_id) ?? "your opponent", won: my === o ? null : my > o };
    }
  }

  /** "Lost 88.2-131.4 to Gridirongoat, now 3-8" for a roster's finished week. */
  const weekCause = (rid: number): string | null => {
    const t = sim.teams.find((x) => x.roster_id === rid);
    const recNow = t ? `now ${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ""}` : null;
    const row = rows.find((x) => x.roster_id === rid);
    if (!row) return recNow;
    const pts = round1(row.points ?? 0);
    const opp = !args.bestBall && row.matchup_id != null
      ? rows.find((x) => x.matchup_id === row.matchup_id && x.roster_id !== rid)
      : undefined;
    if (!opp) return [`Scored ${fmtScore(pts)}`, recNow].filter(Boolean).join(", ");
    const o = round1(opp.points ?? 0);
    const who = label.get(opp.roster_id) ?? "their opponent";
    const res = pts === o ? `Tied ${who} ${fmtScore(pts)}-${fmtScore(o)}` : pts > o ? `Beat ${who} ${fmtScore(pts)}-${fmtScore(o)}` : `Lost ${fmtScore(pts)}-${fmtScore(o)} to ${who}`;
    return [res, recNow].filter(Boolean).join(", ");
  };

  const oddsNow: Record<number, TeamOdds> | null = now.ok ? now.odds : null;
  const oddsBefore: Record<number, TeamOdds> | null = before.ok ? before.odds : null;

  const shifts: LeagueShift[] = [];
  const inactive = inactiveRosterIds(args.matchupsByWeek, args.resultsWeek);
  if (me && oddsNow) {
    const myNow = oddsNow[me.roster_id]?.playoff_pct ?? 0;
    const iContend = myNow >= 0.5;
    // Value rank across the whole league, for the key-injury cutoff.
    const allIds = args.rosters.flatMap((r) => r.player_ids);
    const ranked = [...allIds].sort((a, b) => (args.valueById?.[b] ?? 0) - (args.valueById?.[a] ?? 0));
    const keyIds = new Set(ranked.slice(0, KEY_STARTER_VALUE_RANK).filter((id) => (args.valueById?.[id] ?? 0) > 0));
    // One seller per give piece: the same bench player is never offered twice in a league (#331 review).
    const offered = new Set<string>();
    const recent = recentProductionReader({ matchupsByWeek: args.matchupsByWeek, throughWeek: args.resultsWeek });
    for (const r of args.rosters) {
      if (r.is_me) continue;
      const a = oddsBefore?.[r.roster_id]?.playoff_pct;
      const b = oddsNow[r.roster_id]?.playoff_pct;
      if (b == null) continue;
      const to = playoffRange(b);
      const from = a == null ? null : playoffRange(a);
      const moved = from != null && from !== to;
      const hurt = r.starters
        .filter((id) => keyIds.has(id))
        .map((id) => args.players?.get(id))
        .find((p) => p && p.injury_status && OUT_STATUSES.has(p.injury_status));
      if (!moved && !hurt) continue;
      const up = moved && RANGE_ORDER.indexOf(to) > RANGE_ORDER.indexOf(from!);
      const name = hurt ? hurt.full_name || [hurt.first_name, hurt.last_name].filter(Boolean).join(" ") : "";
      const why = [
        weekCause(r.roster_id),
        hurt ? `${name} is ${hurt.injury_status}` : null,
        moved && a != null ? `playoff chance ${fmtPct(a)} to ${fmtPct(b)}` : null,
      ].filter(Boolean).join("; ");
      const alive = RANGE_ORDER.indexOf(to) >= RANGE_ORDER.indexOf("bubble");
      const intoHunt = up && (to === "favorite" || to === "in_the_hunt");
      // A manager who set no lineup (scored 0.0) will not answer an offer (#240).
      const role: ShiftRole | null = args.tradeOpen === false || inactive.has(r.roster_id)
        ? null
        : to === "long_shot" || to === "no_chance"
          ? "seller"
          : up && iContend
            ? "rival"
            : alive && (hurt || intoHunt)
              ? "buyer"
              : null;
      const act = role ? shiftAction({ role, roster: r, me, sim, hurt: hurt ? { name, position: hurt.position ?? null } : null, players: args.players, valueById: args.valueById, playoffPct: b, leagueType: args.leagueType, offered, protectedIds: args.protectedIds, playingTeams: args.playingTeams, recent }) : null;
      shifts.push({
        roster_id: r.roster_id,
        manager: r.manager,
        from: moved ? from : null,
        to: moved ? to : null,
        injury: hurt ? { player: name, status: hurt.injury_status! } : null,
        why,
        role,
        action: act?.text ?? null,
        action_players: act?.players ?? [],
      });
    }
  }

  return {
    results_week: args.resultsWeek,
    record,
    result,
    playoff_now: me && oddsNow ? oddsNow[me.roster_id]?.playoff_pct ?? null : null,
    playoff_before: me && oddsBefore ? oddsBefore[me.roster_id]?.playoff_pct ?? null : null,
    shifts,
    odds_note: now.ok ? null : now.reason,
    managers: args.rosters.map((r) => r.manager),
  };
}

const SKILL = new Set(["QB", "RB", "WR", "TE"]);
/** How a seller line names an injured piece, so the user can judge the offer (#326). */
const STATUS_WORDS: Record<string, string> = { IR: "on IR", PUP: "on PUP", Suspended: "suspended", Out: "out this week", NA: "not active", COV: "on the COVID list", Doubtful: "Doubtful", Questionable: "Questionable" };
/** The trade fairness band, owned by the offer canonical (ask.ts). */
export { FAIR_BAND };
const playerName = (p: SleeperPlayer | undefined) =>
  p ? p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" ") : "";

/**
 * "He would start over your X" needs a real per-game edge, not noise (#332
 * review: Rashod Bateman 5.8 over Tez Johnson 5.7). FIXME(#333): hardcoded, no
 * canonical yet: at least START_OVER_MIN_PTS and START_OVER_MIN_SHARE more
 * per game; calibrate against graded lineup calls.
 */
export const START_OVER_MIN_PTS = 2;
export const START_OVER_MIN_SHARE = 0.1;
export function clearlyOutscores(target: number, current: number): boolean {
  return target - current >= Math.max(START_OVER_MIN_PTS, current * START_OVER_MIN_SHARE);
}

/** The concrete "for you" line behind a role. Pure over the week's inputs. */
export function shiftAction(a: {
  role: ShiftRole;
  roster: WeekRosterInput;
  me: WeekRosterInput;
  sim: { teams: Array<{ roster_id: number; wins: number; losses: number; ties: number }> };
  hurt: { name: string; position: string | null } | null;
  players?: Map<string, SleeperPlayer>;
  valueById?: Record<string, number>;
  /** This manager's playoff chance now (0-1), the reason a seller sells. */
  playoffPct?: number | null;
  leagueType?: "redraft" | "keeper" | "dynasty";
  /** Give pieces already offered to another seller in this league; the pick is added to it. */
  offered?: Set<string>;
  /** Never offered (a build plan's young core). */
  protectedIds?: Set<string>;
  /** NFL teams with a game in the week ahead (null: schedule unknown, no bye check). */
  playingTeams?: Set<string> | null;
  /** Recent points (recentProductionReader over this league's finished weeks). */
  recent?: (id: string) => RecentProduction | null;
}): { text: string; players: string[] } | null {
  if (a.role === "rival") {
    const t = a.sim.teams.find((x) => x.roster_id === a.roster.roster_id);
    const mine = a.sim.teams.find((x) => x.roster_id === a.me.roster_id);
    if (!t || !mine) return null;
    const gap = mine.wins + mine.ties / 2 - (t.wins + t.ties / 2);
    const g = Math.abs(gap);
    const games = `${g % 1 ? g.toFixed(1) : g} ${g === 1 ? "game" : "games"}`;
    return { text: gap === 0 ? "Rival: now tied with you" : gap > 0 ? `Rival: now ${games} back of you` : `Rival: now ${games} ahead of you`, players: [] };
  }
  if (a.role === "seller") {
    // Isaiah, 2026-12-01: "Could sell you Jonathan Taylor or Parker Washington"
    // said nothing he could act on. A seller line now names one player who
    // would start for you this week over your weakest healthy starter at his
    // position, and a bench player of yours inside the fairness band (value
    // within FAIR_BAND) to offer for him. No such pair, no line.
    const pos = (p: SleeperPlayer | undefined) => (p?.position ?? "").toUpperCase();
    const v = (id: string) => a.valueById?.[id] ?? 0;
    // Doubtful counts as out here: a target has to be able to start for you this week.
    const fit = (id: string) => { const st = a.players?.get(id)?.injury_status ?? ""; return !OUT_STATUSES.has(st) && st !== "Doubtful"; };
    const lineup = a.me.lineup ?? a.me.starters;
    const myStarters = new Set(lineup);
    const worstAt = (p: string) =>
      lineup
        .filter((id) => pos(a.players?.get(id)) === p && fit(id))
        .sort((x, y) => v(x) - v(y))[0];
    const targets = a.roster.player_ids
      .map((id) => ({ id, p: a.players?.get(id) }))
      .filter((x) => x.p && SKILL.has(pos(x.p)) && fit(x.id) && v(x.id) > 0)
      // "He would start over your X" is a this-week claim: a target on bye (or with no NFL team) can't (#331 review).
      .filter((x) => !a.playingTeams || (!!x.p?.team && a.playingTeams.has(x.p.team)))
      .sort((x, y) => v(y.id) - v(x.id) || x.id.localeCompare(y.id));
    // The piece offered comes from the offer canonical (issue #326): inside
    // the fairness band, never an injured player in redraft, and in dynasty
    // an injured or older piece only on the rebuilder's terms.
    const rebuilding = a.playoffPct != null && a.playoffPct < 0.5;
    const bench = a.me.player_ids
      .filter((id) => !myStarters.has(id) && !a.offered?.has(id) && !a.protectedIds?.has(id))
      .map((id) => {
        const p = a.players?.get(id);
        return { player_id: id, name: playerName(p), position: pos(p), value: v(id), age: typeof p?.age === "number" ? p.age : null, status: p?.injury_status ?? null };
      });
    for (const t of targets) {
      const worst = worstAt(pos(t.p));
      if (!worst || Math.round(v(t.id)) <= Math.round(v(worst))) continue;
      // "He would start over your X" is about this week's points, not trade value (#332 review: Kaelon Black,
      // 0.6 points, "would start over" Jordan Mason, 16.2). He must be outscoring X per game lately
      // (games he played: a bye week is not a bad game).
      if (a.recent) {
        const [rt, rw] = [a.recent(t.id)?.perGame ?? null, a.recent(worst)?.perGame ?? null];
        if (rt == null || (rw != null && !clearlyOutscores(rt, rw))) continue;
      }
      const give = offerablePieces({
        targetValue: v(t.id),
        targetAge: typeof t.p?.age === "number" ? t.p.age : null,
        pieces: bench,
        leagueType: a.leagueType ?? "redraft",
        sellerRebuilding: rebuilding,
      })[0];
      if (!give) continue;
      a.offered?.add(give.player_id);
      const [get, out] = [playerName(t.p), playerName(a.players?.get(worst))];
      // Any injury tag the other manager will see on Sleeper is named, Questionable included (#331 review).
      const hurtNote = give.status && (OUT_STATUSES.has(give.status) || STATUS_WORDS[give.status]) ? `, ${STATUS_WORDS[give.status] ?? "out this week"}` : "";
      // The reason they sell, tied to the named player so two sellers in one
      // league never print the same sentence (the brief lint bans repeats).
      // Odds go through fmtPct, the rounding every other line uses.
      const why = rebuilding
        ? `At ${fmtPct(a.playoffPct!)} to make the playoffs, ${get} is worth more to them as a trade chip. `
        : "";
      return {
        text: `${why}Offer ${give.name} (${Math.round(give.value)}${hurtNote}) for ${get} (${Math.round(v(t.id))}), ${offerFairness(give.value, v(t.id))}: he would start over your ${out} (${Math.round(v(worst))}).`,
        players: [get, give.name, out],
      };
    }
    return null;
  }
  // Buyer.
  if (a.hurt) {
    const pos = (a.hurt.position ?? "").toUpperCase();
    return { text: `Needs ${SKILL.has(pos) ? `a ${pos}` : "help"} with ${a.hurt.name} out`, players: [a.hurt.name] };
  }
  // Climbed into contention with no named need: nothing concrete to do, so
  // no line (Isaiah, 2026-11-27). A trade card in this league can still
  // name what they could pay (render.ts forYou).
  return null;
}

/** The printed probability as a number; the one canonical lives in format-odds.ts. */
export const printedPct = printedPctCanonical;

/** Probabilities as printed in the brief: the canonical with "<2%" / ">98%" ends. */
export function fmtPct(p: number): string {
  return formatOdds(p, { style: "symbol" });
}
