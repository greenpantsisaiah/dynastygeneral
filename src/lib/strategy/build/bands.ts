/**
 * The build vocabulary and cutoffs (client-safe: no engine imports), shared
 * by classify.ts, the map geometry, the brief and the /home map.
 */

import type { Position } from "@/lib/strategy/archetypes/schema";

export type BuildPos = "QB" | "RB" | "WR" | "TE";
export const BUILD_POSITIONS: BuildPos[] = ["QB", "RB", "WR", "TE"];

/** Players that make up a team's core for the two axes. */
export const BUILD_TOP_N = 15;
/** A roster with fewer valued players than this gets no build (a missing value must never read as 0). */
export const BUILD_MIN_VALUED = 8;
/** Value-weighted age: at or under [0] is Young, over [1] is Veteran, else Prime. */
export const BUILD_AGE_BANDS: readonly [number, number] = [25.5, 26.3];
/** Top-3 share of top-15 value: at or under [0] is Deep, over [1] is Stars, else Even. */
export const BUILD_STAR_BANDS: readonly [number, number] = [0.38, 0.43];
/** A room leads the build when it ranks top 3 in the league AND holds this many times the league's mean share. */
export const ROOM_ELITE_INDEX = 1.25;
/** A room is light when it ranks in the league's bottom 3 AND holds at most this share of the mean. */
export const ROOM_LIGHT_INDEX = 0.75;

export type RoomLevel = "elite" | "strong" | "middle" | "light";
export type AgeBand = "young" | "prime" | "veteran";
export type StarBand = "deep" | "even" | "stars";

export interface RoomRead {
  pos: BuildPos;
  /** 1 = the best room in the league. */
  rank: number;
  of: number;
  /** This room's share of the roster's four-room starting value (0..1). */
  share: number;
  /** share / the league's mean share for the room (1 = average). */
  index: number;
  level: RoomLevel;
}

export interface TeamBuild {
  rosterId: number;
  label: string;
  isMe: boolean;
  /** Value-weighted age of the top BUILD_TOP_N players. */
  age: number;
  /** Top-3 value over top-BUILD_TOP_N value (0..1). */
  topShare: number;
  ageBand: AgeBand;
  starBand: StarBand;
  rooms: Record<BuildPos, RoomRead>;
  /** The room the build leans on, or null when no room clears the elite bar. */
  lead: BuildPos | null;
  light: BuildPos[];
  /** "Young, WR-led, stars, light at RB". */
  nameLine: string;
  /** The three most valuable players, for the map's detail panel. */
  top: Array<{ name: string; position: string | null; age: number | null }>;
}

export interface BuildPlayer {
  name: string;
  position: Position | null;
  age: number | null;
}

export const AGE_WORD: Record<AgeBand, string> = { young: "Young", prime: "Prime", veteran: "Veteran" };
export const STAR_WORD: Record<StarBand, string> = { deep: "deep", even: "even", stars: "stars" };
export const ROOM_WORD: Record<RoomLevel, string> = { elite: "Elite", strong: "Strong", middle: "Middle", light: "Light" };

export function ageBandOf(age: number): AgeBand {
  return age <= BUILD_AGE_BANDS[0] ? "young" : age > BUILD_AGE_BANDS[1] ? "veteran" : "prime";
}
export function starBandOf(share: number): StarBand {
  return share <= BUILD_STAR_BANDS[0] ? "deep" : share > BUILD_STAR_BANDS[1] ? "stars" : "even";
}

export function buildNameLine(b: Pick<TeamBuild, "ageBand" | "starBand" | "lead" | "light">): string {
  // "balanced" is a retired posture id the brief lints out, so a build with no lead room says so in words.
  const parts = b.lead ? [AGE_WORD[b.ageBand], `${b.lead}-led`, STAR_WORD[b.starBand]] : [AGE_WORD[b.ageBand], STAR_WORD[b.starBand], "no standout room"];
  if (b.light.length) parts.push(`light at ${b.light.join(" and ")}`);
  return parts.join(", ");
}

