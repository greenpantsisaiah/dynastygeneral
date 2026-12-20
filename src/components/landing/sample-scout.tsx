/**
 * A labeled SAMPLE of the league scout for the /my-league landing (the
 * "Scout every team" ad, Isaiah 2026-12-15: show the scouted league next to
 * the form, made-up names like the ad image). Made-up league, teams and
 * players, but every word comes from the real code: the build line is
 * buildNameLine, the "how to beat them" lines are scoutAngles (theyNeed /
 * askThem / sparePiece / sellerVeteran), the layout is the result page's own
 * RoomGrid and TeamScoutCard. So the sample can only show lines a real league
 * can print. Room levels follow the rank bands of a 10-team league (1st
 * Elite, 2nd and 3rd Strong, 8th to 10th Light). No odds: a made-up league
 * has no simulated season, so the sample prints none.
 * evals/league-scout.test.tsx locks this.
 */

import { RoomGrid, TeamScoutCard } from "@/components/scout/league-scout-view";
import type { LeagueScout, ScoutTeam } from "@/lib/scout/league-scout";
import { scoutAngles, type ScoutPiece, type ScoutRoster } from "@/lib/scout/angles";
import { BUILD_POSITIONS, buildNameLine, type AgeBand, type BuildPos, type RoomLevel, type RoomRead, type StarBand, type TeamBuild } from "@/lib/strategy/build/bands";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { SCOUT_SAMPLE_LABEL, SCOUT_SAMPLE_LEAGUE, SCOUT_SAMPLE_NOTE } from "@/lib/landing/league-scout-copy";

const TEAMS = 10;

function levelFor(rank: number): RoomLevel {
  if (rank === 1) return "elite";
  if (rank <= 3) return "strong";
  if (rank >= TEAMS - 2) return "light";
  return "middle";
}

interface SampleTeamSpec {
  rosterId: number;
  label: string;
  plan: PostureCategory;
  valueRank: number;
  ranks: Record<BuildPos, number>;
  ageBand: AgeBand;
  starBand: StarBand;
  top: TeamBuild["top"];
}

/** Each column is the ranks 1 to 10 once: a real league's room ranks. */
const SPECS: SampleTeamSpec[] = [
  { rosterId: 1, label: "You", plan: "balanced", valueRank: 3, ranks: { QB: 2, RB: 9, WR: 1, TE: 5 }, ageBand: "young", starBand: "stars", top: [{ name: "Darius Vance", position: "WR", age: 24 }, { name: "Tobin Reyes", position: "WR", age: 26 }, { name: "Ty Holloway", position: "QB", age: 27 }] },
  { rosterId: 2, label: "Turf Toe Club", plan: "contender", valueRank: 1, ranks: { QB: 4, RB: 1, WR: 9, TE: 3 }, ageBand: "prime", starBand: "stars", top: [{ name: "Rashad Greer", position: "RB", age: 25 }, { name: "Nate Fowler", position: "QB", age: 29 }, { name: "Cam Dorsey", position: "RB", age: 23 }] },
  { rosterId: 3, label: "Wildcat Crew", plan: "teardown", valueRank: 8, ranks: { QB: 10, RB: 6, WR: 4, TE: 1 }, ageBand: "veteran", starBand: "even", top: [{ name: "Victor Lindqvist", position: "TE", age: 31 }, { name: "Glen Ortiz", position: "WR", age: 30 }, { name: "Drew Tamura", position: "RB", age: 29 }] },
  { rosterId: 4, label: "Goal Line Stand", plan: "win_now", valueRank: 4, ranks: { QB: 1, RB: 3, WR: 7, TE: 8 }, ageBand: "prime", starBand: "even", top: [] },
  { rosterId: 5, label: "Trick Play Tribe", plan: "balanced", valueRank: 5, ranks: { QB: 6, RB: 2, WR: 10, TE: 4 }, ageBand: "prime", starBand: "even", top: [] },
  { rosterId: 6, label: "Onside Kickers", plan: "rebuilder", valueRank: 9, ranks: { QB: 8, RB: 10, WR: 2, TE: 9 }, ageBand: "young", starBand: "deep", top: [] },
  { rosterId: 7, label: "Nickel Package", plan: "balanced", valueRank: 6, ranks: { QB: 3, RB: 5, WR: 6, TE: 10 }, ageBand: "prime", starBand: "even", top: [] },
  { rosterId: 8, label: "Play Clock Panic", plan: "contender", valueRank: 2, ranks: { QB: 5, RB: 7, WR: 3, TE: 2 }, ageBand: "prime", starBand: "deep", top: [] },
  { rosterId: 9, label: "Bye Week Blues", plan: "balanced", valueRank: 7, ranks: { QB: 7, RB: 4, WR: 8, TE: 6 }, ageBand: "veteran", starBand: "even", top: [] },
  { rosterId: 10, label: "Taxi Squad", plan: "tank", valueRank: 10, ranks: { QB: 9, RB: 8, WR: 5, TE: 7 }, ageBand: "young", starBand: "deep", top: [] },
];

