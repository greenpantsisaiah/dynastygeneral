/**
 * The sell card and the brief's offer fit the buyer's real season, a sell
 * candidate with no buyer still says the hold, and every odds move prints one
 * way (#196, merge seat round 2).
 *
 *   npx tsx --tsconfig tsconfig.json evals/buyer-copy.test.tsx
 *
 * Why: on 12 Man. (week 12) a 0-11 team read as a stretch-run buyer with
 * "0% to win the league"; a sell candidate with no buyer printed nothing on
 * the league card; the card said "0.6 pts" where the brief said "1 point"
 * and the voices said "1 points"; a 70% playoff team was not told what a
 * sale cost in playoff chance. Real-league snapshot, the live week and the
 * last open trade week, every league the loader reads.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { rankBuyers, playoffAlive, noBuyerHold } from "../src/lib/strategy/verdict/buyers";
import { oddsPointsWords } from "../src/lib/strategy/verdict/format-odds";
import { ContendOrSellCard } from "../src/components/league/contend-or-sell-card";
import { cardTitle, sellEffect, openingOffer } from "../src/lib/email/trade-desk/render";
import type { TradeCard } from "../src/lib/email/trade-desk/model";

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

console.log("── one number format for an odds move ──");
check("0.4 points reads 'under 1 point'", oddsPointsWords(-0.004) === "under 1 point");
check("0.6 points rounds to the brief's '1 point'", oddsPointsWords(-0.006) === "1 point");
check("1 point is singular", oddsPointsWords(-0.01) === "1 point");
check("5 points is plural", oddsPointsWords(0.05) === "5 points");

console.log("\n── the reason fits the buyer's season ──");
const rows = [
  { roster_id: 1, label: "me", title_pct: 0.02, playoff_pct: 0.1, startable_at_pos: 4, starters_at_pos: 2 },
  { roster_id: 2, label: "alive", title_pct: 0.2, playoff_pct: 0.7, startable_at_pos: 1, starters_at_pos: 2 },
  { roster_id: 3, label: "out", title_pct: 0, playoff_pct: 0, startable_at_pos: 0, starters_at_pos: 2 },
];
const got = rankBuyers({ position: "RB", sellerRosterId: 1, seller: { title_pct: 0.02, teams: 12 }, rosters: rows });
const alive = got.find((b) => b.label === "alive")!;
const out = got.find((b) => b.label === "out")!;
check("an alive buyer's reason gives its title chance", /to win the league/.test(alive.reason), alive.reason);
check("an out buyer's reason says next season, never a title chance", /out of the playoffs, so buying for next season/.test(out.reason) && !/to win the league/.test(out.reason), out.reason);
const card = (b: typeof alive) =>
  ({
    lead: { player: { name: "Saquon Barkley", position: "RB" } },
    buyer: { ...b, ask: { fair: { name: "their 2027 1st", value: 20, plus: null }, floor: null, great: null } },
  }) as unknown as TradeCard;
check("the brief title names an out buyer's season", /out of the playoffs, so buying for next season/.test(cardTitle(card(out))), cardTitle(card(out)));
check("the brief title for an alive buyer stays a need line", !/next season/.test(cardTitle(card(alive))), cardTitle(card(alive)));
{
  // The brief and /home line (sellEffect) name the playoff cost when the seller is in the hunt (design-qa on #947).
  const lead = (pd: number) => ({ lead: { player: { name: "Saquon Barkley", position: "RB" }, title_delta: -0.03, title_pct_if_sold: 0.1, playoff_delta: pd, decay: { value_lost: 4 } } }) as unknown as TradeCard;
  const hunt = sellEffect(lead(-0.053)).sub;
  check("in the hunt: the brief line names the playoff cost", /playoff chance down 5 points/.test(hunt), hunt);
  check("no playoff move: no playoff clause", !/playoff/.test(sellEffect(lead(0)).sub), sellEffect(lead(0)).sub);
}
const msgOut = openingOffer(card(out))?.message ?? "";
const msgAlive = openingOffer(card(alive))?.message ?? "";
check("the message to an out buyer says next season", /for next season/.test(msgOut) && !/stretch run/.test(msgOut), msgOut);
check("the message to an alive buyer says the stretch run", /for the stretch run/.test(msgAlive), msgAlive);

console.log("\n── no buyer is a hold with what would flip it ──");
const hold = noBuyerHold({ player: { name: "Saquon Barkley", position: "RB" }, buyers_passed: { rivals: 0, inactive: 0, holds_pick: 1 } });
check("names who was passed over", /a team whose 1st you hold/.test(hold), hold);
check("says what would flip it", /becomes a move when another team runs short at RB/.test(hold), hold);

async function main() {
  console.log("\n── real-league snapshot: every league card ──");
  const snap = loadRegularSeasonSnapshot();
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string };
  const restore = installSnapshotFetch(snap);
  let cards = 0;
  let outBuyers = 0;
  try {
    const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
    const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
    const { buildLeagueContext } = await import("../src/lib/engine/league-context");
    const { loadContendOrSellVerdict } = await import("../src/lib/strategy/verdict/load");
    const deadlines = snap.leagues
      .map((e) => Number((e.league.settings as Record<string, unknown> | undefined)?.trade_deadline))
      .filter((w) => Number.isFinite(w) && w > 0 && w < nfl.week);
    const weeks = [nfl.week, ...(deadlines.length ? [Math.max(...deadlines)] : [])];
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
        cards++;
        const html = renderToStaticMarkup(<ContendOrSellCard verdict={res.verdict} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
        // Fantasy points keep a decimal ("4.5 pts per week"); a move in a chance never does.
        const odd = html.match(/\d+\.\d+ pts of (your|playoff) chance/);
        check(`${name}: no decimal odds move`, !odd, odd?.[0]);
        check(`${name}: no '1 points'`, !/\b1 points\b/.test(html));
        check(`${name}: no word glued to a comma`, !/,[A-Za-z]/.test(html), html.match(/.{20},[A-Za-z].{10}/)?.[0]);
        for (const c of res.verdict.candidates) {
          if (c.buyers.length === 0) check(`${name} ${c.player.name}: no buyer prints the hold`, html.includes("No buyer:") && html.includes(`runs short at ${c.player.position}`), c.player.name);
          if (Math.abs(c.playoff_delta) >= 0.005) check(`${name} ${c.player.name}: the playoff cost is printed`, html.includes(`your playoff chance ${c.playoff_delta < 0 ? "drops" : "rises"} ${oddsPointsWords(c.playoff_delta)}`));
          check(`${name} ${c.player.name}: "costs" is said once per sentence`, html.split(/\.\s/).every((sent) => (sent.match(/\bcosts\b/g) ?? []).length <= 1));
          for (const b of c.buyers) {
            if (playoffAlive(b.playoff_pct)) continue;
            outBuyers++;
            check(`${name} ${c.player.name}: out buyer ${b.label} reads as buying for next season`, /buying for next season/.test(b.reason) && !/to win the league/.test(b.reason), b.reason);
          }
        }
      }
    }
    check("the snapshot produced league cards", cards > 0, String(cards));
    check("the snapshot has an out-of-the-playoffs buyer to check", outBuyers > 0, String(outBuyers));
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main();
