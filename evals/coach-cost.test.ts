/**
 * Coach cost controls (2026-11-24).
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-cost.test.ts
 *
 * Locks three things:
 *   1. The cached Coach layout keeps the 25k-40k token <current_state>
 *      snapshot in a cache_control system block, NOT in the last user
 *      message, and the last user message still carries the [STATE]
 *      recency pointer (the "7.12 vs 9.12" stale-pick bug class).
 *   2. Spend accounting prices cache reads at 0.1x and cache writes at
 *      1.25x the input rate, so the budget cap and the per-user cost
 *      readout stay honest once caching is on.
 *   3. Per-request data (the [IDENTITY CHECK] fetchedAt timestamp)
 *      rides in the uncached user message, so two requests with the
 *      same league state send byte-identical cached system blocks.
 *   4. Cap windows: free caps bucket by Monday-start UTC week, Pro by
 *      UTC day, and the reset copy matches the window.
 */

import { buildCoachTurn, renderStatePointer } from "../src/lib/coach/turn";
import { costUsd } from "../src/lib/budget";
import { capWindowFor, windowBucket } from "../src/lib/consumption/track";
import { capHitCopy, capWindowCopy, nextMonthResetLabel } from "../src/lib/consumption/window-copy";
import { buildIdentityCheck, managerIdentities } from "../src/lib/coach/league-identity";
import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("Coach cached layout");
const payload = { draft: { my_next_pick_label: "9.12" }, big: "x".repeat(5000) };
const turn = buildCoachTurn({
  system: "SYSTEM",
  contextPayload: payload,
  history: [
    { role: "user", content: "who at 7.12?" },
    { role: "assistant", content: "At 7.12 take A." },
  ],
  guards: "\n\n[GUARD] test guard\n",
  message: "and now?",
  nextPickLabel: "9.12",
  standingCallName: "Player B",
});
check("two system blocks", turn.system.length === 2);
check(
  "both system blocks carry cache_control",
  turn.system.every((b) => b.cache_control?.type === "ephemeral"),
);
check("state lives in system[1]", turn.system[1].text.includes("<current_state>"));
const last = turn.messages[turn.messages.length - 1];
const lastText = typeof last.content === "string" ? last.content : "";
check("last message is the user", last.role === "user");
check("snapshot NOT in last user message", !lastText.includes("<current_state>\n"));
check("pointer names live pick label", lastText.includes("next pick 9.12"));
check("pointer names standing call", lastText.includes("standing call Player B"));
check("guards kept", lastText.includes("[GUARD] test guard"));
check("user message kept last", lastText.endsWith("and now?"));
check("history order kept", turn.messages.length === 3 && turn.messages[1].role === "assistant");
const again = buildCoachTurn({
  system: "SYSTEM",
  contextPayload: payload,
  history: [],
  guards: "",
  message: "next q",
});
check(
  "same state serializes byte-identically (cache prefix stable)",
  again.system[1].text === turn.system[1].text,
);
check(
  "pointer without facts still asserts authority",
  renderStatePointer(null, null).includes("authoritative"),
);

console.log("Spend accounting");
const base = costUsd({ model: "claude-sonnet-4-6", input_tokens: 1_000_000, output_tokens: 0 });
const read = costUsd({ model: "claude-sonnet-4-6", input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 });
const write = costUsd({ model: "claude-sonnet-4-6", input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000 });
check("1M uncached input = $3", Math.abs(base - 3) < 1e-9, base.toFixed(4));
check("1M cache read = $0.30", Math.abs(read - 0.3) < 1e-9, read.toFixed(4));
check("1M cache write = $3.75", Math.abs(write - 3.75) < 1e-9, write.toFixed(4));
const search = costUsd({ model: "claude-sonnet-4-6", input_tokens: 0, output_tokens: 0, web_search_requests: 3 });
check("3 web searches = $0.03", Math.abs(search - 0.03) < 1e-9);

