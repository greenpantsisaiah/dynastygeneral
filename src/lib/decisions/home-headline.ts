/**
 * The /home headline when this week's lineups lead the page (no trade card).
 * One count of every move the page renders below it (issue #221, AI3): the
 * named lineup moves AND the waiver claims. Before this, a game weekend read
 * "2 lineup decisions today." with 2 claims rendered under it (real-league
 * snapshot, izzydabomb, Sun Dec 6).
 *
 * Pure and client-safe: the lineup count comes from the lineup desk
 * (`LineupDesk.count`, named moves), the claim count from the claim items
 * the page renders.
 */
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * THE decision count: every move a surface lists (named lineup moves, open
 * waiver claims, trades worth sending). The /home headline and the Game Day
 * subject both count through it, so the inbox and the page never print two
 * numbers for one weekend (design-qa on #694).
 */
export function decisionTotal({ lineupMoves, claims, trades = 0 }: { lineupMoves: number; claims: number; trades?: number }): number {
  return lineupMoves + claims + trades;
}

export interface LineupLeadInput {
  /** Named lineup moves (`LineupDesk.count`). */
  lineupMoves: number;
  /** "today" or "this week", from the lineup desk. */
  when: "today" | "this week";
  /** Waiver claims rendered on the page. */
  claims: number;
}

/**
 * The headline, or null when the lineup desk's own headline should lead
 * (no named lineup move and no claim: the desk says why, e.g. a pending
 * inactives check).
 */
export function lineupLeadHeadline({ lineupMoves, when, claims }: LineupLeadInput): string | null {
  if (claims === 0) return lineupMoves > 0 ? `${n(lineupMoves, "lineup decision")} ${when}.` : null;
  const claimPart = n(claims, "waiver claim");
  if (lineupMoves === 0) return `${n(claims, "decision")} this week: ${claimPart}.`;
  return `${n(decisionTotal({ lineupMoves, claims }), "decision")}: ${n(lineupMoves, "lineup change")} ${when} and ${claimPart}.`;
}
