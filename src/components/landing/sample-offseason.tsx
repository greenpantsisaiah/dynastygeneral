/**
 * A labeled SAMPLE of the scout's "Your offseason" card for the /offseason
 * landing (ask-after-value: the visitor sees what a username gets before
 * typing one). Made-up league, teams and players, but every line is produced
 * by the real code: the loss is offseasonValueDecay (the age curve the brief
 * reads), the words are offseasonRead, the card is OffseasonCard. So the
 * sample can only show what a real league can print.
 * evals/offseason-scout.test.tsx locks this.
 */

import { OffseasonCard } from "@/components/scout/league-scout-view";
import { offseasonValueDecay, decayYearsFor } from "@/lib/strategy/verdict/decay";
import { draftTop, offseasonRead, type OffseasonRead, type OffseasonTeam } from "@/lib/scout/offseason";
import { nextRookieDraft } from "@/lib/landing/sample-time";
import { MIN_CARD_VALUE_KEPT } from "@/lib/email/trade-desk/model";
import { BUILD_POSITIONS, type BuildPos, type RoomLevel, type RoomRead } from "@/lib/strategy/build/bands";
import type { ScoutPiece, ScoutRoster } from "@/lib/scout/angles";
import { OFFSEASON_SAMPLE_LABEL } from "@/lib/landing/offseason-copy";

export const SAMPLE_OFFSEASON_LEAGUE = "Backyard Dynasty";
const TEAMS = 12;

function rooms(r: Record<BuildPos, [RoomLevel, number]>): { rooms: Record<BuildPos, RoomRead> } {
  return {
    rooms: Object.fromEntries(
      BUILD_POSITIONS.map((p) => [p, { pos: p, rank: r[p][1], of: TEAMS, share: 0.25, index: 1, level: r[p][0] } as RoomRead]),
    ) as Record<BuildPos, RoomRead>,
  };
}
function roster(pieces: ScoutPiece[]): ScoutRoster {
  const out = Object.fromEntries(BUILD_POSITIONS.map((p) => [p, [] as ScoutPiece[]])) as ScoutRoster["rooms"];
  for (const x of pieces) out[x.pos].push(x);
  return { rooms: out, starters: { QB: 1, RB: 2, WR: 3, TE: 1 } };
}

/** Your two oldest high-value veterans (made-up names). */
const MY_VETERANS = [
  { name: "Darnell Ashby", position: "RB", age: 28.4, value: 41 },
  { name: "Cole Whitaker", position: "WR", age: 31.2, value: 33 },
];

const ME: OffseasonTeam = {
  rosterId: 1,
  label: "You",
  plan: "balanced",
  build: rooms({ QB: ["strong", 3], RB: ["middle", 6], WR: ["middle", 7], TE: ["light", 11] }),
  roster: null,
};
const OPPONENTS: OffseasonTeam[] = [
  { rosterId: 2, label: "Gridiron Goats", plan: "contender", build: rooms({ QB: ["strong", 2], RB: ["light", 12], WR: ["elite", 1], TE: ["middle", 6] }), roster: null },
  { rosterId: 3, label: "Fourth and Fun", plan: "win_now", build: rooms({ QB: ["middle", 5], RB: ["light", 11], WR: ["light", 10], TE: ["strong", 3] }), roster: null },
  { rosterId: 4, label: "Late Round Legends", plan: "balanced", build: rooms({ QB: ["light", 10], RB: ["strong", 2], WR: ["light", 12], TE: ["middle", 7] }), roster: null },
  {
    rosterId: 5,
    label: "Snap Count Society",
    plan: "teardown",
    build: rooms({ QB: ["middle", 8], RB: ["light", 9], WR: ["middle", 6], TE: ["elite", 1] }),
    roster: roster([
      { name: "Marcus Reyes", pos: "TE", age: 30.1, value: 29, pastPeak: true, available: true },
      { name: "Jalen Moore", pos: "TE", age: 24.0, value: 22, pastPeak: false, available: true },
    ]),
  },
  {
    rosterId: 6,
    label: "Handcuff Haven",
    plan: "rebuilder",
    build: rooms({ QB: ["light", 12], RB: ["middle", 8], WR: ["strong", 3], TE: ["middle", 5] }),
    roster: roster([{ name: "Tre Calloway", pos: "WR", age: 30.6, value: 27, pastPeak: true, available: true }]),
  },
];

