/**
 * Buyers are teams short at the position (#196).
 *
 *   npx tsx --tsconfig tsconfig.json evals/buyers-short-at.test.ts
 *
 * Why: rankBuyers took the top 3 by title odds first and the brief filtered
 * for short teams after, so on 12 Man. (week 12) the Saquon Barkley card
 * listed Willfredson (6 startable RB for 4 slots), MrFinance19 and
 * GrizzlyAdams, all deep, and /home said "No team is short at RB" while
 * Mafew666 (4 for 4) and rexrdot (3 for 4) were. One test (`isShortAt`) is
 * applied before the cut, so every surface names a short team when one
 * exists. Real-league snapshot, the live week and the last open trade week.
 */

import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { rankBuyers, isShortAt, type BuyerInput } from "../src/lib/strategy/verdict/buyers";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("── a short team below three deep contenders is still named ──");
const rows: BuyerInput[] = [
  { roster_id: 1, label: "me", title_pct: 0.01, playoff_pct: 0.05, startable_at_pos: 2, starters_at_pos: 4 },
  { roster_id: 2, label: "deep A", title_pct: 0.33, playoff_pct: 0.9, startable_at_pos: 6, starters_at_pos: 4 },
  { roster_id: 3, label: "deep B", title_pct: 0.27, playoff_pct: 0.9, startable_at_pos: 5, starters_at_pos: 4 },
  { roster_id: 4, label: "deep C", title_pct: 0.21, playoff_pct: 0.8, startable_at_pos: 6, starters_at_pos: 4 },
  { roster_id: 5, label: "level", title_pct: 0.07, playoff_pct: 0.5, startable_at_pos: 4, starters_at_pos: 4 },
  { roster_id: 6, label: "short", title_pct: 0.03, playoff_pct: 0.3, startable_at_pos: 3, starters_at_pos: 4 },
];
const got = rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: rows });
check("no deep team is named", got.every(isShortAt), got.map((b) => b.label).join(", "));
check("both short teams are named, best odds first", got.map((b) => b.label).join(",") === "level,short", got.map((b) => b.label).join(", "));
check("nobody short: no buyer at all", rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: rows.slice(0, 4) }).length === 0);

async function main() {
  console.log("\n── real-league snapshot: every named buyer is short, and none is missed ──");
  const snap = loadRegularSeasonSnapshot();
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string };
  const restore = installSnapshotFetch(snap);
  try {
    const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
    const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
    const { buildLeagueContext } = await import("../src/lib/engine/league-context");
    const { loadContendOrSellVerdict } = await import("../src/lib/strategy/verdict/load");
    const { getRealisticStarterMax } = await import("../src/lib/engine/roster-fit");
    const { normalizePosition } = await import("../src/lib/strategy/archetypes/schema");
    const deadlines = snap.leagues
      .map((e) => Number((e.league.settings as Record<string, unknown> | undefined)?.trade_deadline))
      .filter((w) => Number.isFinite(w) && w > 0 && w < nfl.week);
    const weeks = [nfl.week, ...(deadlines.length ? [Math.max(...deadlines)] : [])];
    let candidates = 0;
    let saquon = false;
    for (const nflWeek of weeks) {
      const now = new Date(Date.parse(snap.captured_at) - (nfl.week - nflWeek) * 7 * 86_400_000);
      for (const e of snap.leagues) {
        const id = e.league.league_id;
        const name = `${e.league.name.trim()} wk${nflWeek}`;
        const [league, rosters, users] = await Promise.all([getLeague(id), getRosters(id), getLeagueUsers(id)]);
        const ds = await resolveDraftState(id, snap.user.user_id);
        const ctx = await buildLeagueContext({ league, rosters, users, draftState: ds, mySleeperUserId: snap.user.user_id });
        const res = await loadContendOrSellVerdict({ league, snapshot: ctx.snapshot, nflWeek, seasonType: nfl.season_type, playerValuesById: ctx.pricedPool.playerValuesById, now });
        if (!res.ok) continue;
        for (const c of res.verdict.candidates) {
          candidates++;
          const deep = c.buyers.filter((b) => !isShortAt(b));
          check(`${name} ${c.player.name}: every buyer is short at ${c.player.position}`, deep.length === 0, deep.map((b) => `${b.label} ${b.startable_at_pos}/${b.starters_at_pos}`).join("; "));
          const pos = normalizePosition(c.player.position);
          if (!pos) continue;
          const slots = getRealisticStarterMax(ctx.snapshot, pos);
          const shortTeams = ctx.snapshot.rosters.filter((r) => !r.is_me && (r.startable_counts?.[pos] ?? r.position_counts[pos] ?? 0) <= slots);
          check(`${name} ${c.player.name}: buyers come from the short teams`, c.buyers.every((b) => shortTeams.some((r) => r.roster_id === b.roster_id)));
          if (/12 Man/.test(e.league.name) && c.player.name === "Saquon Barkley") {
            saquon = true;
            const labels = c.buyers.map((b) => b.label);
            check(`${name} Saquon: Willfredson (deep) is not a buyer`, !labels.some((l) => l.startsWith("Willfredson")), labels.join(", "));
            check(`${name} Saquon: a short team is named`, c.buyers.length > 0, labels.join(", "));
          }
        }
      }
    }
    check("the snapshot produced sell candidates", candidates > 0, String(candidates));
    check("the 12 Man. Saquon case was replayed", saquon);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main();
