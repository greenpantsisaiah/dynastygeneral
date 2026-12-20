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
import { shortNamer } from "@/lib/players/short-name";
import type { LeagueSnapshot } from "@/lib/strategy/league-state/snapshot";

/** How many veterans the read names. */
export const MAX_OFFSEASON_SELLS = 2;

export interface OffseasonDrop {
  id: string;
  name: string;
  position: string | null;
  age: number | null;
  /** His value today, in value points (0 to 100 scale), the base `lost` is read against. */
  value: number;
  /** Value points (0 to 100 scale) the age curve expects gone by August. */
  lost: number;
}

/** The veterans who lose the most value by August, largest first. Empty in redraft and best ball. */
export function offseasonDrops(args: {
  kind: LeagueKind;
  playerIds: string[];
  valueOf: (id: string) => number | undefined;
  playerOf: (id: string) => { name: string; position: string | null; age: number | null } | null;
  /** Today: the age curve runs from here to the August read (`offseasonYears`, #908). */
  now: Date;
}): OffseasonDrop[] {
  if (args.kind !== "dynasty" && args.kind !== "keeper") return [];
  const years = decayYearsFor("next_season", args.now);
  const out: OffseasonDrop[] = [];
  for (const id of new Set(args.playerIds)) {
    const value = args.valueOf(id);
    const p = args.playerOf(id);
    if (value == null || !p) continue;
    const d = offseasonValueDecay({ value, position: p.position, age: p.age, years });
    // The trade card's bar (read at call time: model.ts imports this file).
    if (Math.round(d.value_lost) < MIN_CARD_VALUE_KEPT) continue;
    out.push({ id, name: p.name, position: p.position, age: p.age, value, lost: d.value_lost });
  }
  return out.sort((a, b) => b.lost - a.lost).slice(0, MAX_OFFSEASON_SELLS);
}

export interface EliminatedRead {
  /** "Out of the playoffs." Dropped where a result line already says it. */
  lead: string;
  /** The move or hold, with when. */
  hold: string;
  line: string;
  /** When to make the move ("when trades reopen (about Mon Jan 4)"); null where there is no move. */
  when: string | null;
}

const who = (d: OffseasonDrop) => `${d.name}${d.position || d.age != null ? ` (${[d.position, d.age != null ? Math.floor(d.age) : null].filter((x) => x != null).join(", ")})` : ""}`;

/**
 * The loss with its base, so a reader can tell if it is big (design-qa on #586):
 * "about 4 of his 30 value points". No percent: the brief keeps "%" for
 * simulated chances. Two players name each by surname (shortNamer).
 */
export function dropLine(d: OffseasonDrop[]): string {
  const pts = (x: OffseasonDrop) => Math.round(x.lost);
  const base = (x: OffseasonDrop) => Math.round(x.value);
  if (d.length === 1) return `By August the age curve takes about ${pts(d[0])} of his ${base(d[0])} value points.`;
  const short = shortNamer(d.map((x) => x.name));
  const parts = d.map((x, i) => `${pts(x)} of ${short(x.name)}'s ${base(x)}${i === d.length - 1 ? " value points" : ""}`);
  return `By August the age curve takes about ${parts.join(" and ")}.`;
}

/** The first move across eliminated teams, for the brief hero: the largest drop, with its league and when. */
export function firstOffseasonMove(rows: { leagueName: string; drops: OffseasonDrop[]; when: string | null }[]): string | null {
  const best = rows
    .flatMap((r) => r.drops.map((d) => ({ r, d })))
    .sort((a, b) => b.d.lost - a.d.lost)[0];
  if (!best) return null;
  return `First offseason move: shop ${best.d.name} in ${best.r.leagueName.trim()}${best.r.when ? ` ${best.r.when}` : ""}.`;
}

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
  let when: string | null = null;
  if (args.kind === "best_ball") {
    hold = `Season over${args.record ? ` at ${args.record}` : ""}: best ball has no trades or lineups, so there is no move left in this league.`;
  } else if (args.kind !== "dynasty" && args.kind !== "keeper") {
    hold = `Season over${args.record ? ` at ${args.record}` : ""}: rosters reset next year, so there is no move left in this league.`;
  } else {
    // The date once, short: "when trades reopen Mon Jan 4" (design-qa on #586: the long clause in every row cost the table its scan).
    when = args.tradesOpen
      ? args.deadlineWeek != null
        ? `before the week ${args.deadlineWeek} trade deadline`
        : "while trades are open"
      : args.reopenLabel
        ? `when trades reopen (about ${args.reopenLabel})`
        : "when trades reopen after the league's last game";
    const d = args.drops;
    if (d.length === 0) {
      hold = `Next season starts now. No veteran here is set to lose ${MIN_CARD_VALUE_KEPT} or more value points (of 100) by August, so hold the core and check again ${when}.`;
    } else {
      // "Shop", not "sell": no buyer or price is named until trades reopen and the trade desk can price one.
      hold = `Next season starts now: shop ${d.map(who).join(" and ")} ${when}. ${dropLine(d)}`;
    }
  }
  return { lead, hold, line: `${lead} ${hold}`, when };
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
  now: Date;
}): { drops: OffseasonDrop[]; tradesOpen: boolean; deadlineWeek: number | null; record: string | null } {
  const me = args.snap.rosters.find((r) => r.is_me);
  const tw = tradeWindow(buildFormatRulesFromSnapshot(args.snap), args.week);
  return {
    drops: me ? offseasonDrops({ kind: args.kind, playerIds: me.player_ids, valueOf: args.valueOf, playerOf: args.playerOf, now: args.now }) : [],
    tradesOpen: tw.open,
    deadlineWeek: tw.deadline_week,
    record: me && (me.wins || me.losses || me.ties) ? `${me.wins}-${me.losses}${me.ties ? `-${me.ties}` : ""}` : null,
  };
}
