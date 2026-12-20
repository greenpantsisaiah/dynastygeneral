import { getProjections } from "@/lib/players/projections";
import { getSeasonStats } from "@/lib/players/season-stats";
import { draftOrderRuleFor } from "@/lib/players/draft-order-rule";
import { buildLeagueSnapshot } from "./snapshot";

type BuildStrategySnapshotArgs = Omit<
  Parameters<typeof buildLeagueSnapshot>[0],
  "lastSeasonStats" | "projections"
>;

/**
 * Build the canonical strategy snapshot used by both Hub and Coach.
 * This keeps starter-talent inputs aligned by always enriching with:
 *   - previous-season production (getSeasonStats)
 *   - current-season redraft ADP projections (getProjections)
 * and carries the league's rookie-draft order rule (draftOrderRuleFor),
 * so projected pick slots read the same on every surface (#786).
 */
export async function buildStrategySnapshot(
  args: BuildStrategySnapshotArgs,
): Promise<Awaited<ReturnType<typeof buildLeagueSnapshot>>> {
  const prevSeason = String(Number(args.league.season) - 1);
  const [lastSeasonStats, projectionsCache, draftOrder] = await Promise.all([
    getSeasonStats(prevSeason).catch(() => new Map()),
    getProjections(args.league.season).catch(() => ({
      byPlayerId: new Map(),
      fetchedAt: 0,
    })),
    draftOrderRuleFor(args.league as Parameters<typeof draftOrderRuleFor>[0]),
  ]);
  const snapshot = await buildLeagueSnapshot({
    ...args,
    lastSeasonStats,
    projections: projectionsCache.byPlayerId,
  });
  snapshot.draft_order = draftOrder;
  return snapshot;
}
