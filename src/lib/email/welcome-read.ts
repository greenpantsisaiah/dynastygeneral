/**
 * The welcome's per-league read (Isaiah 2026-12-18, mockup v2 approved
 * 2026-12-19: "a killer email"). One card per dynasty or keeper league, in
 * the order Isaiah set from first principles:
 *   1. characterize the team against its league (plan, build, roster value
 *      and future-pick ranks, rooms, the plans every other team is on),
 *   2. one research card grounded in RESEARCH_CORPUS.md (no citation, no line),
 *   3. the move, then this week's lineup line (rendered by welcome-brief.ts).
 *
 * No new math. Every fact comes from a canonical the brief, /home and the
 * scout page already print: buildPlanRead (DeskLeague.plan), classifyLeagueBuilds
 * (DeskLeague.builds), loadLeagueScout (every team's plan, your rooms with
 * peakPosition, the offseason read), peakWindow (AGE_SHAPES). This file only
 * picks which facts each card shows; welcome-brief.ts draws them.
 */

import type { DeskLeague } from "@/lib/email/trade-desk/model";
import type { LeagueScout } from "@/lib/scout/league-scout";
import type { ScoutPiece } from "@/lib/scout/angles";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { mapPayload, signedMapQuery } from "@/lib/strategy/build/map-image";
import { BUILD_POSITIONS, packRooms, type BuildPos, type RoomLevel } from "@/lib/strategy/build/bands";
import { isBuildPlan, planName } from "@/lib/strategy/posture/plan";
import { noSaleReason, planSells, sellFor } from "@/lib/strategy/posture/plan-read";
import { pickSlotsLine } from "@/lib/strategy/posture/plan-card";
import { buyersLine, shortAt } from "@/lib/scout/offseason";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { peakWindow } from "@/lib/players/age-curve";
import { joinList } from "@/lib/voice/count-noun";
import { ordinal } from "@/lib/email/trade-desk/render";
import { slotBasisWords, slotLabel, type DraftSlotBasis } from "@/lib/players/future-picks";

/** Card order in the welcome (the approved mockup): buyers, builders, sellers, then the team between plans. */
export const CARD_ORDER: readonly PostureCategory[] = ["contender", "win_now", "rebuilder", "teardown", "tank", "balanced"];

/** Plan order on the league-mix bar: buyers first, sellers last. */
export const PLAN_ORDER: readonly PostureCategory[] = ["contender", "win_now", "balanced", "rebuilder", "teardown", "tank"];

/** One color per plan, so a plan reads the same on the chip and the league-mix bar. */
export const PLAN_COLOR: Record<PostureCategory, string> = {
  contender: "#7C2D12",
  win_now: "#C2410C",
  balanced: "#78716C",
  rebuilder: "#6D28D9",
  teardown: "#BE123C",
  tank: "#9F1239",
};

/**
 * The research lines a card may print, each traced to RESEARCH_CORPUS.md.
 * A card prints `claim` and `source` verbatim; nothing else in this file
 * states a research finding. Add a line here (with its corpus entry) before
 * any surface prints it.
 */
export const WELCOME_RESEARCH = {
  rb_age: {
    claim: "Running backs peak at about 25, and lose about a quarter of their points a game from 28 to 29.",
    source: "Apex Fantasy, RB peak-age study (mean peak age 25.46). Northwestern Sports Analytics Group (2020): 25.2% drop in PPR points a game from 28 to 29.",
  },
  wr_age: {
    claim: "Receivers peak at about 27 and begin fading around 30.",
    source: "Apex Fantasy, WR peak-age study (mean peak age 26.95). PFF, \"The Age of Decline: Wide Receivers\".",
  },
  wr_round: {
    claim: "Share of a receiver's seasons that end in the top 12 at WR, by the round he went in the NFL draft.",
    source: "PFF, \"What historical hit rates reveal about positional success\" (draft hit rates by position and round).",
    rows: [
      { label: "NFL round 1", pct: 0.346 },
      { label: "NFL round 2", pct: 0.227 },
      { label: "NFL round 3", pct: 0.117 },
    ],
  },
} as const;
export type WelcomeResearchId = keyof typeof WELCOME_RESEARCH;

