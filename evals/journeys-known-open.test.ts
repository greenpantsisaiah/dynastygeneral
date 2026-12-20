/**
 * Journey knownOpen entries stay honest without a nightly run (#411).
 *
 *   npx tsx --tsconfig tsconfig.json evals/journeys-known-open.test.ts
 *
 * Signed-in journeys run only on nightly production, so a stale knownOpen
 * entry used to surface first as a false incident. This static check runs in
 * `npm test` on every PR:
 *   1. every issue in a journey's knownOpen has a KNOWN_OPEN#<n> tag in the
 *      runner, so the ratchet can ever see it;
 *   2. the runner excuses only listed tags (a tagged failure whose issue is
 *      not listed fails the run);
 *   3. a PR whose body says "Fixes #n" (read from GITHUB_EVENT_PATH on CI, or
 *      PR_BODY) leaves no #n in any knownOpen.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const runner = readFileSync(join(__dirname, "..", "scripts/journeys/run.cjs"), "utf8");

/** Every `knownOpen: [ ... ]` list in the runner, by position. */
export function knownOpenLists(src: string): number[][] {
  return [...src.matchAll(/knownOpen:\s*\[([^\]]*)\]/g)].map((m) => [...m[1].matchAll(/\d+/g)].map((n) => Number(n[0])));
}
/** Issue numbers a PR body closes ("Fixes #12", "closes #3", "Resolves #45"). */
export function closedIssues(body: string): number[] {
  return [...body.matchAll(/\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\s+#(\d+)/gi)].map((m) => Number(m[1]));
}

const lists = knownOpenLists(runner);
check("found the journeys' knownOpen lists", lists.length >= 2, `found ${lists.length}`);
const listed = new Set(lists.flat());
for (const n of listed) check(`knownOpen #${n} has a KNOWN_OPEN#${n} tag`, runner.includes(`KNOWN_OPEN#${n}`));

// 2. Only listed tags are excused.
check("runner excuses only listed knownOpen tags", /const listed = \(p\) => \(j\.knownOpen \?\? \[\]\)\.some/.test(runner) && runner.includes("problems.filter((p) => !listed(p))"));
check("runner has no blanket KNOWN_OPEN filter", !runner.includes('!p.includes("KNOWN_OPEN#")'));

// 3. A PR that fixes an issue does not leave it known-open.
function prBody(): string | null {
  if (process.env.PR_BODY) return process.env.PR_BODY;
  const path = process.env.GITHUB_EVENT_PATH;
  if (!path) return null;
  try {
    const ev = JSON.parse(readFileSync(path, "utf8"));
    return typeof ev?.pull_request?.body === "string" ? ev.pull_request.body : null;
  } catch (err) {
    console.error("[journeys-known-open] event read failed", (err as Error).message);
    return null;
  }
}
const body = prBody();
if (body) {
  for (const n of closedIssues(body)) check(`PR fixes #${n} and leaves it out of every knownOpen`, !listed.has(n), `remove #${n} from knownOpen in scripts/journeys/run.cjs`);
}

// Parser checks, so the rules above cannot pass by reading nothing.
check("parses knownOpen lists", JSON.stringify(knownOpenLists("knownOpen: [298, 393],\n x knownOpen: []")) === "[[298,393],[]]");
check("reads Fixes / Closes / Resolves", JSON.stringify(closedIssues("Fixes #12\ncloses #3, resolved #45, see #9")) === "[12,3,45]");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
