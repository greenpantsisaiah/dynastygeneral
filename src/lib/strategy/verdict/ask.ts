/**
 * What to ask for: an acceptable-to-great range of concrete returns from
 * the buyer's own roster (Isaiah, 2026-11-26: "this doesn't tell me what
 * to sell Jaylen for... a range of acceptable to awesome").
 *
 * Every rung is one real player the buyer rosters (or one of the buyer's
 * own future rookie picks, priced on the same market scale), priced on the same
 * scoring scale as the player being sold (the VALUE_MODE seam values the
 * priced pool already computed for every roster). No new value math lives
 * here: the bands only place the buyer's players around the seller's value.
 *
 * Seller rules (design QA, 2026-11-26): every rung sits inside the +/-15%
 * fairness band the trade-realism tester enforces; asks come from the
 * buyer's bench (never their current starters, which a contender will not
 * move); no return older than the player sold; younger pieces preferred.
 * In a two-for-one the second piece is discounted (consolidation premium). FIXME: hardcoded, no canonical yet. Register with the
 * trade advisor once acceptance outcomes are logged.
 */

export interface AskRung {
  /** A player id, or `pick:<season>:<round>:<n>` for a future rookie pick. */
  player_id: string;
  /** "pick" for one of the buyer's own future rookie picks (position "PICK"). */
  kind?: "player" | "pick";
  name: string;
  position: string;
  value: number;
  age?: number | null;
  /** In the buyer's lineup last week: never asked for. */
  starter?: boolean;
  /** A pick's original owner (its slot follows that team's finish). Never the seller (#612). */
  from?: number;
  /**
   * A smaller second piece from the same roster when no single player lands
   * in the band ("DJ Moore plus Rome Odunze"). `value` is then the package
   * value with the add-on discounted by ADDON_WEIGHT (consolidation premium).
   */
  plus?: Omit<AskRung, "plus">;
}

export interface AskLadder {
  /** The lowest return worth taking. */
  floor: AskRung | null;
  /** About even by value: what to open with. */
  fair: AskRung | null;
  /** A clearly better return, still inside the fairness band. */
  great: AskRung | null;
  /** The sold player's value the bands are relative to. */
  target_value: number;
}

/** All inside +/-15% of the sold player's value. */
export const ASK_BANDS = {
  floor: [0.85, 0.95],
  fair: [0.95, 1.05],
  great: [1.05, 1.15],
} as const;
const ANCHOR = { floor: 0.9, fair: 1.0, great: 1.1 } as const;
const SKILL = new Set(["QB", "RB", "WR", "TE"]);
/**
 * Consolidation premium: in a two-for-one the second piece counts at a
 * discount, because two mid players are worth less than one better one
 * (roster spots, one lineup slot; trade calculators apply the same kind of
 * value adjustment to the side with the best player). FIXME: hardcoded, no
 * canonical yet; calibrate against logged trade acceptances.
 */
export const ADDON_WEIGHT = 0.5;
/** Pairs are searched among the buyer's top N eligible players only. */
const PAIR_POOL = 25;
/** Unknown age sorts after every known age (prefer what we can vouch for). */
const ageKey = (o: AskRung) => (o.kind === "pick" ? PICK_AGE : typeof o.age === "number" ? o.age : 99);
/**
 * A future pick sorts like a rookie of this age: younger than almost any
 * veteran return, so a seller's ask prefers picks to an aging player of the
 * same value. INTERNAL_HEURISTIC (typical NFL rookie age), not calibrated.
 */
const PICK_AGE = 22;

export function buildAskLadder(args: {
  targetValue: number;
  /** Players the buyer rosters, with scoring values, age and starter flag. */
  offers: AskRung[];
  /** The sold player's position: the buyer is short there, so their players at it are not a return. */
  excludePosition: string;
  /** The sold player's age: no return older than him. */
  soldAge?: number | null;
}): AskLadder | null {
  const v = args.targetValue;
  if (!(v > 0)) return null;
  const maxAge = typeof args.soldAge === "number" ? args.soldAge : null;
  const pool = args.offers.filter(
    (o) =>
      o.value > 0 &&
      (o.kind === "pick" ||
        (SKILL.has(o.position) &&
          o.position !== args.excludePosition &&
          !o.starter &&
          (maxAge == null || (typeof o.age === "number" && o.age <= maxAge)))),
  );
  const used = new Set<string>();
  // Youngest first, then closest to the band's anchor.
  const pick = (band: keyof typeof ASK_BANDS): AskRung | null => {
    const [lo, hi] = ASK_BANDS[band];
    const inBand = pool.filter((o) => !used.has(o.player_id) && o.value >= v * lo && o.value <= v * hi);
    if (inBand.length === 0) return null;
    const anchor = v * ANCHOR[band];
    inBand.sort((a, b) => ageKey(a) - ageKey(b) || Math.abs(a.value - anchor) - Math.abs(b.value - anchor) || a.player_id.localeCompare(b.player_id));
    used.add(inBand[0].player_id);
    return inBand[0];
  };
  // No single player in the band: a main piece plus an add-on (discounted)
  // that lands the package in it. Youngest main piece first.
  const pickPair = (band: keyof typeof ASK_BANDS): AskRung | null => {
    const [lo, hi] = ASK_BANDS[band];
    const free = pool
      .filter((o) => !used.has(o.player_id))
      .sort((a, b) => b.value - a.value || a.player_id.localeCompare(b.player_id))
      .slice(0, PAIR_POOL);
    const mains = [...free].sort((a, b) => ageKey(a) - ageKey(b) || b.value - a.value);
    const find = (): { main: AskRung; add: AskRung; total: number } | null => {
      for (const main of mains) {
        if (main.value >= v * lo) continue;
        const adds = free
          .filter((a) => a.player_id !== main.player_id && a.value <= main.value)
          .map((a) => ({ a, total: main.value + ADDON_WEIGHT * a.value }))
          .filter((x) => x.total >= v * lo && x.total <= v * hi)
          .sort((x, y) => ageKey(x.a) - ageKey(y.a) || x.a.value - y.a.value);
        if (adds.length) return { main, add: adds[0].a, total: adds[0].total };
      }
      return null;
    };
    const best = find();
    if (!best) return null;
    used.add(best.main.player_id);
    used.add(best.add.player_id);
    return { ...best.main, value: Math.round(best.total * 100) / 100, plus: best.add };
  };
  const fair = pick("fair") ?? pickPair("fair");
  const floor = pick("floor");
  const great = pick("great") ?? pickPair("great");
  if (!fair && !floor && !great) return null;
  return { fair, floor, great, target_value: v };
}

