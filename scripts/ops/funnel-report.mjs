#!/usr/bin/env node
/**
 * Weekly growth funnel report. Run by .github/workflows/funnel-weekly.yml.
 *
 * Reads GET /api/ops/funnel?format=md (counts only, HEALTH_TOKEN), then
 * comments it on the one open issue labelled `funnel` ("Growth funnel
 * (weekly)"), creating the issue the first time. Agents read that issue;
 * nobody needs a database key. Contract: docs/team/FUNNEL.md.
 *
 * Env: PROD_URL, HEALTH_TOKEN, GH_TOKEN, GITHUB_REPOSITORY, WEEKS, DRY_RUN.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const PROD_URL = (process.env.PROD_URL || "https://dynastygeneral.app").replace(/\/$/, "");
const TOKEN = process.env.HEALTH_TOKEN?.trim();
const REPO = process.env.GITHUB_REPOSITORY;
const WEEKS = process.env.WEEKS || "6";
const DRY = process.env.DRY_RUN === "1";
const TITLE = "Growth funnel (weekly)";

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
  const res = await fetch(`${PROD_URL}/api/ops/funnel?weeks=${encodeURIComponent(WEEKS)}&format=md`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  const body = await res.text();
  if (!res.ok) {
    console.error(`[funnel-report] ${res.status}: ${body.slice(0, 500)}`);
    summary(`**Funnel report failed** with HTTP ${res.status}. ${res.status === 404 ? "The /api/ops/funnel route is not deployed yet." : ""}`);
    process.exit(1);
  }
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const comment = `${body}\n\n_Posted ${stamp} UTC by the funnel-weekly workflow from ${PROD_URL}/api/ops/funnel._`;
  summary(comment);
  console.log(comment);
  if (DRY || !REPO) return;

  const found = JSON.parse(gh(["issue", "list", "-R", REPO, "--label", "funnel", "--state", "open", "--json", "number,title", "--limit", "5"]));
  let number = found.find((i) => i.title === TITLE)?.number;
  if (!number) {
    try {
      gh(["label", "create", "funnel", "-R", REPO, "--color", "0E8A16", "--description", "Weekly growth funnel counts"]);
    } catch {
      // label exists
    }
    const intro = `The weekly growth funnel (visits, signups, usage, email, paid). One comment per week, Mondays. Counts only; test, agent and team accounts excluded. Owners and targets: docs/team/FUNNEL.md.`;
    const url = gh(["issue", "create", "-R", REPO, "--title", TITLE, "--label", "funnel", "--body-file", "-"], intro).trim();
    number = Number(url.split("/").pop());
    try {
      gh(["issue", "pin", String(number), "-R", REPO]);
    } catch {
      // pinning is best-effort
    }
  }
  gh(["issue", "comment", String(number), "-R", REPO, "--body-file", "-"], comment);
  console.log(`[funnel-report] commented on #${number}`);
}

main().catch((err) => {
  console.error("[funnel-report]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
  process.exit(1);
});
