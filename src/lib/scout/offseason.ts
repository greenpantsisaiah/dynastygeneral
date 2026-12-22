/**
 * The offseason read on the league scout (/my-league/{username}, and the
 * "Win your offseason" landing at /offseason; Isaiah 2026-12-14). Dynasty and
 * keeper leagues only: redraft rosters reset, so there is no offseason move.
 *
 * Each part is a fact the engine already computes, never a new judgment:
 *   - The move: who your plan sells (planSells, the brief's and the league
 *     page's one sell list, #995), or that it sells nobody.
 *   - Age watch (a fact, never a sell instruction): the veterans on your
 *     roster with the largest age-curve value drop by August (offseasonDrops in
 *     email/trade-desk/eliminated.ts, the same names the Tuesday brief and
 *     /home print for an eliminated team), each with the two opponents not on
 *     a selling plan whose room at his position ranks lowest (classifyLeagueBuilds
 *     room ranks): the teams most short where he plays.
 *   - Who is selling: only when your plan buys or sits in the Middle (a
 *     Patient build or Teardown has no use for a veteran). Opponents on a
 *     selling plan (Patient build, Teardown, Tank) and the veteran each would
 *     sell (sellerVeteran, scout/angles.ts) in a room where yours is Middle or
 *     Light, most valuable first.
 *   - Top of your rookie draft: the next draft's 1sts that project highest by
 *     current standings (projectedDraftSlots), each with the team whose record
 *     sets it and the team that holds it now (ownedPicksWithOrigin over the
 *     league's traded_picks), and any team holding several of them. A
 *     projection, labeled "by current standings": Sleeper leagues set their
 *     own draft order.
 * The card shows once the season's trades are done (offseasonReadShows in
 * strategy/verdict/season-phase.ts: past the deadline, or the NFL postseason):
 * while trades are open, the in-season keep-or-sell call owns the move.
 * No line fires without its fact (Voice A). Client-safe: pure words over
 * already-computed facts; the loader (league-scout.ts) does the reads.
 */

import { BUILD_POSITIONS, type BuildPos, type RoomLevel, type TeamBuild } from "@/lib/strategy/build/bands";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { ordinal, planName } from "@/lib/strategy/posture/plan";
import { noSaleReason, type PlanPlayer } from "@/lib/strategy/posture/plan-read";
import { joinList } from "@/lib/voice/count-noun";
import { sellerVeteran, type ScoutRoster } from "./angles";
import { draftSlotBasisFor, maxPointsWords, ownedPicksWithOrigin, projectedDraftSlots, slotLabel, type DraftSlotBasis, type ProjectedSlot } from "@/lib/players/future-picks";
import type { TradedPick } from "@/lib/sleeper/draft-state";

/** How many veterans each half names. Mirrors MAX_OFFSEASON_SELLS in the brief's eliminated read. */
export const MAX_OFFSEASON_LINES = 2;
/** How many teams a sell line names as short at his position. */
export const MAX_SHORT_TEAMS = 2;
/** How many of the next draft's 1sts the card lists, best projected slot first (a group of level records at the cut is kept whole). */
export const TOP_FIRSTS = 5;

const SELLERS: readonly PostureCategory[] = ["rebuilder", "teardown", "tank"];
const WORD: Record<RoomLevel, string> = { elite: "Elite", strong: "Strong", middle: "Middle", light: "Light" };

/** One veteran from offseasonDrops (the shape the loader hands in). */
export interface OffseasonDropFact {
  name: string;
  position: string | null;
  age: number | null;
  /** Value points (0 to 100 scale) today. */
  value: number;
  /** Value points the age curve expects gone by August. */
  lost: number;
}

export interface OffseasonTeam {
  rosterId: number;
  label: string;
  plan: PostureCategory | null;
  /** Only the room reads are used (classifyLeagueBuilds). */
  build: Pick<TeamBuild, "rooms"> | null;
  roster: ScoutRoster | null;
}

export interface OffseasonSell {
  name: string;
  pos: string | null;
  age: number | null;
  value: number;
  lost: number;
  /** "the age curve expects about 6 of his 31 value points gone by August" (his numbers only; the clock prints once per section). Attributed to the age curve: offseason_value_decay@v2 is a registered hypothesis (claims steward on #659). */
  line: string;
  /** The teams most short at his position, thinnest first. */
  short: Array<{ rosterId: number; label: string; text: string; rank: number }>;
}

export interface OffseasonBuy {
  rosterId: number;
  label: string;
  player: string;
  pos: BuildPos;
  /** "Mud Crabs (KnewJack), Patient build: George Kittle (TE, 33), 18 value points." Only his facts. */
  text: string;
}

/** Age watch veterans grouped by position, so the short teams print once per position. */
export interface OffseasonSellGroup {
  pos: string | null;
  sells: OffseasonSell[];
  /** "Most short at RB: ..." printed once for the group; null when no team fits. */
  short: string | null;
}

