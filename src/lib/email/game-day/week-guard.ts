/**
 * One game-day email per person per week. Kinds are
 * `game_day_{season}_w{week}_{version}` for a broadcast and
 * `..._preview_{version}` for an owner preview (briefSendKind).
 */
export function isWeekBroadcastKind(kind: string, weekPrefix: string): boolean {
  return kind.startsWith(weekPrefix) && !kind.slice(weekPrefix.length).startsWith("preview_");
}

/**
 * From this week's sent rows: who a broadcast already reached (skip them,
 * under any template version), and whether a preview run should stop (a
 * broadcast already went out, so an owner preview would be a duplicate).
 */
export function weekGuard(
  rows: Array<{ user_id: string; kind: string }>,
  weekPrefix: string,
  mode: "broadcast" | "preview",
): { stop: boolean; sentUsers: Set<string> } {
  const sentUsers = new Set(rows.filter((r) => isWeekBroadcastKind(r.kind, weekPrefix)).map((r) => r.user_id));
  return { stop: mode === "preview" && sentUsers.size > 0, sentUsers };
}