export type ResearchCard =
  | { id: "rb_age" | "wr_age"; pos: "RB" | "WR"; lo: number; hi: number; players: Array<{ name: string; age: number; past: boolean }>; mine: string }
  | { id: "wr_round"; mine: string };

export interface WelcomeRead {
  leagueId: string;
  leagueName: string;
  kind: "dynasty" | "keeper";
  teams: number;
  /** League dot, by order among the reader's plan leagues (the brief's planDots order). */
  dot: string;
  plan: { category: PostureCategory; name: string; color: string };
  buildLine: string | null;
  record: string | null;
  valueRank: number;
  futureRank: number;
  /** Last rank of a pick tie (PlanRead.futureRankLast, #1131). */
  futureRankLast: number;
  rooms: Array<{ pos: string; rank: number; of: number; level: RoomLevel }> | null;
  /** Signed query for /api/img/build-map with this league only; null without a signing key or builds. */
  mapQuery: string | null;
  mapAlt: string;
  /** Every team's plan in this league, PLAN_ORDER, with the reader's marked. */
  mix: Array<{ category: PostureCategory; name: string; count: number; mine: boolean }> | null;
  /** Up to two findings true of this roster (a sell's position past its peak, a room at or before the start of its peak, or the WR round rates). */
  research: ResearchCard[];
  /** The next draft's 1sts the reader holds, by slot (current standings). */
  /** `basis`: the slot words ("by current standings", "by max points so far"; slotBasisWords, #786). */
  firsts: { season: string; cells: Array<{ slot: number; mine: "yes" | "maybe" | "own" | null }>; caption: string; basis: string } | null;
  /** `sell`: the player the move sells first (planSells), null on a hold. */
  move: { when: string | null; text: string; sell: string | null } | null;
  headline: string;
  /** The hero row's short job ("Win now, sell aging RBs after", "Holding the 1.01"). */
  job: string;
  /** This week in the league when there is no lineup call: a bye or a finished season. */
  weekNote: string | null;
}

const MAX_STRIP = 4;

/**
 * The card's research: the findings that fit this team, at most two.
 * A position strip prints when the move names a veteran there (the plan's
 * sale, or the age watch under it), so the study explains a line on the card, or when the whole top of the room is at or before the start of the peak.
 * A WR-light team holding a top-4 1st gets the NFL round rates as context.
 * A team none of these fit gets no research (design-qa on #838: a finding
 * printed on every card because it was true somewhere is noise).
 */
export function pickResearch(args: {
  roster: LeagueScout["myRoster"];
  wrRoom: { level: RoomLevel; rank: number; of: number } | null;
  bestFirst: { lo: number; hi: number } | null;
  /** What `bestFirst` is ordered by (the plan's slotBasis); record when absent. */
  slotBasis?: DraftSlotBasis;
  /** Positions the move names: the plan's sells (planSells) and the age watch (scout offseason.sells). */
  sellPositions?: ReadonlySet<string>;
  /** Print the findings still awaiting Isaiah's yes (PENDING_RESEARCH). Off by default. */
  pendingResearch?: boolean;
}): ResearchCard[] {
  return researchCandidates(args)
    .filter((c) => args.pendingResearch || !PENDING_RESEARCH.has(c.id))
    .slice(0, MAX_RESEARCH);
}

/**
 * Findings whose claims are drafts in the claims register (C-071 WR peak,
 * C-072 WR hit rate by NFL round) and need Isaiah's yes before a customer
 * reads them (claims steward on #838). They print only while the flag
 * `welcome_wr_research` is on; remove an id here once its row is approved.
 */
export const PENDING_RESEARCH: ReadonlySet<ResearchCard["id"]> = new Set(["wr_age", "wr_round"]);

const MAX_RESEARCH = 2;

