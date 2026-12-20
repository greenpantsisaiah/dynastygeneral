/**
 * .github/workflows/journeys.yml: an incident is a PRODUCTION fault. A
 * journey run someone dispatched against a PR preview must never open a
 * "production journey failed" incident (incident #415, 2026-12-05: a
 * preview of an unmerged PR failed a phone journey and filed a production
 * incident while production passed all four runs).
 *
 * Runs the workflow's own "Pick the site" script under bash for each
 * trigger and checks which runs count as production, then checks the
 * incident step is gated on that output. No network.
 * Run: npm run test:journeys-workflow
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) console.log(`ok   ${name}`);
  else { failed++; console.error(`FAIL ${name} ${detail}`); }
}

const wf = readFileSync(".github/workflows/journeys.yml", "utf8");
const steps = wf.split(/\n\s+- (?=name:|uses:|run:)/);
const pick = steps.find((s) => s.startsWith("name: Pick the site"));
check("workflow has a Pick the site step", !!pick);
const script = (pick ?? "").split(/\n\s+run: \|\n/)[1] ?? "";
const body = script.split("\n").map((l) => l.replace(/^ {10}/, "")).join("\n");

function site(event: string, env: Record<string, string>): Record<string, string> {
  const dir = mkdtempSync(join(tmpdir(), "jw-"));
  const out = join(dir, "out");
  const r = spawnSync("bash", ["-e", "-c", body.replace(/\$\{\{ github\.event_name \}\}/g, event)], {
    env: { PATH: process.env.PATH ?? "", GITHUB_OUTPUT: out, DEPLOY_URL: "", INPUT_URL: "", HAS_BYPASS: "false", ...env },
    encoding: "utf8",
  });
  let text = "";
  try { text = readFileSync(out, "utf8"); } catch { /* no outputs */ }
  const o: Record<string, string> = { status: String(r.status) };
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) o[line.slice(0, i)] = line.slice(i + 1);
  }
  return o;
}

const preview = "https://dynastygeneral-git-claude-pr-b2e0b8-green-pants-studio-69713c86.vercel.app";
const MAIN = { GIT_REF: "refs/heads/main" };
const nightly = site("schedule", MAIN);
check("nightly checks production", nightly.base === "https://www.dynastygeneral.app", JSON.stringify(nightly));
check("nightly counts as production", nightly.prod === "true", JSON.stringify(nightly));
const manualProd = site("workflow_dispatch", { ...MAIN, INPUT_URL: "https://www.dynastygeneral.app" });
check("manual run on production counts as production", manualProd.prod === "true", JSON.stringify(manualProd));
const apex = site("workflow_dispatch", { ...MAIN, INPUT_URL: "https://dynastygeneral.app/" });
check("apex run walks the live site", apex.base === "https://dynastygeneral.app/", JSON.stringify(apex));
// #588: a branch's own journeys dispatched against the live site still walk
// it (authors take before/after shots), but are not a production check
// (incident #585: six new pills checks failed against main's old site).
const branchProd = site("workflow_dispatch", { GIT_REF: "refs/heads/claude/eng-b-2026-12-09-pills-no-overlap" });
check("branch dispatch on production still walks production (#588)", branchProd.base === "https://www.dynastygeneral.app" && branchProd.status === "0", JSON.stringify(branchProd));
check("branch dispatch on production is NOT production (#588)", branchProd.prod !== "true", JSON.stringify(branchProd));
const noRef = site("workflow_dispatch", {});
check("a run with no ref is not production", noRef.prod !== "true", JSON.stringify(noRef));
check("Pick the site reads github.ref", /GIT_REF: \$\{\{ github\.ref \}\}/.test(pick ?? ""));
check("manual run on the apex domain counts as production", apex.prod === "true", JSON.stringify(apex));
const manualPreview = site("workflow_dispatch", { INPUT_URL: preview, HAS_BYPASS: "true" });
check("manual run on a PR preview walks the preview", manualPreview.base === preview, JSON.stringify(manualPreview));
check("manual run on a PR preview is NOT production (#415)", manualPreview.prod !== "true", JSON.stringify(manualPreview));
const noBypass = site("workflow_dispatch", { INPUT_URL: preview });
check("preview without bypass fails loudly and is not production", noBypass.status !== "0" && noBypass.prod !== "true", JSON.stringify(noBypass));
const deploy = site("deployment_status", { DEPLOY_URL: preview, HAS_BYPASS: "true" });
check("preview deployment run is not production", deploy.prod !== "true", JSON.stringify(deploy));

