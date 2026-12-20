/**
 * Coach states the direction of a trade the user names from priced sides
 * read off the live rosters, never from its own prose (issue #761).
 *
 * Bug: 2026-12-14 test-set r019 (Dynasty Disasters). Isaiah asked whether
 * he could send LeQuint Allen Jr., Brenton Strange and Darnell Washington
 * for Colston Loveland. Coach priced 28.0 sent for 42.6 received, then
 * opened by calling the deal "lopsided in Chris's favor".
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-live-offer.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import {
  buildLiveOffer,
  findOfferDirectionIssue,
  offerDirectionCorrection,
} from "../src/lib/coach/live-offer";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";
const R019 =
  "Chris wants me to give him Lequint Allen Jr, Brenton Strange, and Darnell Washington this week so I tank worse and his 1st round pick of mine is 1st. He's worried about the other guy, Cory. I think I could send all three for Colston Loveland? I have to receive players who won't play next 2 games, or picks, or both.";

async function main() {
  console.log("1. Sides from ownership, not grammar (unit)");
  const players = [
    { player_id: "a", name: "LeQuint Allen Jr.", roster_id: 1 },
    { player_id: "b", name: "Brenton Strange", roster_id: 1 },
    { player_id: "c", name: "Darnell Washington", roster_id: 1 },
    { player_id: "d", name: "Colston Loveland", roster_id: 7 },
    { player_id: "e", name: "Javonte Williams", roster_id: 3 },
    { player_id: "f", name: "Jameson Williams", roster_id: 7 },
  ];
  const identities = [
    { roster_id: 1, display: "Mine", labels: [] },
    { roster_id: 7, display: "Tight Cheeks Shop (chris)", labels: [] },
  ] as never;
  const vals: Record<string, number> = { a: 10, b: 9, c: 9, d: 42.6, e: 20, f: 20 };
  const valueOf = (id: string) => vals[id];
  const o = buildLiveOffer({ message: "Could I send Allen, Strange and Washington for Loveland?", players, identities, myRosterId: 1, valueOf });
  check("reads my three as sent and Loveland as received", !!o && o.send.length === 3 && o.receive[0]?.name === "Colston Loveland");
  check("totals 28 sent, 42.6 received", o?.send_value === 28 && o?.receive_value === 42.6, `${o?.send_value} ${o?.receive_value}`);
  check("favors the user", o?.favors === "you");
  check("direction sentence says he receives more", !!o?.line.includes("receive") && !!o?.line.includes("more"), o?.line);
  const flipped = buildLiveOffer({ message: "Chris offered me Loveland for Allen, Strange and Washington", players, identities, myRosterId: 1, valueOf });
  check("the same deal said the other way round reads the same sides", flipped?.send_value === 28 && flipped?.receive_value === 42.6);
  check("no trade words, no block", buildLiveOffer({ message: "How is Loveland doing?", players, identities, myRosterId: 1, valueOf }) === null);
  check("a surname two players share is left out", buildLiveOffer({ message: "Send Williams for Loveland", players, identities, myRosterId: 1, valueOf }) === null);
  check(
    "a lowercase word that is a surname is not a player (r015: 'young talent')",
    buildLiveOffer({ message: "we get that and young talent for woody marks", players: [...players, { player_id: "y", name: "Bryce Young", roster_id: 7 }, { player_id: "w", name: "Woody Marks", roster_id: 1 }], identities, myRosterId: 1, valueOf: () => 10 }) === null,
  );
  const pick = buildLiveOffer({ message: "Allen and Strange for their 2027 1st and Loveland", players, identities, myRosterId: 1, valueOf });
  check("a named pick marks the offer incomplete", pick?.picks_named === true && pick.complete === false);

  console.log("\n2. Post-model direction check");
  const bad = findOfferDirectionIssue("This is lopsided in his favor. Pass.", o);
  check("flags 'lopsided in his favor' when the user receives more", bad?.said === "favors_them");
  check("flags the counterparty named as the winner", findOfferDirectionIssue("The deal is in Tight Cheeks Shop (chris)'s favor.", o)?.said === "favors_them");
  check("passes the right direction", findOfferDirectionIssue("You receive 52% more than you send. Take it.", o) === null);
  check("correction names both totals", offerDirectionCorrection(bad).includes("28") && offerDirectionCorrection(bad).includes("42.6"));
  const even = buildLiveOffer({ message: "Send Strange for Javonte Williams", players: players.map((p) => (p.player_id === "e" ? { ...p, roster_id: 7 } : p)), identities, myRosterId: 1, valueOf: (id) => (id === "e" ? 9.5 : vals[id]) });
  check("an even deal described either way is left alone", even?.favors === "even" && findOfferDirectionIssue("It's in his favor slightly.", even) === null);
  check("an incomplete offer never fires", findOfferDirectionIssue("lopsided in his favor", pick) === null);

  console.log("\n3. r019 on the real-league snapshot (Dynasty Disasters)");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const built = await buildCoachPrompt({
    leagueId: DYNASTY_DISASTERS,
    username: "izzydabomb",
    message: R019,
    activePlays: [],
    companionBeat: null,
    userId: "anonymous-dev",
  }).finally(() => Object.assign(console, quiet));
  check("Coach prompt built", built.ok);
  if (!built.ok) throw new Error("prompt failed");
  const lo = built.liveOffer;
  check("a live offer was read", !!lo);
  if (lo) {
    const sent = lo.send.map((p) => p.name).join(", ");
    check("the user sends Allen, Strange and Washington", lo.send.length === 3 && /Allen/.test(sent) && /Strange/.test(sent) && /Washington/.test(sent), sent);
    check("the user receives Loveland", lo.receive.length === 1 && lo.receive[0].name === "Colston Loveland", lo.receive.map((p) => p.name).join(", "));
    check("every piece is priced", lo.complete, JSON.stringify([...lo.send, ...lo.receive]));
    check("the user receives more by the engine's values", lo.favors === "you", `${lo.send_value} vs ${lo.receive_value}`);
    check("the offer is read after the reply only: no block reaches the model", !built.guards.includes("[LIVE OFFER]") && !built.system.includes("[LIVE OFFER]"));
    check("the r019 reply's opening line is caught", findOfferDirectionIssue("This deal is lopsided in Chris's favor.", lo)?.said === "favors_them" || findOfferDirectionIssue("This is lopsided in his favor.", lo)?.said === "favors_them");
    const pricing = (built.contextPayload as { pricing?: { player_values?: Record<string, { value: number }> } }).pricing?.player_values ?? {};
    const lovId = built.rosteredPlayers.find((p) => p.name === "Colston Loveland")?.player_id;
    check("the offer's Loveland value is the pricing block's", !!lovId && Math.abs((pricing[lovId]?.value ?? -1) - lo.receive[0].value!) < 0.051, `${lovId && pricing[lovId]?.value} vs ${lo.receive[0].value}`);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