/** Who is selling, grouped by your room, so "Your TE room is Middle, 6th of 12." prints once. */
export interface OffseasonBuyGroup {
  pos: BuildPos;
  room: string;
  buys: OffseasonBuy[];
}

export interface DraftFirst {
  /** "1.01", "1.04 or 1.05". */
  slot: string;
  lo: number;
  /** The last slot this pick can land in (equals lo unless records are level). */
  hi: number;
  /** The team whose standing sets the slot. */
  fromRosterId: number;
  from: string;
  /** That team's standing on the draft's basis: a record ("4-10") or max points ("1,956.3 max points"). */
  standing: string;
  /** The team that holds the pick now. */
  holderRosterId: number;
  holder: string;
  holderIsMe: boolean;
}

export interface DraftTop {
  /** The draft year the picks belong to (from the snapshot season, never a literal). */
  season: string;
  firsts: DraftFirst[];
  /** What the slots are ordered by (`draftSlotBasisFor`, #786). */
  basis: DraftSlotBasis;
  /** A team holding two or more of the listed picks: "Snap Count Society holds 3 of the top 5." */
  concentration: string | null;
}

export interface OffseasonRead {
  /** Your plan's sale or hold (planSells); null without a plan (the landing sample). */
  move: { sells: PlanPlayer[]; text: string } | null;
  /** "while trades are open" or "when trades reopen (about Mon Jan 4)". */
  when: string;
  sells: OffseasonSell[];
  /** When no veteran clears the bar: the hold line. Null when there are sells. */
  hold: string | null;
  buys: OffseasonBuy[];
  sellGroups: OffseasonSellGroup[];
  buyGroups: OffseasonBuyGroup[];
  /** Why the buy half shows: your plan, then what each line is. Null without a buy half. */
  buyWhy: string | null;
  /** True when your plan buys or sits in the Middle, so the buy half applies at all. */
  buyHalf: boolean;
  /** The next rookie draft's top 1sts by current standings; null before any game or without rosters. */
  draft: DraftTop | null;
}

/**
 * The next draft's 1sts that project highest by current standings, with who
 * holds each. `rosters` carries each team's record and label; `isMe` marks yours.
 */
export function draftTop(args: {
  rosters: ReadonlyArray<{ roster_id: number; wins: number; losses: number; ties: number; max_points?: number | null; label: string; isMe: boolean }>;
  /** What the league orders its rookie draft by; record when absent. */
  basis?: DraftSlotBasis;
  tradedPicks: TradedPick[];
  /** The season just played ("2026"); the picks are next season's. */
  season: string;
  rounds: number;
  limit?: number;
}): DraftTop | null {
  const year = Number(args.season);
  if (!Number.isFinite(year)) return null;
  const next = String(year + 1);
  const basis = draftSlotBasisFor({ draft_order: args.basis === "max_points" ? { rule: "max_points" } : null, rosters: args.rosters });
  const slots: Map<number, ProjectedSlot> | null = projectedDraftSlots(args.rosters, basis);
  if (!slots) return null;
  const rosterIds = args.rosters.map((r) => r.roster_id);
  const byId = new Map(args.rosters.map((r) => [r.roster_id, r]));
  const firsts: DraftFirst[] = [];
  for (const holder of args.rosters) {
    for (const p of ownedPicksWithOrigin({ rosterId: holder.roster_id, rosterIds, tradedPicks: args.tradedPicks, season: next, rounds: args.rounds })) {
      if (p.round !== 1) continue;
      const from = byId.get(p.original_owner);
      const slot = slots.get(p.original_owner);
      if (!from || !slot) continue;
      firsts.push({
        slot: slotLabel(slot),
        lo: slot.lo,
        hi: slot.hi,
        fromRosterId: from.roster_id,
        from: from.isMe ? "You" : from.label,
        standing:
          basis === "max_points" && typeof from.max_points === "number"
            ? `${maxPointsWords(from.max_points)} max points`
            : `${from.wins}-${from.losses}${from.ties ? `-${from.ties}` : ""}`,
        holderRosterId: holder.roster_id,
        holder: holder.isMe ? "You" : holder.label,
        holderIsMe: holder.isMe,
      });
    }
  }
  firsts.sort((a, b) => a.lo - b.lo || a.fromRosterId - b.fromRosterId);
  // Never cut a group of level records in half: the slots inside a shared
  // range are not known, so listing two of three 7-7 teams (and counting them
  // in "holds 2 of the top 5") is a guess. Extend through the whole group.
  const limit = args.limit ?? TOP_FIRSTS;
  const lastHi = firsts[Math.min(limit, firsts.length) - 1]?.hi;
  const top = lastHi == null ? [] : firsts.filter((f, i) => i < limit || f.lo <= lastHi);
  if (!top.length) return null;
  const counts = new Map<number, number>();
  for (const f of top) counts.set(f.holderRosterId, (counts.get(f.holderRosterId) ?? 0) + 1);
  const [bigId, bigN] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const big = top.find((f) => f.holderRosterId === bigId)!;
  const concentration = bigN >= 2 ? `${big.holderIsMe ? "You hold" : `${big.holder} holds`} ${bigN} of the top ${top.length}.` : null;
  return { season: next, firsts: top, basis, concentration };
}

