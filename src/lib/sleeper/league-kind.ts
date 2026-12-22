import type { SleeperLeague } from "@/lib/sleeper/schemas";
import type { LeagueKind } from "@/lib/email/trade-desk/model";

/** Best ball, dynasty, keeper or redraft, from Sleeper's league settings. */
export function leagueKind(lg: Pick<SleeperLeague, "settings">): LeagueKind {
  const s = (lg.settings ?? {}) as Record<string, unknown>;
  if (s.best_ball === 1) return "best_ball";
  return s.type === 2 ? "dynasty" : s.type === 1 ? "keeper" : "redraft";
}
