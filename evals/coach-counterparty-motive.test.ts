/**
 * Coach models the other side of a trade: who holds the user's own picks,
 * and what they gain when the user loses.
 *
 * The case (2026-12-11, Isaiah, Dynasty Disasters): Chris (Tight Cheeks Shop,
 * roster 9) holds Isaiah's own 2027 1st. Isaiah is winless, so that pick
 * projects to 1.01. Chris wanted C.J. Stroud so Isaiah would score less and
 * the pick would land higher, and Isaiah said so. Coach still told him to ask
 * Chris for the 2027 1st back.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-counterparty-motive.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { findOwnPickAsks, ownPickAskCorrection, roundsYouHold, slotTier, yourPicksHeldByOthers, type HolderStake } from "../src/lib/players/pick-stakes";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";
const ISAIAH = 7;
const CHRIS = 9;
const QUESTION =
  "Chris wants Stroud. He holds my 2027 1st and wants it to be more valuable by me not scoring the next two weeks. What should I ask for?";

async function main() {
  console.log("1. Pure helpers");
  check("slot 1 of 12 is early", slotTier({ lo: 1, hi: 1 }, 12) === "early");
  check("slot 6 of 12 is mid", slotTier({ lo: 6, hi: 6 }, 12) === "mid");
  check("slot 11 or 12 of 12 is late", slotTier({ lo: 11, hi: 12 }, 12) === "late");

  const rosters = Array.from({ length: 12 }, (_, i) => ({ roster_id: i + 1, wins: i === 6 ? 0 : 6, losses: i === 6 ? 12 : 6, ties: 0 }));
  const stakes = yourPicksHeldByOthers({
    myRosterId: ISAIAH,
    rosters,
    tradedPicks: [{ season: "2027", round: 1, original_owner: ISAIAH, current_owner: CHRIS }],
    season: "2026",
    rounds: 4,
    prices: [
      { pick: "2027 1st (early)", season: "2027", round: 1, tier: "early", value: 40 },
      { pick: "2027 1st (mid)", season: "2027", round: 1, tier: "mid", value: 28 },
      { pick: "2027 1st", season: "2027", round: 1, tier: null, value: 28 },
    ],
  });
  const chris = stakes.get(CHRIS);
  check("only the holder of the user's own pick gets a stake", stakes.size === 1 && !!chris, `${stakes.size}`);
  check("the pick is the 2027 1st at 1.01 by current standings", chris?.picks[0]?.pick === "2027 1st" && chris?.picks[0]?.projected_slot === "1.01", JSON.stringify(chris?.picks[0]));
  check("priced at the early band", chris?.picks[0]?.value_now === 40);
  check("the motive names the gain per loss and says asks come from other assets", !!chris && /early instead of mid is worth about 12/.test(chris.motive) && /other assets/.test(chris.motive), chris?.motive);
  check("the motive has no em dash", !chris?.motive.includes("\u2014"));

  const bad = [
    "Ask Chris for your 2027 1st back plus a 2nd.",
    "Counter by asking for your own 1st back.",
    "The realistic ask: Stroud for Jaxon Smith-Njigba and your 2027 1st.",
    "Get your 1st back and you're set.",
    "Ask Tight Cheeks Shop for your 2027 1st.",
    "Ask Chris for your 1st back.",
    "Ask for your 1st back. He won't trade it easily, so add a 2nd.",
  ];
  for (const r of bad) check(`flags: "${r}"`, findOwnPickAsks(r, stakes).length === 1);
  const good = [
    "Chris holds your 2027 1st, so he gains every time you lose.",
    "Ask for his 2028 1st and a young WR instead.",
    "He wants your 2027 1st to land higher.",
    "Ask Chris for his own 2027 2nd.",
    "Chris will want your 1st, so lead with Pickens.",
    "Offer Stroud and add your 1st to close the gap.",
    "Offer Stroud plus your 2028 1st.",
    "Include your 2027 1st only if he adds Pickens.",
    "Don't ask Chris for your 1st back.",
    "Asking for your 2027 1st back makes no sense; Chris wants it to land at 1.01.",
    "Never ask Chris to return your 1st.",
    "Skip asking for your own 1st back: he will not move it.",
    "Instead of asking for your 2027 1st back, ask for his 2028 1st.",
    // design-qa round 2 on #611: negated inside the frame, and already said
    "Don't ask for your 2027 1st back; Chris won't move it.",
    "Request Loveland, not your 1st back.",
    "Ask for Henderson and a 2nd, not your 1st.",
    "Ask Chris for his 2028 1st, not your 2027 1st.",
    "Asking for your 2027 1st back is tempting. Chris will not give it back: he gains when you lose.",
  ];
  for (const r of good) check(`does not flag: "${r}"`, findOwnPickAsks(r, stakes).length === 0);
  check("flags: \"Get your 2027 first back in the deal.\"", findOwnPickAsks("Get your 2027 first back in the deal.", stakes).length === 1);
  const youHold = roundsYouHold({ myRosterId: ISAIAH, rosterIds: rosters.map((r) => r.roster_id), tradedPicks: [{ season: "2027", round: 1, original_owner: ISAIAH, current_owner: CHRIS }], season: "2026", rounds: 4 });
  check("the user still holds a 1st in a later season", youHold.has(1));
  check("unyeared ask is ambiguous when the user holds another 1st", findOwnPickAsks("Ask Chris for your 1st and a 2nd.", stakes, youHold).length === 0);
  check("unyeared ask flags when the user holds no other 1st", findOwnPickAsks("Ask Chris for your 1st and a 2nd.", stakes, new Set()).length === 1);
  check("\"back\" always flags, even unyeared", findOwnPickAsks("Get your 1st back and you're set.", stakes, youHold).length === 1);
  const corr = ownPickAskCorrection(findOwnPickAsks(bad[0], stakes), () => "Tight Cheeks Shop (chris-stidham)");
  check("correction names the holder and the slot", corr.includes("Tight Cheeks Shop (chris-stidham) holds your 2027 1st (1.01 by current standings)"), corr);
  check("no stakes, no check", findOwnPickAsks(bad[0], new Map<number, HolderStake>()).length === 0);

  console.log("\n2. Isaiah's exact case on the real-league snapshot");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const built = await buildCoachPrompt({
    leagueId: DYNASTY_DISASTERS,
    username: "izzydabomb",
    message: QUESTION,
    activePlays: [],
    companionBeat: null,
    userId: "anonymous-dev",
  }).finally(() => Object.assign(console, quiet));
  check("Coach prompt built", built.ok);
  if (!built.ok) throw new Error("prompt failed");

  type Held = { picks: Array<{ pick: string; projected_slot: string | null; value_now: number | null }>; motive: string };
  const payload = built.contextPayload as {
    me: { record: string };
    opponents: Array<{ roster_id: number; owner: string; holds_your_picks?: Held }>;
  };
  const chrisEntry = payload.opponents.find((o) => o.roster_id === CHRIS);
  const held = chrisEntry?.holds_your_picks;
  check("Chris's entry carries holds_your_picks", !!held, chrisEntry?.owner);
  const p2027 = held?.picks.find((p) => p.pick === "2027 1st");
  check("it is Isaiah's 2027 1st, projected 1.01 (Isaiah is winless)", p2027?.projected_slot === "1.01" && /^0-\d+$/.test(String(payload.me.record)), `${p2027?.projected_slot} ${payload.me.record}`);
  check("the pick carries a price", typeof p2027?.value_now === "number", `${p2027?.value_now}`);
  // Dynasty Disasters drafts by max points (#786), so the motive is a lower-scoring roster, not a loss.
  check("the motive names what moves the pick in this league (max points: a roster that scores less)", /gain when your roster scores less/.test(held?.motive ?? "") && !/gain when you lose/.test(held?.motive ?? ""), held?.motive);
  check("the route's check sees the same stakes", built.pickStakes.has(CHRIS));
  const others = payload.opponents.filter((o) => o.holds_your_picks && o.roster_id !== CHRIS);
  check("every other holds_your_picks entry is a real holder (no empty entries)", others.every((o) => (o.holds_your_picks?.picks.length ?? 0) > 0));
  check(
    "Coach's actual bad line is caught on the live stakes",
    findOwnPickAsks("Ask Chris to send your 2027 1st back with a 2nd for Stroud.", built.pickStakes).length >= 1,
  );

  console.log("\n3. The rule Coach reads");
  check("system prompt has 'Model the other side' and names holds_your_picks", built.system.includes("Model the other side") && built.system.includes("opponents[i].holds_your_picks"));
  check("system prompt forbids asking the holder for the pick back", built.system.includes("Never tell the user to ask that manager for\nthat pick back") || /never tell the user to ask that manager for\s+that pick back/i.test(built.system));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