/**
 * Every team's record (made-up), for the projected slots. Snap Count Society,
 * on a Teardown, has collected two other teams' 1sts; you hold one.
 */
const RECORDS: Array<{ roster_id: number; label: string; wins: number; losses: number }> = [
  { roster_id: 1, label: "You", wins: 8, losses: 6 },
  { roster_id: 2, label: "Gridiron Goats", wins: 11, losses: 3 },
  { roster_id: 3, label: "Fourth and Fun", wins: 10, losses: 4 },
  { roster_id: 4, label: "Late Round Legends", wins: 7, losses: 7 },
  { roster_id: 5, label: "Snap Count Society", wins: 3, losses: 11 },
  { roster_id: 6, label: "Handcuff Haven", wins: 2, losses: 12 },
  { roster_id: 7, label: "Draft Day Dreamers", wins: 4, losses: 10 },
  { roster_id: 8, label: "Blitz Brigade", wins: 5, losses: 9 },
  { roster_id: 9, label: "Two Minute Drill", wins: 6, losses: 8 },
  { roster_id: 10, label: "Waiver Wire Wizards", wins: 9, losses: 5 },
  { roster_id: 11, label: "Ground Game Guild", wins: 12, losses: 2 },
  { roster_id: 12, label: "Hurry-Up Offense", wins: 13, losses: 1 },
];

/**
 * `tradesOpen` is the trade window the sample's use site renders in. The homepage hero and the
 * founder visual show the sample only in Sleeper's "post" phase, when dynasty and keeper trades
 * are open (seasonPhase), so they pass true and the card says "while trades are open", as a real
 * league's card does then. /offseason renders in any phase and keeps the closed window (claims
 * steward on #909, C-078).
 */
export function sampleOffseasonRead(now: Date = new Date(), opts: { tradesOpen?: boolean } = {}): OffseasonRead {
  // The picks are the next rookie draft's; draftTop takes the season before it.
  const next = String(nextRookieDraft(now));
  const season = String(nextRookieDraft(now) - 1);
  const draft = draftTop({
    rosters: RECORDS.map((r) => ({ ...r, ties: 0, isMe: r.roster_id === 1 })),
    tradedPicks: [
      { season: next, round: 1, original_owner: 6, current_owner: 5 },
      { season: next, round: 1, original_owner: 7, current_owner: 5 },
      { season: next, round: 1, original_owner: 8, current_owner: 1 },
    ],
    season,
    rounds: 4,
  });
  const years = decayYearsFor("next_season", now);
  const drops = MY_VETERANS.map((v) => ({ ...v, lost: offseasonValueDecay({ value: v.value, position: v.position, age: v.age, years }).value_lost }))
    .filter((d) => Math.round(d.lost) >= MIN_CARD_VALUE_KEPT)
    .sort((a, b) => b.lost - a.lost);
  return offseasonRead({
    kind: "dynasty",
    trade: opts.tradesOpen ? { open: true } : { open: false, reopens: null },
    me: ME,
    opponents: OPPONENTS,
    drops,
    totalTeams: TEAMS,
    minLost: MIN_CARD_VALUE_KEPT,
    draft,
  })!;
}

export function SampleOffseason({ tradesOpen = false }: { tradesOpen?: boolean } = {}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
        {OFFSEASON_SAMPLE_LABEL}: {SAMPLE_OFFSEASON_LEAGUE}
      </p>
      <OffseasonCard read={sampleOffseasonRead(new Date(), { tradesOpen })} id="sample-offseason" />
    </div>
  );
}