// Which secret signs the journeys in (incident #641, 2026-12-13). A
// deployment_status run fires for PR previews AND for the production
// deployment of every main merge. Only a preview's route accepts the bypass
// secret (journeyAuth: VERCEL_ENV === preview); a production deployment
// wants HEALTH_TOKEN. Keying the choice on the event name sent the bypass
// secret to production and failed every signed-in journey on every merge.
// Evaluates the workflow's own env expressions for each trigger.
function envExpr(name: string): string {
  const m = wf.match(new RegExp(`\\n\\s+${name}: \\$\\{\\{ (.+?) \\}\\}\\n`));
  return m?.[1] ?? "";
}
function evalExpr(expr: string, ctx: { event: string; environment: string }): string {
  const js = expr
    .replace(/github\.event_name/g, JSON.stringify(ctx.event))
    .replace(/github\.event\.deployment\.environment/g, JSON.stringify(ctx.environment))
    .replace(/secrets\.(\w+)/g, (_m, k) => JSON.stringify(`<${k}>`))
    .replace(/'([^']*)'/g, (_m, v) => JSON.stringify(v));
  if (/[A-Za-z_]\w*\.[A-Za-z_]/.test(js.replace(/"[^"]*"/g, ""))) return `unevaluated: ${js}`;
  return String(new Function(`return (${js});`)());
}
const healthExpr = envExpr("HEALTH_TOKEN");
const signinExpr = envExpr("JOURNEY_SIGNIN_TOKEN");
check("journeys step sets HEALTH_TOKEN and JOURNEY_SIGNIN_TOKEN", !!healthExpr && !!signinExpr);
const tokenCases: { name: string; event: string; environment: string; health: string; signin: string }[] = [
  { name: "nightly", event: "schedule", environment: "", health: "<HEALTH_TOKEN>", signin: "" },
  { name: "dispatch", event: "workflow_dispatch", environment: "", health: "<HEALTH_TOKEN>", signin: "" },
  { name: "PR preview deployment", event: "deployment_status", environment: "Preview", health: "", signin: "<VERCEL_AUTOMATION_BYPASS_SECRET>" },
  { name: "production deployment of a main merge (#641)", event: "deployment_status", environment: "Production", health: "<HEALTH_TOKEN>", signin: "" },
];
for (const c of tokenCases) {
  const h = evalExpr(healthExpr, c);
  const s = evalExpr(signinExpr, c);
  check(`${c.name} signs in with ${c.health || c.signin}`, h === c.health && s === c.signin, JSON.stringify({ h, s }));
}

const incident = steps.find((s) => s.startsWith("name: Open an incident"));
check("incident step exists", !!incident);
check("incident opens only when the site checked was production", /if:[^\n]*failure\(\)[^\n]*steps\.site\.outputs\.prod == 'true'/.test(incident ?? ""), (incident ?? "").split("\n")[1]);

// Overlapping runs share one test account, so a run can click a sign-in link
// another run just spent (main 2f47261 and 967d58a, 2026-12-14). The runner
// retries only on the exact spent-link error /auth/confirm prints; if that
// copy changes and the runner's pattern does not, the retry silently stops.
const runner = readFileSync("scripts/journeys/run.cjs", "utf8");
const confirm = readFileSync("src/app/auth/confirm/route.ts", "utf8");
const expiredPath = confirm.match(/const EXPIRED = "([^"]+)"/)?.[1] ?? "";
const expiredText = new URL(expiredPath, "https://x").searchParams.get("error") ?? "";
const spentSrc = runner.match(/const SPENT_LINK = \/(.+)\/(\w*);/);
const spent = spentSrc ? new RegExp(spentSrc[1], spentSrc[2]) : null;
check("/auth/confirm has a spent-link error", expiredText.length > 0, expiredPath);
check("runner retries on /auth/confirm's spent-link error", !!spent && spent.test(expiredText), `${spentSrc?.[0]} vs "${expiredText}"`);
check("runner retries sign-in a bounded number of times", /const SIGNIN_TRIES = [2-9];/.test(runner));

// No paid model call on a deployment (2026-12-15): about 100 deployments a
// day each asked production Coach a real question, spent the whole daily
// Anthropic budget by 10 AM CT and paused Coach and scout for real users.
// The workflow turns model calls on only off deployment_status, and every
// journey that would send a Coach message checks the flag or stubs the POST.
const modelEnv = wf.match(/JOURNEY_MODEL_CALLS: \$\{\{ (.+?) \}\}/)?.[1] ?? "";
check(
  "workflow sets JOURNEY_MODEL_CALLS off for deployment_status",
  /github\.event_name != 'deployment_status' && '1' \|\| '0'/.test(modelEnv),
  modelEnv,
);
check("runner reads JOURNEY_MODEL_CALLS", /process\.env\.JOURNEY_MODEL_CALLS === "1"/.test(runner));
// Each journey block that clicks Coach's Send must stub the POST
// (route.abort / route.fulfill on /api/coach). A journey whose answer
// needs the real model gates that stub on MODEL_CALLS (nightly only).
const journeyBlocks = runner.split(/\n  \{\n    id: "/).slice(1);
for (const block of journeyBlocks) {
  const id = block.slice(0, block.indexOf('"'));
  const sendsCoach = /getByRole\("button", \{ name: \/\^send\$\/i \}\)/.test(block);
  if (!sendsCoach) continue;
  const stubbed = /api\\\/coach/.test(block) && /route\.(abort|fulfill)\(/.test(block);
  check(`journey ${id} makes no paid Coach call on a deployment`, stubbed);
}

console.log(failed ? `\n${failed} failed` : "\njourneys workflow: all checks passed");
if (failed) process.exit(1);
