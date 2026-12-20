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

import { joinList } from "@/lib/voice/count-noun";
import type { AskLadder } from "./ask";
import type { HolderStake } from "@/lib/players/pick-stakes";
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { titleRivalIds } from "./title-race";
import { PRINTED_LOW } from "./format-odds";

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
  /**
   * The seller holds this team's next-draft 1st, so arming them makes the
   * seller's own pick worse: never named as a buyer (#196 design QA, OR28:
   * the brief told the reader to root against Mafew666 and to sell to them).
   */
  seller_holds_pick?: boolean;
}

/** Short teams the ranking passed over, by reason, so a hold never says
 * "no team is short" when short teams exist (#196 design QA). */
export interface BuyersPassed {
  rivals: number;
  inactive: number;
  holds_pick: number;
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

/** Alive for the playoffs as printed: at or above the "under 2%" band (formatOdds). */
export function playoffAlive(playoffPct: number): boolean {
  return playoffPct >= PRINTED_LOW;
}

/** Weight on need relative to contention. INTERNAL_HEURISTIC; logged
 * outcomes (trade accepted or not) calibrate it. */
const NEED_WEIGHT = 0.75;

export interface RankBuyersArgs {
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
}

type Gate = "seller" | "rival" | "inactive" | "holds_pick" | "deep" | "buyer";

function gates(args: RankBuyersArgs): Array<{ r: BuyerInput; gate: Gate }> {
  const rivals = titleRivalIds({
    sellerRosterId: args.sellerRosterId,
    sellerTitlePct: args.seller.title_pct,
    teams: args.seller.teams,
    others: args.rosters,
  });
  return args.rosters.map((r) => {
    if (r.roster_id === args.sellerRosterId) return { r, gate: "seller" as const };
    // A team deeper than its lineup does not need him (#196).
    if (!isShortAt(r)) return { r, gate: "deep" as const };
    // Never arm a team the seller is racing for the title (#274).
    if (rivals.has(r.roster_id)) return { r, gate: "rival" as const };
    // A manager who stopped setting lineups will not answer an offer (#240).
    if (r.inactive) return { r, gate: "inactive" as const };
    // Arming a team whose 1st the seller holds costs the seller that pick.
    if (r.seller_holds_pick) return { r, gate: "holds_pick" as const };
    return { r, gate: "buyer" as const };
  });
}

/** Teams short at the position that `rankBuyers` left out, by reason. */
export function buyersPassedOver(args: RankBuyersArgs): BuyersPassed {
  const out: BuyersPassed = { rivals: 0, inactive: 0, holds_pick: 0 };
  for (const { gate } of gates(args)) {
    if (gate === "rival") out.rivals += 1;
    else if (gate === "inactive") out.inactive += 1;
    else if (gate === "holds_pick") out.holds_pick += 1;
  }
  return out;
}

/** The short teams the ranking left out, in words ("a title rival or a team
 * whose 1st you hold"), or null when none were. The hold under a sell lean
 * reads it, so it never says "no team is short" when short teams exist. */
export function passedOverWords(p: BuyersPassed | undefined): string | null {
  if (!p) return null;
  const parts: string[] = [];
  if (p.rivals > 0) parts.push("a title rival");
  if (p.inactive > 0) parts.push("a team that stopped setting lineups");
  if (p.holds_pick > 0) parts.push("a team whose 1st you hold");
  return parts.length ? joinList(parts, { conjunction: "or" }) : null;
}

/**
 * The hold when a sell candidate has no buyer, with what would flip it (#196 criterion 3). The brief's hold
 * (decisions/items.ts) and the league card both say it this way.
 */
export function noBuyerHold(c: { player: { name: string; position: string }; buyers_passed?: BuyersPassed }): string {
  const passed = passedOverWords(c.buyers_passed);
  const why = passed
    ? `No buyer: every team short at ${c.player.position} is ${passed}.`
    : `No buyer: no team is short at ${c.player.position}, so nobody needs ${c.player.name} enough to pay full value.`;
  return `${why} It becomes a move when another team runs short at ${c.player.position}, after an injury or a trade.`;
}

export function rankBuyers(args: RankBuyersArgs): BuyerRead[] {
  const out: BuyerRead[] = [];
  for (const { r, gate } of gates(args)) {
    if (gate !== "buyer") continue;
    const target = Math.max(1, r.starters_at_pos + 1);
    const need = Math.min(1, Math.max(0, (target - r.startable_at_pos) / target));
    const score = r.title_pct * (1 - NEED_WEIGHT + NEED_WEIGHT * need);
    const depth = `${r.startable_at_pos} startable ${args.position} for ${r.starters_at_pos} starter slots`;
    out.push({
      ...r,
      need,
      score,
      // The reason fits the buyer's season (OR28): a team out of the playoffs is buying for next season, not a title.
      reason: playoffAlive(r.playoff_pct)
        ? `${fmtPct(r.title_pct)} to win the league, ${depth}`
        : `out of the playoffs, so buying for next season, ${depth}`,
    });
  }
  // A team still alive for the playoffs (above the printed "under 2%" band) is buying for this season, so it
  // leads; inside each group the bigger hole comes first, then title chance (#196, merge seat round 2: a 0-11
  // team led 12 Man.'s Saquon card when "in the race" meant an average title share nobody short cleared).
  const alive = (b: BuyerRead) => Number(playoffAlive(b.playoff_pct));
  out.sort((a, b) => alive(b) - alive(a) || b.need - a.need || b.title_pct - a.title_pct || a.roster_id - b.roster_id);
  return out.slice(0, args.limit ?? 3);
}