/** Every finding that fits this roster, best first. */
export function researchCandidates(args: {
  roster: LeagueScout["myRoster"];
  wrRoom: { level: RoomLevel; rank: number; of: number } | null;
  bestFirst: { lo: number; hi: number } | null;
  slotBasis?: DraftSlotBasis;
  sellPositions?: ReadonlySet<string>;
}): ResearchCard[] {
  const out: ResearchCard[] = [];
  const { roster } = args;
  if (roster) {
    const strip = (pos: "RB" | "WR") => {
      const w = peakWindow(pos)!;
      const top = roster.rooms[pos].filter((p): p is ScoutPiece & { age: number } => p.age != null).slice(0, MAX_STRIP);
      return { pos, w, top, past: top.filter((p) => p.pastPeak), pastValue: top.filter((p) => p.pastPeak).reduce((s, p) => s + p.value, 0) };
    };
    const strips = [strip("RB"), strip("WR")];
    const card = (st: (typeof strips)[number], lead: boolean): ResearchCard => {
      const n = st.top.length;
      const noun = st.pos === "RB" ? "running backs" : "receivers";
      const mine = lead
        ? `${st.past.length} of your top ${n} ${noun} ${st.past.length === 1 ? "is" : "are"} past the ${st.w.lo} to ${st.w.hi} peak.`
        : `Your top ${n} ${noun} are all ${st.w.lo} or younger, at or before the start of the ${st.w.lo} to ${st.w.hi} peak.`;
      return { id: st.pos === "RB" ? "rb_age" : "wr_age", pos: st.pos, lo: st.w.lo, hi: st.w.hi, players: st.top.map((p) => ({ name: p.name, age: p.age, past: p.pastPeak })), mine };
    };
    for (const st of strips.filter((x) => x.past.length > 0 && args.sellPositions?.has(x.pos)).sort((a, b) => b.pastValue - a.pastValue)) out.push(card(st, true));
    for (const st of [strips[1], strips[0]]) if (st.past.length === 0 && st.top.length >= 2 && st.top.every((p) => p.age <= st.w.lo)) out.push(card(st, false));
  }
  // Context for a WR-light team with a top-4 pick, not a forecast for the pick (claims-steward on #838).
  if (args.wrRoom?.level === "light" && args.bestFirst != null && args.bestFirst.lo <= 4) {
    out.push({ id: "wr_round", mine: `Your WR room is ${ordinal(args.wrRoom.rank)} of ${args.wrRoom.of}, and your best 1st is ${slotLabel(args.bestFirst)} ${slotBasisWords(args.slotBasis ?? "record")}. These rates are by NFL draft round, not rookie-draft slot, and are not a forecast for that pick.` });
  }
  return out;
}

/** The card headline: two facts against the league, superlatives only when earned. */
export function readHeadline(a: {
  plan: PostureCategory;
  valueRank: number;
  futureRank: number;
  /** Last rank of a pick tie: a shared 1st is not "most in the league". */
  futureRankLast?: number;
  teams: number;
  strongest: { position: string; rank: number } | null;
  weakest: { position: string; rank: number; total: number } | null;
  windowYear: number | null;
}): string {
  const extreme =
    a.futureRank === 1 && (a.futureRankLast ?? 1) === 1
      ? "Most future picks in the league"
      : a.valueRank === 1
        ? "The most valuable roster in the league"
        : a.valueRank === a.teams
          ? "The least roster value in the league"
          : null;
  const room =
    a.strongest?.rank === 1
      ? `the league's best ${a.strongest.position} room`
      : a.weakest && a.weakest.rank === a.weakest.total
        ? `the weakest ${a.weakest.position} room`
        : a.strongest && a.strongest.rank <= 3
          ? `the ${ordinal(a.strongest.rank)}-best ${a.strongest.position} room`
          : null;
  const job: Record<PostureCategory, string> = {
    contender: "built to win now",
    win_now: "buying to win now",
    balanced: "between plans",
    rebuilder: a.windowYear ? `building for ${a.windowYear}` : "building for later",
    teardown: "tearing down",
    tank: "set up to sell",
  };
  if (extreme && room) return `${extreme}, ${room}`;
  if (extreme) return `${extreme}, ${job[a.plan]}`;
  if (room) return `${room.charAt(0).toUpperCase()}${room.slice(1)}, ${job[a.plan]}`;
  return `${ordinal(a.valueRank)} in roster value, ${job[a.plan]}`;
}

const SELLING: readonly PostureCategory[] = ["tank", "teardown"];

/**
 * The move, read from the plan's one sell list (planSells, #995): the brief's
 * "Then sell ..." and the league page plan card name the same first player,
 * or all of them hold. The age curve's drops print only as an "Age watch"
 * fact after the verb, never as the reason to sell or hold.
 */
