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

import type { ClaimHold, WaiverClaim } from "@/lib/email/trade-desk/waivers";
import type { DeskLeague, TradeDeskModel } from "@/lib/email/trade-desk/model";
import { beforeMark, endSentence } from "@/lib/voice/end-sentence";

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
export function claimStillOpen(c: WaiverClaim, league: Pick<DeskLeague, "rosteredIds" | "myPlayerIds"> | undefined): boolean {
  if (league?.rosteredIds?.includes(c.add.id)) return false;
  const mine = league?.myPlayerIds;
  if (!mine) return true;
  return [c.drop, ...(c.extraDrops ?? [])].every((d) => !d || mine.includes(d.id));
}

const dropIds = (c: WaiverClaim) => [c.drop, ...(c.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.id).sort().join();

/**
 * The add stays the email's; the drop follows the engine. When the drop order
 * changed after the brief went out (Isaiah, 2026-12-03: the Dec 2 brief cut
 * Jalen McMillan, back from IR, by value; the role-aware order cuts a
 * veteran without a job), /home shows the engine's drop for the same league
 * and says what the brief said, so /home, Coach and the next brief agree.
 * The live drop comes from the live claim for the same add, else any live
 * claim in the league (the drop order is the league roster's, not the add's).
 */
export function withLiveDrop(c: WaiverClaim, live: readonly WaiverClaim[], league: DeskLeague | undefined): WaiverClaim {
  if (!c.drop) return c;
  const same = live.find((l) => l.leagueId === c.leagueId && l.add.id === c.add.id && !!l.drop);
  // Another add's drop is borrowed only when that add is worth no more than
  // this one: the "will not score" lift fires only below the add's value, so
  // a lift earned against a cheaper add holds for this one too.
  const any = same ?? live.find((l) => l.leagueId === c.leagueId && !!l.drop && l.add.value <= c.add.value && 1 + (l.extraDrops?.length ?? 0) === 1 + (c.extraDrops?.length ?? 0));
  if (!any || dropIds(any) === dropIds(c)) return c;
  const mine = league?.myPlayerIds;
  if (mine && ![any.drop, ...(any.extraDrops ?? [])].every((d) => !d || mine.includes(d.id))) return c;
  return {
    ...c,
    drop: any.drop,
    extraDrops: any.extraDrops,
    dropWhy: any.dropWhy,
    dropAlt: any.dropAlt,
    dropVoices: any.dropVoices,
    dropChangedFrom: [c.drop, ...(c.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.name),
  };
}

/**
 * True while today's waiver rules would still make this claim in its league:
 * the live check names the same add, or still makes a claim at the same
 * position (the email's add then stays, so /home and the email never name two
 * different adds for one hole). Only when the live check ran (`waiversChecked`);
 * a failed or missing check keeps the email's claim.
 */
export function claimStillRuled(c: WaiverClaim, league: Pick<DeskLeague, "waivers" | "waiversChecked"> | undefined): boolean {
  if (!league?.waiversChecked) return true;
  return (league.waivers ?? []).some((l) => l.add.id === c.add.id || l.position === c.position);
}

export const said = (c: WaiverClaim) => `add ${c.add.name}${c.drop ? `, drop ${[c.drop, ...(c.extraDrops ?? [])].filter(Boolean).map((d) => d!.name).join(" and ")}` : ""}`;

/**
 * The model /home renders: the emailed claims (still open) in place of the
 * live ones, when this week's brief sent any. Every claim-facing line (the
 * headline, the cards) reads `model.claims`, so one swap keeps them all in step.
 *
 * Every emailed claim is re-checked against today's rules (OR35, #752): one
 * that can no longer be made (`claimStillOpen`), that the engine withdrew (a
 * live hold names its add), or that today's waiver check no longer makes at
 * all (`claimStillRuled`) is not shown as a move. The league shows a hold
 * instead, saying what the brief said.
 */
export function pinEmailedClaims(args: {
  model: TradeDeskModel;
  emailed: EmailedClaims | null;
}): TradeDeskModel {
  if (!args.emailed || !args.emailed.claims.length) return withAppClaims(args.model, null);
  const byId = new Map(args.model.leagues.map((l) => [l.leagueId, l]));
  const open = args.emailed.claims.filter((c) => claimStillOpen(c, byId.get(c.leagueId)));
  // An emailed claim the engine has since checked and withdrawn (a stash whose
  // drop is projected to score) is not shown as a move: /home says what the
  // engine found instead (Isaiah, Dec 3: keep Jalen McMillan).
  const holds = args.model.claimHolds ?? [];
  const withdrawn = (c: WaiverClaim) =>
    holds.find((h) => h.leagueId === c.leagueId && [h.add, ...(h.alsoAdds ?? [])].some((a) => a.id === c.add.id));
  const kept = open.filter((c) => !withdrawn(c));
  const stale = kept.filter((c) => !claimStillRuled(c, byId.get(c.leagueId)));
  for (const c of stale) console.warn("[emailed-claim:stale]", c.leagueId, c.add.id);
  const claims = kept.filter((c) => !stale.includes(c)).map((c) => withLiveDrop(c, args.model.claims ?? [], byId.get(c.leagueId)));
  // Per hold, not per league: a merged hold can replace two emailed adds, and
  // two separate holds in one league each cite only the claim they replace.
  const changedFrom = (h: (typeof holds)[number]) => {
    const ids = new Set([h.add, ...(h.alsoAdds ?? [])].map((a) => a.id));
    const was = open.filter((c) => c.leagueId === h.leagueId && ids.has(c.add.id)).map(said);
    return was.length ? was.join(" and ") : null;
  };
  const outHolds = holds.map((h) => { const w = changedFrom(h); return w ? { ...h, changedFrom: w } : h; });
  // A claim today's check no longer makes: the league's own hold carries what
  // the brief said (its line already names what was checked, OR16), the same
  // position first. Only a league with no hold gets a line of its own.
  for (const c of stale) {
    const free = (h: ClaimHold) => h.leagueId === c.leagueId && !h.changedFrom;
    let i = outHolds.findIndex((h) => free(h) && h.position === c.position);
    if (i < 0) i = outHolds.findIndex(free);
    if (i >= 0) {
      outHolds[i] = { ...outHolds[i], changedFrom: said(c) };
      continue;
    }
    const same = outHolds.findIndex((h) => h.leagueId === c.leagueId);
    if (same >= 0) {
      outHolds[same] = { ...outHolds[same], changedFrom: `${outHolds[same].changedFrom} and ${said(c)}` };
      continue;
    }
    outHolds.push({
      leagueId: c.leagueId,
      leagueName: c.leagueName,
      position: c.position,
      add: c.add,
      keep: null,
      line: `No ${c.position} claim in ${c.leagueName.trim()} now: today's check finds no ${c.position} starting spot empty, hurt or thin that needs ${c.add.name}.`,
      changedFrom: said(c),
      kind: "checked",
    });
  }
  return withAppClaims({ ...args.model, claims, claimHolds: outHolds }, args.emailed);
}

/**
 * The app has room for every claim: each league with no claim shown gets its own, the ones the email's cap left
 * out included (#989: "No claim in Finders Keepers ... less than the 12-point gain in 12 Man." was the cap
 * speaking as the engine). A league the email named a claim in keeps the email's: once that one closes, nothing
 * takes its place until the next brief.
 */
function withAppClaims(model: TradeDeskModel, emailed: EmailedClaims | null): TradeDeskModel {
  const named = new Set((emailed?.claims ?? []).map((c) => c.leagueId));
  const live = emailed ? model.leagues.flatMap((l) => l.waivers ?? []) : (model.appClaims ?? []);
  const app = live.filter((c) => !named.has(c.leagueId)).map((c) => ({ ...c, appOnly: true as const }));
  return { ...model, claims: [...(model.claims ?? []), ...app], appClaims: [] };
}

/**
 * The last brief's claim adds for a Sleeper username, by league (service role;
 * every account on that username). The lineup's hole picker takes one of
 * these first when he still qualifies, so the Game Day fix, /home, /lineup and
 * Coach name the add the brief named (pickHoleFreeAgent `prefer`). Best
 * effort: no database (offline renders, tests) or any error reads as none.
 */
export async function loadClaimAddsForUsername(username: string, now: Date): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return out;
  try {
    const { getAdminClient } = await import("@/lib/supabase/admin");
    const db = getAdminClient();
    const { data, error } = await db.from("profiles").select("id").ilike("sleeper_username", username.trim());
    if (error) {
      console.error("[emailed-claims:by-username]", error.message);
      return out;
    }
    for (const row of (data ?? []) as Array<{ id: string }>) {
      const e = await loadEmailedClaims(db, row.id, now);
      for (const c of e?.claims ?? []) {
        const ids = out.get(c.leagueId) ?? [];
        if (!ids.includes(c.add.id)) ids.push(c.add.id);
        out.set(c.leagueId, ids);
      }
    }
  } catch (err) {
    console.error("[emailed-claims:by-username]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
  return out;
}

/**
 * An emailed claim whose add has kicked off (`claimTiming` marks it `locked`) is past its window, and
 * the card leaves /home and the league page. The email named the move, so the page says why it went
 * instead of going silent (OR35, design-qa on #850): one hold per claim through the `changedFrom`
 * path, which always shows, naming the kickoff and when the next brief checks waivers again.
 */
export function lockedClaimHolds(claims: readonly WaiverClaim[], nextBriefLabel: string): ClaimHold[] {
  return claims
    .filter((c) => c.locked)
    .map((c) => ({
      leagueId: c.leagueId,
      leagueName: c.leagueName,
      position: c.position,
      add: c.add,
      keep: null,
      line: endSentence(
        `No claim in ${beforeMark(c.leagueName)}: ${c.add.name} locked when ${c.add.team && c.addKickoff ? `${c.add.team} kicked off ${c.addKickoff.label}` : "his game kicked off"}, so this week's add is gone. The next brief checks waivers again ${nextBriefLabel}`,
      ),
      changedFrom: said(c),
      kind: "checked" as const,
    }));
}

/**
 * A claim never cuts a player this week's lineup plays (#1036). The claim picks its drop from who will not
 * score; the lineup can still need him once a better bench option has kicked off (Finders Keepers, Christmas
 * Day 2026: "Start Chris Rodriguez Jr." above "drop Chris Rodriguez Jr."), and still needs him after the
 * manager makes that start. Such a claim is withdrawn, with one line that says why, never silence (OR35).
 * The one exception: an add that starts this week may cut the set starter at his position, whose spot he takes.
 */
export function claimsAroundLineup(
  claims: readonly WaiverClaim[],
  keeps: Readonly<Record<string, { starts: readonly string[]; set: readonly string[] }>>,
  emailedAddIds: ReadonlySet<string> = new Set(),
): { kept: WaiverClaim[]; holds: ClaimHold[] } {
  const kept: WaiverClaim[] = [];
  const holds: ClaimHold[] = [];
  for (const c of claims) {
    const k = keeps[c.leagueId];
    const needed = (d: { id: string; position?: string | null }) =>
      !!k && (k.starts.includes(d.id) || (k.set.includes(d.id) && !(c.startsThisWeek && (d.position == null || d.position === c.position))));
    const cut = [c.drop, ...(c.extraDrops ?? [])].find((d) => !!d && needed(d));
    if (!cut) {
      kept.push(c);
      continue;
    }
    holds.push({
      leagueId: c.leagueId,
      leagueName: c.leagueName,
      position: c.position,
      add: c.add,
      keep: { id: cut.id, name: cut.name },
      line: endSentence(`No claim in ${beforeMark(c.leagueName)}: adding ${c.add.name} would cut ${cut.name}, and this week's lineup needs him`),
      ...(emailedAddIds.has(`${c.leagueId}:${c.add.id}`) ? { changedFrom: said(c) } : {}),
      kind: "stash",
    });
  }
  return { kept, holds };
}
