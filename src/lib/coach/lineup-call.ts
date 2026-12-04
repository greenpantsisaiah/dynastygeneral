/**
 * This week's lineup call for Coach: the SAME read /home's lineup card and the
 * Sunday Game Day email print (loadLineupPanel -> LeagueLineup -> rowLine /
 * lineupMoves / actionVerb in email/game-day/panel.ts). Coach cites it; it
 * never re-derives a start/sit.
 *
 * Bug class: 2026-12-04 launch gate (Dynasty Disasters, 390px). /home said
 * "Fix": start LeQuint Allen over Tank Bigsby. Opened from that button, Coach
 * said the matchup tab was "not in my context", sent the user to Sleeper, and
 * listed Jayden Higgins (IR) among the starters.
 */
import { loadLineupPanel } from "@/lib/email/game-day/load";
import type { LeagueLineup } from "@/lib/email/game-day/lineup";
import { ctWhen } from "@/lib/email/game-day/lineup";
import { actionVerb, lineupMoves, rowLine } from "@/lib/email/game-day/panel";

export interface CoachLineupCall {
  week: number;
  /** "Fix" (a change to make), "Check" (a game-time call to watch), "Open" (nothing to change). The /home button verb. */
  verb: "Fix" | "Check" | "Open";
  /** The exact line /home prints beside the league's lineup button. */
  verdict: string;
  /** Every named move, in order ("start X over Y at FLEX"). Empty when nothing changes. */
  moves: string[];
  /** When the first move locks (CT), or null. */
  locks: string | null;
  /**
   * The starting lineup as read now, slot by slot (null name = empty slot).
   * `injury_status` is Sleeper's tag (Out, IR, Doubtful, Questionable) and
   * `cannot_play` names a non-injury reason (not on an active NFL roster), so
   * Coach never reads an IR starter as healthy (Tank Bigsby, 2026-12-04).
   */
  starters: Array<{ slot: string; name: string | null; injury_status: string | null; cannot_play: string | null }>;
}

export function coachLineupCall(l: LeagueLineup, week: number): CoachLineupCall {
  return {
    week,
    verb: actionVerb(l),
    verdict: rowLine(l),
    moves: lineupMoves(l),
    locks: l.lock ? ctWhen(l.lock, l.asOf) : null,
    starters: (l.startersAtSend ?? []).map((s) => ({ slot: s.slot, name: s.name, injury_status: s.injury ?? null, cannot_play: s.offRoster ?? null })),
  };
}

/** Budget for the lineup read inside a Coach turn; past it Coach runs without the call (logged). */
export const COACH_LINEUP_BUDGET_MS = 8_000;

/**
 * Load this league's lineup call, best effort and time-boxed. Null when it is
 * not the regular season, the league has no lineup this week (best ball, a
 * settled playoff week), or the read failed or ran long; failures log a tag.
 */
export async function loadCoachLineupCall(args: {
  username: string;
  leagueId: string;
  season: string | null;
  week: number | null;
  seasonType: string | null;
  budgetMs?: number;
}): Promise<{ call: CoachLineupCall | null; skipped: string | null }> {
  if (!args.username || !args.season || args.week == null || args.seasonType !== "regular") {
    return { call: null, skipped: null };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.error("[coach:lineup] lineup read exceeded", args.budgetMs ?? COACH_LINEUP_BUDGET_MS, "ms; Coach runs without it");
      resolve(null);
    }, args.budgetMs ?? COACH_LINEUP_BUDGET_MS);
  });
  const work = (async () => {
    try {
      const res = await loadLineupPanel({
        username: args.username,
        season: args.season!,
        week: args.week!,
        now: new Date(),
        logTag: "coach:lineup",
        onlyLeagueId: args.leagueId,
      });
      if ("error" in res) {
        console.error("[coach:lineup]", res.error);
        return null;
      }
      const l = res.panel.leagues.find((x) => x.leagueId === args.leagueId);
      if (l) return { call: coachLineupCall(l, res.panel.week), skipped: null };
      return { call: null, skipped: res.panel.skipped[0]?.reason ?? null };
    } catch (err) {
      console.error("[coach:lineup]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
      return null;
    }
  })();
  try {
    return (await Promise.race([work, timeout])) ?? { call: null, skipped: null };
  } finally {
    clearTimeout(timer);
  }
}
