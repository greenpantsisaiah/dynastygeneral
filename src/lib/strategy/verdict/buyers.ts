/**
 * Who should you sell to? Ranks the other rosters for one player by
 * (a) how much they are going for it this season (title odds from the
 * season simulator) and (b) how thin their startable depth is at his
 * position (startable_counts from annotateStartableDepth, starter need
 * from effectiveStarterReqs). No new depth math lives here.
 *
 * A seller still contending never sells to a team it is racing for the
 * title (`titleRivalIds`): "offer Jonathan Taylor to GrogansHeroes" from a
 * 13.6% contender arms the 38.6% favorite it has to beat (#274, The Final
 * Countdown on the real-league snapshot).
 *
 * A buyer is short at the position (`isShortAt`: startable players no more
 * than starter slots). A team already deeper than its lineup is never named,
 * and the cut happens before the top 3 is taken, so a short team ranked
 * below three deep contenders still reaches every surface (#196: 12 Man.
 * listed Willfredson, 6 startable RB for 4 slots, while Mafew666 and
 * rexrdot were short, and the brief then said no team was short at RB).
 */

import type { AskLadder } from "./ask";
import type { HolderStake } from "@/lib/players/pick-stakes";
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { titleRivalIds } from "./title-race";

export interface BuyerInput {
  roster_id: number;
  label: string;
  title_pct: number;
  playoff_pct: number;
  /** startable_counts[pos] for this roster (body count fallback is the caller's job). */
  startable_at_pos: number;
  /** Realistic starters at the position for this league. */
  starters_at_pos: number;
  /** Scored 0.0 in each of the last 2 finished weeks (inactiveRosterIds): never named as a buyer. */
  inactive?: boolean;
}

export interface BuyerRead extends BuyerInput {
  /**
   * What to ask this buyer for (acceptable to great, from their roster).
   * Attached by the loader, which has every roster's values; absent in
   * pure compose runs.
   */
  ask?: AskLadder | null;
  /**
   * The seller's own future picks this buyer holds (yourPicksHeldByOthers),
   * so the card can say why they are not in the ask (#612). Loader-attached.
   */
  stake?: HolderStake | null;
  /** 0 (deep) to 1 (no startable player at the position). */
  need: number;
  score: number;
  reason: string;
}

/** The one test for "this team needs a player at the position": startable
 * players no more than starter slots. Every surface (league card, brief,
 * /home, Coach) reads buyers through `rankBuyers`, which applies it. */
export function isShortAt(b: Pick<BuyerInput, "startable_at_pos" | "starters_at_pos">): boolean {
  return b.startable_at_pos <= b.starters_at_pos;
}

/** Weight on need relative to contention. INTERNAL_HEURISTIC; logged
 * outcomes (trade accepted or not) calibrate it. */
const NEED_WEIGHT = 0.75;

export function rankBuyers(args: {
  position: string;
  sellerRosterId: number;
  /**
   * The seller's title odds and league size (same simulator run as the
   * rosters' odds). Required: without them a contending seller would be
   * pointed at its own title rival.
   */
  seller: { title_pct: number; teams: number };
  rosters: BuyerInput[];
  limit?: number;
}): BuyerRead[] {
  const rivals = titleRivalIds({
    sellerRosterId: args.sellerRosterId,
    sellerTitlePct: args.seller.title_pct,
    teams: args.seller.teams,
    others: args.rosters,
  });
  const out: BuyerRead[] = [];
  for (const r of args.rosters) {
    if (r.roster_id === args.sellerRosterId) continue;
    // Never arm a team the seller is racing for the title (#274).
    if (rivals.has(r.roster_id)) continue;
    // A manager who stopped setting lineups will not answer an offer (#240).
    if (r.inactive) continue;
    // A team deeper than its lineup does not need him (#196).
    if (!isShortAt(r)) continue;
    const target = Math.max(1, r.starters_at_pos + 1);
    const need = Math.min(1, Math.max(0, (target - r.startable_at_pos) / target));
    const score = r.title_pct * (1 - NEED_WEIGHT + NEED_WEIGHT * need);
    const depth = `${r.startable_at_pos} startable ${args.position} for ${r.starters_at_pos} starter slots`;
    out.push({
      ...r,
      need,
      score,
      reason: `${fmtPct(r.title_pct)} to win the league, ${depth}`,
    });
  }
  out.sort((a, b) => b.score - a.score || a.roster_id - b.roster_id);
  return out.slice(0, args.limit ?? 3);
}
