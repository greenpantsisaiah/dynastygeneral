/**
 * Offer values: the price of every piece in a pasted trade, on the one
 * 0-100 scoring scale, handed to the trade check so the model quotes
 * numbers instead of inventing them.
 *
 * Why (2026-11-28, revert #176): on a live check of "Jaylen Warren for a
 * 2027 1st" the model said Warren's value "isn't in the payload" and priced
 * the 1st at 57-65 in one sentence and 80-95 in another. Per INVARIANTS
 * ("treat 'I don't have X' as a context-construction bug") the fix is the
 * context: players priced through the trade-pricing values (the value
 * seam), future rookie picks through `resolveFuturePickValues` aligned with
 * `alignPicksToScoring` (the same pick prices the sell cards' asks use).
 * A piece that cannot be priced is named as unpriced, never guessed.
 *
 * Pure: the caller supplies the lookups.
 */

import type { PickTier } from "@/lib/players/values";
import { countNoun } from "@/lib/voice/count-noun";

/** A player's own window for a per-game average: "over his last 4 games" / "in 1 game". Counts games played, not weeks read. */
export function gamesWindow(games: number | null | undefined): string {
  const n = games ?? 0;
  return n === 1 ? "in 1 game" : `over his last ${n} games`;
}

export interface PricedPiece {
  /** What the user typed. */
  input: string;
  kind: "player" | "pick" | "unpriced";
  /** "Jaylen Warren (RB, age 27)" / "2027 1st" / the input when unpriced. */
  label: string;
  value: number | null;
  /** Pick facts (kind "pick"): the model may state these and nothing else about timing or slot. */
  pick?: PickFacts;
  /** Player facts (kind "player"): NFL seasons played (0 = rookie), null when Sleeper has none. */
  yearsExp?: number | null;
  /** Player facts (kind "player"): fantasy position, null when unknown. */
  pos?: string | null;
  /** Player facts: points a game over his recent finished weeks (`recentProductionReader`), null when unknown. */
  perGame?: number | null;
  /** Games that average covers (his own window: a recent pickup has fewer than 4). */
  recentWeeks?: number | null;
}

/** One starting slot of the user's lineup with who fills it and his trade value. */
export interface LineupSlot {
  /** Sleeper slot: QB, RB, WR, TE, FLEX, SUPER_FLEX, ... */
  slot: string;
  name: string;
  pos: string | null;
  value: number | null;
  /** Points a game over his recent finished weeks (same reader as the incoming player), null when unknown. */
  perGame?: number | null;
  recentWeeks?: number | null;
}

/** The user's starting lineup, read from the game-day lineup canonical (`startersAtSend`) or, offseason, the roster's starters. */
export interface LineupRead {
  source: "lineup" | "starters";
  slots: LineupSlot[];
}

/**
 * What is known about a future pick (#269). The slot is unknown unless the
 * user typed early / mid / late, and the pick is priced as the slot-unknown
 * average round then. The rookie draft follows the NFL Draft at the end of
 * April of the pick's season.
 */
export interface PickFacts {
  season: number;
  round: number;
  slotKnown: boolean;
  /** Whole months from today to the end of April of `season`, never below 0. */
  monthsAway: number;
}

/** Month index (0-based) of the NFL Draft that opens a season's rookie drafts. */
// FIXME: hardcoded, no canonical yet. Leagues set their own rookie-draft date; the NFL Draft is the earliest it can be.
const ROOKIE_DRAFT_MONTH = 3;
const ROOKIE_DRAFT_DAY = 30;

export function monthsToRookieDraft(season: number, now: Date): number {
  const draft = Date.UTC(season, ROOKIE_DRAFT_MONTH, ROOKIE_DRAFT_DAY);
  return Math.max(0, Math.round((draft - now.getTime()) / (30.44 * 86_400_000)));
}

export interface OfferValues {
  send: PricedPiece[];
  receive: PricedPiece[];
  send_total: number;
  receive_total: number;
  /** receive_total / send_total, null when a side totals 0. */
  ratio: number | null;
  /** Fairness band, percent (the pricing block's ±15%). */
  band_pct: number;
  /** True when every piece is priced. Totals are partial otherwise. */
  complete: boolean;
  /** The manager who sent the offer, null when the user left it blank. */
  offerer: string | null;
  /** The user's starters, for the Strategist's roster read. Absent when not loaded. */
  lineup?: LineupRead | null;
}

