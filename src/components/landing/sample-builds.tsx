import { BuildMap, type BuildMapLeague } from "@/components/home/build-map";
import {
  ageBandOf,
  BUILD_POSITIONS,
  buildNameLine,
  starBandOf,
  type BuildPos,
  type RoomLevel,
  type RoomRead,
  type TeamBuild,
} from "@/lib/strategy/build/bands";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";

/**
 * Homepage sample of the builds map on /home (2026-12-08, from PR #441).
 *
 * Rendered by the SAME `BuildMap` component the app uses, so the sample
 * cannot drift from the real map. League names match the made-up leagues
 * in the hero's team tiles (sample-teams.tsx), and each of the reader's
 * teams agrees with its tile (strongest and weakest group). Band words and
 * the name line come from the app's own `ageBandOf`, `starBandOf` and
 * `buildNameLine`. Other rosters are not tappable, as on the signed-out
 * emailed map, so they carry no room reads of their own.
 */

type Rooms = Record<BuildPos, [RoomLevel, number]>;

function rooms(r: Rooms, of: number): Record<BuildPos, RoomRead> {
  return Object.fromEntries(
    BUILD_POSITIONS.map((pos) => [pos, { pos, level: r[pos][0], rank: r[pos][1], of, share: 0.25, index: 1 }]),
  ) as Record<BuildPos, RoomRead>;
}

function mine(age: number, topShare: number, r: Rooms, of: number, lead: BuildPos | null): TeamBuild {
  const ageBand = ageBandOf(age);
  const starBand = starBandOf(topShare);
  const light = BUILD_POSITIONS.filter((p) => r[p][0] === "light");
  return {
    rosterId: 1,
    label: "You",
    isMe: true,
    age,
    topShare,
    ageBand,
    starBand,
    rooms: rooms(r, of),
    lead,
    light,
    nameLine: buildNameLine({ ageBand, starBand, lead, light }),
    top: [],
  };
}

/** Deterministic spread for the rest of a league (no Math.random: the page is cached a day). */
function others(seed: number, count: number): TeamBuild[] {
  const neutral: Rooms = { QB: ["middle", 6], RB: ["middle", 6], WR: ["middle", 6], TE: ["middle", 6] };
  return Array.from({ length: count }, (_, i) => {
    const a = ((seed * 37 + i * 53) % 100) / 100;
    const s = ((seed * 61 + i * 29) % 100) / 100;
    const age = Math.round((24.3 + a * 3.2) * 10) / 10;
    const topShare = Math.round((0.31 + s * 0.2) * 1000) / 1000;
    const ageBand = ageBandOf(age);
    const starBand = starBandOf(topShare);
    return {
      rosterId: i + 2,
      label: `Team ${i + 2}`,
      isMe: false,
      age,
      topShare,
      ageBand,
      starBand,
      rooms: rooms(neutral, count + 1),
      lead: null,
      light: [],
      nameLine: buildNameLine({ ageBand, starBand, lead: null, light: [] }),
      top: [],
    };
  });
}

export const SAMPLE_BUILD_LEAGUES: BuildMapLeague[] = [
  {
    leagueId: "sample-1",
    leagueName: "Couch GMs Dynasty",
    oneSeason: false,
    dot: BUILD_DOTS[0],
    href: "#start",
    builds: [
      mine(25.9, 0.46, { QB: ["strong", 4], RB: ["middle", 7], WR: ["elite", 1], TE: ["light", 10] }, 12, "WR"),
      ...others(1, 11),
    ],
  },
  {
    leagueId: "sample-2",
    leagueName: "Bar League Dynasty",
    oneSeason: false,
    dot: BUILD_DOTS[1],
    href: "#start",
    builds: [
      mine(26.8, 0.4, { QB: ["light", 10], RB: ["elite", 3], WR: ["strong", 4], TE: ["middle", 6] }, 10, "RB"),
      ...others(2, 9),
    ],
  },
  {
    leagueId: "sample-3",
    leagueName: "Superflex Startup",
    oneSeason: false,
    dot: BUILD_DOTS[3],
    href: "#start",
    builds: [
      mine(24.6, 0.35, { QB: ["elite", 2], RB: ["light", 12], WR: ["middle", 6], TE: ["middle", 8] }, 12, "QB"),
      ...others(3, 11),
    ],
  },
];

/**
 * `leadWith` picks which made-up league opens selected. After Sleeper's
 * rollover the hero already shows the Couch GMs team (SampleTeamType), so the
 * builds section opens on another league and the page never reads the same
 * team twice in two screens (design-qa round 3 on #880).
 */
export function sampleBuildLeagues(leadWith = 0): BuildMapLeague[] {
  const lead = SAMPLE_BUILD_LEAGUES[leadWith] ?? SAMPLE_BUILD_LEAGUES[0];
  return [lead, ...SAMPLE_BUILD_LEAGUES.filter((l) => l !== lead)];
}

/** The reader's build line in the league the section opens on (the example the section quotes). */
export function sampleLeadNameLine(leadWith = 0): string {
  return sampleBuildLeagues(leadWith)[0].builds.find((b) => b.isMe)!.nameLine;
}

export function SampleBuilds({ leadWith = 0 }: { leadWith?: number } = {}) {
  return (
    <div className="min-w-0 sm:rounded-2xl sm:border sm:border-border-strong sm:bg-background/60 sm:p-4 sm:shadow-2xl">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">Sample · your build map</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">Made-up leagues</span>
      </div>
      <BuildMap leagues={sampleBuildLeagues(leadWith)} othersTappable={false} planLink={false} />
    </div>
  );
}
