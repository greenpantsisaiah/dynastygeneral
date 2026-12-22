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
export const BUILD_AGE_BANDS: readonly [number, number] = [25.3, 26.2];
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
/** Room chip colors (Tailwind), one set for the /home map, the league scout's room grid and its team cards. */
export const ROOM_CHIP_CLASS: Record<RoomLevel, string> = {
  elite: "bg-emerald-700 text-white",
  strong: "bg-emerald-100 text-emerald-900",
  middle: "bg-stone-100 text-stone-600",
  light: "bg-red-100 text-red-800",
};

/** The footnote every surface prints under the rooms (numbers from the constants above). */
export const ROOMS_FOOTNOTE = `Each room is ranked in its league by the value of its starters plus one backup. Elite: top 3 and at least ${ROOM_ELITE_INDEX} times the league's average share of value at that position. Light: bottom 3 and at most ${ROOM_LIGHT_INDEX} times it.`;

/** Rooms packed for the signed map payload: "m9,l9,e1,s4" in QB, RB, WR, TE order. */
export function packRooms(rooms: Record<BuildPos, RoomRead>): string {
  return BUILD_POSITIONS.map((p) => `${rooms[p].level[0]}${rooms[p].rank}`).join(",");
}
export function unpackRooms(s: string): Array<{ pos: BuildPos; level: RoomLevel; rank: number }> | null {
  const parts = s.split(",");
  if (parts.length !== 4) return null;
  const lv: Record<string, RoomLevel> = { e: "elite", s: "strong", m: "middle", l: "light" };
  const out = parts.map((x, i) => ({ pos: BUILD_POSITIONS[i], level: lv[x[0]], rank: Number(x.slice(1)) }));
  return out.every((r) => r.level && Number.isInteger(r.rank) && r.rank > 0 && r.rank < 40) ? out : null;
}

/**
 * What the fixed cutoffs were measured on: every roster in the 8 leagues of the Dec 15 2026 real-league capture
 * (PLAYOFF_WEEK_PIN in evals/fixtures/real-leagues/load.ts, classify.ts), and how many of them each band holds.
 * The cutoffs are rounded thirds, so the bands are not exact thirds (stats steward on #852): copy prints the counts,
 * never "a third". evals/team-build-measured.test.ts recounts them on that pin.
 */
export const BUILD_ROSTERS_MEASURED = 92;
export const BUILD_LEAGUES_MEASURED = 8;
// Recounted 2026-12-20 (#965): redraft and best ball rosters score on the market with no dynasty rubric.
export const AGE_BAND_COUNT: Record<AgeBand, number> = { young: 29, prime: 34, veteran: 29 };
export const STAR_BAND_COUNT: Record<StarBand, number> = { deep: 29, even: 33, stars: 30 };
const sharePct = (x: number) => `${Math.round(x * 100)}%`;
const measured = `the ${BUILD_ROSTERS_MEASURED} rosters we measured`;
const AGE_GROUP: Record<AgeBand, string> = { young: "youngest", prime: "middle", veteran: "oldest" };
const ageGroup = (a: AgeBand) => `the ${AGE_GROUP[a]} ${AGE_BAND_COUNT[a]} of ${measured}`;
/** Who the measured rosters are, said once under the nine builds. */
export const BUILD_MEASURED_NOTE = `The cutoffs come from ${BUILD_ROSTERS_MEASURED} rosters in ${BUILD_LEAGUES_MEASURED} Sleeper leagues (dynasty, keeper, redraft and best ball), not from your league.`;
/**
 * What each band measures, in words, with the cutoffs from the constants above. Each sentence states only the
 * measurement (stats steward on #852): no quality, depth, injury or trade claim, and no forecast.
 */
export const AGE_BAND_MEANS: Record<AgeBand, string> = {
  young: `Core age ${BUILD_AGE_BANDS[0]} or under, ${ageGroup("young")}.`,
  prime: `Core age over ${BUILD_AGE_BANDS[0]} and up to ${BUILD_AGE_BANDS[1]}, ${ageGroup("prime")}.`,
  veteran: `Core age over ${BUILD_AGE_BANDS[1]}, ${ageGroup("veteran")}.`,
};
export const STAR_BAND_MEANS: Record<StarBand, string> = {
  stars: `The top 3 players hold over ${sharePct(BUILD_STAR_BANDS[1])} of the top ${BUILD_TOP_N}'s value.`,
  even: `The top 3 players hold over ${sharePct(BUILD_STAR_BANDS[0])} and up to ${sharePct(BUILD_STAR_BANDS[1])} of the top ${BUILD_TOP_N}'s value.`,
  deep: `The top 3 players hold ${sharePct(BUILD_STAR_BANDS[0])} or less of the top ${BUILD_TOP_N}'s value.`,
};
/** The short cutoff labels the nine-builds grid prints on its rows and columns. */
export const AGE_BAND_RANGE: Record<AgeBand, string> = {
  young: `${BUILD_AGE_BANDS[0]} or under`,
  prime: `over ${BUILD_AGE_BANDS[0]}, up to ${BUILD_AGE_BANDS[1]}`,
  veteran: `over ${BUILD_AGE_BANDS[1]}`,
};
export const STAR_BAND_RANGE: Record<StarBand, string> = {
  stars: `over ${sharePct(BUILD_STAR_BANDS[1])}`,
  even: `over ${sharePct(BUILD_STAR_BANDS[0])}, up to ${sharePct(BUILD_STAR_BANDS[1])}`,
  deep: `${sharePct(BUILD_STAR_BANDS[0])} or less`,
};
/**
 * What each of the nine builds (age band x star band) means, one line each: the two band sentences. ONE source for
 * the /team-type landing and the claims row. The direction to take comes from the plan (posture/plan.ts), never
 * from the build.
 */