function build(s: SampleTeamSpec): TeamBuild {
  const rooms = Object.fromEntries(
    BUILD_POSITIONS.map((p) => [p, { pos: p, rank: s.ranks[p], of: TEAMS, share: 0.25, index: 1, level: levelFor(s.ranks[p]) } satisfies RoomRead]),
  ) as Record<BuildPos, RoomRead>;
  const lead = BUILD_POSITIONS.find((p) => rooms[p].level === "elite") ?? null;
  const light = BUILD_POSITIONS.filter((p) => rooms[p].level === "light");
  const b = { rosterId: s.rosterId, label: s.label, isMe: s.rosterId === 1, age: 26, topShare: 0.3, ageBand: s.ageBand, starBand: s.starBand, rooms, lead, light, top: s.top };
  return { ...b, nameLine: buildNameLine(b) };
}

function roster(pieces: Array<[string, BuildPos, number, number, boolean?]>): ScoutRoster {
  const rooms = Object.fromEntries(BUILD_POSITIONS.map((p) => [p, [] as ScoutPiece[]])) as ScoutRoster["rooms"];
  for (const [name, pos, age, value, pastPeak] of pieces) rooms[pos].push({ name, pos, age, value, pastPeak: !!pastPeak, available: true });
  for (const p of BUILD_POSITIONS) rooms[p].sort((a, b) => b.value - a.value);
  return { rooms, starters: { QB: 1, RB: 2, WR: 3, TE: 1 } };
}

const ROSTERS: Record<number, ScoutRoster> = {
  1: roster([
    ["Ty Holloway", "QB", 27, 62], ["Brady Kessler", "QB", 25, 31],
    ["Marcus Dunn", "RB", 26, 40], ["Keon Pratt", "RB", 24, 22],
    ["Darius Vance", "WR", 24, 88], ["Tobin Reyes", "WR", 26, 70], ["Andre Kemp", "WR", 23, 52], ["Trey Lister", "WR", 25, 34],
    ["Owen Hale", "TE", 27, 30], ["Ben Corwin", "TE", 24, 14],
  ]),
  2: roster([
    ["Nate Fowler", "QB", 29, 64],
    ["Rashad Greer", "RB", 25, 91], ["Cam Dorsey", "RB", 23, 60], ["Leon Pike", "RB", 22, 38],
    ["Sam Whitley", "WR", 28, 36], ["Kobe Lane", "WR", 27, 30], ["Eli Park", "WR", 25, 21],
    ["Grant Mercer", "TE", 26, 41],
  ]),
  3: roster([
    ["Wes Calder", "QB", 33, 24, true],
    ["Drew Tamura", "RB", 29, 39, true], ["Rico Banks", "RB", 24, 20],
    ["Glen Ortiz", "WR", 30, 44, true], ["Malik Stone", "WR", 26, 33], ["Jace Fuller", "WR", 23, 25],
    ["Victor Lindqvist", "TE", 31, 52, true], ["Owen Pascal", "TE", 24, 22],
  ]),
};

/** The two opponents the sample shows: a buyer and a seller. */
const SHOWN = [2, 3];

export function sampleScout(): LeagueScout {
  const builds = SPECS.map(build);
  const me = builds[0];
  const teams: ScoutTeam[] = SPECS.map((s, i) => ({
    rosterId: s.rosterId,
    label: s.label,
    isMe: s.rosterId === 1,
    valueRank: s.valueRank,
    plan: s.plan,
    titlePct: null,
    playoffPct: null,
    build: builds[i],
    angles:
      s.rosterId === 1
        ? []
        : scoutAngles({ me, them: builds[i], plan: s.plan, totalTeams: TEAMS, tradesPossible: true, myRoster: ROSTERS[1], theirRoster: ROSTERS[s.rosterId] ?? null }),
  }));
  return {
    leagueId: "sample",
    leagueName: SCOUT_SAMPLE_LEAGUE,
    kind: "dynasty",
    totalTeams: TEAMS,
    trade: { open: true },
    teams,
    builds,
    best: [],
    offseason: null,
    myRoster: ROSTERS[1] ?? null,
  } as LeagueScout;
}

export function SampleScout() {
  const scout = sampleScout();
  const shown = scout.teams.filter((t) => SHOWN.includes(t.rosterId));
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
        {SCOUT_SAMPLE_LABEL}: {SCOUT_SAMPLE_LEAGUE}
      </p>
      <RoomGrid scout={scout} />
      <p className="text-sm text-muted">{SCOUT_SAMPLE_NOTE}</p>
      {shown.map((t) => (
        <TeamScoutCard key={t.rosterId} t={t} totalTeams={scout.totalTeams} />
      ))}
    </div>
  );
}
