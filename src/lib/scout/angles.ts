/**
 * How to beat one opponent, read off two builds and their plan (the league
 * scout, /my-league; Isaiah 2026-12-10: "characterize your opponents and how
 * you can win against them").
 *
 * Every line is a fact the engine already computed, never a new judgment:
 *   - they_need: one of their rooms is Light (bottom 3, at most 0.75x the
 *     league's share) while the same room is Strong or Elite on your roster.
 *     They need what you have.
 *   - ask_them: one of their rooms is Strong or Elite while yours is Light.
 *     They have what you need.
 *   - plan: what their dynasty plan (postureFromRanks) buys or sells, named
 *     to a player: a seller's (Patient build, Teardown, Tank) most valuable
 *     player past his peak years (peakPosition), or for a buyer (Contender,
 *     Win-now push) your spare piece in their thinnest room. Middle has no
 *     direction, so it gets the plan chip and no sentence.
 * Each line names a player when one fits (design-qa on #592: a sentence that
 * repeats on card after card earns nothing). A named piece is a spare: the
 * first player past the realistic starters at that position
 * (getHardStarterReqs), healthy (not UNAVAILABLE_STATUSES).
 * Room levels and ranks come from classifyLeagueBuilds (build/classify.ts);
 * the plan from classifyRosterPosture. No line fires without its fact (Voice
 * A: show no line when there is no fact). Client-safe: types and pure words.
 */

import { BUILD_POSITIONS, type BuildPos, type RoomLevel, type TeamBuild } from "@/lib/strategy/build/bands";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { ordinal, planName } from "@/lib/strategy/posture/plan";

export type ScoutAngleKind = "they_need" | "ask_them" | "plan";

export interface ScoutAngle {
  kind: ScoutAngleKind;
  pos: BuildPos | null;
  text: string;
  /** The player the line names, when it names one. */
  player?: string;
  /** True when the named player is yours (an offer: they-need, or a buyer's plan line). One of yours can be traded once. */
  mine?: boolean;
}

/** How many opponents one of your players is pitched to on a page (#867: Brenton Strange to five of eleven). */
export const MAX_PIECE_OPPONENTS = 2;

/** One rostered player, for naming a piece. Value is the scoring seam's. */
export interface ScoutPiece {
  name: string;
  pos: BuildPos;
  age: number | null;
  value: number;
  /** Past his position's peak years (peakPosition === "past"). */
  pastPeak: boolean;
  /** Healthy enough to trade for this week (not Out / IR / PUP / Suspended / NA). */
  available: boolean;
}

/** A roster's pieces, each room sorted by value (highest first), plus how many it starts. */
export interface ScoutRoster {
  rooms: Record<BuildPos, ScoutPiece[]>;
  starters: Record<BuildPos, number>;
}

const HAVE: readonly RoomLevel[] = ["elite", "strong"];
const WORD: Record<RoomLevel, string> = { elite: "Elite", strong: "Strong", middle: "Middle", light: "Light" };
const SELLERS: readonly PostureCategory[] = ["rebuilder", "teardown", "tank"];
const BUYERS: readonly PostureCategory[] = ["contender", "win_now"];

type Rooms = Pick<TeamBuild, "rooms">;

/** The room gap that most favors you: their worst rank where you are Strong or Elite. */
export function theyNeed(me: Rooms, them: Rooms): BuildPos | null {
  const fits = BUILD_POSITIONS.filter((p) => them.rooms[p].level === "light" && HAVE.includes(me.rooms[p].level));
  // Their thinnest room first, then the room you are deepest in.
  fits.sort((a, b) => them.rooms[b].rank - them.rooms[a].rank || me.rooms[a].rank - me.rooms[b].rank);
  return fits[0] ?? null;
}

/** The room you most need where they are deep: your worst rank where they are Strong or Elite. */
export function askThem(me: Rooms, them: Rooms): BuildPos | null {
  const fits = BUILD_POSITIONS.filter((p) => me.rooms[p].level === "light" && HAVE.includes(them.rooms[p].level));
  fits.sort((a, b) => me.rooms[b].rank - me.rooms[a].rank || them.rooms[a].rank - them.rooms[b].rank);
  return fits[0] ?? null;
}

