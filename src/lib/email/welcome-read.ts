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
import { packRooms, type RoomLevel } from "@/lib/strategy/build/bands";
import { isBuildPlan, planName } from "@/lib/strategy/posture/plan";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { peakWindow } from "@/lib/players/age-curve";
import { joinList } from "@/lib/voice/count-noun";
import { ordinal } from "@/lib/email/trade-desk/render";
import { slotLabel } from "@/lib/players/future-picks";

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
    claim: "Share of NFL seasons that end in the top 12 at WR, by the round the receiver was drafted in the NFL.",
    source: "PFF, historical hit rates by position and round.",
    rows: [
      { label: "NFL round 1", pct: 0.346 },
      { label: "Round 2", pct: 0.227 },
      { label: "Round 3", pct: 0.117 },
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
  rooms: Array<{ pos: string; rank: number; of: number; level: RoomLevel }> | null;
  /** Signed query for /api/img/build-map with this league only; null without a signing key or builds. */
  mapQuery: string | null;
  mapAlt: string;
  /** Every team's plan in this league, PLAN_ORDER, with the reader's marked. */
  mix: Array<{ category: PostureCategory; name: string; count: number; mine: boolean }> | null;
  research: ResearchCard | null;
  /** The same finding already printed on an earlier card: this card shows its own picture and line, and points up for the study. */
  researchRepeat: boolean;
  /** The next draft's 1sts the reader holds, by slot (current standings). */
  firsts: { season: string; cells: Array<{ slot: number; mine: "yes" | "maybe" | null }>; caption: string } | null;
  move: { when: string | null; text: string } | null;
  headline: string;
}

const MAX_STRIP = 4;

/** The card's research: one finding, chosen from the reader's own roster facts. */
export function pickResearch(args: {
  roster: LeagueScout["myRoster"];
  wrRoom: { level: RoomLevel; rank: number; of: number } | null;
  bestFirst: { lo: number; hi: number } | null;
  /** Findings already shown in this email: another true finding is chosen first, so five cards do not repeat one line. */
  avoid?: ReadonlySet<WelcomeResearchId>;
}): ResearchCard | null {
  const all = researchCandidates(args);
  return all.find((c) => !args.avoid?.has(c.id)) ?? all[0] ?? null;
}

/** Every finding that is true of this roster, best first. */
export function researchCandidates(args: {
  roster: LeagueScout["myRoster"];
  wrRoom: { level: RoomLevel; rank: number; of: number } | null;
  bestFirst: { lo: number; hi: number } | null;
}): ResearchCard[] {
  const out: ResearchCard[] = [];
  const { roster } = args;
  // A light WR room and a top-4 pick: the round-1 receiver hit rate is the decision.
  if (args.wrRoom?.level === "light" && args.bestFirst != null && args.bestFirst.lo <= 4) {
    out.push({ id: "wr_round", mine: `Your WR room is ${ordinal(args.wrRoom.rank)} of ${args.wrRoom.of}, and your best 1st is ${slotLabel(args.bestFirst)} by current standings.` });
  }
  if (!roster) return out;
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
      : `Your top ${n} ${noun} are all younger than the ${st.w.lo} to ${st.w.hi} peak.`;
    return { id: st.pos === "RB" ? "rb_age" : "wr_age", pos: st.pos, lo: st.w.lo, hi: st.w.hi, players: st.top.map((p) => ({ name: p.name, age: p.age, past: p.pastPeak })), mine };
  };
  for (const st of strips.filter((x) => x.past.length > 0).sort((a, b) => b.pastValue - a.pastValue)) out.push(card(st, true));
  for (const st of [strips[1], strips[0]]) if (st.past.length === 0 && st.top.length >= 2 && st.top.every((p) => p.age < st.w.lo)) out.push(card(st, false));
  return out;
}