export interface PlayerRef {
  id: string;
  name: string;
  position: string | null;
  age?: number | null;
  /** NFL seasons played (Sleeper years_exp); 0 is a rookie. */
  yearsExp?: number | null;
}

/** Lowercase, no punctuation, no generational suffix: "D.J. Moore Jr." -> "dj moore". */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.'’`]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ROUND_WORDS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

/**
 * A future rookie pick in the user's words: "2027 1st", "their late 2027 1st",
 * "2028 2nd round pick", "2027 first". Null when the text is not a pick or
 * names no season (a bare "1st" has no price).
 */
export function parsePickPiece(s: string): { season: string; round: number; tier?: PickTier } | null {
  const t = s.toLowerCase();
  const season = t.match(/\b(20\d\d)\b/)?.[1];
  if (!season) return null;
  const num = t.match(/\b([1-7])(?:st|nd|rd|th)\b/)?.[1];
  const word = t.match(/\b(first|second|third|fourth|fifth)\b/)?.[1];
  const roundAlone = t.match(/\bround\s*([1-7])\b|\br([1-7])\b/);
  const round = num ? Number(num) : word ? ROUND_WORDS[word] : roundAlone ? Number(roundAlone[1] ?? roundAlone[2]) : null;
  if (!round) return null;
  const tier = (t.match(/\b(early|mid|late)\b/)?.[1] as PickTier | undefined) ?? undefined;
  return tier ? { season, round, tier } : { season, round };
}

const ORD = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

export function priceOffer(args: {
  send: string[];
  receive: string[];
  /** Every rostered player in the league, by normalized full name. */
  players: Map<string, PlayerRef[]>;
  playerValue: (id: string) => number | undefined;
  /** Future pick price on the same scale; undefined when not priced (or redraft). */
  pickValue: (season: string, round: number, tier?: PickTier) => number | undefined;
  bandPct: number;
  /** Who sent the offer; blank or missing reads "not given". */
  offerer?: string | null;
  /** Today, for the pick timing facts. */
  now?: Date;
  /** The user's starters, for the Strategist's roster read. */
  lineup?: LineupRead | null;
  /** Recent points for a Sleeper player id (recentProductionReader over this league's finished weeks). */
  recentOf?: (id: string) => { perGame: number | null; games: number } | null;
}): OfferValues {
  const now = args.now ?? new Date();
  const price = (input: string): PricedPiece => {
    const raw = input.trim();
    const pick = parsePickPiece(raw);
    if (pick) {
      const tiered = pick.tier ? args.pickValue(pick.season, pick.round, pick.tier) : undefined;
      const v = tiered ?? args.pickValue(pick.season, pick.round);
      const label = `${tiered != null && pick.tier ? `${pick.tier} ` : ""}${pick.season} ${ORD(pick.round)}`;
      const pickFacts: PickFacts = {
        season: Number(pick.season),
        round: pick.round,
        slotKnown: tiered != null && !!pick.tier,
        monthsAway: monthsToRookieDraft(Number(pick.season), now),
      };
      return typeof v === "number"
        ? { input: raw, kind: "pick", label, value: Math.round(v), pick: pickFacts }
        : { input: raw, kind: "unpriced", label: raw, value: null };
    }
    const hits = args.players.get(normalizeName(raw)) ?? [];
    if (hits.length === 1) {
      const v = args.playerValue(hits[0].id);
      const h = hits[0];
      const tags = [h.position, typeof h.age === "number" ? `age ${Math.round(h.age)}` : null].filter(Boolean);
      const label = `${h.name}${tags.length ? ` (${tags.join(", ")})` : ""}`;
      const yearsExp = typeof h.yearsExp === "number" ? h.yearsExp : null;
      const rp = args.recentOf?.(h.id) ?? null;
      return typeof v === "number" ? { input: raw, kind: "player", label, value: Math.round(v), yearsExp, pos: h.position, perGame: rp?.perGame ?? null, recentWeeks: rp?.perGame != null ? rp.games : null } : { input: raw, kind: "unpriced", label, value: null };
    }
    return { input: raw, kind: "unpriced", label: raw, value: null };
  };
  const send = args.send.filter((s) => s.trim()).map(price);
  const receive = args.receive.filter((s) => s.trim()).map(price);
  const total = (xs: PricedPiece[]) => xs.reduce((a, p) => a + (p.value ?? 0), 0);
  const send_total = total(send);
  const receive_total = total(receive);
  return {
    send,
    receive,
    send_total,
    receive_total,
    ratio: send_total > 0 && receive_total > 0 ? receive_total / send_total : null,
    band_pct: args.bandPct,
    complete: [...send, ...receive].every((p) => p.kind !== "unpriced"),
    offerer: args.offerer?.trim() ? args.offerer.trim() : null,
    lineup: args.lineup ?? null,
  };
}