/** The first healthy player past the starters at a position: the piece a team can spare. */
export function sparePiece(r: ScoutRoster | null | undefined, pos: BuildPos): { piece: ScoutPiece; depth: number } | null {
  if (!r) return null;
  const room = r.rooms[pos] ?? [];
  const start = Math.max(1, Math.round(r.starters[pos] ?? 1));
  for (let i = start; i < room.length; i++) if (room[i].available) return { piece: room[i], depth: i + 1 };
  return null;
}

/** A seller's most valuable healthy player past his peak years: the veteran to ask about. */
export function sellerVeteran(r: ScoutRoster | null | undefined): ScoutPiece | null {
  if (!r) return null;
  const all = BUILD_POSITIONS.flatMap((p) => r.rooms[p] ?? []).filter((x) => x.pastPeak && x.available);
  all.sort((a, b) => b.value - a.value);
  return all[0] ?? null;
}

export function scoutAngles(args: {
  me: TeamBuild | null;
  them: TeamBuild | null;
  /** Their dynasty plan; null for redraft and best ball (plans are dynasty and keeper only). */
  plan: PostureCategory | null;
  totalTeams: number;
  /** False when trades cannot happen at all in this league (best ball): room angles are trade advice, so they stand down. */
  tradesPossible: boolean;
  /** Named pieces. Without them the lines read rooms only (and sellers/buyers get no plan line). */
  myRoster?: ScoutRoster | null;
  theirRoster?: ScoutRoster | null;
}): ScoutAngle[] {
  const { me, them, plan, totalTeams: n } = args;
  const out: ScoutAngle[] = [];
  if (!args.tradesPossible) return out;
  let needPos: BuildPos | null = null;
  if (me && them) {
    const need = theyNeed(me, them);
    if (need) {
      needPos = need;
      const spare = sparePiece(args.myRoster, need);
      const lead = `${WORD[them.rooms[need].level]} at ${need} (${ordinal(them.rooms[need].rank)} of ${n}). Yours is ${ordinal(me.rooms[need].rank)}`;
      out.push(
        spare
          ? { kind: "they_need", pos: need, player: spare.piece.name, mine: true, text: `${lead}: offer ${spare.piece.name}, your ${need}${spare.depth}.` }
          : { kind: "they_need", pos: need, text: `${lead}: they need what you have.` },
      );
    }
    const ask = askThem(me, them);
    if (ask) {
      const spare = sparePiece(args.theirRoster, ask);
      const lead = `${WORD[them.rooms[ask].level]} at ${ask} (${ordinal(them.rooms[ask].rank)} of ${n}). Yours is ${ordinal(me.rooms[ask].rank)}`;
      out.push(
        spare
          ? { kind: "ask_them", pos: ask, player: spare.piece.name, text: `${lead}: ask for ${spare.piece.name}, their ${ask}${spare.depth}.` }
          : { kind: "ask_them", pos: ask, text: `${lead}: they have what you need.` },
      );
    }
  }
  if (plan && SELLERS.includes(plan)) {
    const vet = sellerVeteran(args.theirRoster);
    if (vet) {
      out.push({
        kind: "plan",
        pos: vet.pos,
        player: vet.name,
        text: `${planName(plan)}, so their veterans are for sale. Ask about ${vet.name} (${vet.pos}${vet.age != null ? `, ${vet.age}` : ""}), their most valuable player past his peak years.`,
      });
    }
  } else if (plan && BUYERS.includes(plan) && me && them) {
    // Their thinnest room where yours ranks higher and you have a spare; skip the room the they-need line already names.
    // Only a room in their bottom half (rank worse than n/2): a mid-pack room is not a need (#867).
    const rooms = BUILD_POSITIONS.filter((p) => p !== needPos && them.rooms[p].rank > n / 2 && me.rooms[p].rank < them.rooms[p].rank && sparePiece(args.myRoster, p));
    rooms.sort((a, b) => them.rooms[b].rank - them.rooms[a].rank);
    const pos = rooms[0];
    if (pos) {
      const spare = sparePiece(args.myRoster, pos)!;
      out.push({
        kind: "plan",
        pos,
        player: spare.piece.name,
        mine: true,
        text: `${planName(plan)}, so they pay for help now. Their ${pos} room is ${ordinal(them.rooms[pos].rank)} of ${n}: shop ${spare.piece.name}, your ${pos}${spare.depth}, for a pick.`,
      });
    }
  }
  return out;
}