export function readMove(l: DeskLeague, scout: LeagueScout | null): WelcomeRead["move"] {
  const plan = l.plan;
  if (!plan) return null;
  const trade = scout?.trade;
  // An offseason read with trades open is the NFL postseason (season-phase.ts): say so, where the
  // regular season after the deadline names the reopen date (design-qa on #907).
  const when = !trade ? null : trade.open ? (scout?.offseason ? "Trades are open" : null) : trade.reopens ? `Trades reopen about ${trade.reopens}` : null;
  const alive = l.playoff?.status.kind === "alive" || l.playoff?.status.kind === "bye";
  const out = l.playoff?.status.kind === "eliminated" || l.playoff?.status.kind === "consolation" || !!plan.outOfRace;
  const person = (p: { name: string; age: number | null }) => (p.age != null ? `${p.name} (${p.age})` : p.name);
  const named = (ps: typeof plan.keep) => joinList(ps.map(person), { max: 3 });
  const drops = scout?.offseason?.sells ?? [];
  const inSeason = tradesInSeason(l, scout);
  const sells = planSells(plan, { inSeason });
  // Out of the race the picks are the stake (OR38): the plan card's own line, unless the strip above already prints the slots.
  const stakes = out && plan.nextFirsts.length < 2 ? pickSlotsLine(plan) : null;
  const say = (...xs: Array<string | null | false | undefined>) => xs.filter(Boolean).join(" ");
  if (sells.length) {
    const lead = sells[0];
    const pos = lead.position && (BUILD_POSITIONS as readonly string[]).includes(lead.position) ? (lead.position as BuildPos) : null;
    const w = pos ? peakWindow(pos) : null;
    const worth = lead.value != null ? ` and worth ${Math.round(lead.value)} value points${plan.pickFloor != null ? ", enough to bring back a pick" : ""}` : "";
    const why = w ? `He is past the ${pos} peak (${w.lo} to ${w.hi})${worth}.` : null;
    const drop = drops.find((d) => d.name === lead.name);
    const buyers = pos && scout ? shortAt(pos, scout.teams.filter((t) => !t.isMe).map((t) => ({ rosterId: t.rosterId, label: t.label, plan: t.plan, build: t.build, roster: null })), plan.totalTeams) : [];
    return {
      when,
      sell: lead.name,
      text: say(
        `${alive ? "Win the title first. Then sell" : "Sell"} ${person(lead)}${sellFor(plan.pickFloor)}.`,
        why,
        drop && `Age watch: the age curve expects about ${Math.round(drop.lost)} of ${lead.value != null ? "those points" : `his ${Math.round(drop.value)} value points`} gone by August.`,
        pos && buyersLine(pos, buyers, plan.totalTeams),
        sells.length > 1 && `Next: ${named(sells.slice(1))}.`,
        SELLING.includes(plan.category) && plan.keep.length > 0 && `Keep ${named(plan.keep)}.`,
        stakes,
      ),
    };
  }
  const own = plan.nextFirsts.find((f) => f.from == null);
  if (plan.category === "balanced" && own && own.slot.lo === 1 && own.slot.hi === 1) {
    return { when, sell: null, text: `Pick a direction. Your own 1st projects to 1.01 ${slotBasisWords(plan.slotBasis ?? "record")}: keep it and build, or sell it for a starter and chase a title.` };
  }
  // A hold says why, and what flips it.
  const watch = drops[0] ? `Age watch: the age curve expects about ${Math.round(drops[0].lost)} of ${drops[0].name}'s ${Math.round(drops[0].value)} value points gone by August.` : null;
  if (isBuildPlan(plan.category)) {
    if (!plan.keep.length) return null;
    return { when, sell: null, text: say(`Hold the core: ${named(plan.keep)}.`, noSaleReason(plan.category, plan.pickFloor != null), watch, stakes) };
  }
  if (plan.category === "balanced") {
    return { when, sell: null, text: say(plan.keep.length ? `Hold the core: ${named(plan.keep)}.` : "Hold.", noSaleReason(plan.category, plan.pickFloor != null), watch, stakes) };
  }
  return {
    when,
    sell: null,
    text: say(alive ? "Win the title first and hold your veterans." : "Hold your veterans.", noSaleReason(plan.category, plan.pickFloor != null, { inSeason }), watch, stakes),
  };
}