export const BUILD_MEANS: Record<AgeBand, Record<StarBand, string>> = Object.fromEntries(
  (["young", "prime", "veteran"] as AgeBand[]).map((a) => [a, Object.fromEntries((["stars", "even", "deep"] as StarBand[]).map((s) => [s, `${AGE_BAND_MEANS[a]} ${STAR_BAND_MEANS[s]}`]))]),
) as Record<AgeBand, Record<StarBand, string>>;
export const BUILD_AGE_ORDER: AgeBand[] = ["young", "prime", "veteran"];
export const BUILD_STAR_ORDER: StarBand[] = ["stars", "even", "deep"];
/** How many builds the two bands make (the "9" every ad and page prints). */
export const BUILD_COUNT = BUILD_AGE_ORDER.length * BUILD_STAR_ORDER.length;
export function buildMeans(b: { ageBand: AgeBand; starBand: StarBand }): string {
  return BUILD_MEANS[b.ageBand][b.starBand];
}
/**
 * A team's own number, rounded only as far as keeps it on its own side of the cutoff: a 25.34 core is Prime, so it
 * prints "25.34", never "25.3" (the Young cutoff) and never a moved number (stats steward on #852).
 */
function shownAge(age: number, band: AgeBand): string {
  for (const d of [1, 2, 3]) if (ageBandOf(Number(age.toFixed(d))) === band) return age.toFixed(d);
  return String(age);
}
function shownShare(share: number, band: StarBand): string {
  for (const d of [0, 1, 2]) if (starBandOf(Number((share * 100).toFixed(d)) / 100) === band) return `${(share * 100).toFixed(d)}%`;
  return `${share * 100}%`;
}
/**
 * One team's own build read, with its own two numbers: "Core age 25.9, in the middle 34 of the 92 rosters we
 * measured (over 25.3, up to 26.2)." and "The top 3 players hold 46% of the top 15's value (stars: over 43%)."
 * `age: false` drops the age sentence (redraft and best ball: nothing carries over, so age means nothing there).
 */
export function buildRead(b: Pick<TeamBuild, "age" | "topShare" | "ageBand" | "starBand">, opts: { age?: boolean } = {}): string[] {
  const star = `The top 3 players hold ${shownShare(b.topShare, b.starBand)} of the top ${BUILD_TOP_N}'s value (${STAR_WORD[b.starBand]}: ${STAR_BAND_RANGE[b.starBand]}).`;
  if (opts.age === false) return [star];
  return [`Core age ${shownAge(b.age, b.ageBand)}, in ${ageGroup(b.ageBand)} (${AGE_BAND_RANGE[b.ageBand]}).`, star];
}
/** "Young, stars": the short name of one of the nine builds (no lead or light rooms). */
export function buildShortName(b: { ageBand: AgeBand; starBand: StarBand }): string {
  return `${AGE_WORD[b.ageBand]}, ${STAR_WORD[b.starBand]}`;
}

export function ageBandOf(age: number): AgeBand {
  return age <= BUILD_AGE_BANDS[0] ? "young" : age > BUILD_AGE_BANDS[1] ? "veteran" : "prime";
}
export function starBandOf(share: number): StarBand {
  return share <= BUILD_STAR_BANDS[0] ? "deep" : share > BUILD_STAR_BANDS[1] ? "stars" : "even";
}

export function buildNameLine(b: Pick<TeamBuild, "ageBand" | "starBand" | "lead" | "light">): string {
  // "balanced" is a retired posture id the brief lints out, so a build with no lead room says so in words.
  const parts = b.lead ? [AGE_WORD[b.ageBand], `${b.lead}-led`, STAR_WORD[b.starBand]] : [AGE_WORD[b.ageBand], STAR_WORD[b.starBand], "no Elite room"];
  if (b.light.length) parts.push(`light at ${b.light.join(" and ")}`);
  return parts.join(", ");
}


/** A league name as a map label: text only (no emoji), cut to `max` characters. */
export function mapLabelText(name: string, max: number): string {
  const t = name.replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, "").replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}\u2026`;
}

/**
 * The two room calls every card may print, read off the build's own rooms so no surface ranks rooms a second way:
 * the strongest room is the build's lead (an Elite room) and nothing else; the room to address is the worst of the
 * build's light rooms. A team with no Elite room has no strongest room, and a team with no light room has none to
 * address.
 */
export function roomCalls(build: Pick<TeamBuild, "rooms" | "lead" | "light">): {
  strongest: RoomRead | null;
  weakest: RoomRead | null;
} {
  const strongest = build.lead ? build.rooms[build.lead] : null;
  const weakest = [...build.light].map((p) => build.rooms[p]).sort((a, b) => b.rank - a.rank || a.index - b.index)[0] ?? null;
  return { strongest, weakest };
}
