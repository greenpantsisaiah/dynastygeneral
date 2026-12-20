/**
 * Facts for "Where does your 2027 1st land? Read it by current standings".
 * Slots come from the engine's own projection (`projectedDraftSlots`,
 * `slotLabel` in future-picks.ts) for a made-up 12-team league's final
 * standings.
 */

import { projectedDraftSlots, slotLabel } from "@/lib/players/future-picks";

export const STANDINGS = [
  { roster_id: 1, team: "Lakeview", wins: 11, losses: 3, ties: 0 },
  { roster_id: 2, team: "Ironside", wins: 10, losses: 4, ties: 0 },
  { roster_id: 3, team: "North End", wins: 9, losses: 5, ties: 0 },
  { roster_id: 4, team: "Harbor", wins: 8, losses: 6, ties: 0 },
  { roster_id: 5, team: "Old Mill", wins: 8, losses: 6, ties: 0 },
  { roster_id: 6, team: "Granite", wins: 7, losses: 7, ties: 0 },
  { roster_id: 7, team: "Westgate", wins: 7, losses: 6, ties: 1 },
  { roster_id: 8, team: "Bayou", wins: 6, losses: 8, ties: 0 },
  { roster_id: 9, team: "Red Rock", wins: 5, losses: 9, ties: 0 },
  { roster_id: 10, team: "Pinecrest", wins: 5, losses: 9, ties: 0 },
  { roster_id: 11, team: "Fairview", wins: 5, losses: 9, ties: 0 },
  { roster_id: 12, team: "Southport", wins: 3, losses: 11, ties: 0 },
];

export function slotRows() {
  const slots = projectedDraftSlots(STANDINGS)!;
  return [...STANDINGS]
    .sort((a, b) => slots.get(a.roster_id)!.lo - slots.get(b.roster_id)!.lo)
    .map((r) => ({
      team: r.team,
      record: `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`,
      slot: slotLabel(slots.get(r.roster_id)!),
    }));
}

export function facts() {
  return {
    teams: STANDINGS.length,
    rows: slotRows().flatMap((r) => [r.record, r.slot]),
    year: "2027",
    half_win: 0.5,
    rounds: 1,
  };
}
