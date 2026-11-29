/**
 * Has a real (non-preview) game-day email already gone out this week, under
 * any template version? Kinds are `game_day_{season}_w{week}_{version}` for a
 * broadcast and `..._preview_{version}` for an owner preview (briefSendKind).
 */
export function alreadyBroadcastThisWeek(sentKinds: string[], weekPrefix: string): boolean {
  return sentKinds.some((k) => k.startsWith(weekPrefix) && !k.slice(weekPrefix.length).startsWith("preview_"));
}
