import { ordinal } from "@/lib/strategy/posture/plan";
import { endSentence } from "@/lib/voice/end-sentence";

/**
 * The founder's reply ask, one rule for every email that closes with one
 * (the weekly brief, the welcome email; Game Day asks about the decision the
 * reader is stuck on before kickoff and keeps its own line).
 *
 * Rule (Isaiah 2026-12-15, "That CTA is weak", on "Which of these teams do
 * you care about most?"): the ask is a decision this reader faces, named
 * from a fact the email already printed, with a one-word answer. Never a
 * feelings question ("which team do you care about"), never a survey. The
 * reader is a cynical 30 to 50 year old man (docs/team/STYLE_GUIDE.md "Who
 * we write for"): a yes / no he can send from his phone beats an invitation
 * to share. Locked by evals/cta-copy.test.ts.
 */

/** How to answer, printed under every ask. */
export const REPLY_HOW = "Hit reply. One word is fine. I read every reply.";

/** Phrases a reply ask must never carry: feelings and surveys, not decisions. */
export const SOFT_ASK_BANNED = [
  "care about",
  "what do you want to know",
  "what would make",
  "what would you want",
  "tell me about",
  "love to hear",
  "how are you feeling",
  "worth reading",
] as const;

export interface AskRoom {
  leagueName: string;
  position: string;
  rank: number;
  total: number;
}

export interface AskOffseasonDrop {
  leagueName: string;
  name: string;
  /** Value points the age curve expects gone by August (largest first wins). */
  lost: number;
}

export interface ReplyAskFacts {
  /** Leagues read in this email. 0 = nothing connected yet. */
  leagueCount: number;
  /** Trade cards printed above. */
  trades?: number;
  /** A non-trade first call printed above (welcome email). */
  call?: boolean;
  /** The first waiver claim printed above. */
  claim?: { leagueName: string; add: string } | null;
  /** Dynasty / keeper veterans the email told the reader to shop, out of the race. */
  offseason?: AskOffseasonDrop[];
  /** The worst-ranked room the email printed, among teams that can still act on it (`roomsActionable`). */
  thinnest?: AskRoom | null;
  /** The leagues the email read, for the last-resort ask. */
  leagueNames?: string[];
}


/** The ask, in the order the facts are most decisive. */
export function replyAsk(f: ReplyAskFacts): string {
  if (f.leagueCount === 0) return "Which Sleeper league should I read first? Reply with its name.";
  if (f.trades && f.trades > 0) {
    return f.trades === 1 ? "Will you make this trade? Reply yes or no." : "Will you make any of these trades? Reply yes or no.";
  }
  if (f.call) return "Will you make this call? Reply yes or no.";
  if (f.claim) return `Putting in the claim for ${f.claim.add} in ${f.claim.leagueName.trim()}? Reply yes or no.`;
  const drop = [...(f.offseason ?? [])].sort((a, b) => b.lost - a.lost)[0];
  if (drop) return `Shopping ${drop.name} in ${drop.leagueName.trim()}, or holding? Reply sell or hold.`;
  const t = f.thinnest;
  if (t && t.total > 1 && t.rank > t.total / 2) {
    return `Your ${t.position} room is ${ordinal(t.rank)} of ${t.total} in ${endSentence(t.leagueName.trim())} Fixing it or riding it out? Reply fix or ride.`;
  }
  // Last resort: still a decision, the one he is stuck on (Game Day's ask, Isaiah's wording 12-05).
  const names = (f.leagueNames ?? []).map((n) => n.trim()).filter(Boolean);
  if (names.length === 1) return `What's one call in ${names[0]} you're stuck on? Reply with the player.`;
  return "Which league has a call you're stuck on? Reply with its name.";
}

/** The worst-ranked room among the rooms an email printed (rank share, deepest hole first). */
export function thinnestRoom(rooms: Array<AskRoom | null | undefined>): AskRoom | null {
  return (
    rooms
      .filter((r): r is AskRoom => !!r && r.total > 0)
      .sort((a, b) => b.rank / b.total - a.rank / a.total)[0] ?? null
  );
}
