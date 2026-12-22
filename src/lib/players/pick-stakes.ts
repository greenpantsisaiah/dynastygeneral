/**
 * Who holds your own picks, and what they gain when your pick lands higher.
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
 * (labelled by slotBasisWords), prices via the future_pick_values list
 * (scoredFuturePickValues -> futurePickPriceList).
 */
import type { TradedPick } from "@/lib/sleeper/draft-state";
import { ownedPicksWithOrigin, projectedDraftSlots, slotBasisWords, slotLabel, type DraftSlotBasis, type ProjectedSlot } from "./future-picks";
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
  /** "1.01", next draft only; null when not projectable. */
  projected_slot: string | null;
  /** What the slot is ordered by: "by current standings" or "by max points so far" (slotBasisWords, #786). */
  slot_basis: string;
  /**
   * What moves the pick (#786 design-qa): "record" (they gain when you lose) or "max_points" (results and
   * lineup calls do not move it; only how many points your roster could score does).
   */
  moved_by: DraftSlotBasis;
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
  rosters: ReadonlyArray<{ roster_id: number; wins: number; losses: number; ties: number; max_points?: number | null }>;
  /** What the league orders its rookie draft by (`draftSlotBasisFor`); record when absent. */
  basis?: DraftSlotBasis;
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
  const basis = args.basis ?? "record";
  const slots = projectedDraftSlots(rosters, basis);
  const basisWords = slotBasisWords(basis);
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
          slot_basis: basisWords,
          moved_by: basis,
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

/**
 * The future picks a buyer holds that a seller may ask for (#612). Never the
 * seller's own pick: its slot follows the seller's finish, and the buyer holds
 * it because the seller losing moves it up, so they will not hand it back.
 * Every trade ask that offers a buyer's picks reads this list.
 */
export function askablePicks(args: {
  buyerRosterId: number;
  sellerRosterId: number;
  rosterIds: number[];
  tradedPicks: TradedPick[];
  seasons: string[];
  rounds: number;
}): Array<{ season: string; round: number; original_owner: number }> {
  return args.seasons.flatMap((season) =>
    ownedPicksWithOrigin({ rosterId: args.buyerRosterId, rosterIds: args.rosterIds, tradedPicks: args.tradedPicks, season, rounds: args.rounds }).filter(
      (p) => p.original_owner !== args.sellerRosterId,
    ),
  );
}

/**
 * The trade card's one sentence on a buyer who holds the seller's own picks
 * (#612): which picks, and why they are not part of the ask. Short form of
 * the motive Coach reads.
 */
export function stakeCardLine(stake: HolderStake, label: string): string {
  const names = stake.picks.map((p) => (p.projected_slot ? `${p.pick} (${p.projected_slot} ${p.slot_basis})` : p.pick));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const one = stake.picks.length === 1;
  // What moves the pick is the league's own draft rule (#786): record, or max points.
  const moved =
    (stake.picks[0]?.moved_by ?? "record") === "max_points"
      ? "your roster's max points, so they gain when your roster scores less"
      : "your record, so they gain when you lose";
  return `${label} holds your own ${list}. ${one ? "Its slot follows" : "Those slots follow"} ${moved}, and ${one ? "it is" : "they are"} not in the ask.`;
}

function motiveLine(picks: PickStake[]): string {
  const names = picks.map((p) => (p.projected_slot ? `${p.pick} (${p.projected_slot} ${p.slot_basis})` : p.pick));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const top = picks.find((p) => p.value_if_early != null && p.value_if_mid != null);
  const swing =
    top && top.value_if_early! > top.value_if_mid!
      ? ` Your ${top.pick} is worth ${top.value_if_early} as an early pick and ${top.value_if_mid} in the middle, so keeping it early instead of mid is worth about ${Math.round((top.value_if_early! - top.value_if_mid!) * 10) / 10} to them.`
      : "";
  return `Holds your own ${list}. ${gainLine(picks[0]?.moved_by ?? "record")}${swing} They will not give it back, so asks come from their other assets, and a deal that costs you points this season is worth more to them than its player value alone.`;
}

