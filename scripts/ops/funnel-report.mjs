#!/usr/bin/env node
/**
 * Weekly growth funnel report. Run by .github/workflows/funnel-weekly.yml.
 *
 * Reads GET /api/ops/funnel?format=md (counts only, HEALTH_TOKEN), then
 * comments it on the one open issue labelled `funnel` ("Growth funnel
 * (weekly)"), creating the issue the first time. Agents read that issue;
 * nobody needs a database key. Contract: docs/team/FUNNEL.md.
 *
 * Env: PROD_URL, HEALTH_TOKEN, GH_TOKEN, GITHUB_REPOSITORY, WEEKS, DRY_RUN,
 * ONCE_PER_PERIOD.
 *
 * ONCE_PER_PERIOD=1 (scheduled runs): skip the comment when the issue
 * already has one for the same week or day (same first line). GitHub
 * delays and drops scheduled runs on this repo (Dec 7 2026: the Monday
 * 21:00 UTC weekly run never fired; the hourly incident watch fired 6
 * times in 72 hours), so each workflow lists catch-up crons and this
 * check keeps them from posting twice (#505).
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const PROD_URL = (process.env.PROD_URL || "https://www.dynastygeneral.app").replace(/\/$/, "");
const TOKEN = process.env.HEALTH_TOKEN?.trim();
const REPO = process.env.GITHUB_REPOSITORY;
const WEEKS = process.env.WEEKS || "6";
const DRY = process.env.DRY_RUN === "1";
// Daily mode (funnel-daily.yml): a different report, issue and label.
const DAILY = process.env.PERIOD === "daily";
const TITLE = DAILY ? "Growth stats (daily)" : "Growth funnel (weekly)";
const LABEL = DAILY ? "funnel-daily" : "funnel";
const REPORT_PATH = DAILY ? `/api/ops/funnel/daily?days=8&format=md` : `/api/ops/funnel?weeks=${encodeURIComponent(WEEKS)}&format=md`;

function gh(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
}

function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

async function main() {
  if (!TOKEN) {
    const msg = "HEALTH_TOKEN secret is not set, so the funnel cannot be read. Add it under repo Settings > Secrets and variables > Actions (same value as the Vercel env var).";
    console.error(`[funnel-report] ${msg}`);
    summary(`**Funnel report skipped.** ${msg}`);
    process.exit(1);
  }
  if (DAILY) {
    // Keep Resend open/click tracking on (idempotent) and log the tracking
    // CNAME Resend still needs; the report names it until it verifies.
    // Disclosed on /privacy ("When you get our emails").
    try {
      const t = await fetch(`${PROD_URL}/api/ops/email-tracking`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` } });
      console.log(`[funnel-report] email-tracking ${t.status}: ${(await t.text()).slice(0, 400)}`);
    } catch (err) {
      console.error("[funnel-report] email-tracking", err instanceof Error ? err.message : String(err));
    }
  }
  // On a merge to main the workflow starts before Vercel finishes the
  // deploy, so a 404 (route not live yet) is retried for up to 12 minutes.
  const tries = Number(process.env.WAIT_FOR_DEPLOY_TRIES || "1");
  let res;
  for (let i = 0; i < tries; i++) {
    res = await fetch(`${PROD_URL}${REPORT_PATH}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    // Before the deploy lands, the old build can answer with the site's
    // not-found HTML page (sometimes status 200). Treat HTML as not deployed.
    const html = (res.headers.get("content-type") || "").includes("text/html");
    if (html && res.ok) res = new Response("not deployed yet (HTML page)", { status: 404 });
    // On a merge, an older build can serve the route with older code. Wait for this commit's build.
    const expect = process.env.EXPECT_SHA?.trim();
    if (DAILY && expect && res.ok && res.headers.get("x-deploy-sha") !== expect) {
      res = new Response(`older build still live (${res.headers.get("x-deploy-sha") || "no sha"})`, { status: 404 });
    }
    if (res.status !== 404 || i === tries - 1) break;
    console.log(`[funnel-report] ${REPORT_PATH} not deployed yet, retry ${i + 1}/${tries}`);
    await new Promise((r) => setTimeout(r, 30_000));
  }
  const body = await res.text();
  if (!res.ok) {
    console.error(`[funnel-report] ${res.status}: ${body.slice(0, 500)}`);
    summary(`**Funnel report failed** with HTTP ${res.status}. ${res.status === 404 ? "The /api/ops/funnel route is not deployed yet." : ""}`);
    process.exit(1);
  }
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const comment = `${body}\n\n_Posted ${stamp} UTC by the ${DAILY ? "funnel-daily" : "funnel-weekly"} workflow from ${PROD_URL}${REPORT_PATH.split("?")[0]}._`;
  summary(comment);
  console.log(comment);
  if (DRY || !REPO) return;

  const found = JSON.parse(gh(["issue", "list", "-R", REPO, "--label", LABEL, "--state", "open", "--json", "number,title", "--limit", "5"]));
  let number = found.find((i) => i.title === TITLE)?.number;
  if (!number) {
    try {
      gh(["label", "create", LABEL, "-R", REPO, "--color", "0E8A16", "--description", DAILY ? "Daily growth stats" : "Weekly growth funnel counts"]);
    } catch {
      // label exists
    }
    const intro = DAILY
      ? `Daily growth stats for Isaiah: signups, conversions, visits, email opens and clicks. One comment each morning (Central). Counts only; test, agent and team accounts excluded. Contract: docs/team/FUNNEL.md.`
      : `The weekly growth funnel (visits, signups, usage, email, paid). One comment per week, Mondays. Counts only; test, agent and team accounts excluded. Owners and targets: docs/team/FUNNEL.md.`;
    const url = gh(["issue", "create", "-R", REPO, "--title", TITLE, "--label", LABEL, "--body-file", "-"], intro).trim();
    number = Number(url.split("/").pop());
    try {
      gh(["issue", "pin", String(number), "-R", REPO]);
    } catch {
      // pinning is best-effort
    }
  }
  if (process.env.ONCE_PER_PERIOD === "1") {
    const heading = body.split("\n")[0].trim();
    const existing = JSON.parse(gh(["issue", "view", String(number), "-R", REPO, "--json", "comments"])).comments ?? [];
    if (heading && existing.some((c) => (c.body ?? "").split("\n")[0].trim() === heading)) {
      console.log(`[funnel-report] #${number} already has "${heading}"; catch-up run skipped`);
      summary(`Already posted: ${heading}. Catch-up run skipped.`);
      return;
    }
  }
  gh(["issue", "comment", String(number), "-R", REPO, "--body-file", "-"], comment);
  console.log(`[funnel-report] commented on #${number}`);
}

main().catch((err) => {
  console.error("[funnel-report]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
  process.exit(1);
});
