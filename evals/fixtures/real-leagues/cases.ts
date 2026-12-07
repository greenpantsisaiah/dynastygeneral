/**
 * Owner cases pinned to the week they happened, replayed on whatever snapshot is committed.
 *
 * The snapshot is refreshed weekly (capture-snapshot workflow), so a test that asserts "Isaiah's
 * exact case" against it breaks the first time he acts on the advice or the injury news moves on
 * (#485: the 2026-12-07 capture had Jadarian Price Out and already benched for Kyle Monangai).
 * A case restores ONLY the facts it is about (one status, one lineup slot) on a clone, so every
 * other number in the render still comes from the fresh capture.
 */
import type { RealLeagueSnapshot } from "./load";
import { isRosterOwnedBy } from "../../../src/lib/sleeper/roster-identity";

function playerId(snap: RealLeagueSnapshot, fullName: string): string {
  const id = Object.keys(snap.players).find((k) => snap.players[k].full_name === fullName);
  if (!id) throw new Error(`case: ${fullName} is not in the snapshot`);
  return id;
}

/**
 * Finders Keepers, week 13 (design-qa on #468, Isaiah's lineup page 2026-12-05): Jadarian Price
 * (SEA RB, Questionable for Monday night) in the starting lineup, Kyle Monangai and Pat Bryant on
 * the bench. `priceStatus` sets Price's tag ("Questionable" for the early-call case, "Out" for the
 * hole fix the lineup page lands on).
 */
/** When the week-13 snapshot the case was written against was captured (Thursday night, 2026-12-03 CT). */
export const FINDERS_WEEK13_CAPTURED_AT = "2026-12-04T02:58:58.129Z";

/** The Finders Keepers tags on the week-13 Saturday read (2026-12-04 capture) that the case depends on. */
const FINDERS_WEEK13_TAGS: Record<string, string | null> = {
  "Jadarian Price": "Questionable",
  "Michael Penix Jr.": null,
  "Carnell Tate": "Questionable",
  "Keenan Allen": null,
};

export function findersPriceCase(src: RealLeagueSnapshot, priceStatus: "Questionable" | "Out" = "Questionable"): RealLeagueSnapshot {
  const snap = structuredClone(src);
  const price = playerId(snap, "Jadarian Price");
  const monangai = playerId(snap, "Kyle Monangai");
  for (const [name, tag] of Object.entries({ ...FINDERS_WEEK13_TAGS, "Jadarian Price": priceStatus })) {
    const id = playerId(snap, name);
    snap.players[id] = { ...snap.players[id], injury_status: tag, status: "Active" };
  }
  const lg = snap.leagues.find((l) => /Finders/.test(l.league.name));
  if (!lg) throw new Error("case: Finders Keepers is not in the snapshot");
  const uid = snap.user.user_id;
  const me = lg.rosters.find((r) => isRosterOwnedBy(r as Parameters<typeof isRosterOwnedBy>[0], uid));
  if (!me) throw new Error("case: no Finders roster for the snapshot user");
  const starters = [...((me.starters as Array<string | null>) ?? [])];
  const players = new Set((me.players as string[]) ?? []);
  players.add(price);
  players.add(monangai);
  if (!starters.includes(price)) {
    // Price goes back in the slot Monangai took.
    const i = starters.indexOf(monangai);
    if (i >= 0) starters[i] = price;
    else throw new Error("case: neither Price nor Monangai starts in Finders; the case cannot be replayed");
  }
  me.starters = starters;
  me.players = [...players];
  // The lineup is read from this week's matchup row first (lineup.ts), so the swap goes there too.
  const week = String((snap.nfl_state as { week?: number }).week ?? "");
  for (const row of lg.matchups[week] ?? []) {
    if (row.roster_id !== me.roster_id || !Array.isArray(row.starters)) continue;
    const ss = [...(row.starters as Array<string | null>)];
    const j = ss.indexOf(monangai);
    if (j >= 0 && !ss.includes(price)) ss[j] = price;
    row.starters = ss;
  }
  return snap;
}