/**
 * The trade fairness band (INVARIANTS: offers inside +/-15% of value). The
 * one band both sides of an offer use: ASK_BANDS spans it for the sell side,
 * offerablePieces filters by it for the buy side.
 */
export const FAIR_BAND = 0.15;
/** The value gap inside which two pieces read "about even" (FAIR_BAND of the larger side's value). Waiver claims use it as part of their minimum gain. */
export function evenGap(value: number): number {
  return value * FAIR_BAND;
}

/** Sleeper statuses that keep a player off the field now (no redraft value). */
export const UNAVAILABLE_STATUSES = new Set(["Out", "IR", "PUP", "Suspended", "COV", "NA"]);

export interface OfferPiece {
  player_id: string;
  name: string;
  position: string;
  value: number;
  age: number | null;
  /** Sleeper injury_status; null when healthy. */
  status: string | null;
}

/**
 * What the user can offer for a target (issue #326): the buy-side twin of
 * buildAskLadder, so a seller line obeys the same realism rules as the ask.
 *
 *   - Inside the +/-15% fairness band of the target's value.
 *   - Redraft: never a player who is Out / IR / PUP / Suspended / NA (an
 *     injured piece is worth nothing to the other manager this season).
 *   - Dynasty or keeper: an injured piece only to a rebuilding seller
 *     (under 50% playoffs), who can wait for him; the caller names the status.
 *   - Rebuilding seller in dynasty or keeper: no piece older than the
 *     target (same rule as the ladder's soldAge), unknown age excluded.
 *
 * `pieces` are the user's tradeable players (the caller keeps its own
 * starters out). Sorted closest to the target's value first.
 */
export function offerablePieces(args: {
  targetValue: number;
  targetAge: number | null;
  pieces: OfferPiece[];
  leagueType: "redraft" | "keeper" | "dynasty";
  /** The seller's playoff chance is under 50%. */
  sellerRebuilding: boolean;
}): OfferPiece[] {
  const t = args.targetValue;
  if (!(t > 0)) return [];
  const longView = args.leagueType !== "redraft";
  const ageCap = longView && args.sellerRebuilding && typeof args.targetAge === "number" ? args.targetAge : null;
  return args.pieces
    .filter((p) => p.value > 0 && SKILL.has(p.position) && Math.abs(p.value - t) <= t * FAIR_BAND)
    .filter((p) => !p.status || !UNAVAILABLE_STATUSES.has(p.status) || (longView && args.sellerRebuilding))
    .filter((p) => ageCap == null || (typeof p.age === "number" && p.age <= ageCap))
    .sort((a, b) => Math.abs(a.value - t) - Math.abs(b.value - t) || a.player_id.localeCompare(b.player_id));
}

/**
 * How an offer sits against the target's value, in the words the trade
 * cards use: "about even" inside +/-5%, else the gap in percent.
 *
 * `side` says who made the offer. "outgoing" (default): the user offers
 * `giveValue` for a target worth `targetValue`; the gap is against the
 * target and a short offer reads "expect a counter". "incoming": another
 * manager offered it, so the user sends `giveValue` and receives
 * `targetValue`; the gap is against what the user sends (the pasted-offer
 * check's "+36%") and no counter is implied, because the user decides.
 */
export function offerFairness(giveValue: number, targetValue: number, side: "outgoing" | "incoming" = "outgoing"): string {
  if (side === "incoming") {
    if (!(giveValue > 0)) return "";
    const pct = Math.round(((targetValue - giveValue) / giveValue) * 100);
    if (Math.abs(pct) <= 5) return "about even by the engine's trade values";
    return pct > 0 ? `you receive ${pct}% more than you send by the engine's trade values` : `you receive ${-pct}% less than you send by the engine's trade values`;
  }
  if (!(targetValue > 0)) return "";
  const pct = Math.round(((giveValue - targetValue) / targetValue) * 100);
  if (Math.abs(pct) <= 5) return "about even by the engine's trade values";
  return pct > 0 ? `you add ${pct}% by the engine's trade values` : `${-pct}% under his value, so expect a counter`;
}
