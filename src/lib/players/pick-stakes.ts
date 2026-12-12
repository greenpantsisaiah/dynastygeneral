/**
 * Who holds your own picks, and what they gain when you lose.
 *
 * Canonical for the "counterparty motive" fact behind a trade ask. When an
 * opponent owns one of the user's own future picks, that pick's slot is set
 * by the USER's finish. The holder gains every time the user loses, so:
 *   - they will not hand the pick back (asking for it defeats their goal);
 *   - a deal that weakens the user's lineup this season makes it worth more
 *     to them, which is part of what they are buying.
 *
 * Bug class (2026-12-11, Isaiah, Dynasty Disasters): Chris (Tight Cheeks
 * Shop) wanted C.J. Stroud so Isaiah would score less and Isaiah's 2027 1st,
 * which Chris holds, would land higher. Isaiah said so. Coach still told him
 * to ask for that 1st back. Locked by evals/coach-counterparty-motive.test.ts.
 *
 * Inputs come from canonicals only: ownership via ownedPicksWithOrigin
 * (traded_picks aware), the projected slot via projectedDraftSlots
 * (labelled "by current standings"), prices via the future_pick_values list
 * (scoredFuturePickValues -> futurePickPriceList).
 */
import type { TradedPick } from "@/lib/sleeper/draft-state";
import { ownedPicksWithOrigin, projectedDraftSlots, slotLabel, type ProjectedSlot } from "./future-picks";
import type { FuturePickPrice } from "./value-mode";
import type { PickTier } from "./values";

/** Sleeper trades picks three seasons out. */
const STAKE_SEASONS = 3;

const ORDINAL: Record<number, string> = { 1: "1st", 2: "2nd", 3: "3rd" };
const ordinal = (n: number) => ORDINAL[n] ?? `${n}th`;

export interface PickStake {
  /** "2027 1st" */
  pick: string;
  season: string;
  round: number;
  /** "1.01" by current standings, next draft only; null when not projectable. */
  projected_slot: string | null;
  /** Price at the projected band (next draft), else the plain season price. */
  value_now: number | null;
  /** Price if it lands early / mid (next draft only, when the market prices bands). */
  value_if_early: number | null;
  value_if_mid: number | null;
}

export interface HolderStake {
  holder_roster_id: number;
  picks: PickStake[];
  /** One plain sentence Coach reads: what this manager gains when the user loses. */
  motive: string;
}

/** Early / mid / late thirds of the league, the FantasyCalc price bands. */
export function slotTier(slot: ProjectedSlot, teams: number): PickTier {
  const mid = (slot.lo + slot.hi) / 2;
  if (mid <= teams / 3) return "early";
  if (mid <= (2 * teams) / 3) return "mid";
  return "late";
}

function priceOf(prices: FuturePickPrice[], season: string, round: number, tier: PickTier | null): number | null {
  const hit = prices.find((p) => p.season === season && p.round === round && p.tier === tier);
  return hit ? hit.value : null;
}

export function yourPicksHeldByOthers(args: {
  myRosterId: number;
  rosters: ReadonlyArray<{ roster_id: number; wins: number; losses: number; ties: number }>;
  tradedPicks: TradedPick[];
  /** The league's current season ("2026"). */
  season: string;
  rounds: number;
  prices: FuturePickPrice[];
}): Map<number, HolderStake> {
  const { myRosterId, rosters, tradedPicks, season, rounds, prices } = args;
  const out = new Map<number, HolderStake>();
  const year = parseInt(season, 10);
  if (!Number.isFinite(year) || rounds <= 0) return out;
  const rosterIds = rosters.map((r) => r.roster_id);
  const slots = projectedDraftSlots(rosters);
  const mySlot = slots?.get(myRosterId) ?? null;
  const nextDraft = String(year + 1);
  const teams = rosters.length;

  for (const holder of rosterIds) {
    if (holder === myRosterId) continue;
    const picks: PickStake[] = [];
    for (let s = year + 1; s <= year + STAKE_SEASONS; s++) {
      const held = ownedPicksWithOrigin({ rosterId: holder, rosterIds, tradedPicks, season: String(s), rounds })
        .filter((p) => p.original_owner === myRosterId);
      for (const p of held) {
        const isNext = p.season === nextDraft && mySlot != null;
        const tier = isNext ? slotTier(mySlot!, teams) : null;
        picks.push({
          pick: `${p.season} ${ordinal(p.round)}`,
          season: p.season,
          round: p.round,
          projected_slot: isNext ? slotLabel(mySlot!, p.round) : null,
          value_now: (tier ? priceOf(prices, p.season, p.round, tier) : null) ?? priceOf(prices, p.season, p.round, null),
          value_if_early: isNext ? priceOf(prices, p.season, p.round, "early") : null,
          value_if_mid: isNext ? priceOf(prices, p.season, p.round, "mid") : null,
        });
      }
    }
    if (picks.length === 0) continue;
    out.set(holder, { holder_roster_id: holder, picks, motive: motiveLine(picks) });
  }
  return out;
}

