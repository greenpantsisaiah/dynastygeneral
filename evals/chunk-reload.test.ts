/**
 * A page whose script file failed to load reloads once, then shows the error
 * page (incident #1092). The browser half is the journey
 * `signup-survives-lost-file` in scripts/journeys/run.cjs.
 *
 *   npx tsx --tsconfig tsconfig.json evals/chunk-reload.test.ts
 */
import { readFileSync } from "node:fs";
import { RELOAD_KEY, RELOAD_WINDOW_MS, isChunkLoadError, mayReloadForChunk } from "../src/lib/ops/report-client-error";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

// The exact message production recorded on /pricing, Dec 22.
const recorded = "Failed to load chunk /_next/static/chunks/0u515bucuksws.js?dpl=dpl_FVkJPmFzZUSqpSPtC6TbBf3fisSe from module 64893";
const lost = Object.assign(new Error(recorded), { name: "ChunkLoadError" });
check("the #1092 error is a lost file, by name", isChunkLoadError(lost));
check("and by message alone", isChunkLoadError(new Error(recorded)));
check("a code bug is not", !isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'roster_id')")));
check("a server render error is not", !isChunkLoadError(new Error("An error occurred in the Server Components render.")));
check("nothing is not", !isChunkLoadError(null));

const now = Date.UTC(2026, 11, 22, 16, 35);
const tab = (at?: number) => ({ getItem: (k: string) => (k === RELOAD_KEY && at !== undefined ? String(at) : null) });
check("first lost file in a tab reloads", mayReloadForChunk(lost, tab(), now));
check("a second one right after does not, so it cannot loop", !mayReloadForChunk(lost, tab(now - 2_000), now));
check("a later, separate drop reloads again", mayReloadForChunk(lost, tab(now - RELOAD_WINDOW_MS), now));
check("a tab with no storage never reloads itself", !mayReloadForChunk(lost, null, now));
check("a code bug never reloads", !mayReloadForChunk(new Error("boom"), tab(), now));

for (const f of ["src/app/error.tsx", "src/app/global-error.tsx"]) {
  const src = readFileSync(f, "utf8");
  check(`${f} recovers through the shared hook`, src.includes("useCrashRecovery(") && !src.includes("onClick={() => unstable_retry()}"));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