/** The card headline: two facts against the league, superlatives only when earned. */
export function readHeadline(a: {
  plan: PostureCategory;
  valueRank: number;
  futureRank: number;
  teams: number;
  strongest: { position: string; rank: number } | null;
  weakest: { position: string; rank: number; total: number } | null;
  windowYear: number | null;
}): string {
  const extreme =
    a.futureRank === 1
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

/** The move: the offseason sell with its buyers, else the plan's sell and keep lists. */
export function readMove(l: DeskLeague, scout: LeagueScout | null): WelcomeRead["move"] {
  const trade = scout?.trade;
  const when = !trade || trade.open ? null : trade.reopens ? `Trades reopen about ${trade.reopens}` : null;
  const alive = l.playoff?.status.kind === "alive" || l.playoff?.status.kind === "bye";
  const sell = scout?.offseason?.sells[0];
  if (sell) {
    const short = sell.short.map((s) => s.label);
    const text = `${alive ? "Win the title first. Then sell" : "Sell"} ${sell.name}: ${sell.line}.${short.length ? ` Most short at ${sell.pos}: ${joinList(short, { max: 2 })}.` : ""}`;
    return { when, text };
  }
  const plan = l.plan;
  if (!plan) return null;
  const named = (ps: typeof plan.keep) => joinList(ps.map((p) => (p.age != null ? `${p.name} (${p.age})` : p.name)), { max: 3 });
  if (isBuildPlan(plan.category) && plan.sell.length) {
    return { when, text: `Shop ${named(plan.sell)}: past their position's peak years.${plan.keep.length ? ` Keep ${named(plan.keep)}.` : ""}` };
  }
  if (isBuildPlan(plan.category) && plan.keep.length) {
    return { when, text: `Hold the core: ${named(plan.keep)}, all at or before their peak years.` };
  }
  const own = plan.nextFirsts.find((f) => f.from == null);
  if (plan.category === "balanced" && own && own.slot.lo === 1 && own.slot.hi === 1) {
    return { when, text: "Pick a direction. Your own 1st projects to 1.01 by current standings: keep it and build, or sell it for a starter and chase a title." };
  }
  return null;
}

function firstsStrip(l: DeskLeague, teams: number): WelcomeRead["firsts"] {
  const firsts = l.plan?.nextFirsts ?? [];
  if (firsts.length < 2) return null;
  const cells: Array<{ slot: number; mine: "yes" | "maybe" | null }> = Array.from({ length: teams }, (_, i) => ({ slot: i + 1, mine: null }));
  for (const f of firsts) for (let s = f.slot.lo; s <= f.slot.hi && s <= teams; s++) {
    const c = cells[s - 1];
    c.mine = f.slot.lo === f.slot.hi ? "yes" : c.mine === "yes" ? "yes" : "maybe";
  }
  const slots = firsts.map((f) => slotLabel(f.slot));
  const own = l.plan?.ownNextFirst;
  const caption = `You hold ${firsts.length} ${firsts[0].season} 1sts by current standings: ${joinList(slots, { max: 6 })}.${own?.holder ? ` Your own 1st belongs to ${own.holder}.` : ""}`;
  return { season: firsts[0].season, cells, caption };
}

/** The reads for every dynasty and keeper league with a plan, in league order. */
export function buildWelcomeReads(leagues: DeskLeague[], scouts: Map<string, LeagueScout | null>, key?: string | null): WelcomeRead[] {
  const out: WelcomeRead[] = [];
  let i = 0;
  const used = new Set<WelcomeResearchId>();
  for (const l of leagues) {
    if ((l.kind !== "dynasty" && l.kind !== "keeper") || !l.plan) continue;
    const plan = l.plan;
    if (plan.valueRank == null || plan.futureRank == null) continue;
    const valueRank = plan.valueRank;
    const futureRank = plan.futureRank;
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
    const research = pickResearch({ roster: scout?.myRoster ?? null, wrRoom: wr ? { level: wr.level, rank: wr.rank, of: wr.of } : null, bestFirst, avoid: used });
    const researchRepeat = !!research && used.has(research.id);
    if (research) used.add(research.id);
    const rec = plan.record ? `${plan.record.wins}-${plan.record.losses}${plan.record.ties ? `-${plan.record.ties}` : ""}` : null;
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
      rooms,
      mapQuery: payload ? (key === undefined ? signedMapQuery(payload) : signedMapQuery(payload, key)) : null,
      mapAlt: me ? `${l.leagueName}: your team among the ${teams} teams by age and star share. ${me.nameLine}.` : "",
      mix,
      research,
      researchRepeat,
      firsts: firstsStrip(l, teams),
      move: readMove(l, scout),
      headline: readHeadline({ plan: plan.category, valueRank, futureRank, teams, strongest: plan.strongest, weakest: plan.weakest, windowYear: plan.windowYear }),
    });
  }
  return out;
}
