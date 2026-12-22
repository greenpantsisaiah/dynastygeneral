/**
 * Canonical "which players does this roster own right now."
 *
 * Sleeper keeps two sources for roster membership and only one of them
 * is authoritative at any moment:
 *
 *   - `roster.players`: the server-of-record roster. Reflects every
 *     add / drop / trade / waiver claim. During a LIVE draft it is stale
 *     (Sleeper does not write picks onto rosters until the draft
 *     completes), so mid-draft it under-counts.
 *   - `draft.picks`: the pick log. The ONLY source of mid-draft
 *     ownership. Once the draft completes it is HISTORY, not ownership:
 *     a drafted player who was later dropped or traded still appears
 *     in the pick log under the drafting roster.
 *
 * So the merge rule is status-gated: union draft picks into the roster
 * ONLY while the draft is live (`drafting` / `paused`). For every other
 * status (`pre_draft`, `complete`, `no_draft`) `roster.players` alone
 * is the truth.
 *
 * Bug class avoided (founder report 2026-09-15, Finders Keepers): an
 * unconditional union resurrected five dropped draftees (Shedeur
 * Sanders, Anthony Richardson, Eli Stowers, Devin Neal, Dylan Sampson)
 * onto the user's in-season roster. Coach then insisted the user had
 * five QBs "confirmed in the snapshot" while Sleeper showed three.
 * Position counts, startable depth, and the named Coach roster all
 * read the same merged list, so the phantom players leaked into every
 * downstream surface at once.
 */
import { joinList } from "@/lib/voice/count-noun";

import type { DraftStatus } from "@/lib/sleeper/draft-state";

/** A draft is live when picks are still being made or can resume. */
export function isLiveDraft(status: DraftStatus | null | undefined): boolean {
  return status === "drafting" || status === "paused";
}

/**
 * The de-duplicated player ids a roster owns right now. Draft picks are
 * merged only while the draft is live; otherwise `rosterPlayers` is
 * returned as-is (de-duplicated, nulls dropped).
 */
export function ownedPlayerIds(args: {
  rosterPlayers: ReadonlyArray<string | null | undefined> | null | undefined;
  draftedForRoster: ReadonlyArray<string | null | undefined> | null | undefined;
  draftStatus: DraftStatus | null | undefined;
}): string[] {
  const owned = new Set<string>();
  for (const id of args.rosterPlayers ?? []) {
    if (id) owned.add(id);
  }
  if (isLiveDraft(args.draftStatus)) {
    for (const id of args.draftedForRoster ?? []) {
      if (id) owned.add(id);
    }
  }
  return [...owned];
}

/**
 * Group a pick log by drafting roster. Returns the ids each roster
 * DRAFTED (history), which `ownedPlayerIds` then gates by status.
 */
export function draftedIdsByRoster(
  picks: ReadonlyArray<{
    player_id?: string | null;
    roster_id?: number | null;
  }>,
): Map<number, string[]> {
  const byRoster = new Map<number, string[]>();
  for (const p of picks) {
    if (!p.player_id || typeof p.roster_id !== "number") continue;
    const list = byRoster.get(p.roster_id) ?? [];
    list.push(p.player_id);
    byRoster.set(p.roster_id, list);
  }
  return byRoster;
}

/**
 * A league that has not drafted: Sleeper still reads it `pre_draft` and no
 * roster holds a player. Sleeper posts a playoff bracket for it anyway, seeded
 * by nothing, so read as a season it said "Title run" to a manager with no
 * team (#1059, #1039). Both facts are required: a renewed dynasty league is
 * `pre_draft` with full rosters, and an empty roster read alone may be a fault.
 */
export function isUndraftedLeague(
  league: { status?: string | null },
  rosters: ReadonlyArray<{ players?: readonly unknown[] | null }>,
): boolean {
  return league.status === "pre_draft" && rosters.length > 0 && rosters.every((r) => !r.players?.length);
}

/** Why an undrafted league has nothing to read, said the same way on every surface ("777. has not drafted"). */
export const NOT_DRAFTED = "has not drafted";

/** "Never Drafted has not drafted." / "A, B and C have not drafted." */
export function notDraftedLine(names: readonly string[]): string {
  return `${joinList(names.map((n) => n.trim()))} ${names.length === 1 ? NOT_DRAFTED : "have not drafted"}.`;
}

/**
 * What the brief, /home and the welcome lead with when no league of his has
 * drafted: he has no team, so there is no week, trade or lineup to talk about.
 * Null when any league has a team, or failed to load (that is not this).
 */
export function noTeamYet(leagues: ReadonlyArray<{ leagueName: string; undrafted?: true }>): { headline: string; sub: string; subject: string } | null {
  if (!leagues.length || !leagues.every((l) => l.undrafted)) return null;
  const n = leagues.length;
  const names = leagues.map((l) => l.leagueName);
  return {
    headline: "No team to read yet",
    sub: `${notDraftedLine(names)} Your first read lands on your home page once ${n === 1 ? "it drafts" : "one drafts"}.`,
    subject: `No team to read yet: ${n === 1 ? `${names[0].trim()} ${NOT_DRAFTED}` : `your ${n} leagues have not drafted`}`,
  };
}
