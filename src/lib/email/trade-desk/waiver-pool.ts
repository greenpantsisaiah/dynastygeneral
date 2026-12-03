/**
 * The unrostered pool a pickup is chosen from, best first by the scoring
 * value seam. One pool for the weekly brief's "Worth claiming" and the
 * game-day "if he is ruled out, pick up X" move, so the email and the
 * lineup page name the same free agent.
 */

import { resolvePlayers } from "@/lib/players/cache";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import type { SleeperPlayer } from "@/lib/sleeper/schemas";
import { WAIVER_POSITIONS, type WaiverPlayerFact } from "./waivers";

/** How many of the best unrostered players are read. */
export const WAIVER_POOL_SIZE = 120;

export async function loadWaiverPool(args: {
  /** The priced pool's available players (buildLeagueContext().pricedPool.available). */
  available: Array<{ id: string; position?: string | null }>;
  valueOf: (id: string) => number | undefined;
  /** Other ids whose facts the caller needs (the user's roster). */
  extraIds?: string[];
}): Promise<{ pool: WaiverPlayerFact[]; fact: (id: string) => WaiverPlayerFact | undefined }> {
  const top = args.available
    .filter((p) => WAIVER_POSITIONS.includes((p.position ?? "").toUpperCase() as never))
    .sort((a, b) => (args.valueOf(b.id) ?? 0) - (args.valueOf(a.id) ?? 0))
    .slice(0, WAIVER_POOL_SIZE);
  const players = await resolvePlayers([...new Set([...(args.extraIds ?? []), ...top.map((p) => p.id)])]);
  const fact = (id: string): WaiverPlayerFact | undefined => {
    const p = players.get(id) as SleeperPlayer | undefined;
    if (!p) return undefined;
    const name = p.full_name ?? ([p.first_name, p.last_name].filter(Boolean).join(" ") || id);
    return { id, name, position: playerPosition(p), team: p.team ?? null, injury: p.injury_status ?? null, status: (p as { status?: string | null }).status ?? null, depthOrder: p.depth_chart_order ?? null, yearsExp: p.years_exp ?? null, age: p.age ?? null };
  };
  return { pool: top.map((p) => fact(p.id)).filter((f): f is WaiverPlayerFact => !!f), fact };
}
