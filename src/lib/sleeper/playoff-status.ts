/**
 * Where a roster stands in its league's playoff bracket this week, read
 * from Sleeper's winners and losers brackets. The ONE answer the Game Day
 * lineup read, /home and the weekly brief use in fantasy playoff weeks
 * (issue #238: before this, every surface went dark from playoff_week_start).
 *
 * Bracket entries: { r: round, m: match, t1, t2: roster ids (null until
 * known), w, l: winner / loser once played, p: placement game (1 = final,
 * 3 = third place, ...) }. Round r maps to a week through
 * league.settings.playoff_round_type: 0 one week per round, 1 a two-week
 * final, 2 two weeks per round.
 */

import type { SleeperBracketEntry } from "@/lib/sleeper/schemas";

export type PlayoffStatusKind =
  /** Playing in the winners bracket this round (title still possible). */
  | "alive"
  /** Playing a placement game (third place, fifth place) or a consolation round. */
  | "consolation"
  /** Seeded into a later round: no game this week. */
  | "bye"
  /** Out of the title race and no game this week. */
  | "eliminated"
  /** Won the final. */
  | "champion"
  /** Bracket not posted yet, or this round's teams not set. */
  | "unknown";

export interface PlayoffStatus {
  kind: PlayoffStatusKind;
  round: number;
  /** This week's opponent roster id, when there is a game and Sleeper has set it. */
  opponentRosterId: number | null;
  /** This round is the title game. */
  final: boolean;
  /** Placement game number from the bracket (3 = third place, 5 = fifth place), when this is one. */
  placement?: number | null;
  /** On a bye: the round and first week of this roster's next game, from its bracket entry. */
  next?: { round: number; week: number; final: boolean } | null;
}

/** First week of bracket round `round` (inverse of playoffRound). */
export function roundWeek(round: number, playoffWeekStart: number, roundType = 0): number {
  if (roundType === 2) return playoffWeekStart + 2 * (round - 1);
  return playoffWeekStart + round - 1;
}

/** "third-place" for p = 3, "fifth-place" for 5; null for the final or an unnamed game. */
export function placementName(p: number | null | undefined): string | null {
  const names: Record<number, string> = { 3: "third-place", 5: "fifth-place", 7: "seventh-place", 9: "ninth-place", 11: "eleventh-place" };
  return p != null && p !== 1 ? names[p] ?? null : null;
}

/** Bracket round played in `week`. */
export function playoffRound(week: number, playoffWeekStart: number, roundType = 0, rounds = 3): number {
  const k = week - playoffWeekStart;
  if (k < 0) return 0;
  if (roundType === 2) return Math.floor(k / 2) + 1;
  if (roundType === 1) return Math.min(k + 1, rounds);
  return k + 1;
}

const has = (e: SleeperBracketEntry, id: number) => e.t1 === id || e.t2 === id;

export type BracketFrom = { w?: number | null; l?: number | null } | null | undefined;
export const fromOf = (e: SleeperBracketEntry, side: "t1_from" | "t2_from"): BracketFrom => {
  const v = (e as Record<string, unknown>)[side];
  return v && typeof v === "object" ? (v as BracketFrom) : null;
};

/**
 * Match numbers on the title path: the title game (`p === 1`) and every
 * match whose WINNER feeds it, through a `w` link or, in a reseeding league,
 * through an open slot with no link (then every unrouted, unplaced match of
 * the round before feeds it). Placement and consolation games are off it.
 * Shared with playoffStatus so "alive" means one thing.
 */
export function titlePathMatches(winners: SleeperBracketEntry[]): Set<number> {
  const entries = winners.filter((e) => e.m != null && e.r != null);
  const byM = new Map(entries.map((e) => [e.m as number, e]));
  const wLinked = new Set<number>();
  for (const e of entries) for (const side of ["t1_from", "t2_from"] as const) {
    const f = fromOf(e, side);
    if (f?.w != null) wLinked.add(f.w);
  }
  const out = new Set<number>();
  const final = entries.find((e) => e.p === 1);
  if (!final) return out;
  const stack = [final.m as number];
  while (stack.length) {
    const m = stack.pop()!;
    if (out.has(m)) continue;
    out.add(m);
    const e = byM.get(m);
    if (!e) continue;
    for (const t of ["t1", "t2"] as const) {
      const f = fromOf(e, t === "t1" ? "t1_from" : "t2_from");
      if (f?.w != null) stack.push(f.w);
      else if (f == null && e[t] == null && e.w == null) {
        for (const x of entries) {
          if ((x.r as number) === (e.r as number) - 1 && x.p == null && !wLinked.has(x.m as number)) stack.push(x.m as number);
        }
      }
    }
  }
  return out;
}


/**
 * Winners-bracket matches that cannot lead to the title: placement games
 * (p 3, 5, 7), games fed by a loser link, and games fed by those. Read from
 * Sleeper's own links only, so a bracket with no links (round 2 before
 * Sleeper fills it) never turns a title-path game into consolation.
 */
