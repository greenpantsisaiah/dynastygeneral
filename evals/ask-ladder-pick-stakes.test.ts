/**
 * A trade card never asks a buyer for the seller's own pick back (#612), on
 * the committed real-league snapshot (Dynasty Disasters, week 10).
 *
 *   npx tsx --tsconfig tsconfig.json evals/ask-ladder-pick-stakes.test.ts
 *
 * A buyer who holds the seller's own future pick gains when the seller
 * loses, so they will not hand it back (the Coach rule, #611). The sell
 * card's ask ladder offered the buyer's picks with no origin, so it could
 * name that pick as the return. Now the ladder reads `askablePicks` and the
 * card says why the pick is not in the ask (`stakeCardLine`).
 *
 * Real Sleeper traded_picks plus one injected trade per buyer (the seller's
 * own pick moved to that buyer), the only way to put a holder among the
 * buyers on this snapshot. Buyers with no stake must read byte-identical.
 */
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { askablePicks } from "../src/lib/players/pick-stakes";
import { draftSlotBasisFor, ownedPicksWithOrigin } from "../src/lib/players/future-picks";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("askablePicks");
  const traded = [
    { season: "2028", round: 1, original_owner: 7, current_owner: 1, previous_owner: 7, roster_id: 7 },
    { season: "2028", round: 2, original_owner: 3, current_owner: 1, previous_owner: 3, roster_id: 3 },
  ] as never[];
  const all = ownedPicksWithOrigin({ rosterId: 1, rosterIds: [1, 3, 7], tradedPicks: traded, season: "2028", rounds: 2 });
  const ok = askablePicks({ buyerRosterId: 1, sellerRosterId: 7, rosterIds: [1, 3, 7], tradedPicks: traded, seasons: ["2028"], rounds: 2 });
  check("the buyer holds the seller's 2028 1st", all.some((p) => p.round === 1 && p.original_owner === 7));
  check("it is not askable", !ok.some((p) => p.original_owner === 7));
  check("every other pick the buyer holds still is", ok.length === all.length - 1 && ok.some((p) => p.round === 2 && p.original_owner === 3));

  console.log("stakeCardLine by draft rule");
  const { stakeCardLine } = await import("../src/lib/players/pick-stakes");
  const stake = (moved_by: "record" | "max_points", slot_basis: string) =>
    ({ holder_roster_id: 1, motive: "", picks: [{ pick: "2027 1st", season: "2027", round: 1, projected_slot: "1.03", slot_basis, moved_by, value_now: 20, value_if_early: null, value_if_mid: null }] }) as never;
  const rec = stakeCardLine(stake("record", "by current standings"), "X");
  check("record league: slot by current standings, gains when you lose", rec.includes("1.03 by current standings") && rec.includes("when you lose"), rec);
  const mp = stakeCardLine(stake("max_points", "by max points so far"), "X");
  check("max-points league: no record wording", mp.includes("1.03 by max points so far") && !/current standings|your record|when you lose/.test(mp), mp);

  const snap = loadRegularSeasonSnapshot();
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { loadContendOrSellVerdict } = await import("../src/lib/strategy/verdict/load");
  const { askLine, verdictLine } = await import("../src/lib/email/trade-desk/render");
  const dd = (snap.leagues as Array<{ league: { name: string; league_id: string } }>).find((l) => l.league.name === "Dynasty Disasters")!;
  const leagueId = dd.league.league_id;
  const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
  const draftState = await resolveDraftState(leagueId, snap.user.user_id);
  const ctx = await buildLeagueContext({ league, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
  const me = ctx.snapshot.rosters.find((r) => r.is_me)!.roster_id;
  const realTraded = ctx.snapshot.draft.traded_picks;
  // Dynasty Disasters orders its draft by max points (#786); the card must say so, never "record" or "when you lose".
  const basis = draftSlotBasisFor(ctx.snapshot);
  check("Dynasty Disasters orders its draft by max points", basis === "max_points", basis);
  const run = async (inject: Array<{ season: string; round: number; to: number }>) => {
    const extra = inject.map((i) => ({ season: i.season, round: i.round, original_owner: me, current_owner: i.to, previous_owner: me, roster_id: me }));
    ctx.snapshot.draft.traded_picks = realTraded.filter((t) => !extra.some((i) => i.season === t.season && i.round === t.round && i.original_owner === t.original_owner)).concat(extra as never[]);
    const res = await loadContendOrSellVerdict({ league, snapshot: ctx.snapshot, nflWeek: 10, seasonType: "regular", playerValuesById: ctx.pricedPool.playerValuesById, now: new Date(snap.captured_at) });
    if (!res.ok) throw new Error(`verdict: ${res.reason}`);
    return res.verdict;
  };
  const rungs = (a: { floor: unknown; fair: unknown; great: unknown } | null | undefined) =>
    (a ? [a.floor, a.fair, a.great] : []).flatMap((r) => (r ? [r as { kind?: string; from?: number; name: string; plus?: { kind?: string; from?: number; name: string } }] : [])).flatMap((r) => (r.plus ? [r, r.plus] : [r]));

  console.log("Dynasty Disasters sell cards");
  const base = await run([]);
  const buyers = [...new Set(base.candidates.flatMap((c) => c.buyers.map((b) => b.roster_id)))];
  check("there are sell cards with buyers", base.candidates.length > 0 && buyers.length > 0, `${base.candidates.length} cards, buyers ${buyers.join(",")}`);
  // A buyer may already hold one of your picks in the live traded_picks (since #917 moved young players' values,
  // -ken (watticusgg), who holds your 2027 3rd, ranks as a buyer). Such a stake is the baseline: it must come
  // from a real trade of your own pick, and the injected trades below must leave every other buyer's card as it was.
  const realHolders = new Set(realTraded.filter((t) => t.original_owner === me && t.current_owner !== me).map((t) => t.current_owner));
  check(
    "a buyer holds a stake today only when it really holds one of your picks (real traded_picks)",
    base.candidates.every((c) => c.buyers.every((b) => !b.stake || realHolders.has(b.roster_id))),
  );
  const baseAsk = new Map(base.candidates.flatMap((c) => c.buyers.map((b) => [`${c.player.player_id}:${b.roster_id}`, JSON.stringify([b.ask, b.stake ?? null])] as const)));

  // Every season and round a buyer's ladder can reach, moved to each buyer in turn.
  for (const holder of buyers) {
    for (const [season, round] of [["2027", 2], ["2028", 1], ["2029", 2]] as const) {
      const v = await run([{ season, round, to: holder }]);
      for (const c of v.candidates) {
        for (const b of c.buyers) {
          const own = rungs(b.ask).filter((r) => r.kind === "pick" && r.from === me);
          check(`${season} ${round} to ${holder}: ${c.player.name} -> ${b.label ?? b.roster_id} asks for none of your own picks`, own.length === 0, own.map((r) => r.name).join(", "));
          check(`every pick rung names its origin`, rungs(b.ask).every((r) => r.kind !== "pick" || typeof r.from === "number"));
          if (b.roster_id === holder) {
            // Name-level check too: the ladder may not hold more "<season> <round>" rungs than the buyer has askable picks of it.
            const word = `${season} ${round === 1 ? "1st" : "2nd"}`;
            const named = rungs(b.ask).filter((r) => r.kind === "pick" && r.name.endsWith(word)).length;
            const askable = askablePicks({ buyerRosterId: holder, sellerRosterId: me, rosterIds: ctx.snapshot.rosters.map((r) => r.roster_id), tradedPicks: ctx.snapshot.draft.traded_picks, seasons: [season], rounds: 4 }).filter((p) => p.round === round).length;
            check(`${c.player.name} -> holder's ${word} rungs are all its own (${named} of ${askable})`, named <= askable);
            const line = (askLine({ buyer: b } as never) ?? verdictLine({ buyer: b, lead: c, sellLeaning: 2, verdict: v } as never)) ?? "";
            check(`${c.player.name} -> holder card names the held pick`, !!b.stake && line.includes("holds your own ") && line.includes(`${season} ${round === 1 ? "1st" : "2nd"}`) && line.includes("not in the ask") && line.includes("they gain when your roster scores less"), line.slice(-200));
            check(`${c.player.name} -> holder card has no record wording on a max-points league`, !/by current standings|your record|when you lose/.test(line), line.slice(-200));
          } else {
            check(`${c.player.name} -> non-holder ${b.roster_id} reads the same ask`, JSON.stringify([b.ask, b.stake ?? null]) === baseAsk.get(`${c.player.player_id}:${b.roster_id}`));
          }
        }
      }
    }
  }
  ctx.snapshot.draft.traded_picks = realTraded;
  restore();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