/**
 * One page, one pitch per piece (#867): a player of yours is named on at most MAX_PIECE_OPPONENTS cards, the
 * opponents where his room gap is widest (their rank minus yours). The other cards drop that line rather than
 * repeat it, because he can be traded once. Run over the whole league before bestAngles.
 */
export function capPieceAngles<T extends { angles: ScoutAngle[]; build: TeamBuild | null; label: string }>(teams: T[], me: TeamBuild | null, max = MAX_PIECE_OPPONENTS): T[] {
  if (!me) return teams;
  const offers: Array<{ t: number; a: ScoutAngle; gap: number }> = [];
  teams.forEach((t, i) => {
    for (const a of t.angles) if (a.mine && a.player && a.pos && t.build) offers.push({ t: i, a, gap: t.build.rooms[a.pos].rank - me.rooms[a.pos].rank });
  });
  const keep = new Map<ScoutAngle, string>();
  const byPlayer = new Map<string, typeof offers>();
  for (const o of offers) byPlayer.set(o.a.player!, [...(byPlayer.get(o.a.player!) ?? []), o]);
  for (const os of byPlayer.values()) {
    // Widest gap first; a they-need line (their room is Light) before a plan line at the same gap.
    os.sort((x, y) => y.gap - x.gap || Number(y.a.kind === "they_need") - Number(x.a.kind === "they_need"));
    const cards: number[] = [];
    for (const o of os) {
      if (cards.includes(o.t) || cards.length >= max) continue;
      // The second card says it is the same player, so the two read as one choice, not a template.
      keep.set(o.a, cards.length ? o.a.text.replace(/\.$/, `, if ${teams[cards[0]].label} passes on him.`) : o.a.text);
      cards.push(o.t);
    }
  }
  return teams.map((t) => ({ ...t, angles: t.angles.filter((a) => !(a.mine && a.player) || keep.has(a)).map((a) => (keep.has(a) ? { ...a, text: keep.get(a)! } : a)) }));
}

/**
 * The best angles in the league, for the line above the opponent cards: the
 * room lines with the widest rank gap between you and them, one per team.
 */
export function bestAngles(teams: Array<{ rosterId: number; label: string; angles: ScoutAngle[]; build: TeamBuild | null }>, me: TeamBuild | null, limit = 3): Array<{ rosterId: number; text: string }> {
  if (!me) return [];
  const picks: Array<{ rosterId: number; gap: number; text: string }> = [];
  for (const t of teams) {
    if (!t.build) continue;
    let best: { gap: number; text: string } | null = null;
    for (const a of t.angles) {
      if ((a.kind !== "they_need" && a.kind !== "ask_them") || !a.pos) continue;
      const theirs = t.build.rooms[a.pos].rank;
      const mine = me.rooms[a.pos].rank;
      const gap = Math.abs(theirs - mine);
      const text = `${t.label} is ${ordinal(theirs)} at ${a.pos}; yours is ${ordinal(mine)}${a.player ? ` (${a.kind === "they_need" ? "offer" : "ask for"} ${a.player})` : ""}`;
      if (!best || gap > best.gap) best = { gap, text };
    }
    if (best) picks.push({ rosterId: t.rosterId, ...best });
  }
  picks.sort((a, b) => b.gap - a.gap);
  return picks.slice(0, limit).map(({ rosterId, text }) => ({ rosterId, text }));
}