/**
 * Why the holder wants you weaker, by what the league orders its draft on. Under max points a loss or a
 * lineup call moves nothing; a roster that scores less does (#786 design-qa).
 */
export function gainLine(basis: DraftSlotBasis): string {
  return basis === "max_points"
    ? "They gain when your roster scores less: this league orders its draft by max points, so wins and lineup calls do not move that pick, but a weaker roster moves it up."
    : "They gain when you lose: a weaker lineup for you this season moves that pick up.";
}

const ROUND_WORD = "(?:1st|2nd|3rd|4th|first|second|third|fourth)";
const YOUR_PICK = `\\byour (?:own )?(?:20\\d\\d )?${ROUND_WORD}`;
/**
 * Only an ASK frame counts. "Chris will want your 1st" is the motive the
 * prompt asks Coach to state, and "add / plus / include your 1st" gives a
 * pick away; neither asks for one back (design-qa on #611, 2026-12-11).
 */
const ASK_FRAME = new RegExp(`\\b(?:ask(?:ing)?(?: [\\w'.()-]+){0,4} for|ask(?:ing)? \\w+ (?:to send|to return|to give)|request(?:ing)?|demand(?:ing)?|insist(?:ing)? on)\\b[^.\\n]{0,60}${YOUR_PICK}\\b|\\b(?:ask|counter)\\s*:[^.\\n]{0,40}\\bfor\\b[^.\\n]{0,60}${YOUR_PICK}\\b`, "i");
/** "...your 1st back" or "...pick back": a pick only comes back from whoever holds it. */
const BACK_FRAME = new RegExp(
  [
    `${YOUR_PICK}(?: round)?(?: pick)? back\\b`,
    `\\b(?:get|ask(?:ing)? for|request|reclaim|recoup)\\b[^.\\n]{0,30}\\b(?:own )?(?:1st|first|pick)s? back\\b`,
    `\\b(?:get|reclaim|recoup)\\b[^.\\n]{0,40}${YOUR_PICK}\\b[^.\\n]{0,40}\\bfrom\\b`,
  ].join("|"),
  "i",
);
/**
 * A sentence that tells the user NOT to ask ("Don't ask Chris for your 1st
 * back", "Asking for your 1st back makes no sense") is the right advice, not
 * the bug (QA on #611, 2026-12-14).
 */