export function consolationMatches(winners: SleeperBracketEntry[]): Set<number> {
  const entries = winners.filter((e) => e.m != null);
  const out = new Set<number>();
  for (const e of entries) if (e.p != null && e.p !== 1) out.add(e.m as number);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of entries) {
      if (e.p === 1 || out.has(e.m as number)) continue;
      const feeds = (["t1_from", "t2_from"] as const).map((side) => fromOf(e, side));
      if (feeds.some((f) => f?.l != null || (f?.w != null && out.has(f.w)))) {
        out.add(e.m as number);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Who meets whom in a round Sleeper reseeds (playoff_seed_type 1): the best
 * fixed seed draws the worst incoming seed; a match with both slots open
 * takes the best and the worst left. Shared by the title sim and the bracket
 * filled from scores, so the odds and the named opponent agree.
 */
export function reseedRound(
  matches: SleeperBracketEntry[],
  incomingIds: number[],
  seedOf: (rosterId: number) => number,
): Map<number, { t1: number | null; t2: number | null }> {
  const out = new Map<number, { t1: number | null; t2: number | null }>();
  const incoming = [...incomingIds].sort((a, b) => seedOf(b) - seedOf(a));
  const fixedSeed = (x: SleeperBracketEntry) => Math.min(x.t1 != null ? seedOf(x.t1) : Infinity, x.t2 != null ? seedOf(x.t2) : Infinity);
  for (const x of [...matches].sort((a, b) => fixedSeed(a) - fixedSeed(b))) {
    const slot = { t1: x.t1 ?? null, t2: x.t2 ?? null };
    const open = (["t1", "t2"] as const).filter((t) => x[t] == null && fromOf(x, `${t}_from`) == null);
    if (open.length === 2) {
      slot.t1 = incoming.pop() ?? null; // best remaining
      slot.t2 = incoming.shift() ?? null; // worst remaining
    } else if (open.length === 1) {
      slot[open[0]] = incoming.shift() ?? null; // worst remaining meets the fixed seed
    }
    out.set(x.m as number, slot);
  }
  return out;
}

/**
 * The losers-bracket game this roster could fill in `round` while Sleeper
 * has not named its teams (#1029): fed by one of its earlier games, or an
 * open slot with no link (a reseeding league).
 */
function openLosersGame(losers: SleeperBracketEntry[], round: number, me: number): boolean {
  const byM = new Map(losers.map((e) => [e.m, e]));
  const canHold = (e: SleeperBracketEntry | undefined, depth = 0): boolean => {
    if (!e || depth > losers.length) return false;
    if (has(e, me)) return true;
    return (["t1", "t2"] as const).some((t) => {
      if (e[t] != null) return false;
      const f = fromOf(e, `${t}_from`);
      const feeder = f?.w ?? f?.l;
      return feeder != null ? canHold(byM.get(feeder), depth + 1) : losers.some((x) => (x.r ?? 0) < (e.r ?? 0) && has(x, me));
    });
  };
  return losers.some((e) => e.r === round && canHold(e));
}

export function playoffStatus(args: {
  week: number;
  playoffWeekStart: number;
  roundType?: number;
  rosterId: number;
  winners: SleeperBracketEntry[];
  losers?: SleeperBracketEntry[];
}): PlayoffStatus {
  const w = args.winners ?? [];
  const lb = args.losers ?? [];
  const rounds = Math.max(0, ...w.map((e) => e.r ?? 0));
  const round = playoffRound(args.week, args.playoffWeekStart, args.roundType ?? 0, rounds || 3);
  const none = (kind: PlayoffStatusKind): PlayoffStatus => ({ kind, round, opponentRosterId: null, final: false });
  const bye = (): PlayoffStatus => {
    const later = w.filter((e) => (e.r ?? 0) > round && has(e, args.rosterId)).sort((a, b) => (a.r ?? 0) - (b.r ?? 0))[0];
    const r = later?.r ?? round + 1;
    return { ...none("bye"), next: { round: r, week: roundWeek(r, args.playoffWeekStart, args.roundType ?? 0), final: later?.p === 1 } };
  };
  if (w.length === 0) return none("unknown");
  const me = args.rosterId;
  const opp = (e: SleeperBracketEntry) => (e.t1 === me ? e.t2 ?? null : e.t1 ?? null);

  const champ = w.find((e) => e.p === 1 && e.w === me);
  if (champ && (champ.r ?? 0) < round) return { ...none("champion"), final: true };

  const here = w.find((e) => e.r === round && has(e, me));
  if (here) {
    const final = here.p === 1;
    // A winners-bracket game off the title path (fed by a loser, e.g. 777.'s
    // round-2 games for the round-1 losers) is a consolation game even
    // without a placement number.
    const placement = (here.p != null && here.p !== 1) || (here.m != null && consolationMatches(w).has(here.m));
    return { kind: placement ? "consolation" : "alive", round, opponentRosterId: opp(here), final, placement: placement ? here.p ?? null : null };
  }
  const cons = lb.find((e) => e.r === round && has(e, me));
  if (cons) return { kind: "consolation", round, opponentRosterId: opp(cons), final: false };

  // In the losers bracket with this round's teams not named yet: still a consolation game, opponent open.
  if (openLosersGame(lb, round, me)) return none("consolation");

  const roundSet = w.filter((e) => e.r === round);
  if (roundSet.length > 0 && roundSet.some((e) => e.t1 == null || e.t2 == null)) {
    // Teams for this round not filled in yet: a bye team may be about to appear.
    if (w.some((e) => (e.r ?? 0) > round && has(e, me))) return bye();
    if (!w.some((e) => has(e, me) && e.l === me)) return none("unknown");
  }
  if (w.some((e) => (e.r ?? 0) > round && has(e, me))) return bye();
  return none("eliminated");
}

/**
 * One plain line for a playoff week, shown where the season odds would be.
 * Every line is a game to play or a hold with the date it ends (actionable
 * rule): a bye names the week of the next game.
 */
export function playoffStatusLine(s: PlayoffStatus, opponentLabel: string | null): string {
  const vs = opponentLabel ? ` vs ${opponentLabel}` : "";
  switch (s.kind) {
    case "alive":
      return s.final ? `Title game this week${vs}.` : `Playoffs, round ${s.round}${vs}: win and you advance.`;
    case "consolation": {
      const name = placementName(s.placement);
      return name ? `${cap(name)} game this week${vs}.` : `Consolation game this week${vs}.`;
    }
    case "bye": {
      const nx = s.next;
      const lead = s.round <= 1 ? "First-round bye" : "Bye";
      if (!nx) return `${lead}: no game this week.`;
      return `${lead}: no game this week; your ${nx.final ? "title game" : `round ${nx.round} game`} is week ${nx.week}.`;
    }
    case "eliminated":
      // The surfaces with a roster add the next-season read (eliminatedRead, #265).
      return "Out of the playoffs.";
    case "champion":
      return "League champion.";
    default:
      return "Sleeper has not posted this bracket yet; your playoff game shows in the next email once it does.";
  }
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A played playoff game, for the results column ("W 141.1-115.9, into round 2"). */
export interface PlayoffResult {
  won: boolean | null;
  my: number;
  opp: number;
  /** What the result means: "into round 2", "league champion", "out of the playoffs". */
  outcome: string;
  /** Round, title or placement game the result came from ("round 1", "the title game"). */
  game: string;
  /** The game was on the title path. False for a placement or consolation game, so a record never counts one as a playoff game. */
  race: boolean;
}

/**
 * The playoff game this roster played in `week`, scored from that week's
 * Sleeper matchup rows. Null with no game that week (bye, out) or no scores.
 */
export function playoffResult(args: {
  week: number;
  playoffWeekStart: number;
  roundType?: number;
  rosterId: number;
  winners: SleeperBracketEntry[];
  losers?: SleeperBracketEntry[];
  rows: Array<{ roster_id: number; points?: number | null }>;
}): PlayoffResult | null {
  const st = playoffStatus(args);
  if ((st.kind !== "alive" && st.kind !== "consolation") || st.opponentRosterId == null) return null;
  const mine = args.rows.find((r) => r.roster_id === args.rosterId)?.points ?? null;
  const theirs = args.rows.find((r) => r.roster_id === st.opponentRosterId)?.points ?? null;
  if (mine == null || theirs == null || (mine <= 0 && theirs <= 0)) return null;
  const won = mine === theirs ? null : mine > theirs;
  const name = placementName(st.placement);
  const game = st.final ? "the title game" : st.kind === "alive" ? `round ${st.round}` : name ? `the ${name} game` : "a consolation game";
  let outcome = "";
  if (st.kind === "alive") {
    if (st.final) outcome = won ? "league champion" : "runner-up";
    else if (won) {
      const nx = (args.winners ?? []).filter((e) => (e.r ?? 0) > st.round && (e.t1 === args.rosterId || e.t2 === args.rosterId)).sort((a, b) => (a.r ?? 0) - (b.r ?? 0))[0];
      outcome = nx?.p === 1 ? "into the title game" : `into round ${st.round + 1}`;
    } else {
      const place = (args.winners ?? []).find((e) => (e.r ?? 0) > st.round && (e.t1 === args.rosterId || e.t2 === args.rosterId) && e.p != null && e.p !== 1);
      outcome = placementName(place?.p) ? `out of the title race; plays the ${placementName(place?.p)} game next` : (args.winners ?? []).some((e) => (e.r ?? 0) > st.round && (e.t1 === args.rosterId || e.t2 === args.rosterId)) ? "out of the title race" : "out of the playoffs";
    }
  }
  return { won, my: mine, opp: theirs, outcome, game, race: st.kind === "alive" };
}

/**
 * A bracket line that can honestly repeat across leagues ("Out of the
 * playoffs; ..." in two leagues). The repeat-sentence lints skip these.
 */
export function isSharedPlayoffLine(sentence: string): boolean {
  return /^(First-round bye|Bye): no game this week|^Out of the playoffs; nothing to set|^Sleeper has not posted this bracket yet|^League champion\.$/.test(sentence.trim());
}
