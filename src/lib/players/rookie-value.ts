/**
 * Which of my rostered players get the "Projected dynasty value" block on
 * their rookie-debut card (issue #596).
 *
 * The block prices a rookie on the dynasty trade-value scale. In a redraft or
 * best ball league the player is gone after the season and best ball has no
 * trades, so it is not a read the manager can use: no ids, no block. Dynasty
 * and keeper leagues get every rostered rookie (years_exp 0), as before.
 *
 * `thisSeasonOnly` is `isThisSeasonOnly(league)` (build-brief.ts), read once
 * by the league page and passed down; this helper never re-parses settings.
 */
export function rookieValueIds(args: {
  thisSeasonOnly: boolean;
  playerIds: readonly string[];
  yearsExpOf: (id: string) => number | null | undefined;
}): string[] {
  if (args.thisSeasonOnly) return [];
  return args.playerIds.filter((id) => args.yearsExpOf(id) === 0);
}
