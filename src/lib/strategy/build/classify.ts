/**
 * How a team is built (Isaiah, 2026-12-05: "characterize my teams", the builds map).
 *
 * One object per roster, read against its own league:
 *   - two true axes: the value-weighted age of the top players, and how much
 *     of that value sits in the top 3 (stars vs depth);
 *   - four room chips: each room's rank in the league and its share of the
 *     roster's starting value against the league's mean share.
 *
 * The bands are FIXED cutoffs (not per-league thirds), so one team reads the
 * same in the brief, its map image and /home, and the map's lines always match
 * the words. They sit at the thirds of the 92 rosters in the committed
 * real-league snapshot; evals/team-build.test.ts recomputes those thirds and
 * fails if the constants drift from them.
 *
 * The build never reads record, odds or picks: that is the plan (posture/plan.ts).
 */

import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";
import { getHardStarterReqs } from "@/lib/engine/roster-fit";
import { managerLabel } from "@/lib/coach/league-identity";

export * from "./bands";
import {
  BUILD_MIN_VALUED, BUILD_POSITIONS, BUILD_TOP_N, ROOM_ELITE_INDEX, ROOM_LIGHT_INDEX, ageBandOf, buildNameLine, starBandOf,
  type BuildPlayer, type BuildPos, type RoomLevel, type RoomRead, type TeamBuild,
} from "./bands";

/** The two-axis and room facts one roster carries before the league is read. */
interface RawTeam {
  rosterId: number;
  label: string;
  isMe: boolean;
  age: number;
  topShare: number;
  roomValue: Record<BuildPos, number>;
  top: TeamBuild["top"];
}

export function classifyLeagueBuilds(args: {
  snap: LeagueSnapshot;
  valueOf: (id: string) => number | undefined;
  playerOf: (id: string) => BuildPlayer | null;
}): TeamBuild[] {
  const { snap, valueOf, playerOf } = args;
  const reqs = getHardStarterReqs(snap);
  const raws: RawTeam[] = [];
  for (const r of snap.rosters) {
    const valued = r.player_ids
      .map((id) => ({ id, v: valueOf(id), p: playerOf(id) }))
      .filter((x): x is { id: string; v: number; p: BuildPlayer } => typeof x.v === "number" && x.v > 0 && !!x.p)
      .sort((a, b) => b.v - a.v);
    if (valued.length < BUILD_MIN_VALUED) continue;
    const core = valued.slice(0, BUILD_TOP_N);
    const total = core.reduce((s, x) => s + x.v, 0);
    const aged = core.filter((x) => typeof x.p.age === "number");
    const agedTotal = aged.reduce((s, x) => s + x.v, 0);
    if (!total || !agedTotal) continue;
    const age = aged.reduce((s, x) => s + x.v * (x.p.age as number), 0) / agedTotal;
    const topShare = core.slice(0, 3).reduce((s, x) => s + x.v, 0) / total;
    const roomValue = {} as Record<BuildPos, number>;
    for (const pos of BUILD_POSITIONS) {
      const size = Math.max(1, Math.round(reqs[pos] ?? 0)) + 1;
      roomValue[pos] = valued.filter((x) => x.p.position === pos).slice(0, size).reduce((s, x) => s + x.v, 0);
    }
    raws.push({
      rosterId: r.roster_id,
      label: managerLabel(r),
      isMe: !!r.is_me,
      age,
      topShare,
      roomValue,
      top: core.slice(0, 3).map((x) => ({ name: x.p.name, position: x.p.position, age: x.p.age })),
    });
  }
  const n = raws.length;
  if (!n) return [];
  const shares = raws.map((t) => {
    const all = BUILD_POSITIONS.reduce((s, p) => s + t.roomValue[p], 0) || 1;
    return Object.fromEntries(BUILD_POSITIONS.map((p) => [p, t.roomValue[p] / all])) as Record<BuildPos, number>;
  });
  const meanShare = Object.fromEntries(BUILD_POSITIONS.map((p) => [p, shares.reduce((s, x) => s + x[p], 0) / n])) as Record<BuildPos, number>;
  const rankOf = Object.fromEntries(
    BUILD_POSITIONS.map((p) => {
      const order = raws.map((t, i) => ({ i, v: t.roomValue[p] })).sort((a, b) => b.v - a.v);
      const rank = new Map<number, number>();
      order.forEach((o, k) => rank.set(o.i, k + 1));
      return [p, rank];
    }),
  ) as Record<BuildPos, Map<number, number>>;
  const strongCut = Math.ceil(n / 3);

  return raws.map((t, i) => {
    const rooms = {} as Record<BuildPos, RoomRead>;
    for (const pos of BUILD_POSITIONS) {
      const rank = rankOf[pos].get(i)!;
      const index = meanShare[pos] > 0 ? shares[i][pos] / meanShare[pos] : 1;
      const level: RoomLevel =
        rank <= 3 && index >= ROOM_ELITE_INDEX ? "elite"
          : rank <= strongCut ? "strong"
            : rank > n - 3 && index <= ROOM_LIGHT_INDEX ? "light"
              : "middle";
      rooms[pos] = { pos, rank, of: n, share: shares[i][pos], index, level };
    }
    const elite = BUILD_POSITIONS.filter((p) => rooms[p].level === "elite").sort((a, b) => rooms[b].index - rooms[a].index);
    const lead = elite[0] ?? null;
    const light = BUILD_POSITIONS.filter((p) => rooms[p].level === "light");
    const ageBand = ageBandOf(t.age);
    const starBand = starBandOf(t.topShare);
    return {
      rosterId: t.rosterId,
      label: t.label,
      isMe: t.isMe,
      age: t.age,
      topShare: t.topShare,
      ageBand,
      starBand,
      rooms,
      lead,
      light,
      nameLine: buildNameLine({ ageBand, starBand, lead, light }),
      top: t.top,
    };
  });
}

/** The population thirds of a set of builds (the test recomputes BUILD_AGE_BANDS / BUILD_STAR_BANDS with this). */
export function buildThirds(builds: Array<Pick<TeamBuild, "age" | "topShare">>): { age: [number, number]; stars: [number, number] } {
  const a = builds.map((b) => b.age).sort((x, y) => x - y);
  const s = builds.map((b) => b.topShare).sort((x, y) => x - y);
  const n = a.length;
  return { age: [a[Math.floor(n / 3)], a[Math.floor((2 * n) / 3)]], stars: [s[Math.floor(n / 3)], s[Math.floor((2 * n) / 3)]] };
}

/**
 * The reader's own build line ("Prime, WR-led, stars, light at RB"), or null when his roster has too few valued
 * players to classify. The league page's team identity panel prints this, so the page, the brief and /home
 * never name one team two ways (the panel used to print its own archetype names).
 */
export function myBuildLine(args: Parameters<typeof classifyLeagueBuilds>[0]): string | null {
  return myBuild(args)?.nameLine ?? null;
}

/** The reader's own TeamBuild (line, rooms), or null when his roster has no build. */
export function myBuild(args: Parameters<typeof classifyLeagueBuilds>[0]): TeamBuild | null {
  return classifyLeagueBuilds(args).find((b) => b.isMe) ?? null;
}
