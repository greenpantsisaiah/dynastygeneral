/**
 * Role openings: a player whose NFL team's depth chart has every player
 * ahead of him at his position out (IR, Out, PUP, suspended). That is a
 * real role change today, before the trade market reprices it.
 *
 * Reads Sleeper's own player records (`depth_chart_order`, `injury_status`,
 * `team`, position via `playerPosition`), so the role read is as fresh as
 * the players cache. Unavailable is THE trade-desk set
 * (`UNAVAILABLE_STATUSES` in verdict/ask.ts).
 *
 * Consumers: Coach `me.players[].role_opening` and
 * `opponents[i].roster[].role_opening` (prompt rule "Records, standings and
 * role changes come from the context").
 *
 * Bug class avoided: 2026-12-10 Isaiah, Dynasty Disasters. Houston put
 * David Montgomery on season-ending IR; Woody Marks (his backup) became
 * the lead back. Coach priced Marks off last season's 49% snap share and
 * never mentioned the opening, because nothing in its context said a
 * teammate's injury changed his role. Locked by
 * evals/coach-trade-pricing.test.ts (real-league snapshot).
 */
import type { SleeperPlayer } from "@/lib/sleeper/schemas";
import { playerPosition } from "@/lib/strategy/archetypes/schema";
import { UNAVAILABLE_STATUSES } from "@/lib/strategy/verdict/ask";

export interface RoleOpening {
  /** "David Montgomery (IR) is ahead of him on the HOU depth chart" */
  line: string;
  /** The players ahead of him, all out. */
  ahead: Array<{ player_id: string; name: string; status: string }>;
}

function nameOf(p: SleeperPlayer): string {
  return p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" ");
}

export function roleOpenings(args: {
  /** The players to check (a roster). */
  players: Iterable<SleeperPlayer>;
  /** Every player the cache holds (teammates may be on no fantasy roster). */
  pool: Iterable<SleeperPlayer>;
}): Map<string, RoleOpening> {
  const byTeamPos = new Map<string, SleeperPlayer[]>();
  for (const p of args.pool) {
    const pos = playerPosition(p);
    if (!p.team || !pos || typeof p.depth_chart_order !== "number") continue;
    const k = `${p.team}:${pos}`;
    byTeamPos.set(k, [...(byTeamPos.get(k) ?? []), p]);
  }
  const out = new Map<string, RoleOpening>();
  for (const p of args.players) {
    const pos = playerPosition(p);
    const order = p.depth_chart_order;
    if (!p.team || !pos || typeof order !== "number" || order < 2) continue;
    if (p.injury_status && UNAVAILABLE_STATUSES.has(p.injury_status)) continue;
    const ahead = (byTeamPos.get(`${p.team}:${pos}`) ?? []).filter(
      (q) => q.player_id !== p.player_id && (q.depth_chart_order as number) < order,
    );
    if (ahead.length === 0) continue;
    if (!ahead.every((q) => q.injury_status && UNAVAILABLE_STATUSES.has(q.injury_status))) continue;
    const list = ahead
      .sort((a, b) => (a.depth_chart_order as number) - (b.depth_chart_order as number))
      .map((q) => ({ player_id: q.player_id, name: nameOf(q), status: q.injury_status as string }));
    const who = list.map((q) => `${q.name} (${q.status})`).join(" and ");
    out.set(p.player_id, {
      line: `${who} ${list.length > 1 ? "are" : "is"} ahead of him on the ${p.team} depth chart, so he is the healthy ${pos}1 now`,
      ahead: list,
    });
  }
  return out;
}
