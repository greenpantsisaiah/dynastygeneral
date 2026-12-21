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
import { rankBuyers, isShortAt, buyersPassedOver, passedOverWords, type BuyerInput } from "../src/lib/strategy/verdict/buyers";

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
check("both short teams are named, the bigger hole first", got.map((b) => b.label).join(",") === "short,level", got.map((b) => b.label).join(", "));
check("nobody short: no buyer at all", rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: rows.slice(0, 4) }).length === 0);

console.log("\n── need first, then title chance; a team whose 1st you hold is not a buyer ──");
const tie: BuyerInput[] = [
  { roster_id: 1, label: "me", title_pct: 0.01, playoff_pct: 0.05, startable_at_pos: 2, starters_at_pos: 4 },
  { roster_id: 2, label: "short, better odds", title_pct: 0.2, playoff_pct: 0.7, startable_at_pos: 3, starters_at_pos: 4 },
  { roster_id: 3, label: "short, worse odds", title_pct: 0.05, playoff_pct: 0.4, startable_at_pos: 3, starters_at_pos: 4 },
  { roster_id: 4, label: "level, best odds", title_pct: 0.3, playoff_pct: 0.9, startable_at_pos: 4, starters_at_pos: 4 },
];
const ord = rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: tie }).map((b) => b.label);
// All three are alive for the playoffs (2% or better as printed): need first, then title odds.
check("alive teams: the bigger hole first, then title odds", ord.join(",") === "short, better odds,short, worse odds,level, best odds", ord.join(" | "));
const withOut: BuyerInput[] = [...tie.slice(0, 3), { roster_id: 5, label: "out, empty room", title_pct: 0, playoff_pct: 0.01, startable_at_pos: 0, starters_at_pos: 4 }];
const ord2 = rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: withOut }).map((b) => b.label);
check("a team out of the playoffs goes after every live team, whatever its hole", ord2[ord2.length - 1] === "out, empty room", ord2.join(" | "));
const held = tie.map((r) => (r.roster_id === 2 ? { ...r, seller_holds_pick: true } : r));
const heldGot = rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: held });
check("a team whose next 1st you hold is never a buyer", !heldGot.some((b) => b.roster_id === 2), heldGot.map((b) => b.label).join(", "));
const passed1 = buyersPassedOver({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: held });
check("the passed-over count names the held 1st", passed1.holds_pick === 1 && passed1.rivals === 0 && passed1.inactive === 0, JSON.stringify(passed1));

console.log("\n── superflex QB: 2 slots, 2 startable QBs is short, 3 is deep ──");
const sf: BuyerInput[] = [
  { roster_id: 1, label: "me", title_pct: 0.01, playoff_pct: 0.05, startable_at_pos: 3, starters_at_pos: 2 },
  { roster_id: 2, label: "one QB", title_pct: 0.1, playoff_pct: 0.5, startable_at_pos: 1, starters_at_pos: 2 },
  { roster_id: 3, label: "two QBs", title_pct: 0.15, playoff_pct: 0.6, startable_at_pos: 2, starters_at_pos: 2 },
  { roster_id: 4, label: "three QBs", title_pct: 0.2, playoff_pct: 0.7, startable_at_pos: 3, starters_at_pos: 2 },
];
const sfGot = rankBuyers({ position: "QB", sellerRosterId: 1, seller: { title_pct: 0.01, teams: 12 }, rosters: sf }).map((b) => b.label);
check("superflex: the one-QB team leads, the three-QB team is out", sfGot.join(",") === "one QB,two QBs", sfGot.join(", "));