/** Trades open during the season: a team built to win sells nobody yet (planSells). The offseason read shows only once the season's trades are done. */
export function tradesInSeason(l: Pick<DeskLeague, "tradeWindow">, scout: Pick<LeagueScout, "trade" | "offseason"> | null): boolean {
  return scout ? scout.trade.open && !scout.offseason : !!l.tradeWindow?.open;
}

/** The hero row's job, a few words: what this team does next. Every team with a sale says so (design-qa on #1011). */
export function readJob(l: DeskLeague, scout: LeagueScout | null): string {
  const plan = l.plan!;
  const sells = planSells(plan, { inSeason: tradesInSeason(l, scout) });
  const alive = l.playoff?.status.kind === "alive" || l.playoff?.status.kind === "bye";
  const own = plan.nextFirsts.find((f) => f.from == null);
  if (plan.category === "balanced" && own && own.slot.lo === 1 && own.slot.hi === 1) return "Holding the 1.01";
  if (SELLING.includes(plan.category)) return sells.length ? `Sell ${sells[0].name}${sells.length > 1 ? " first" : ""}` : "Hold the young core";
  if (plan.category === "rebuilder") {
    const build = plan.futureRank === 1 && (plan.futureRankLast ?? 1) === 1 ? "Most picks in the league" : plan.windowYear ? `Build for ${plan.windowYear}` : "Build for later";
    return sells.length ? `${build}, sell ${sells[0].name}` : build;
  }
  if (plan.category === "balanced") return "Pick a direction";
  if (sells.length) return alive ? `Win now, sell aging ${sells[0].position}s after` : `Sell aging ${sells[0].position}s`;
  return "Win now";
}

/** A bye or a finished season, when the week has no lineup call. */
export function readWeekNote(l: DeskLeague): string | null {
  const st = l.playoff?.status;
  if (!st) return null;
  if (st.kind === "bye") return st.next ? `on a bye. Round ${st.next.round} is week ${st.next.week}.` : "on a bye.";
  if (st.kind === "eliminated") return "season over here. Nothing to set.";
  return null;
}

const NUMBER_WORD: Record<number, string> = { 2: "two", 3: "three", 4: "four", 5: "five", 6: "six" };

function firstsStrip(l: DeskLeague, teams: number): WelcomeRead["firsts"] {
  const firsts = l.plan?.nextFirsts ?? [];
  if (firsts.length < 2) return null;
  const cells: Array<{ slot: number; mine: "yes" | "maybe" | "own" | null }> = Array.from({ length: teams }, (_, i) => ({ slot: i + 1, mine: null }));
  for (const f of firsts) for (let s = f.slot.lo; s <= f.slot.hi && s <= teams; s++) {
    const c = cells[s - 1];
    c.mine = f.slot.lo === f.slot.hi ? "yes" : c.mine === "yes" ? "yes" : "maybe";
  }
  const slots = firsts.map((f) => slotLabel(f.slot));
  const own = l.plan?.ownNextFirst;
  // Your own pick, held by another team: shaded in the light tone where no pick of yours lands.
  const ownSlot = own?.holder && own.season === firsts[0].season ? own.slot : null;
  if (ownSlot) for (let s = ownSlot.lo; s <= ownSlot.hi && s <= teams; s++) if (!cells[s - 1].mine) cells[s - 1].mine = "own";
  const basis = slotBasisWords(l.plan?.slotBasis ?? "record");
  const ownLine = own?.holder ? ` Your own 1st${ownSlot ? ` (${slotLabel(ownSlot)} ${basis})` : ""} belongs to ${own.holder}.` : "";
  const caption = `You hold ${NUMBER_WORD[firsts.length] ?? firsts.length} ${firsts[0].season} 1sts ${basis}: ${joinList(slots, { max: 6 })}.${ownLine}`;
  return { season: firsts[0].season, cells, caption, basis };
}

