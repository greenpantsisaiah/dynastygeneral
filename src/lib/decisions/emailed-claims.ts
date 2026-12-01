/**
 * The email's "Worth claiming" cards, kept on /home until the next brief
 * (Isaiah, 2026-12-01: the email said add Dulcich and Shedeur Sanders while
 * /home, rebuilt live later, named Sam Roush and Anthony Richardson Sr.).
 * Same rule as emailed trades (emailed.ts): the app shows what the email
 * said, so the two never name different moves.
 *
 * The brief saves each claim as a `brief_item` row (emailed-calls.ts,
 * decision_kind "claim", deadline = next brief send). /home loads the
 * newest send's claims and keeps each one only while it can still be made:
 * the add is on no roster in that league and every drop is still the
 * user's. A claim someone already made (the user or a rival) drops off;
 * no live claim replaces it until the next brief.
 */

import type { WaiverClaim } from "@/lib/email/trade-desk/waivers";
import type { DeskLeague, TradeDeskModel } from "@/lib/email/trade-desk/model";

type Db = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (c: string, v: string) => {
        eq: (c: string, v: string) => {
          gt: (c: string, v: string) => {
            order: (c: string, o: { ascending: boolean }) => PromiseLike<{ data: Array<{ item: unknown; sent_at: string }> | null; error: { message: string } | null }>;
          };
        };
      };
    };
  };
};

export interface EmailedClaims {
  sentAt: string;
  claims: WaiverClaim[];
}

/** Pure: the newest send's claims from saved rows (newest first), or null when none. */
export function emailedClaimsFromRows(rows: Array<{ item: unknown; sent_at: string }>): EmailedClaims | null {
  const claimRows = rows.filter((r) => {
    const it = r.item as { decision_kind?: string; claim?: unknown } | null;
    return !!it && it.decision_kind === "claim" && !!it.claim;
  });
  if (!claimRows.length) return null;
  const sentAt = claimRows[0].sent_at;
  const seen = new Set<string>();
  const claims = claimRows
    .filter((r) => r.sent_at === sentAt)
    .map((r) => (r.item as { claim: WaiverClaim }).claim)
    .filter((c) => {
      const k = `${c.leagueId}:${c.add.id}`;
      return !seen.has(k) && !!seen.add(k);
    });
  return { sentAt, claims };
}

export async function loadEmailedClaims(db: unknown, userId: string, now: Date): Promise<EmailedClaims | null> {
  try {
    const { data, error } = await (db as Db)
      .from("emailed_decision_items")
      .select("item, sent_at")
      .eq("user_id", userId)
      .eq("kind", "brief_item")
      .gt("deadline", now.toISOString())
      .order("sent_at", { ascending: false });
    if (error) {
      console.error("[emailed-claims:load]", error.message);
      return null;
    }
    return emailedClaimsFromRows(data ?? []);
  } catch (err) {
    console.error("[emailed-claims:load]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

/** True while the claim can still be made: the add is unrostered and every drop is still on the user's team. */
export function claimStillOpen(c: WaiverClaim, league: DeskLeague | undefined): boolean {
  if (league?.rosteredIds?.includes(c.add.id)) return false;
  const mine = league?.myPlayerIds;
  if (!mine) return true;
  return [c.drop, ...(c.extraDrops ?? [])].every((d) => !d || mine.includes(d.id));
}

/**
 * The model /home renders: the emailed claims (still open) in place of the
 * live ones, when this week's brief sent any. Every claim-facing line (the
 * headline, the cards) reads `model.claims`, so one swap keeps them all in step.
 */
export function pinEmailedClaims(args: {
  model: TradeDeskModel;
  emailed: EmailedClaims | null;
}): TradeDeskModel {
  if (!args.emailed || !args.emailed.claims.length) return args.model;
  const byId = new Map(args.model.leagues.map((l) => [l.leagueId, l]));
  const claims = args.emailed.claims.filter((c) => claimStillOpen(c, byId.get(c.leagueId)));
  return { ...args.model, claims };
}
