/**
 * League standings, the way Sleeper ranks a league: wins, then ties, then
 * points for. THE one sort for every surface that says where a team sits
 * (the league page strip and table, Coach's `me.standing` and every
 * `opponents[i].standing`).
 *
 * Bug class avoided: 2026-12-10 Isaiah, Dynasty Disasters. Coach had the
 * user's record (0-12) but no opponent's, and called Sweat91 "0-13" while
 * he sat 10-2 in first place, so its read of the seller ("wants to win now
 * because his window is open" on a winless team) was built on the wrong
 * team. Locked by evals/coach-trade-pricing.test.ts on the real-league
 * snapshot.
 */

export type StandingRow = {
  roster_id: number;
  wins: number;
  losses: number;
  ties: number;
  fpts: number;
};

type RosterLike = { roster_id: number; settings?: Record<string, unknown> | null };

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function sortedStandings(rosters: RosterLike[]): StandingRow[] {
  const scored = rosters.map((r) => {
    const s = (r.settings ?? {}) as Record<string, unknown>;
    return {
      roster_id: r.roster_id,
      wins: num(s.wins),
      losses: num(s.losses),
      ties: num(s.ties),
      fpts: num(s.fpts) + num(s.fpts_decimal) / 100,
    };
  });
  scored.sort((a, b) => b.wins - a.wins || b.ties - a.ties || b.fpts - a.fpts || a.losses - b.losses);
  return scored;
}

export function calcStanding(
  rosters: RosterLike[],
  rosterId: number,
): { rank: number; wins: number; losses: number; ties: number } | null {
  const scored = sortedStandings(rosters);
  const rank = scored.findIndex((x) => x.roster_id === rosterId) + 1;
  const me = scored.find((x) => x.roster_id === rosterId);
  if (!me || rank === 0) return null;
  return { rank, wins: me.wins, losses: me.losses, ties: me.ties };
}

const ORD = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** "10-2", "6-6-1". */
export function recordLabel(r: { wins: number; losses: number; ties: number }): string {
  return `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;
}

/** "1st of 12" from the canonical sort. */
export function standingLabel(rank: number, of: number): string {
  return `${ORD(rank)} of ${of}`;
}
