/**
 * Coach never opens with a stock framing line.
 *
 * The case (Isaiah, 2026-12-10, again 2026-12-14): Coach said "the question
 * behind the question" "literally every time I prompt it. It's annoying and
 * causing distrust." Root cause: the system prompt REQUIRED it. Its rule
 * "What the user is really asking" told Coach to lead every reply with one
 * sentence naming the underlying question and offered "the question behind
 * the question is X" as the sample wording.
 *
 * Guards: (1) the shipped prompt no longer asks for a framing line and bans
 * them by name; (2) the route strips any that slip through
 * (stripStockFraming, logs [coach:stock-opener]); (3) the eval harness and
 * probe score the same stripped reply.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-stock-opener.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { isStockFraming, stripStockFraming } from "../src/lib/coach/reply-hygiene";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";

// Isaiah's real questions from this month (coach-quality test set r015, the
// Stroud offer, a lineup check) with replies in the shape he reported.
const CASES: Array<{ q: string; reply: string; keep: string }> = [
  {
    q: "Sweat91 just put his 2028 1st pick on the block. Im thinking we get that and young talent for woody marks maybe",
    reply:
      "The question behind the question: is Woody Marks worth more to a contender than to you right now? He is. Montgomery is on IR, so Marks is Houston's lead back.\n\nAsk for the 2028 1st plus a young WR.",
    keep: "Is Woody Marks worth more to a contender than to you right now? He is. Montgomery is on IR, so Marks is Houston's lead back.",
  },
  {
    q: "Chris wants Stroud. What should I ask for?",
    reply:
      "You're really asking whether Stroud is worth more to Chris than to you. Yes: Chris holds your 2027 1st, so every loss you take helps him.\n\nAsk for his 2028 1st and a starter.",
    keep: "Is Stroud worth more to Chris than to you? Yes: Chris holds your 2027 1st, so every loss you take helps him.",
  },
  {
    q: "Should I start Barkley over Cameron?",
    reply: "Underneath, you're asking whether to trust the projection. Start Barkley: 10.8 points expected to 8.4.",
    keep: "Start Barkley: 10.8 points expected to 8.4.",
  },
  {
    q: "Who should I drop?",
    reply: "Great question. Drop Tez Johnson. He has not scored in four weeks.",
    keep: "Drop Tez Johnson.",
  },
  {
    q: "Is this trade fair?",
    reply: "**The real question is** whether you are contending. You are not, so sell.",
    keep: "Are you contending? You are not, so sell.",
  },
];

async function main() {
  console.log("1. Framing lines come out, the answer stays");
  for (const c of CASES) {
    const out = stripStockFraming(c.reply);
    check(`"${c.q.slice(0, 40)}..." loses its framing line`, out.removed.length === 1 && !/behind the question|really asking|underneath|great question|real question/i.test(out.text), out.text.slice(0, 90));
    check("  and keeps the answer", out.text.includes(c.keep), out.text.slice(0, 90));
  }

  console.log("\n2. Plain answers are never touched");
  const plain = [
    "Decline. Trades closed after week 12, so nothing moves until the offseason.",
    "Chris holds your 2027 1st, so he gains every time you lose.",
    "The question is not whether Marks is good; it is whether a contender pays more. They do.",
    "You asked for Barkley's projection: 10.8 points.",
    "Here's the math: 22 for the 2028 1st, 16 for the 2027 2nd.",
    "Both are fine starts.",
    // QA on #662 (2026-12-14): the old splitter cut "10.3" at the decimal and
    // "You asked about ..." deleted a real answer.
    "Start Barkley. He projects 10.3 points to Cameron's 8.4.",
    "You asked about Barkley at 10.3 points: start him.",
    "You asked about Pollard too: hold him.",
    "Great question, and the answer is no: Chris holds your 1st.",
    "C.J. Stroud is on Chris's roster now. LeQuint Allen Jr. (3.9) stays in the offer.",
    // design-qa round 1 on #662, verbatim must-not-change replies
    "Start Barkley. The real question is whether Barkley's 10.3 points beat Cameron's 8.5, and they do. Check his status at 10:30 AM CT.",
    "Here's both offers in 12 Man.: Taylor for Nabers, or Taylor plus a 2nd for Chase.",
    "Sell Taylor. You asked about Pollard too: hold him, he has 4 of 21 value points to lose.",
    "In 777. you are 6-8 and out. Sell Henry before the offseason.",
    "Start Brian Thomas Jr. at FLEX. Marvin Harrison Jr. sits.",
  ];
  for (const p of plain) {
    const out = stripStockFraming(p);
    check(`unchanged: "${p.slice(0, 50)}"`, out.text === p && out.removed.length === 0, out.text);
  }
  const mixed = "The question behind the question is timing. Barkley projects 10.3 points; start him.\n\nYou asked about Pollard too: hold him.";
  const mixedOut = stripStockFraming(mixed);
  check("QA case: only the framing sentence goes, 10.3 and the Pollard answer stay", mixedOut.removed.length === 1 && mixedOut.text === "Barkley projects 10.3 points; start him.\n\nYou asked about Pollard too: hold him.", JSON.stringify(mixedOut));
  check("a framing sentence with a number is left alone", !isStockFraming("The real question is whether 10.3 points beats 8.4."));
  check("a reply that is only a framing line is returned as is (never empty)", stripStockFraming("The question behind the question is timing.").text.length > 0);
  // design-qa on #792: cutting the frame must never leave a bare answer with no subject.
  for (const [inp, out] of [
    ["You're really asking whether Stroud is worth more to Chris than to you. Yes: Chris holds your 2027 1st, so every loss you take helps him.", "Is Stroud worth more to Chris than to you? Yes: Chris holds your 2027 1st, so every loss you take helps him."],
    ["**The real question is** whether you are contending. You are not, so sell.", "Are you contending? You are not, so sell."],
  ] as const) {
    check(`orphaned answer keeps its question: "${out.slice(0, 40)}"`, stripStockFraming(inp).text === out, stripStockFraming(inp).text);
  }
  const noForm = "Underneath, you're asking whether to sell now. No: hold until the offseason.";
  const noFormOut = stripStockFraming(noForm);
  check("no clean question form: reply left as written, still logged", noFormOut.text === noForm && noFormOut.removed.length === 1, JSON.stringify(noFormOut));
  check("no reply opens with a bare answer after the strip", CASES.every((c) => !/^[*_\s]*(?:yes|no|you are not|he is)\b/i.test(stripStockFraming(c.reply).text) || /^He is/.test(c.keep)));
  check("isStockFraming on the reported phrase", isStockFraming("The question behind the question is whether you need a QB."));

  console.log("\n3. The shipped prompt no longer asks for it");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const built = await buildCoachPrompt({
    leagueId: DYNASTY_DISASTERS,
    username: "izzydabomb",
    message: CASES[0].q,
    activePlays: [],
    companionBeat: null,
    userId: "anonymous-dev",
  }).finally(() => Object.assign(console, quiet));
  check("Coach prompt built on Dynasty Disasters", built.ok);
  if (!built.ok) throw new Error("prompt failed");
  check("no rule telling Coach to lead with the underlying question", !/lead the response with one short sentence that names it/i.test(built.system));
  check("no sample wording that teaches the phrase", !/Vary the framing/i.test(built.system) && !/Here's both\."/.test(built.system));
  check("the prompt bans framing lines by name", /Answer first, no framing line/.test(built.system) && built.system.includes("the question behind the question"));

  console.log("\n4. Every path that shows or scores a reply strips them");
  const route = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
  check("route strips and logs [coach:stock-opener]", route.includes("stripStockFraming(") && route.includes("[coach:stock-opener]"));
  for (const f of ["scripts/coach-eval.ts", "scripts/coach-probe.ts"]) {
    check(`${f} scores the stripped reply`, readFileSync(f, "utf8").includes("stripStockFraming("));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