/** The reads for every dynasty and keeper league with a plan, buyers first (PLAN_ORDER). */
export function buildWelcomeReads(leagues: DeskLeague[], scouts: Map<string, LeagueScout | null>, key?: string | null, opts: { pendingResearch?: boolean } = {}): WelcomeRead[] {
  const out: WelcomeRead[] = [];
  let i = 0;
  for (const l of leagues) {
    if ((l.kind !== "dynasty" && l.kind !== "keeper") || !l.plan) continue;
    const plan = l.plan;
    if (plan.valueRank == null || plan.futureRank == null) continue;
    const valueRank = plan.valueRank;
    const futureRank = plan.futureRank;
    const futureRankLast = plan.futureRankLast ?? futureRank;
    const dot = BUILD_DOTS[i++ % BUILD_DOTS.length];
    const scout = scouts.get(l.leagueId) ?? null;
    const me = (l.builds ?? []).find((b) => b.isMe) ?? null;
    const teams = plan.totalTeams;
    const rooms = me ? (["QB", "RB", "WR", "TE"] as const).map((p) => ({ pos: p, rank: me.rooms[p].rank, of: me.rooms[p].of, level: me.rooms[p].level })) : null;
    const counts = new Map<PostureCategory, number>();
    for (const t of scout?.teams ?? []) if (t.plan) counts.set(t.plan, (counts.get(t.plan) ?? 0) + 1);
    const myPlan = scout?.teams.find((t) => t.isMe)?.plan ?? plan.category;
    const mix = counts.size ? PLAN_ORDER.filter((c) => counts.has(c)).map((c) => ({ category: c, name: planName(c), count: counts.get(c)!, mine: c === myPlan })) : null;
    const builds = l.builds ?? [];
    const payload = builds.length && me ? mapPayload(builds.map((b) => ({ age: b.age, topShare: b.topShare, mine: b.isMe ? { dot, label: "You", nameLine: b.nameLine, rooms: packRooms(b.rooms) } : null }))) : null;
    const bestFirst = plan.nextFirsts.length ? [...plan.nextFirsts].sort((a, b) => a.slot.lo - b.slot.lo)[0].slot : null;
    const wr = me ? me.rooms.WR : null;
    const sellPositions = new Set([...planSells(plan, { inSeason: tradesInSeason(l, scout) }).map((x) => x.position), ...(scout?.offseason?.sells ?? []).map((x) => x.pos)].filter((x): x is string => !!x));
    const research = pickResearch({ roster: scout?.myRoster ?? null, wrRoom: wr ? { level: wr.level, rank: wr.rank, of: wr.of } : null, bestFirst, slotBasis: plan.slotBasis, sellPositions, pendingResearch: opts.pendingResearch });
    const seed = l.playoff?.seed;
    const rec = plan.record ? `${plan.record.wins}-${plan.record.losses}${plan.record.ties ? `-${plan.record.ties}` : ""}${seed && (l.playoff?.status.kind === "alive" || l.playoff?.status.kind === "bye") ? ` · seed ${seed}` : ""}` : null;
    out.push({
      leagueId: l.leagueId,
      leagueName: l.leagueName,
      kind: l.kind,
      teams,
      dot,
      plan: { category: plan.category, name: planName(plan.category), color: PLAN_COLOR[plan.category] },
      buildLine: me?.nameLine ?? null,
      record: rec,
      valueRank,
      futureRank,
      futureRankLast,
      rooms,
      mapQuery: payload ? (key === undefined ? signedMapQuery(payload) : signedMapQuery(payload, key)) : null,
      mapAlt: me ? `${l.leagueName}: your team among the ${teams} teams by age and star share. ${me.nameLine}.` : "",
      mix,
      research,
      firsts: firstsStrip(l, teams),
      move: readMove(l, scout),
      headline: readHeadline({ plan: plan.category, valueRank, futureRank, futureRankLast, teams, strongest: plan.strongest, weakest: plan.weakest, windowYear: plan.windowYear }),
      job: readJob(l, scout),
      weekNote: readWeekNote(l),
    });
  }
  // Buyers first, then builders and sellers, Middle last (the approved mockup's order).
  return out.sort((a, b) => CARD_ORDER.indexOf(a.plan.category) - CARD_ORDER.indexOf(b.plan.category));
}
