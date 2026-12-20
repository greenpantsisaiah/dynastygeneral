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
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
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
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap, { sleeperWeeks: "stats-only" });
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
  // The "would start over" read blends league rows with Sleeper weekly stats: one scale, the league's own scoring
  // (leagueStatPoints), never a default points field (Isaiah, 777., 2026-12-20; design-qa follow-up on #950).
  const scoringSeen: unknown[] = [];
  await loadOfferValues(ctx, { you_send: ["2027 3rd"], you_receive: ["Malachi Fields"] }, { fetchWeekPoints: async (_s, _w, sc) => { scoringSeen.push(sc); return new Map(); } });
  const leagueScoring = (snap.leagues as unknown as Array<{ league: { league_id: string; scoring_settings: Record<string, unknown> } }>).find((l) => l.league.league_id === TWELVE_MAN)!.league.scoring_settings;
  check("recent points read Sleeper stats in the league's own scoring_settings", scoringSeen.length > 0 && scoringSeen.every((sc) => JSON.stringify(sc) === JSON.stringify(leagueScoring)), `${scoringSeen.length} weeks`);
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
  check("the gambler is rebuilt, not invented", fixed.analysts?.[2].line !== verdict.analysts?.[2].line && !!fixed.analysts?.[2].line.includes("is in his rookie season"), fixed.analysts?.[2].line);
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

  console.log("\n4. Incoming-offer wording, voices without a copied stance (design-qa on #686)");
  const { offerFairness } = await import("../src/lib/strategy/verdict/ask");
  const { analystHeader } = await import("../src/lib/engine/analyst-header");
  const { templateTake, lineupReadLine, gamblerLine } = await import("../src/lib/engine/analyst-templates");
  check("incoming offer the user wins: +36% reads as receiving more", offerFairness(11, 15, "incoming") === "you receive 36% more than you send by the engine's trade values", offerFairness(11, 15, "incoming"));
  check("incoming offer the user loses: reads as receiving less, no counter", offerFairness(15, 11, "incoming") === "you receive 27% less than you send by the engine's trade values", offerFairness(15, 11, "incoming"));
  check("incoming about even inside 5%", offerFairness(100, 103, "incoming").startsWith("about even"));
  check("outgoing wording is unchanged", offerFairness(11, 15) === "27% under his value, so expect a counter");
  const win = priceOffer({ send: ["2027 3rd"], receive: ["Malachi Fields"], players: new Map([["malachi fields", [{ id: "1", name: "Malachi Fields", position: "WR", age: 23, yearsExp: 0 }]]]), playerValue: () => 15, pickValue: () => 11, bandPct: 15, now: NOW });
  const winBlock = renderOfferValues(win);
  const mb = templateTake("moneyball", win).line;
  check("the Moneyballer never says expect a counter on an offer the user wins", !/expect a counter/.test(mb) && mb.includes("receive 36% more"), mb);
  check("the prompt block has no second fairness line", !winBlock.includes("Trade desk wording") && winBlock.includes("+36%"));
  const lose = priceOffer({ send: ["2027 3rd"], receive: ["Malachi Fields"], players: new Map([["malachi fields", [{ id: "1", name: "Malachi Fields", position: "WR", age: 23, yearsExp: 0 }]]]), playerValue: () => 11, pickValue: () => 15, bandPct: 15, now: NOW });
  check("an incoming offer the user loses reads as less, matching the block's -27%", templateTake("moneyball", lose).line.includes("receive 27% less") && renderOfferValues(lose).includes("-27%"));
  check("the rebuilt Moneyballer line passes the number check", tradeGroundingIssues({ ...verdict, analysts: [templateTake("moneyball", lose)] } as Out, renderOfferValues(lose), lose, renderOfferValues(lose)).filter((i) => i.field.startsWith("analysts")).length === 0);

  const rebuilt = [templateTake("moneyball", lose), templateTake("strategist", win), templateTake("gambler", win)];
  check("rebuilt Strategist and Gambler carry no stance", rebuilt[1].stance === undefined && rebuilt[2].stance === undefined);
  check("two rebuilt voices: the header does not claim all three agree", !/All three|Both/.test(analystHeader(rebuilt) ?? ""), analystHeader(rebuilt) ?? "null");
  check("a single stanced voice is not called agreement", analystHeader(rebuilt) === "One analyst gives a call: counter.");
  const model = (v: "moneyball" | "strategist" | "gambler", stance: "accept" | "counter") => ({ voice: v, stance, line: "x line" });
  check("three model voices that agree still read All three", analystHeader([model("moneyball", "accept"), model("strategist", "accept"), model("gambler", "accept")] as never) === "All three say take it.");
  check("a split still reads as a split", analystHeader([model("moneyball", "accept"), model("strategist", "counter"), model("gambler", "accept")] as never) === "They split: 2 take it, 1 counter.");
  // Repair path: the verdict says accept, two voices fail; the rebuilt ones must not echo it.
  const twoBad = { ...verdict, analysts: (verdict.analysts ?? []).map((a, i) => (i > 0 ? { ...a, line: "They are undervaluing him and it is 99 points." } : a)) } as Out;
  console.error = () => {};
  const fixedTwo = repairVerdict(twoBad, tradeGroundingIssues(twoBad, block, o, block), o);
  Object.assign(console, quiet);
  check("repair leaves no copied stance", fixedTwo.analysts?.slice(1).every((a) => a.stance === undefined) === true);
  check("repair header does not say All three", !/All three/.test(analystHeader(fixedTwo.analysts ?? []) ?? ""));

  // Strategist reads the lineup.
  const slot = (slotName: string, name: string, pos: string, value: number) => ({ slot: slotName, name, pos, value });
  const lineup = { source: "lineup" as const, slots: [slot("WR", "Jayden Higgins", "WR", 30), slot("WR", "Sam Smith", "WR", 25), slot("FLEX", "Bo Jones", "RB", 8), slot("RB", "Ray Back", "RB", 40)] };
  const behind = { ...lose, lineup: { ...lineup, slots: lineup.slots.map((x) => ({ ...x, value: (x.value ?? 0) + 30 })) } };
  const bl = lineupReadLine(behind) ?? "null";
  check("Strategist: no points data, a value comparison said plainly with the numbers", bl.includes("is valued below Bo Jones, your weakest FLEX starter, by trade value (11 vs 38)") && !/start over|take|bench|spot/i.test(bl), bl);
  const starts = { ...win, lineup };
  const sl = lineupReadLine(starts) ?? "null";
  check("Strategist: no points data, higher value reads outvalues, never a lineup verb", sl.includes("outvalues Bo Jones, your weakest FLEX starter, by trade value (15 vs 8)") && !/take|start over|spot/i.test(sl), sl);
  check("Strategist: no homework line", !/check the swap|before you sign/i.test(sl));
  const swap = priceOffer({ send: ["Sam Smith"], receive: ["Malachi Fields"], players: new Map([["malachi fields", [{ id: "1", name: "Malachi Fields", position: "WR", age: 23, yearsExp: 0 }]], ["sam smith", [{ id: "2", name: "Sam Smith", position: "WR", age: 25, yearsExp: 3 }]]]), playerValue: (id) => (id === "1" ? 20 : 25), pickValue: () => undefined, bandPct: 15, now: NOW, lineup });
  check("Strategist: a sent starter's slot is the one filled", lineupReadLine(swap) === "Malachi Fields takes the WR spot Sam Smith leaves.", lineupReadLine(swap) ?? "null");
  check("Strategist: no lineup loaded is said plainly", templateTake("strategist", win).line.startsWith("Your lineup is not loaded"));
  check("the rebuilt Strategist passes the full check", tradeGroundingIssues({ ...verdict, analysts: [templateTake("strategist", starts)] } as Out, renderOfferValues(starts), starts, renderOfferValues(starts)).filter((i) => i.field.startsWith("analysts")).length === 0);

  // Trade value and points disagree: the line follows points and never names a slot taker (design-qa on #686, #332 class).
  const disagree = { ...win, receive: win.receive.map((p) => ({ ...p, value: 40, perGame: 6, recentWeeks: 4 })), lineup: { ...lineup, slots: lineup.slots.map((x) => (x.name === "Bo Jones" ? { ...x, value: 8, perGame: 14, recentWeeks: 4 } : x)) } };
  const dl = lineupReadLine(disagree) ?? "null";
  check("Strategist: high value, low points prints both averages, no slot verb or value claim", dl === "Malachi Fields averaged 6.0 points a game over his last 4 games; Bo Jones averaged 14.0 over 4 games, your weakest FLEX starter." && !/outvalues|take|trade value/.test(dl), dl);
  const { swapEdge, shrinkPpg } = await import("../src/lib/email/game-day/lineup");
  const edge = swapEdge({ pos: "RB", ppg: shrinkPpg("RB", 4, 14) }, { pos: "WR", ppg: shrinkPpg("WR", 4, 6) });
  check("the line agrees with the lineup canonical: the lower-scoring player does not clear the swap bar and the line names no swap", edge?.clears === false && !/start over|take/.test(dl), JSON.stringify(edge));
  check("a higher-scoring incoming player: the line prints his higher average first, still no verb", (lineupReadLine({ ...disagree, receive: disagree.receive.map((p) => ({ ...p, value: 5, perGame: 24, recentWeeks: 4 })) }) ?? "").startsWith("Malachi Fields averaged 24.0 points a game"));
  check("the points line passes the full check against the block", tradeGroundingIssues({ ...verdict, analysts: [templateTake("strategist", disagree)] } as Out, renderOfferValues(disagree), disagree, renderOfferValues(disagree)).filter((i) => i.field.startsWith("analysts")).length === 0, renderOfferValues(disagree).split("\n").slice(-6).join(" | "));
  const live2 = lineupReadLine(live);
  console.log(`    real 12 Man. Strategist line: ${live2}`);
  console.log(`    Fields: ${fields.perGame} over ${fields.recentWeeks} games; slots: ${JSON.stringify(live.lineup?.slots.map((x) => [x.name, x.perGame, x.recentWeeks]))}`);
  const hill = live.lineup?.slots.find((x) => x.name === "Justice Hill");
  check("real 12 Man.: Fields has 10.5 points a game over 4 games (league rows plus Sleeper weekly stats)", fields.perGame != null && Math.abs(fields.perGame - 10.5) < 0.1 && fields.recentWeeks === 4, JSON.stringify(fields));
  check("real 12 Man.: Hill carries his own game count (3 games, not the 4 weeks read), 13.6 a game", !!hill && hill.recentWeeks === 3 && hill.perGame != null && Math.abs(hill.perGame - 13.6) < 0.1, JSON.stringify(hill));
  check("real 12 Man.: the line prints each player's own window", (live2 ?? "").startsWith("Malachi Fields averaged 10.5 points a game over his last 4 games; Justice Hill averaged 13.6 over 3 games"), live2 ?? "null");
  const { gamesWindow } = await import("../src/lib/engine/offer-values");
  check("a one-game sample is said as one game", gamesWindow(1) === "in 1 game" && gamesWindow(4) === "over his last 4 games");
  const oneGame = { ...live, lineup: { ...live.lineup!, slots: live.lineup!.slots.map((x) => (x.name === "Justice Hill" ? { ...x, perGame: 14.5, recentWeeks: 1 } : x)) } };
  check("a one-game lineup player reads 'in 1 game'", (lineupReadLine(oneGame) ?? "").includes("Justice Hill averaged 14.5 in 1 game"), lineupReadLine(oneGame) ?? "null");
  check("real 12 Man.: the line never uses value for a slot claim", !/would take|would sit/.test(live2 ?? ""));

  // Gambler: one short read.
  const g = gamblerLine(o);
  check("Gambler: no colon-joined list, under 24 words", !g.includes(":") && g.split(/\s+/).length <= 24, `${g.split(/\s+/).length} words: ${g}`);
  check("Gambler: a first-year player is in his rookie season, not 0 seasons played", gamblerLine({ ...o, send: [] }) === "Malachi Fields is in his rookie season." && !/0 NFL seasons/.test(gamblerLine(o)), gamblerLine(o));
  check("Gambler: one fact is under 12 words", gamblerLine({ ...o, send: [] }).split(/\s+/).length <= 12, gamblerLine({ ...o, send: [] }));

  console.log("\n5. Unpriced offer, no sender: the opponent read resets");
  const invented = { ...verdict, opponent_read: "The manager is dumping a rookie." } as Out;
  const unpricedIssues = tradeGroundingIssues(invented, "ctx", null, "", null);
  check("an invented motive is caught with no priced offer", unpricedIssues.some((i) => i.field === "opponent_read" && (i.claims?.length ?? 0) > 0), JSON.stringify(unpricedIssues));
  console.error = () => {};
  const reset = repairVerdict(invented, unpricedIssues, null, null);
  Object.assign(console, quiet);
  check("repairVerdict resets it to NO_OFFERER_READ", reset.opponent_read === NO_OFFERER_READ);
  check("a named sender allows the read on an unpriced offer", tradeGroundingIssues(invented, "ctx", null, "", "Sam").every((i) => i.field !== "opponent_read"));
  check("a named sender keeps the read", repairVerdict(invented, tradeGroundingIssues(invented, "ctx", null, "", "Sam"), null, "Sam").opponent_read === invented.opponent_read);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
