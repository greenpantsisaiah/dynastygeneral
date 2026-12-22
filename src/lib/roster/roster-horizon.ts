/**
 * Which season a roster move is for. ONE answer for every surface that names an
 * add or a drop (the brief's claim, /home, the league page, Game Day, Coach).
 *
 * Bug class (Isaiah, 2026-12-22, Dynasty Disasters 0-15 and Finders Keepers 3-12):
 * "Isaiah Williams is not projected to play the next 2 weeks ... so he goes" for a
 * team that is out of it and built for 2027 and 2028. The drop order, the adds it
 * looked for and the sentence all read this season's next 2 weeks. OR38: roster
 * cuts out of the title race are judged on next-season value.
 *
 * Pure and client-safe. Which horizon a team is on is `rosterHorizon` in
 * strategy/posture/season.ts, beside the race read it stands on (`outOfRaceRead`).
 */

import { agePeakBand, dynastyAgeMultiplier } from "@/lib/players/age-curve";

export type RosterHorizon = "this_season" | "next_season";

/** Seasons ahead a move is judged on once this one is decided (the Strategist's horizon too). */
export const HORIZON_YEARS = 2;

/**
 * A dynasty value carried HORIZON_YEARS ahead on the canonical dynasty age curve:
 * unchanged for a player still inside his peak years by then, marked down for one
 * who will be past them. It RANKS adds and cuts; no surface prints it as a price.
 */
export function valueAhead(p: { position: string; value: number; age?: number | null }): number {
  if (p.age == null) return p.value;
  return p.value * (dynastyAgeMultiplier(p.position, p.age + HORIZON_YEARS) / Math.max(dynastyAgeMultiplier(p.position, p.age), 0.01));
}

/** "2027 and 2028" from this season's label. */
export function horizonSeasons(season: string): string {
  return `${Number(season) + 1} and ${Number(season) + HORIZON_YEARS}`;
}

const an = (pos: string) => (pos === "RB" ? "an RB" : `a ${pos}`);

/**
 * What age says about him for those seasons, as a clause after his name:
 * "is 22, still short of the usual peak years for an RB (23 to 26)". Null with no age on file.
 */
export function ageAheadClause(p: { position: string; age?: number | null }, season: string): string | null {
  if (p.age == null || !["QB", "RB", "WR", "TE"].includes(p.position)) return null;
  const [lo, hi] = agePeakBand(p.position as "QB" | "RB" | "WR" | "TE");
  const then = p.age + HORIZON_YEARS;
  const years = `the usual peak years for ${an(p.position)} (${lo} to ${hi})`;
  if (p.age < lo) return `is ${p.age}, still short of ${years}`;
  if (then <= hi) return `is ${p.age} and stays inside ${years} through ${Number(season) + HORIZON_YEARS}`;
  if (p.age <= hi) return `is ${p.age} and will be past ${years} by ${Number(season) + HORIZON_YEARS}`;
  return `is ${p.age}, already past ${years}`;
}

/** The same clause, only when age is why he is worth less ahead: he is, or will be, past his peak years. */
export function fadingClause(p: { position: string; age?: number | null }, season: string): string | null {
  if (p.age == null || !["QB", "RB", "WR", "TE"].includes(p.position)) return null;
  return p.age + HORIZON_YEARS > agePeakBand(p.position as "QB" | "RB" | "WR" | "TE")[1] ? ageAheadClause(p, season) : null;
}

/** The one sentence Coach reads beside its drop list when a move is for next season. */
export function nextSeasonBasis(season: string, maxKeepers?: number | null): string {
  const keep = maxKeepers ? ` Only ${maxKeepers} of your players carry over, so an add has to be good enough to be one of them.` : "";
  return `${horizonSeasons(season)}: this season is decided for this team, so adds and cuts are judged on value for those seasons, never on points in the coming weeks.${keep}`;
}

/**
 * The facts Coach may use to bring the seasons ahead into a start/sit answer once this season is decided:
 * each player's value today and what his age says for those seasons, highest value ahead first. Coach
 * argued well from next season when its facts were supplied and invented them when they were not (the
 * merge seat's blind read on PR 1083, Dec 22).
 */
export function nextSeasonPlayers(
  players: Array<{ name: string; position: string; value: number; age?: number | null }>,
  season: string,
  maxKeepers?: number | null,
) {
  return {
    seasons: horizonSeasons(season),
    means: `This season is decided for this team, so a start or a sit changes nothing in its title race.${maxKeepers ? ` Only ${maxKeepers} players carry over.` : ""}`,
    players: [...players]
      .sort((a, b) => valueAhead(b) - valueAhead(a))
      .map((p) => {
        const clause = ageAheadClause(p, season);
        return { name: p.name, pos: p.position, value: Math.round(p.value * 10) / 10, age_outlook: clause ? `${p.name} ${clause}` : null };
      }),
  };
}