const NEGATED_BEFORE = /\b(?:don'?t|do not|never|not|no|won'?t|stop|avoid|skip|forget|instead of|rather than|no point|no reason|no use|pointless|futile|can'?t|cannot|isn'?t|aren'?t)\b/i;
const NEGATED_AFTER = /^[^.\n]{0,40}\b(?:makes? no sense|is pointless|is futile|won'?t work|will not work|goes nowhere|is a non-?starter|is off the table|gets you nothing|is a dead end|is the wrong ask|is wrong|never happens|will never happen|won'?t happen)\b/i;

const YOUR_PICK_PARTS = new RegExp(`\\byour (?:own )?(20\\d\\d )?(1st|2nd|3rd|4th|first|second|third|fourth)\\b`, "i");

const ROUND_OF: Record<string, number> = { "1st": 1, first: 1, "2nd": 2, second: 2, "3rd": 3, third: 3, "4th": 4, fourth: 4 };

/**
 * Post-model check: sentences that tell the user to ask for one of their own
 * picks back from the manager who holds it. Returns the held picks named.
 *
 * `roundsYouHold`: rounds the user still owns a pick of in some season. An
 * ask with no year and no "back" ("ask for your 1st") is ambiguous when the
 * user holds another pick of that round, so it is not flagged.
 */
export function findOwnPickAsks(reply: string, stakes: Map<number, HolderStake>, roundsYouHold: ReadonlySet<number> = new Set()): PickStake[] {
  if (stakes.size === 0) return [];
  const held = [...stakes.values()].flatMap((s) => s.picks);
  const hits: PickStake[] = [];
  for (const sentence of reply.split(/(?<=[.!?])\s+|\n+/)) {
    const back = sentence.match(BACK_FRAME);
    const ask = back ? null : sentence.match(ASK_FRAME);
    const m = back ?? ask;
    if (!m) continue;
    const at = m.index ?? 0;
    const parts = m[0].match(YOUR_PICK_PARTS);
    // Negation can sit inside the frame too: "Ask for Henderson and a 2nd,
    // not your 1st" (design-qa round 2 on #611).
    const pickAt = at + (parts?.index ?? 0);
    if (NEGATED_BEFORE.test(sentence.slice(0, pickAt)) || NEGATED_AFTER.test(sentence.slice(at + m[0].length))) continue;
    const round = parts ? ROUND_OF[parts[2].toLowerCase()] ?? 1 : 1;
    const year = parts?.[1]?.trim() || null;
    if (ask && !year && roundsYouHold.has(round)) continue;
    if (saysHolderKeepsIt(reply, round)) continue;
    for (const p of held) {
      if (p.round !== round) continue;
      if (year && p.season !== year) continue;
      if (!hits.includes(p)) hits.push(p);
    }
  }
  return hits;
}

/**
 * The reply already says the holder keeps the pick ("Chris won't move it",
 * "he will not give your 1st back"). A correction would only repeat it, and
 * Coach would read as arguing with itself (design-qa round 2 on #611, fix 3).
 * "won't trade it easily / cheaply" is a price, not a refusal, so it does not count.
 */
const KEEPS_IT = /\b(?:won'?t|will not|would not|wouldn'?t|is not going to|isn'?t going to|never)\s+(?:\w+\s+){0,2}?(?:trade|move|give|send|return|hand|part with)\b([^.\n]{0,40})/i;
function saysHolderKeepsIt(reply: string, round: number): boolean {
  for (const sentence of reply.split(/(?<=[.!?;])\s+|\n+/)) {
    const k = sentence.match(KEEPS_IT);
    if (!k) continue;
    const tail = k[1] ?? "";
    if (/\b(?:easily|cheap(?:ly)?|without|unless|for less|for nothing)\b/i.test(tail)) continue;
    if (ASK_FRAME.test(sentence) && !/\b(?:don'?t|do not|never)\b/i.test(sentence)) continue;
    const pick = sentence.match(YOUR_PICK_PARTS);
    if (pick && ROUND_OF[pick[2].toLowerCase()] !== round) continue;
    if (pick || /\b(?:it|that pick|the pick|that 1st|that first)\b/i.test(tail)) return true;
  }
  return false;
}

/** Rounds the user still owns at least one pick of, across the seasons Sleeper trades. */
export function roundsYouHold(args: {
  myRosterId: number;
  rosterIds: number[];
  tradedPicks: TradedPick[];
  season: string;
  rounds: number;
}): Set<number> {
  const out = new Set<number>();
  const year = parseInt(args.season, 10);
  if (!Number.isFinite(year)) return out;
  for (let s = year + 1; s <= year + STAKE_SEASONS; s++) {
    for (const p of ownedPicksWithOrigin({ rosterId: args.myRosterId, rosterIds: args.rosterIds, tradedPicks: args.tradedPicks, season: String(s), rounds: args.rounds })) {
      out.add(p.round);
    }
  }
  return out;
}

export function ownPickAskCorrection(hits: PickStake[], holderName: (pick: PickStake) => string): string {
  if (hits.length === 0) return "";
  const lines = hits.map(
    (p) => `${holderName(p)} holds your ${p.pick}${p.projected_slot ? ` (${p.projected_slot} ${p.slot_basis})` : ""} and gains when ${p.moved_by === "max_points" ? "your roster scores less" : "you lose"}, so getting it back costs more than it is worth to you.`,
  );
  return `\n\nCorrection: ${lines.join(" ")} Ask from their other players and picks; a deal that costs you points this season is worth more to them than its player value.`;
}
