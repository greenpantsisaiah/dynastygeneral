import { managerLabel } from "@/lib/coach/league-identity";
import { isRosterOwnedBy } from "@/lib/sleeper/roster-identity";
import type { SleeperLeagueUser, SleeperRoster } from "@/lib/sleeper/schemas";

/**
 * The league's other managers for the trade form's "Who's offering"
 * picker, labeled with the canonical `managerLabel` ("Team (handle)") so
 * the name the user picks matches the name every other surface prints.
 * Names come from the same fields the league snapshot reads (team_name in
 * user metadata, display_name as the handle). The user's own roster is
 * left out when we know who they are.
 */
export function leagueManagerOptions(args: {
  rosters: SleeperRoster[];
  users: SleeperLeagueUser[];
  mySleeperUserId: string | null;
}): string[] {
  const labels = rosterLabels(args.rosters, args.users)
    .filter(({ roster }) => !(args.mySleeperUserId && isRosterOwnedBy(roster, args.mySleeperUserId)))
    .map(({ label }) => label);
  return [...new Set(labels)].sort((a, b) => a.localeCompare(b));
}

/**
 * Canonical label for a manager named in a screenshot (a handle or team
 * name), so an imported trade fills "Who's offering" with the same
 * "Team (handle)" string the picker offers. Unknown names come back as is.
 */
export function canonicalManagerLabel(
  name: string | null,
  rosters: SleeperRoster[],
  users: SleeperLeagueUser[],
): string | null {
  if (!name) return null;
  const key = name.trim().replace(/^@/, "").toLowerCase();
  const hit = rosterLabels(rosters, users).find(({ names }) => names.some((n) => n.toLowerCase() === key));
  return hit?.label ?? name;
}

/** roster_id -> canonical "Team (handle)" label, for the screenshot matcher. */
export function rosterLabelById(
  rosters: SleeperRoster[],
  users: SleeperLeagueUser[],
): Map<number, string> {
  return new Map(rosterLabels(rosters, users).map(({ roster, label }) => [roster.roster_id, label]));
}

function rosterLabels(rosters: SleeperRoster[], users: SleeperLeagueUser[]) {
  const teamById = new Map<string, string>();
  const handleById = new Map<string, string>();
  for (const u of users) {
    const meta = (u.metadata ?? {}) as Record<string, unknown>;
    const team = typeof meta.team_name === "string" ? meta.team_name.trim() : "";
    if (team) teamById.set(u.user_id, team);
    const handle = u.display_name?.trim();
    if (handle) handleById.set(u.user_id, handle);
  }
  return rosters.map((r) => {
    const team = r.owner_id ? teamById.get(r.owner_id) ?? null : null;
    const handle = r.owner_id ? handleById.get(r.owner_id) ?? null : null;
    const co = (r.co_owners ?? []).map((id) => handleById.get(id)).filter((n): n is string => !!n);
    const label = managerLabel({
      roster_id: r.roster_id,
      owner_name: null,
      team_name: team,
      manager_name: handle,
      co_manager_names: co,
    });
    const names = [team, handle, ...co].filter((n): n is string => !!n);
    return { roster: r, label, names };
  });
}