console.log("Cached prefix is stable across requests");
{
  const identities = managerIdentities([
    { roster_id: 1, owner_name: "izzy", manager_name: "izzy", team_name: null, is_me: true },
    { roster_id: 2, owner_name: "KnewJack", manager_name: "KnewJack", team_name: "Mud Crabs", is_me: false },
  ]);
  const players = [{ player_id: "100", name: "Darren Waller", roster_id: 2 }];
  const msg = "KnewJack offered me Darren Waller. Take it?";
  const statePayload = { draft: { my_next_pick_label: "9.12" }, roster: ["a", "b"] };
  const build = (fetchedAt: string) => {
    const idBlock = buildIdentityCheck({ message: msg, identities, players, fetchedAt });
    return {
      idBlock,
      turn: buildCoachTurn({
        system: "SYSTEM",
        contextPayload: statePayload,
        history: [],
        guards: idBlock ? `\n\n${idBlock}\n` : "",
        message: msg,
        nextPickLabel: "9.12",
      }),
    };
  };
  const a = build("2026-11-30T15:00:00.000Z");
  const b = build("2026-11-30T15:04:59.000Z");
  check("identity block fires for the named manager", !!a.idBlock && a.idBlock.includes("[IDENTITY CHECK]"));
  check(
    "cached system blocks byte-identical when only fetchedAt differs",
    JSON.stringify(a.turn.system) === JSON.stringify(b.turn.system),
  );
  check("fetchedAt is not in any system block", !JSON.stringify(a.turn.system).includes("2026-11-30T15:00"));
  const lastA = a.turn.messages[a.turn.messages.length - 1];
  check(
    "fetchedAt rides in the uncached user message",
    typeof lastA.content === "string" && lastA.content.includes("2026-11-30T15:00:00.000Z"),
  );
  // Route wiring: the identity block joins the guards (uncached) and the
  // cached contextPayload never reads the per-request timestamp.
  const route = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
  check("route passes identityBlock through guards", /const guards = `[^`]*\$\{identityBlock\}`/.test(route));
  const payloadStart = route.indexOf("const contextPayload = {");
  const payloadEnd = route.indexOf("\n  };", payloadStart);
  const payloadSrc = route.slice(payloadStart, payloadEnd);
  check(
    "contextPayload carries no per-request timestamp",
    payloadStart > 0 && !/rostersFetchedAt|fetchedAt|new Date\(|Date\.now\(/.test(payloadSrc),
  );
}

console.log("Cap windows");
check("free is weekly", capWindowFor("free") === "week");
check("pro is daily", capWindowFor("pro") === "day");
// 2026-11-24 is a Tuesday; its week starts Monday 2026-11-23.
check("tuesday buckets to monday", windowBucket("week", new Date("2026-11-24T15:00:00Z")) === "w2026-11-23");
check("sunday late buckets to prior monday", windowBucket("week", new Date("2026-11-29T23:59:59Z")) === "w2026-11-23");
check("monday 00:00 starts a new week", windowBucket("week", new Date("2026-11-30T00:00:00Z")) === "w2026-11-30");
check("day bucket is the UTC date", windowBucket("day", new Date("2026-11-24T23:30:00Z")) === "2026-11-24");
check("weekly copy", capWindowCopy("week").reset === "Resets Monday at midnight UTC.");
check("daily copy", capWindowCopy("day").period === "today");
check("header reset has no trailing period", !capWindowCopy("week").resetShort.endsWith("."));

console.log("Cap-hit copy");
{
  const countHit = capHitCopy({ featureLabel: "Coach", window: "week", reason: "count", used: 15, cap: 15 });
  check("count hit label names the window", countHit.label === "Weekly cap reached", countHit.label);
  check("count hit message carries count and reset", countHit.message === "Coach: 15 of 15 used this week. Resets Monday at midnight UTC.", countHit.message);
  check("count hit message does not repeat its label", !countHit.message.includes("cap reached"));
  const now = new Date("2026-11-30T03:00:00Z");
  const spendHit = capHitCopy({ featureLabel: "Coach", window: "week", reason: "spend", used: 4, cap: 15, now });
  check("spend hit never says cap reached", !/cap reached/i.test(spendHit.label + spendHit.message), spendHit.message);
  check("spend hit never prints an under-cap count", !spendHit.message.includes("4/15"));
  check("spend hit names the monthly reset date", spendHit.message.includes("December 1"), spendHit.message);
  check("december rolls to january", nextMonthResetLabel(new Date("2026-12-15T00:00:00Z")) === "January 1");
  check("no hardcoded Daily label in the Coach banner", !readFileSync("src/components/league/coach-chat.tsx", "utf8").includes("Daily cap reached"));
  for (const r of ["src/app/api/coach/[leagueId]/route.ts", "src/app/api/briefings/run/[leagueId]/route.ts"]) {
    const src = readFileSync(r, "utf8");
    check(`${r.split("/")[3]} 429 carries cap_window + cap_reason`, src.includes("cap_window: cap.window") && src.includes("cap_reason:"));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
