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
const nightly = site("schedule", {});
check("nightly checks production", nightly.base === "https://www.dynastygeneral.app", JSON.stringify(nightly));
check("nightly counts as production", nightly.prod === "true", JSON.stringify(nightly));
const manualProd = site("workflow_dispatch", { INPUT_URL: "https://www.dynastygeneral.app" });
check("manual run on production counts as production", manualProd.prod === "true", JSON.stringify(manualProd));
const apex = site("workflow_dispatch", { INPUT_URL: "https://dynastygeneral.app/" });
check("manual run on the apex domain counts as production", apex.prod === "true", JSON.stringify(apex));
const manualPreview = site("workflow_dispatch", { INPUT_URL: preview, HAS_BYPASS: "true" });
check("manual run on a PR preview walks the preview", manualPreview.base === preview, JSON.stringify(manualPreview));
check("manual run on a PR preview is NOT production (#415)", manualPreview.prod !== "true", JSON.stringify(manualPreview));
const noBypass = site("workflow_dispatch", { INPUT_URL: preview });
check("preview without bypass fails loudly and is not production", noBypass.status !== "0" && noBypass.prod !== "true", JSON.stringify(noBypass));
const deploy = site("deployment_status", { DEPLOY_URL: preview, HAS_BYPASS: "true" });
check("preview deployment run is not production", deploy.prod !== "true", JSON.stringify(deploy));

const incident = steps.find((s) => s.startsWith("name: Open an incident"));
check("incident step exists", !!incident);
check("incident opens only when the site checked was production", /if:[^\n]*failure\(\)[^\n]*steps\.site\.outputs\.prod == 'true'/.test(incident ?? ""), (incident ?? "").split("\n")[1]);

console.log(failed ? `\n${failed} failed` : "\njourneys workflow: all checks passed");
if (failed) process.exit(1);
