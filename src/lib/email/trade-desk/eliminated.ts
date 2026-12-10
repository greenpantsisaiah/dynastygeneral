/**
 * The eliminated-team read (issue #265). Once the bracket says a team is out
 * (playoffStatus "eliminated"), every surface prints this read instead of
 * "nothing to set until next season":
 *
 * - Dynasty and keeper: next season starts now. Up to two veterans with the
 *   largest offseason drop (offseasonValueDecay, the one age-curve decay the
 *   keep-or-sell card reads) are named to shop, with when: before the
 *   deadline while trades are open, or when trades reopen after the league's
 *   last game (tradeReopens) once they are closed.
 * - Redraft and best ball: one line, the season is over, no fake move.
 *
 * The brief's week table and text twin, /home (model note) and the Game Day
 * skip reason all read this file, so the three never disagree on what an
 * eliminated team should do.
 */

import { offseasonValueDecay, decayYearsFor } from "@/lib/strategy/verdict/decay";
import { MIN_CARD_VALUE_KEPT, type LeagueKind } from "./model";
import { tradeWindow } from "@/lib/strategy/verdict/trade-window";
import { buildFormatRulesFromSnapshot } from "@/lib/engine/llm-contract";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";

/** How many veterans the read names. */
export const MAX_OFFSEASON_SELLS = 2;

export interface OffseasonDrop {
  id: string;
  name: string;
  position: string | null;
  age: number | null;
  /** Value points (0 to 100 scale) the age curve expects gone by August. */
  lost: number;
}

/** The veterans who lose the most value by August, largest first. Empty in redraft and best ball. */
export function offseasonDrops(args: {
  kind: LeagueKind;
  playerIds: string[];
  valueOf: (id: string) => number | undefined;
  playerOf: (id: string) => { name: string; position: string | null; age: number | null } | null;
}): OffseasonDrop[] {
  if (args.kind !== "dynasty" && args.kind !== "keeper") return [];
  const years = decayYearsFor("next_season");
  const out: OffseasonDrop[] = [];
  for (const id of new Set(args.playerIds)) {
    const value = args.valueOf(id);
    const p = args.playerOf(id);
    if (value == null || !p) continue;
    const d = offseasonValueDecay({ value, position: p.position, age: p.age, years });
    // The trade card's bar (read at call time: model.ts imports this file).
    if (Math.round(d.value_lost) < MIN_CARD_VALUE_KEPT) continue;
    out.push({ id, name: p.name, position: p.position, age: p.age, lost: d.value_lost });
  }
  return out.sort((a, b) => b.lost - a.lost).slice(0, MAX_OFFSEASON_SELLS);
}

export interface EliminatedRead {
  /** "Out of the playoffs." Dropped where a result line already says it. */
  lead: string;
  /** The move or hold, with when. */
  hold: string;
  line: string;
}

const who = (d: OffseasonDrop) => `${d.name}${d.position || d.age != null ? ` (${[d.position, d.age != null ? Math.floor(d.age) : null].filter((x) => x != null).join(", ")})` : ""}`;

export function eliminatedRead(args: {
  kind: LeagueKind;
  drops: OffseasonDrop[];
  /** tradeWindow(...).open for the week ahead. */
  tradesOpen: boolean;
  deadlineWeek: number | null;
  /** tradeReopens(...).label, when the league's calendar is known. */
  reopenLabel: string | null;
  /** Regular-season record, "8-6", when known. */
  record?: string | null;
}): EliminatedRead {
  const lead = "Out of the playoffs.";
  let hold: string;
  if (args.kind === "best_ball") {
    hold = `Season over${args.record ? ` at ${args.record}` : ""}: best ball has no trades or lineups, so there is no move left in this league.`;
  } else if (args.kind !== "dynasty" && args.kind !== "keeper") {
    hold = `Season over${args.record ? ` at ${args.record}` : ""}: rosters reset next year, so there is no move left in this league.`;
  } else {
    const when = args.tradesOpen
      ? args.deadlineWeek != null
        ? `before the week ${args.deadlineWeek} trade deadline`
        : "while trades are open"
      : `when trades reopen after the league's last game${args.reopenLabel ? `, about ${args.reopenLabel}` : ""}`;
    const d = args.drops;
    if (d.length === 0) {
      hold = `Next season starts now. No veteran here loses ${MIN_CARD_VALUE_KEPT} value points by August, so hold the core and check again ${when}.`;
    } else {
      const names = d.map(who).join(" and ");
      const pts = d.map((x) => Math.round(x.lost)).join(" and ");
      // "Shop", not "sell": no buyer or price is named until trades reopen and the trade desk can price one.
      hold = `Next season starts now: shop ${names} ${when}. The age curve takes about ${pts} value points off ${d.length === 1 ? "him" : "them"} by August.`;
    }
  }
  return { lead, hold, line: `${lead} ${hold}` };
}

/** Name, position and age from a Sleeper player record (two-way players through playerPosition). */
export function playerFacts(p: unknown): { name: string; position: string | null; age: number | null } | null {
  if (!p || typeof p !== "object") return null;
  const r = p as { full_name?: string; first_name?: string; last_name?: string; age?: number };
  const name = r.full_name ?? [r.first_name, r.last_name].filter(Boolean).join(" ");
  if (!name) return null;
  return { name, position: playerPosition(p as Parameters<typeof playerPosition>[0]), age: typeof r.age === "number" ? r.age : null };
}

/**
 * The eliminated read's facts for the user's roster in one league: the
 * veterans to sell, the trade window for the week ahead (tradeWindow
 * canonical) and the regular-season record. The brief and Game Day both
 * call this, so they name the same players.
 */
export function eliminatedFacts(args: {
  kind: LeagueKind;
  snap: LeagueSnapshot;
  week: number;
  valueOf: (id: string) => number | undefined;
  playerOf: (id: string) => { name: string; position: string | null; age: number | null } | null;
}): { drops: OffseasonDrop[]; tradesOpen: boolean; deadlineWeek: number | null; record: string | null } {
  const me = args.snap.rosters.find((r) => r.is_me);
  const tw = tradeWindow(buildFormatRulesFromSnapshot(args.snap), args.week);
  return {
    drops: me ? offseasonDrops({ kind: args.kind, playerIds: me.player_ids, valueOf: args.valueOf, playerOf: args.playerOf }) : [],
    tradesOpen: tw.open,
    deadlineWeek: tw.deadline_week,
    record: me && (me.wins || me.losses || me.ties) ? `${me.wins}-${me.losses}${me.ties ? `-${me.ties}` : ""}` : null,
  };
}
