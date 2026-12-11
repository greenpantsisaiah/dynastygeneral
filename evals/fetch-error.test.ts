/**
 * No raw "Failed to fetch" on a screen (2026-12-11, Isaiah, Dynasty Disasters).
 *
 * Coach showed the browser's own string "Failed to fetch" under a trade
 * question and no reply. Two causes, both fixed at the shared layer:
 *   1. Server: the model call had a fixed 50 s timeout and 2 SDK retries on
 *      top of the context build, inside a 60 s function. A slow turn ran past
 *      the limit, the platform killed it with no log, and the browser got no
 *      response at all. Now the call gets only the time left
 *      (src/lib/coach/time-budget.ts) and is never retried.
 *   2. Client: every fetch() error went to the screen as err.message. Now
 *      browser network and timeout errors become a plain sentence
 *      (src/lib/http/fetch-error.ts), and Coach first looks for a reply the
 *      server saved after the connection dropped.
 *
 *   npx tsx --tsconfig tsconfig.json evals/fetch-error.test.ts
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { friendlyFetchError, isNetworkError, isTimeoutError } from "../src/lib/http/fetch-error";
import {
  coachModelTimeoutMs,
  COACH_CLIENT_TIMEOUT_MS,
  COACH_FUNCTION_MS,
  COACH_REPLY_MARGIN_MS,
} from "../src/lib/coach/time-budget";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`); }
}

const RAW = [/failed to fetch/i, /load failed/i, /networkerror/i, /aborted/i, /signal is aborted/i];
const coachOpts = { action: "Coach's answer", retry: "your question is still in the box; tap Send again." };

console.log("1. browser network errors read as plain words");
const browserErrors: Array<[string, Error]> = [
  ["Chrome (Isaiah's case)", new TypeError("Failed to fetch")],
  ["Safari / iOS", new TypeError("Load failed")],
  ["Firefox", new TypeError("NetworkError when attempting to fetch resource.")],
  ["old Safari", new TypeError("The network connection was lost.")],
];
for (const [who, err] of browserErrors) {
  const text = friendlyFetchError(err, coachOpts);
  check(`${who}: recognized as a dropped connection`, isNetworkError(err));
  check(`${who}: no browser wording on screen`, !RAW.some((re) => re.test(text)), text);
  check(`${who}: says the question is still there`, /still in the box/.test(text), text);
}
const abort = Object.assign(new Error("signal is aborted without reason"), { name: "AbortError" });
check("our own timeout is recognized", isTimeoutError(abort));
const abortText = friendlyFetchError(abort, coachOpts);
check("timeout reads as too long, in plain words", /took too long/.test(abortText) && !RAW.some((re) => re.test(abortText)), abortText);
const serverReason = new Error("Coach took too long to answer and stopped.");
check("a server's own reason passes through unchanged", friendlyFetchError(serverReason, coachOpts) === serverReason.message);
check("a server reason is not mistaken for a network error", !isNetworkError(serverReason));
check("the sentence opens with a capital", /^[A-Z]/.test(abortText) && /^[A-Z]/.test(friendlyFetchError(browserErrors[0][1], coachOpts)));

console.log("2. Coach's model call always fits inside the function");
for (let elapsed = 0; elapsed <= COACH_FUNCTION_MS; elapsed += 1_000) {
  const t = coachModelTimeoutMs(elapsed);
  if (t == null) continue;
  if (elapsed + t + COACH_REPLY_MARGIN_MS > COACH_FUNCTION_MS) {
    check(`context took ${elapsed} ms: model + margin fits in ${COACH_FUNCTION_MS} ms`, false, `timeout ${t}`);
  }
}
check("every budget fits the function limit", true);
check("fast context keeps a full 50 s for the model", coachModelTimeoutMs(2_000) === 50_000);
check("a 15 s context build leaves 39 s", coachModelTimeoutMs(15_000) === 39_000);
check("no time left: no model call started", coachModelTimeoutMs(50_000) === null);
check("the browser waits longer than the server can run", COACH_CLIENT_TIMEOUT_MS > COACH_FUNCTION_MS);

console.log("3. the Coach route uses the budget");
const route = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
const maxDuration = Number(route.match(/export const maxDuration = (\d+)/)?.[1]);
check("maxDuration equals COACH_FUNCTION_MS", maxDuration * 1000 === COACH_FUNCTION_MS, `maxDuration ${maxDuration}`);
check("model timeout comes from coachModelTimeoutMs", /coachModelTimeoutMs\(Date\.now\(\) - startedAt\)/.test(route));
check("the model call is never retried inside the function", /maxRetries: 0/.test(route));
check("no fixed model timeout", !/timeout: \d[\d_]*\s*[,}]/.test(route));
check("a slow turn opens an incident", /\[coach:slow\]/.test(route));

console.log("4. a reply the server saved can be recovered");
const history = readFileSync("src/app/api/coach/[leagueId]/history/route.ts", "utf8");
check("history reads for every signed-in user, as the route writes", !/tier\s*!==\s*"pro"/.test(history));
check("history keeps the newest messages", /ascending: false/.test(history));
const chat = readFileSync("src/components/league/coach-chat.tsx", "utf8");
check("Coach looks for a saved reply after a dropped connection", /recoverReply\(leagueId, message, sentAt\)/.test(chat));
check("Coach stops waiting after the server's limit", /COACH_CLIENT_TIMEOUT_MS/.test(chat) && /signal: controller\.signal/.test(chat));
check("Coach error goes through friendlyFetchError", /friendlyFetchError\(err/.test(chat));

console.log("5. no screen shows a raw fetch error (every client file that calls fetch)");
const clientFiles = execSync("grep -rl --include=*.tsx 'fetch(' src/components src/app", { encoding: "utf8" })
  .trim().split("\n").filter(Boolean)
  // Admin tools show raw errors to the team on purpose (debugging).
  .filter((f) => !f.startsWith("src/components/admin/") && !f.startsWith("src/app/admin/"));
for (const f of clientFiles) {
  const src = readFileSync(f, "utf8");
  if (!/^["']use client["']/m.test(src)) continue;
  const raw = /(?:err|e|error)\s+instanceof\s+Error\s*\?\s*(?:err|e|error)\.message(?!\s*===)/.test(src);
  check(`${f}: fetch errors go through friendlyFetchError`, !raw);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
