/**
 * Title-race reads shared by the contend-or-sell verdict and the /home
 * character. Light module (only fmtPct), so `verdict/buyers.ts` can read
 * it without importing the /home character builder. `decisions/character.ts`
 * re-exports `titleRace` for its existing callers.
 */

import { fmtPct } from "@/lib/email/trade-desk/league-week";

/**
 * Who leads the title race between you and your top rival, as the reader
 * sees it. Odds that print the same (both "15%") are level: "you lead 15% to
 * 15%" and "the title favorite at 15%" were both on the welcome email
 * (2026-11-29). Lead only when your printed odds are higher, which, since the
 * rival is the other team with the best odds, means the league's best.
 */
export type TitleRace = "lead" | "level" | "trail";
export function titleRace(myPct: number, theirPct: number): TitleRace {
  if (fmtPct(myPct) === fmtPct(theirPct)) return "level";
  return myPct > theirPct ? "lead" : "trail";
}

/**
 * Still contending: title odds at or above an average team's share (1 in
 * N teams). The same "average team" line the Strategist and Gambler voices
 * draw (`voices.ts`), so the buyer list and the panel agree on who contends.
 */
export function isContending(titlePct: number, teams: number): boolean {
  return titlePct >= 1 / Math.max(2, teams);
}

/**
 * The teams a contending seller is racing for the title: every team level
 * with or ahead of it on printed odds (the teams it is chasing), plus the
 * best-odds other team (the one chasing it when it leads). Selling a starter
 * to one of these arms the team it has to beat. Empty when the seller is not
 * contending: a real seller sells to contenders on purpose.
 */
export function titleRivalIds(args: {
  sellerRosterId: number;
  sellerTitlePct: number;
  teams: number;
  others: Array<{ roster_id: number; title_pct: number }>;
}): Set<number> {
  const out = new Set<number>();
  if (!isContending(args.sellerTitlePct, args.teams)) return out;
  let top: { roster_id: number; title_pct: number } | null = null;
  for (const o of args.others) {
    if (o.roster_id === args.sellerRosterId) continue;
    if (titleRace(args.sellerTitlePct, o.title_pct) !== "lead") out.add(o.roster_id);
    if (!top || o.title_pct > top.title_pct) top = o;
  }
  if (top) out.add(top.roster_id);
  return out;
}