console.log("\n── hold wording when every short team was passed over ──");
const allRivals = passedOverWords({ rivals: 2, inactive: 0, holds_pick: 1 });
check("names who was passed over, never 'No team is short'", allRivals === "a title rival or a team whose 1st you hold", allRivals ?? "null");
check("nobody passed over: no clause", passedOverWords({ rivals: 0, inactive: 0, holds_pick: 0 }) === null);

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
    const { ownedPicksWithOrigin } = await import("../src/lib/players/future-picks");
    const { playoffAlive } = await import("../src/lib/strategy/verdict/buyers");
    const deadlines = snap.leagues
      .map((e) => Number((e.league.settings as Record<string, unknown> | undefined)?.trade_deadline))
      .filter((w) => Number.isFinite(w) && w > 0 && w < nfl.week);
    const weeks = [nfl.week, ...(deadlines.length ? [Math.max(...deadlines)] : [])];
    let candidates = 0;
    let saquon = false;
    let europaSf = false;
    for (const nflWeek of weeks) {
      const now = new Date(Date.parse(snap.captured_at) - (nfl.week - nflWeek) * 7 * 86_400_000);
      for (const e of snap.leagues) {
        const id = e.league.league_id;
        const name = `${e.league.name.trim()} wk${nflWeek}`;
        const [league, rosters, users] = await Promise.all([getLeague(id), getRosters(id), getLeagueUsers(id)]);
        const ds = await resolveDraftState(id, snap.user.user_id);
        const ctx = await buildLeagueContext({ league, rosters, users, draftState: ds, mySleeperUserId: snap.user.user_id });
        if (/Europa/.test(e.league.name) && !europaSf) {
          // Europa starts 1 QB plus a superflex: the buyer test must count the superflex slot, so a team with one
          // startable QB is short at QB (merge seat, #196 round 2).
          europaSf = true;
          const slots = league?.roster_positions ?? [];
          const qb = slots.filter((x) => x === "QB").length;
          const sf = slots.filter((x) => x === "SUPER_FLEX").length;
          const qbMax = getRealisticStarterMax(ctx.snapshot, "QB");
          check(`${name}: superflex league (1 QB + 1 SUPER_FLEX)`, qb === 1 && sf === 1, `${qb} QB, ${sf} SF`);
          check(`${name}: QB starter slots count the superflex (2)`, qbMax === qb + sf, String(qbMax));
          check(`${name}: one startable QB reads short at QB`, isShortAt({ startable_at_pos: 1, starters_at_pos: qbMax }) && !isShortAt({ startable_at_pos: 3, starters_at_pos: qbMax }));
        }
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
          const heldFrom = new Set(
            ownedPicksWithOrigin({ rosterId: res.verdict.roster_id, rosterIds: ctx.snapshot.rosters.map((r) => r.roster_id), tradedPicks: ctx.snapshot.draft.traded_picks, season: String(Number(ctx.snapshot.season) + 1), rounds: 1 })
              .map((p) => p.original_owner)
              .filter((rid) => rid !== res.verdict.roster_id),
          );
          const armed = c.buyers.filter((b) => heldFrom.has(b.roster_id));
          check(`${name} ${c.player.name}: no buyer is a team whose next 1st you hold`, armed.length === 0, armed.map((b) => b.label).join(", "));
          const race = (b: { playoff_pct: number }) => playoffAlive(b.playoff_pct);
          for (let i = 1; i < c.buyers.length; i++) {
            const [a, b] = [c.buyers[i - 1], c.buyers[i]];
            const ok = race(a) !== race(b) ? race(a) : a.need >= b.need;
            check(`${name} ${c.player.name}: playoff-alive teams first, then need first`, ok, c.buyers.map((x) => `${x.label} ${x.need.toFixed(2)}${race(x) ? " alive" : " out"}`).join("; "));
          }
          if (/12 Man/.test(e.league.name) && c.player.name === "Saquon Barkley") {
            saquon = true;
            const labels = c.buyers.map((b) => b.label);
            check(`${name} Saquon: Willfredson (deep) is not a buyer`, !labels.some((l) => l.startsWith("Willfredson")), labels.join(", "));
            check(`${name} Saquon: a short team is named`, c.buyers.length > 0, labels.join(", "));
            check(`${name} Saquon: Mafew666 (you hold their 1st) is not a buyer`, !labels.some((l) => l.includes("Mafew666")) || !heldFrom.size, labels.join(", "));
            check(`${name} Saquon: rexrdot (alive, short at RB) leads the buyers`, labels[0]?.includes("rexrdot") === true, labels.join(", "));
            const out = c.buyers.filter((b) => !playoffAlive(b.playoff_pct));
            check(`${name} Saquon: a team out of the playoffs is never ahead of a live one`, out.every((b) => c.buyers.indexOf(b) >= c.buyers.length - out.length), labels.join(", "));
            check(`${name} Saquon: selling a starter costs weekly points`, c.player.weeks_started === 0 || c.weekly_points_lost > 0, `${c.weekly_points_lost} lost, started ${c.player.weeks_started}`);
          }
        }
      }
    }
    check("the snapshot produced sell candidates", candidates > 0, String(candidates));
    check("the 12 Man. Saquon case was replayed", saquon);
    check("the Europa superflex case was replayed", europaSf);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main();
