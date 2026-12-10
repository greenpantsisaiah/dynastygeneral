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
 *   - plan: their dynasty plan (postureFromRanks) and what a team on it does
 *     in a trade (planCounterparty).
 * Room levels and ranks come from classifyLeagueBuilds (build/classify.ts);
 * the plan from classifyRosterPosture. No line fires without its fact (Voice
 * A: show no line when there is no fact). Client-safe: types and pure words.
 */

import { BUILD_POSITIONS, type BuildPos, type RoomLevel, type TeamBuild } from "@/lib/strategy/build/bands";
import type { PostureCategory } from "@/lib/strategy/posture/types";
import { ordinal, planCounterparty, planName } from "@/lib/strategy/posture/plan";

export type ScoutAngleKind = "they_need" | "ask_them" | "plan";

export interface ScoutAngle {
  kind: ScoutAngleKind;
  pos: BuildPos | null;
  text: string;
}

const HAVE: readonly RoomLevel[] = ["elite", "strong"];
const WORD: Record<RoomLevel, string> = { elite: "Elite", strong: "Strong", middle: "Middle", light: "Light" };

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

export function scoutAngles(args: {
  me: TeamBuild | null;
  them: TeamBuild | null;
  /** Their dynasty plan; null for redraft and best ball (plans are dynasty and keeper only). */
  plan: PostureCategory | null;
  totalTeams: number;
  /** False when trades cannot happen at all in this league (best ball): room angles are trade advice, so they stand down. */
  tradesPossible: boolean;
}): ScoutAngle[] {
  const { me, them, plan, totalTeams: n } = args;
  const out: ScoutAngle[] = [];
  if (me && them && args.tradesPossible) {
    const need = theyNeed(me, them);
    if (need) {
      out.push({
        kind: "they_need",
        pos: need,
        text: `${WORD[them.rooms[need].level]} at ${need} (${ordinal(them.rooms[need].rank)} of ${n}). Your ${need} room is ${ordinal(me.rooms[need].rank)}: they need what you have.`,
      });
    }
    const ask = askThem(me, them);
    if (ask) {
      out.push({
        kind: "ask_them",
        pos: ask,
        text: `${WORD[them.rooms[ask].level]} at ${ask} (${ordinal(them.rooms[ask].rank)} of ${n}). Your ${ask} room is ${ordinal(me.rooms[ask].rank)}: they have what you need.`,
      });
    }
  }
  if (plan && args.tradesPossible) {
    out.push({ kind: "plan", pos: null, text: `${planName(plan)}. ${planCounterparty(plan)}` });
  }
  return out;
}
