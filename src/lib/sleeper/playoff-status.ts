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
  if (w.length === 0) return none("unknown");
  const me = args.rosterId;
  const opp = (e: SleeperBracketEntry) => (e.t1 === me ? e.t2 ?? null : e.t1 ?? null);

  const champ = w.find((e) => e.p === 1 && e.w === me);
  if (champ && (champ.r ?? 0) < round) return { ...none("champion"), final: true };

  const here = w.find((e) => e.r === round && has(e, me));
  if (here) {
    const final = here.p === 1;
    const placement = here.p != null && here.p !== 1;
    return { kind: placement ? "consolation" : "alive", round, opponentRosterId: opp(here), final };
  }
  const cons = lb.find((e) => e.r === round && has(e, me));
  if (cons) return { kind: "consolation", round, opponentRosterId: opp(cons), final: false };

  const roundSet = w.filter((e) => e.r === round);
  if (roundSet.length > 0 && roundSet.some((e) => e.t1 == null || e.t2 == null)) {
    // Teams for this round not filled in yet: a bye team may be about to appear.
    if (w.some((e) => (e.r ?? 0) > round && has(e, me))) return none("bye");
    if (!w.some((e) => has(e, me) && e.l === me)) return none("unknown");
  }
  if (w.some((e) => (e.r ?? 0) > round && has(e, me))) return none("bye");
  return none("eliminated");
}

/** One plain line for a playoff week, shown where the season odds would be. */
export function playoffStatusLine(s: PlayoffStatus, opponentLabel: string | null): string {
  const vs = opponentLabel ? ` vs ${opponentLabel}` : "";
  switch (s.kind) {
    case "alive":
      return s.final ? `Title game this week${vs}.` : `Playoffs, round ${s.round}${vs}.`;
    case "consolation":
      return `Consolation game this week${vs}.`;
    case "bye":
      return s.round <= 1 ? `First-round bye; you play in round ${s.round + 1}.` : `Bye this week; you play in round ${s.round + 1}.`;
    case "eliminated":
      return "Out of the playoffs.";
    case "champion":
      return "League champion.";
    default:
      return "Bracket not posted yet.";
  }
}
