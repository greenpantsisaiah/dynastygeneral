/**
 * "How your teams are built" (Isaiah, 2026-12-05: the builds map belongs in
 * the Tuesday brief as an image that taps through to /home, where it is live).
 *
 * The section reads DeskLeague.builds (classifyLeagueBuilds) and nothing
 * else, so the brief, its map image and /home print the same words. Dot
 * colors come from buildDots, which keeps each plan league's plan color.
 */

import { endSentence } from "@/lib/voice/end-sentence";
import type { DeskLeague, LeagueKind } from "./model";
import { planDots } from "./plans";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { mapPayload, type MapPayload } from "@/lib/strategy/build/map-image";
import { packRooms, type TeamBuild } from "@/lib/strategy/build/classify";

/** The sub's last sentence; the size fallback drops it with the map picture (render.ts). */
export const MAP_TAP_SENTENCE = "Tap the map to explore it.";

export const BUILDS_KICKER = "How your teams are built";

export interface BuildsEntry {
  leagueId: string;
  leagueName: string;
  kind: LeagueKind;
  dot: string;
  build: TeamBuild;
}

export interface BuildsSection {
  headline: string;
  sub: string;
  entries: BuildsEntry[];
  /** Every roster in the reader's leagues, for the image. */
  map: MapPayload;
  /** The image's alt text: each team's name line. */
  alt: string;
}

const isOneSeason = (k: LeagueKind) => k === "redraft" || k === "best_ball";

/** League dot colors: plan leagues keep their plan color; other leagues with a build take the next unused color. */
export function buildDots(leagues: DeskLeague[]): Map<string, string> {
  const plan = planDots(leagues);
  const used = new Set(plan.values());
  const free = BUILD_DOTS.filter((c) => !used.has(c));
  const out = new Map(plan);
  let i = 0;
  for (const l of leagues) {
    if (out.has(l.leagueId) || !l.builds?.some((b) => b.isMe)) continue;
    out.set(l.leagueId, free[i % Math.max(1, free.length)] ?? BUILD_DOTS[i % BUILD_DOTS.length]);
    i++;
  }
  return out;
}

const fmtAge = (a: number) => a.toFixed(1);

export function buildBuildsSection(leagues: DeskLeague[]): BuildsSection | null {
  const dots = buildDots(leagues);
  const entries: BuildsEntry[] = [];
  for (const l of leagues) {
    const mine = l.builds?.find((b) => b.isMe);
    if (!mine) continue;
    entries.push({ leagueId: l.leagueId, leagueName: l.leagueName.trim(), kind: l.kind, dot: dots.get(l.leagueId) ?? BUILD_DOTS[0], build: mine });
  }
  if (!entries.length) return null;
  // A reader with only one-season leagues gets no map: its age axis does not apply to a roster that resets
  // at the next draft, and the season plan prints the rooms that do (Isaiah, 2026-12-15: "Veteran, even, no
  // Elite room" read as a label with no meaning for a one-league redraft reader).
  if (entries.every((e) => isOneSeason(e.kind))) return null;
  const teams = leagues.flatMap((l) =>
    (l.builds ?? []).map((b) => ({ age: b.age, topShare: b.topShare, mine: b.isMe ? { dot: dots.get(l.leagueId) ?? BUILD_DOTS[0], label: l.leagueName.trim(), nameLine: b.nameLine, rooms: packRooms(b.rooms) } : null })),
  );
  const rosters = teams.length;
  // Age is a dynasty question (one-season leagues reset every year), so the headline compares dynasty and keeper teams only.
  const longRun = entries.filter((e) => !isOneSeason(e.kind));
  let headline: string;
  const byAge = [...longRun].sort((a, b) => a.build.age - b.build.age);
  const young = byAge[0];
  const old = byAge[byAge.length - 1];
  if (longRun.length >= 2 && fmtAge(young.build.age) !== fmtAge(old.build.age)) {
    headline = `Youngest core: ${young.leagueName} (${fmtAge(young.build.age)} years). Oldest: ${old.leagueName} (${fmtAge(old.build.age)} years).`;
  } else {
    const e = longRun[0] ?? entries[0];
    headline = endSentence(`In ${e.leagueName.trim()}, your team is ${e.build.nameLine.charAt(0).toLowerCase()}${e.build.nameLine.slice(1)}`);
  }
  const sub = `Each dot is one of the ${rosters} rosters in ${entries.length === 1 ? entries[0].leagueName : "your leagues"}. Left is younger, higher means more value in the top 3 players. ${MAP_TAP_SENTENCE}`;
  return {
    headline,
    sub,
    entries,
    map: mapPayload(teams),
    alt: entries.map((e) => `${e.leagueName.trim().replace(/\.$/, "")}: ${e.build.nameLine}`).join(". "),
  };
}

/** The line a one-season league adds: its build is shown, but age is a dynasty question. */
export function buildKindNote(kind: LeagueKind): string | null {
  return isOneSeason(kind) ? "one season, so age matters less" : null;
}