function motiveLine(picks: PickStake[]): string {
  const names = picks.map((p) => (p.projected_slot ? `${p.pick} (${p.projected_slot} by current standings)` : p.pick));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const top = picks.find((p) => p.value_if_early != null && p.value_if_mid != null);
  const swing =
    top && top.value_if_early! > top.value_if_mid!
      ? ` Your ${top.pick} is worth ${top.value_if_early} as an early pick and ${top.value_if_mid} in the middle, so keeping it early instead of mid is worth about ${Math.round((top.value_if_early! - top.value_if_mid!) * 10) / 10} to them.`
      : "";
  return `Holds your own ${list}. They gain when you lose: a weaker lineup for you this season moves that pick up.${swing} They will not give it back, so asks come from their other assets, and a deal that costs you points this season is worth more to them than its player value alone.`;
}

const ROUND_WORD = "(1st|2nd|3rd|4th|first|second|third|fourth)";
const ASK_OWN_PICK = new RegExp(
  [
    `\\b(ask|get|request|demand|include|require|insist|plus|add|want|counter|recoup|reclaim)\\b[^.\\n]{0,60}\\byour (own )?(20\\d\\d )?${ROUND_WORD}\\b`,
    `\\byour (own )?(20\\d\\d )?${ROUND_WORD}( round)?( pick)? back\\b`,
    `\\b(get|ask for|request|reclaim|recoup)\\b[^.\\n]{0,30}\\b(own )?(1st|first|pick)s? back\\b`,
  ].join("|"),
  "i",
);

const ROUND_OF: Record<string, number> = { "1st": 1, first: 1, "2nd": 2, second: 2, "3rd": 3, third: 3, "4th": 4, fourth: 4 };

/**
 * Post-model check: sentences that tell the user to ask for one of their own
 * picks back from the manager who holds it. Returns the held picks named.
 */
export function findOwnPickAsks(reply: string, stakes: Map<number, HolderStake>): PickStake[] {
  if (stakes.size === 0) return [];
  const held = [...stakes.values()].flatMap((s) => s.picks);
  const hits: PickStake[] = [];
  for (const sentence of reply.split(/(?<=[.!?])\s+|\n+/)) {
    const m = sentence.match(ASK_OWN_PICK);
    if (!m) continue;
    const roundWord = (m[4] ?? m[7] ?? "").toLowerCase();
    const round = ROUND_OF[roundWord] ?? 1;
    const year = sentence.match(/\b(20\d\d)\b/)?.[1] ?? null;
    for (const p of held) {
      if (p.round !== round) continue;
      if (year && p.season !== year) continue;
      if (!hits.includes(p)) hits.push(p);
    }
  }
  return hits;
}

export function ownPickAskCorrection(hits: PickStake[], holderName: (pick: PickStake) => string): string {
  if (hits.length === 0) return "";
  const lines = hits.map(
    (p) => `${holderName(p)} holds your ${p.pick}${p.projected_slot ? ` (${p.projected_slot} by current standings)` : ""} and gains when you lose, so they will not trade it back.`,
  );
  return `\n\nCorrection: ${lines.join(" ")} Ask from their other players and picks instead, and price in that a deal that costs you points this season is worth more to them.`;
}