/** "Snap Count Society holds Draft Day Dreamers' 1st": who holds a projected 1st and whose it was. */
export function draftFirstLine(f: Pick<DraftFirst, "fromRosterId" | "holderRosterId" | "holderIsMe" | "from" | "holder">): string {
  const whose =
    f.fromRosterId === f.holderRosterId
      ? f.holderIsMe
        ? "your own"
        : "their own"
      : f.from === "You"
        ? "your"
        : /\)$/.test(f.from)
          ? null
          : /s$/i.test(f.from)
          ? `${f.from}'`
          : `${f.from}'s`;
  const holds = f.holderIsMe ? "You hold" : `${f.holder} holds`;
  // "Team (handle)'s" hangs the possessive on the parenthesis (design-qa on #659).
  return whose == null ? `${holds} the 1st of ${f.from}` : `${holds} ${whose} 1st`;
}

/** The loss with its base (the brief's dropLine words, one player). */
export function sellLine(d: OffseasonDropFact): string {
  return `the age curve expects about ${Math.round(d.lost)} of his ${Math.round(d.value)} value points gone by August`;
}

export function offseasonWhen(trade: { open: true } | { open: false; reopens: string | null }): string {
  if (trade.open) return "while trades are open";
  return trade.reopens ? `when trades reopen (about ${trade.reopens})` : "when trades reopen after the league's last game";
}

function asPos(p: string | null): BuildPos | null {
  return p && (BUILD_POSITIONS as readonly string[]).includes(p) ? (p as BuildPos) : null;
}

/** The opponents not on a selling plan whose room at `pos` ranks lowest. */
export function shortAt(pos: BuildPos, opponents: OffseasonTeam[], totalTeams: number, limit = MAX_SHORT_TEAMS): OffseasonSell["short"] {
  return opponents
    .filter((t) => t.build && !(t.plan && SELLERS.includes(t.plan)))
    .sort((a, b) => b.build!.rooms[pos].rank - a.build!.rooms[pos].rank || a.rosterId - b.rosterId)
    .slice(0, limit)
    .map((t) => {
      const r = t.build!.rooms[pos];
      return {
        rosterId: t.rosterId,
        label: t.label,
        rank: r.rank,
        text: `${t.label}: ${pos} ${WORD[r.level]}, ${ordinal(r.rank)} of ${totalTeams}${t.plan ? `, ${planName(t.plan)}` : ""}`,
      };
    });
}

/** "Most short at RB: Hurricane Allen, 8th of 12; Whinos Rhinos, 7th.": the buyers line under a sale (scout card and welcome). Null with no team to name. */
export function buyersLine(pos: BuildPos, buyers: OffseasonSell["short"], totalTeams: number): string | null {
  if (!buyers.length) return null;
  return `Most short at ${pos}: ${buyers.map((s, i) => `${s.label}, ${ordinal(s.rank)}${i === 0 ? ` of ${totalTeams}` : ""}`).join("; ")}.`;
}