/** "rookie (0 NFL seasons played)" / "3 NFL seasons played". */
export function experienceFact(yearsExp: number): string {
  return yearsExp <= 0 ? "rookie, 0 NFL seasons played" : `${countNoun(yearsExp, "NFL season")} played`;
}

/** The facts the model may state about a pick's timing and slot, in one clause. */
export function pickFactLine(p: PickFacts): string {
  const slot = p.slotKnown ? "slot given by the user" : `slot unknown, priced as the average ${ORD(p.round)}`;
  const when = p.monthsAway === 0 ? "the rookie draft is this month" : `its rookie draft is about ${countNoun(p.monthsAway, "month")} away (after the NFL Draft at the end of April ${p.season})`;
  return `${slot}; ${when}`;
}

/** The prompt block. Every number the analysts may quote about this offer is here. */
export function renderOfferValues(o: OfferValues): string {
  const facts = (p: PricedPiece) =>
    p.pick ? `\n      ${pickFactLine(p.pick)}` : p.yearsExp != null ? `\n      ${experienceFact(p.yearsExp)}` : "";
  const line = (p: PricedPiece) => (p.value == null ? `  · ${p.label}: UNPRICED (no value on file; do not put a number on it)` : `  · ${p.label}: ${p.value}${facts(p)}`);
  const out = [
    `## Offer values (0-100 trade scale; the ONLY prices to quote for these pieces)`,
    `- You send, total ${o.send_total}:`,
    ...o.send.map(line),
    `- You receive, total ${o.receive_total}:`,
    ...o.receive.map(line),
  ];
  if (o.ratio != null) {
    const pct = Math.round((o.ratio - 1) * 100);
    const inBand = Math.abs(pct) <= o.band_pct;
    out.push(
      `- Receive vs send: ${pct >= 0 ? "+" : ""}${pct}% (${Math.abs(o.receive_total - o.send_total)} points ${o.receive_total >= o.send_total ? "in your favor" : "against you"}); ${inBand ? "inside" : "outside"} the ±${o.band_pct}% band.`,
    );
    const lo = Math.round(o.send_total * (1 - o.band_pct / 100));
    const hi = Math.round(o.send_total * (1 + o.band_pct / 100));
    out.push(`- Fair band for what you receive: ${lo} to ${hi} points.`);
  }
  out.push(
    o.offerer
      ? `- Offer sent by: ${o.offerer}.`
      : `- Offer sent by: NOT GIVEN. You have no read on the other manager's motives, needs or beliefs; say so and do not guess them.`,
  );
  const pts = (x: { perGame?: number | null; recentWeeks?: number | null }) => (x.perGame != null ? ` and ${x.perGame.toFixed(1)} points a game ${gamesWindow(x.recentWeeks)}` : "");
  const incoming = o.receive.filter((p) => p.kind === "player" && p.perGame != null);
  if (incoming.length > 0 || (o.lineup && o.lineup.slots.length > 0)) {
    out.push(`- Lineup and recent points (finished weeks, this league's scoring):`);
    for (const p of incoming) out.push(`  · ${p.label.replace(/\s*\(.*\)\s*$/, "")} (incoming): ${p.perGame!.toFixed(1)} points a game ${gamesWindow(p.recentWeeks)}`);
    for (const s of o.lineup?.slots ?? []) out.push(`  · ${s.slot}: ${s.name}, trade value ${s.value ?? "none"}${pts(s)}`);
  }
  if (!o.complete) out.push(`- Totals leave out the UNPRICED pieces. Say a piece is unpriced; never estimate its value.`);
  return out.join("\n");
}
