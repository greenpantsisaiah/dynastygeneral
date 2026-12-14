/**
 * Trade check: claims the number check cannot see (#269) and the analysts
 * row that must never vanish (#268).
 *
 * The case (2026-11-28, 12 Man., izzydabomb): send a 2027 3rd, receive
 * Malachi Fields, "Who's offering" blank. The verdict said "two years away",
 * "a late 3rd in 2027", "Fields is an established name" and "the manager
 * sending Fields is undervaluing him". None has a new digit, so the number
 * check passed all of it, and when one analyst did invent a number the whole
 * three-analyst row was set to null.
 *
 * Runs on the committed real-league snapshot (offer facts come from the live
 * builders). Pinned to a clock of 2026-12-14 so months-away is stable.
 *
 *   npx tsx --tsconfig tsconfig.json evals/trade-check-claims.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const TWELVE_MAN = "1360709342365519872";
const NOW = new Date("2026-12-14T15:00:00Z");

async function main() {
  // No database in the replay: signal reads fail soft (empty maps), as in the Coach evals.
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= "replay";
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { assembleContext } = await import("../src/lib/engine/context");
  const { loadOfferValues } = await import("../src/lib/engine/offer-pricing");
  const ctx = await assembleContext({ leagueId: TWELVE_MAN, sleeperUsername: "izzydabomb" }).finally(() => Object.assign(console, quiet));
  const { priceOffer, renderOfferValues } = await import("../src/lib/engine/offer-values");
  const { checkOfferFacts } = await import("../src/lib/engine/offer-claims");
  const { groundingFeedback } = await import("../src/lib/engine/grounding");
  const { tradeGroundingIssues, repairVerdict, NO_OFFERER_READ } = await import("../src/lib/engine/decisions");
  type Out = Parameters<typeof tradeGroundingIssues>[0];

  console.log("1. Offer facts on the real 12 Man. league");
  // loadOfferValues reads today's clock; re-price with the pinned clock from the same pieces.
  const live = await loadOfferValues(ctx, { you_send: ["2027 3rd"], you_receive: ["Malachi Fields"] });
  const pick = live.send[0];
  const fields = live.receive[0];
  check("the 2027 3rd is priced with pick facts", pick.kind === "pick" && !!pick.pick && pick.pick.slotKnown === false, JSON.stringify(pick));
  check("Fields is priced with years_exp 0 from Sleeper", fields.kind === "player" && fields.yearsExp === 0, JSON.stringify(fields));
  check("offerer is not given", live.offerer === null);
  // Pin the clock without touching the pricing: same pieces, fixed date.
  const o = priceOffer({
    send: ["2027 3rd"],
    receive: ["Malachi Fields"],
    players: new Map([["malachi fields", [{ id: "13285", name: "Malachi Fields", position: "WR", age: 23, yearsExp: 0 }]]]),
    playerValue: () => live.receive[0].value ?? 20,
    pickValue: () => live.send[0].value ?? 10,
    bandPct: ctx.pricing.fairness_band_pct,
    offerer: null,
    now: NOW,
  });
  const block = renderOfferValues(o);
  console.log(block.split("\n").map((l) => `    ${l}`).join("\n"));
  check("block says slot unknown, priced as the average 3rd", block.includes("slot unknown, priced as the average 3rd"));
  check("block says the rookie draft is about 4 months away", block.includes("about 4 months away"), String(o.send[0].pick?.monthsAway));
  check("block says Fields is a rookie with 0 seasons", block.includes("rookie, 0 NFL seasons played"));
  check("block says the offerer is NOT GIVEN", block.includes("NOT GIVEN"));
  check("a named offerer flips the line", renderOfferValues({ ...o, offerer: "Sam" }).includes("Offer sent by: Sam."));

  console.log("\n2. The #269 false claims");
  const claim = (text: string) => checkOfferFacts([{ field: "f", text }], o);
  check('"two years away" about a 2027 pick is caught', claim("With a 2027 3rd this one is two years away.").length === 1);
  check('"a two-year wait" is caught', claim("A two-year wait for a 3rd in 2027 is too long.").length === 1);
  check('"a late 3rd in 2027" is caught (slot unknown)', claim("You give up a late 3rd in 2027.").length === 1);
  check('"early" and "mid" are caught too', claim("An early 3rd is a fine price.").length === 1 && claim("A mid 3rd pick.").length === 1);
  check('"established" on a rookie is caught', claim("Fields is an established name who has a known floor.").length === 1);
  check("a motive with no offerer is caught", claim("The manager sending Fields is undervaluing Fields.").length === 1);
  check('"they want to dump" with no offerer is caught', claim("They want to dump a rookie before the draft.").length === 1);
  check('"4 months away" passes', claim("The 2027 3rd is about 4 months from its rookie draft, so it is 4 months away.").length === 0);
  check('"late April" about the date is not a slot claim', claim("The 3rd pays off after the NFL Draft in late April.").length === 0);
  check("plain true claims pass", claim("Fields is a rookie and the 3rd's slot is unknown, so it is priced as the average 3rd.").length === 0);
  check("a named offerer allows a motive", checkOfferFacts([{ field: "f", text: "The manager sending Fields is undervaluing Fields." }], { ...o, offerer: "Sam" }).length === 0);
  check('"late" on a pick whose slot the user gave passes', checkOfferFacts([{ field: "f", text: "A late 3rd." }], { ...o, send: [{ ...o.send[0], pick: { ...o.send[0].pick!, slotKnown: true } }] }).length === 0);
  check("feedback names the claim", groundingFeedback(claim("This one is two years away."))[0] !== undefined && groundingFeedback(claim("This one is two years away.")).includes("2 years away"));

  console.log("\n3. The #268 row: one bad voice never removes the row");
  const verdict = {
    action: "accept" as const,
    analysts: [
      { voice: "moneyball" as const, stance: "accept" as const, line: `You receive ${o.receive_total} for ${o.send_total}.` },
      { voice: "strategist" as const, stance: "accept" as const, line: "Fields fills a WR slot." },
      { voice: "gambler" as const, stance: "accept" as const, line: "Fields is an established name; the pick is a late 3rd, two years away, worth 57-65." },
    ],
    recommendation: "Accept.",
    reasoning: ["The price is fair on the block.", "The sender is undervaluing Fields.", "Rookies carry bust risk."],
    strategy_fit: "on_strategy" as const,
    opportunity_cost: "Lose a 3rd.",
    opponent_read: "The manager is dumping a rookie.",
    leverage: "moderate" as const,
    walk_away_floor: "Their 2027 3rd.",
  } as unknown as Out;
  const issues = tradeGroundingIssues(verdict, block, o, block);
  const voices = issues.filter((i) => i.field.startsWith("analysts")).map((i) => i.field);
  check("only the gambler fails among the analysts", voices.length === 1 && voices[0] === "analysts[2] gambler", voices.join(", "));
  check("the gambler issue has both a number and claims", (issues.find((i) => i.field.startsWith("analysts"))?.claims?.length ?? 0) >= 3 && issues.find((i) => i.field.startsWith("analysts"))?.numbers.includes(57) === true);
  check("the bullet and opponent read fail the claim check", issues.some((i) => i.field === "reasoning[1]") && issues.some((i) => i.field === "opponent_read"));
  console.error = () => {};
  const logged: string[] = [];
  console.error = (...a: unknown[]) => void logged.push(String(a[0]));
  const fixed = repairVerdict(verdict, issues, o);
  Object.assign(console, quiet);
  check("still three analysts, in order", fixed.analysts?.length === 3 && fixed.analysts.map((a) => a.voice).join() === "moneyball,strategist,gambler", fixed.analysts?.map((a) => a.voice).join());
  check("the two good voices are kept word for word", fixed.analysts?.[0].line === verdict.analysts?.[0].line && fixed.analysts?.[1].line === verdict.analysts?.[1].line);
  check("the gambler is rebuilt, not invented", fixed.analysts?.[2].line !== verdict.analysts?.[2].line && !!fixed.analysts?.[2].line.includes("rookie, 0 NFL seasons played"), fixed.analysts?.[2].line);
  check("the rebuilt voice passes the full check", tradeGroundingIssues(fixed, block, o, block).filter((i) => i.field.startsWith("analysts")).length === 0, JSON.stringify(tradeGroundingIssues(fixed, block, o, block).filter((i) => i.field.startsWith("analysts"))));
  check("the false bullet is dropped, two remain", fixed.reasoning.length === 2 && !fixed.reasoning.some((r) => /undervaluing/.test(r)));
  check("the opponent read becomes the no-read line", fixed.opponent_read === NO_OFFERER_READ);
  check("each drop logs a tag (an incident opens)", logged.includes("[trade:analyst-rebuilt]") && logged.includes("[trade:reasoning-claim-dropped]") && logged.includes("[trade:opponent-read-reset]"), logged.join(","));
  // Every voice failing still leaves three.
  const allBad = { ...verdict, analysts: (verdict.analysts ?? []).map((a) => ({ ...a, line: "They are undervaluing him and it is 99 points." })) } as Out;
  console.error = () => {};
  const fixedAll = repairVerdict(allBad, tradeGroundingIssues(allBad, block, o, block), o);
  Object.assign(console, quiet);
  check("all three failing still render three rebuilt voices", fixedAll.analysts?.length === 3);
  check("rebuilt voices carry the priced gap", !!fixedAll.analysts?.[0].line.includes(String(o.send_total)));
  check("no offer: a failing voice is dropped, the others stay", (() => {
    console.error = () => {};
    const r = repairVerdict(verdict, issues, null);
    Object.assign(console, quiet);
    return r.analysts?.length === 2;
  })());
  check("a clean verdict is returned untouched", repairVerdict(verdict, [], o) === verdict);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
