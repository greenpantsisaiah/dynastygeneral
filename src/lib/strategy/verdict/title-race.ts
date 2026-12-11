/**
 * Title-race reads shared by the contend-or-sell verdict and the /home
 * character. Light module (only fmtPct), so `verdict/buyers.ts` can read
 * it without importing the /home character builder. `decisions/character.ts`
 * re-exports `titleRace` for its existing callers.
 */

import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { printedPct } from "@/lib/strategy/verdict/format-odds";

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

/**
 * Where a team ranks by title odds, AS PRINTED (issue #531). Rank is 1 plus
 * the teams whose printed odds are higher; `tied` counts the other teams whose
 * odds print the same. Two teams that both print 30% share 1st, so no line can
 * call one of them "2nd best" or "not yet the favorite" beside two equal numbers.
 */
export interface TitleStanding {
  rank: number;
  tied: number;
}
export function titleStanding(myPct: number, othersPct: number[]): TitleStanding {
  const mine = printedPct(myPct);
  let above = 0;
  let tied = 0;
  for (const o of othersPct) {
    const p = printedPct(o);
    if (p > mine) above++;
    else if (p === mine) tied++;
  }
  return { rank: 1 + above, tied };
}

const ordinal = (n: number): string => {
  const sfx = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${sfx[(v - 20) % 10] || sfx[v] || sfx[0]}`;
};

/** "best chance", "tied for the best chance", "2nd-best chance", "tied for the 3rd-best chance". */
export function titleRankWords(s: TitleStanding): string {
  const place = s.rank === 1 ? "best" : `${ordinal(s.rank)}-best`;
  return s.tied > 0 ? `tied for the ${place} chance` : `${place} chance`;
}

/** The short form for stat tiles: "2nd of 12", "tied 1st of 12". */
export function titleRankOf(s: TitleStanding, teams: number): string {
  return `${s.tied > 0 ? "tied " : ""}${ordinal(s.rank)} of ${teams}`;
}
