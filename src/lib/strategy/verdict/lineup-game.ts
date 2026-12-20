/**
 * This week's playoff game read from the two lineups as set (#861 slice 3,
 * OR39). The printed game chance (`matchup_win_odds@v2`, the bracket sim)
 * reads each team's season scoring mean and known absences. It does not read
 * which players each manager has started this week. So a starter Sleeper
 * projects for 0 points (on a bye, ruled out, a stale lineup) moves nothing.
 *
 * Two outputs:
 *   - `zeros`: the starters on each side projected 0 (or not projected at all)
 *     right now, named, so a surface can say plainly what the printed chance
 *     does not count. Facts only, no number.
 *   - `win_pct`: `matchup_win_odds@v3`, the chance from each side's projected
 *     points as set, a starter projected 0 replaced by his best healthy bench
 *     player at the same position (the manager can still swap him). It is a
 *     registered hypothesis (registry.ts) and is NOT printed until the stats
 *     steward clears its bar. The spread is the season model's pooled weekly
 *     sd (`scoreModel`), the same one v2 reads.
 *
 * Projections are Sleeper's, scored for the league (fetchWeekProjections). The
 * start/sit backtest (#467, #914) found the projection alone picks winners as
 * well as the 0.75 blend, and adding recency, usage or matchup terms on top
 * only adds noise, so the projection is the per-player number here.
 */

import { normCdf } from "./norm-cdf";

export const LINEUP_GAME_TYPE = "matchup_win_odds@v3";

export type LineupZero = { id: string; name: string };
export type LineupSide = {
  /** Projected points of the lineup as set, a 0-projected starter replaced by his best bench fit. */
  expected: number;
  /** Starters projected 0 (or with no projection) right now, empty slots excluded. */
  zeros: LineupZero[];
  /** Slots left empty. */
  empty: number;
};
export type LineupGameRead = {
  prediction_type: typeof LINEUP_GAME_TYPE;
  mine: LineupSide;
  theirs: LineupSide;
  /** P(mine scores more), or null without a spread. Registered, not printed. */
  win_pct: number | null;
};

const isEmpty = (id: string | null | undefined) => !id || id === "0";

function side(args: {
  starters: Array<string | null | undefined>;
  bench: string[];
  projectionOf: (id: string) => number | null;
  positionOf: (id: string) => string | null;
  nameOf: (id: string) => string;
}): LineupSide {
  const used = new Set<string>();
  const proj = (id: string) => Math.max(0, args.projectionOf(id) ?? 0);
  let expected = 0;
  let empty = 0;
  const zeros: LineupZero[] = [];
  const filled = args.starters.filter((id): id is string => !isEmpty(id));
  empty = args.starters.length - filled.length;
  for (const id of filled) used.add(id);
  for (const id of filled) {
    const p = proj(id);
    if (p > 0) {
      expected += p;
      continue;
    }
    zeros.push({ id, name: args.nameOf(id) });
    const pos = args.positionOf(id);
    const sub = args.bench
      .filter((b) => !used.has(b) && pos != null && args.positionOf(b) === pos && proj(b) > 0)
      .sort((a, b) => proj(b) - proj(a))[0];
    if (sub) {
      used.add(sub);
      expected += proj(sub);
    }
  }
  return { expected: Math.round(expected * 10) / 10, zeros, empty };
}

export function lineupGameRead(args: {
  mine: { starters: Array<string | null | undefined>; bench: string[] };
  theirs: { starters: Array<string | null | undefined>; bench: string[] };
  projectionOf: (id: string) => number | null;
  positionOf: (id: string) => string | null;
  nameOf: (id: string) => string;
  /** The season model's pooled weekly sd per team (scoreModel). Null: no chance. */
  weeklySd: number | null;
}): LineupGameRead {
  const common = { projectionOf: args.projectionOf, positionOf: args.positionOf, nameOf: args.nameOf };
  const mine = side({ ...common, ...args.mine });
  const theirs = side({ ...common, ...args.theirs });
  const sd = args.weeklySd && args.weeklySd > 0 ? args.weeklySd * Math.SQRT2 : null;
  return {
    prediction_type: LINEUP_GAME_TYPE,
    mine,
    theirs,
    win_pct: sd ? normCdf((mine.expected - theirs.expected) / sd) : null,
  };
}