export function offseasonRead(args: {
  kind: "dynasty" | "keeper" | "redraft" | "best_ball";
  trade: { open: true } | { open: false; reopens: string | null };
  me: OffseasonTeam;
  opponents: OffseasonTeam[];
  drops: OffseasonDropFact[];
  totalTeams: number;
  /** The brief's bar (MIN_CARD_VALUE_KEPT), for the hold line. */
  minLost: number;
  /** draftTop(...) for this league, computed by the caller (it needs records and traded picks). */
  draft?: DraftTop | null;
  /** Who your plan sells (planSells), best value first; null or absent when the plan did not load. */
  planSells?: PlanPlayer[] | null;
  /** The floor the sell list was cut at (leaguePickFloor), null when picks were unpriced. */
  pickFloor?: number | null;
}): OffseasonRead | null {
  if (args.kind !== "dynasty" && args.kind !== "keeper") return null;
  const when = offseasonWhen(args.trade);
  const sells: OffseasonSell[] = args.drops.slice(0, MAX_OFFSEASON_LINES).map((d) => {
    const pos = asPos(d.position);
    return {
      name: d.name,
      pos: d.position,
      age: d.age,
      value: d.value,
      lost: d.lost,
      line: sellLine(d),
      short: pos ? shortAt(pos, args.opponents, args.totalTeams) : [],
    };
  });
  const planSelling = args.planSells ?? null;
  // The plan's move first, in the brief's words ("Then sell Jordan Mason (27) for picks"), then the age facts under it.
  let move: OffseasonRead["move"] = null;
  if (planSelling && args.me.plan) {
    const lead = planSelling[0];
    const pos = lead ? asPos(lead.position) : null;
    // Teams short at his position print once: under the age watch when it already lists that position.
    const buyers = pos && !sells.some((x) => x.pos === pos) ? buyersLine(pos, shortAt(pos, args.opponents, args.totalTeams), args.totalTeams) : null;
    move = {
      sells: planSelling,
      text: lead
        ? `Sell ${joinList(planSelling.map((p) => (p.age != null ? `${p.name} (${p.age})` : p.name)))} ${args.pickFloor != null ? `for picks ${when}.` : `${when}. Pick prices did not load, so this list is not checked against your cheapest pick.`}${buyers ? ` ${buyers}` : ""}`
        : `Hold. ${noSaleReason(args.me.plan, args.pickFloor != null)}`,
    };
  }
  // With trades open (the NFL postseason) there is nothing to "check again" for: say what the age
  // curve shows and stop, the offseason brief's wording (offseasonLeagueRead; design-qa on #907).
  const hold = sells.length
    ? null
    : planSelling?.length
      ? // The plan's sale is the move: an age read with nothing to report never says hold beside it (#995).
        `No veteran on your roster is set to lose ${args.minLost} or more value points (of 100) by August.`
      : args.trade.open
      ? `No veteran on your roster is set to lose ${args.minLost} or more value points (of 100) by August, so age gives you no reason to sell this offseason.`
      : `No veteran on your roster is set to lose ${args.minLost} or more value points (of 100) by August, so hold the core and check again ${when}.`;

  const myPlan = args.me.plan;
  const buyHalf = !(myPlan && SELLERS.includes(myPlan));
  const found: Array<OffseasonBuy & { value: number }> = [];
  const myBuild = args.me.build;
  if (buyHalf && myBuild) {
    // Rooms where you are not deep: Middle or Light.
    const want = BUILD_POSITIONS.filter((p) => myBuild.rooms[p].level === "middle" || myBuild.rooms[p].level === "light");
    for (const t of args.opponents) {
      if (!t.plan || !SELLERS.includes(t.plan) || !t.roster) continue;
      const roster = t.roster;
      const only: ScoutRoster = {
        starters: roster.starters,
        rooms: Object.fromEntries(BUILD_POSITIONS.map((p) => [p, want.includes(p) ? roster.rooms[p] : []])) as ScoutRoster["rooms"],
      };
      const vet = sellerVeteran(only);
      if (!vet) continue;
      const mine = myBuild.rooms[vet.pos];
      found.push({
        rosterId: t.rosterId,
        label: t.label,
        player: vet.name,
        pos: vet.pos,
        value: vet.value,
        text: `${t.label}, ${planName(t.plan)}: ${vet.name} (${vet.pos}${vet.age != null ? `, ${Math.floor(vet.age)}` : ""}), ${Math.round(vet.value)} value points.`,
      });
    }
  }
  const buys: OffseasonBuy[] = found
    .sort((a, b) => b.value - a.value || a.rosterId - b.rosterId)
    .slice(0, MAX_OFFSEASON_LINES)
    .map(({ value: _value, ...b }) => b);

  // design-qa on #659: a shared line prints once per group, never under every player.
  // A plan that holds names no buyers for the players it holds (design-qa on #1011).
  const holding = !!move && move.sells.length === 0;
  const sellGroups: OffseasonSellGroup[] = [];
  for (const x of sells) {
    const g = sellGroups.find((y) => y.pos === x.pos);
    if (g) g.sells.push(x);
    else sellGroups.push({ pos: x.pos, sells: [x], short: x.short.length && !holding ? `Most short at ${x.pos}: ${x.short.map((t) => t.text).join("; ")}.` : null });
  }
  const buyGroups: OffseasonBuyGroup[] = [];
  for (const b of buys) {
    const g = buyGroups.find((y) => y.pos === b.pos);
    if (g) g.buys.push(b);
    else {
      const mine = myBuild!.rooms[b.pos];
      buyGroups.push({ pos: b.pos, room: `Your ${b.pos} room is ${WORD[mine.level]}, ${ordinal(mine.rank)} of ${args.totalTeams}.`, buys: [b] });
    }
  }
  const buyWhy = buyHalf
    ? `${myPlan ? `Your plan reads ${planName(myPlan)}, so a veteran can still help. ` : ""}Each is a selling team's most valuable player past his peak years, in a room where you are Middle or Light.`
    : null;
  return { move, when, sells, hold, buys, sellGroups, buyGroups, buyWhy, buyHalf, draft: args.draft ?? null };
}
