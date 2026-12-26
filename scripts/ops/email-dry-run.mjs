#!/usr/bin/env node
/**
 * Email practice run. Run by .github/workflows/email-dry-run.yml.
 * Plain Node 20+, no dependencies; uses the `gh` CLI the runner provides.
 *
 * Calls /api/ops/email-dry-run (HEALTH_TOKEN, read-only: never sends), then:
 * - writes the per-person table to the job summary,
 * - comments the result on the one open issue titled EMAIL_LOG_TITLE
 *   (created on first run), so the team reads every practice run in GitHub,
 * - opens an `incident` issue when any person's email would be held, so the
 *   on-call engineer fixes it before send day, not when Isaiah taps Send.
 *
 * Env: PROD_URL, HEALTH_TOKEN, GH_TOKEN, GITHUB_REPOSITORY, DRY_RUN=1 (print only).
 */

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const env = process.env;
// EMAIL=game-day renders the game-day email instead (2026-12-07: check a
// held manager is back in the Saturday set without asking Isaiah to send).
const EMAIL = env.EMAIL === "game-day" ? "game-day" : "weekly-brief";
const EMAIL_NAME = EMAIL === "game-day" ? "game-day email" : "weekly brief";
const EMAIL_LOG_TITLE = `Email practice runs (${EMAIL_NAME})`;
const DRY = env.DRY_RUN === "1";
const TOKEN = (env.HEALTH_TOKEN || "").trim();

// The apex 307s to www and fetch drops Authorization across origins (issue #169).
async function canonicalOrigin(base) {
  try {
    const res = await fetch(`${base}/api/health`, { redirect: "manual" });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (loc) return new URL(loc, base).origin;
  } catch (err) {
    console.error("[ops:canonical-origin]", err?.message, err?.stack);
  }
  return base;
}

function gh(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input, stdio: [input ? "pipe" : "ignore", "pipe", "inherit"] });
}

const LABEL = {
  would_send: "sends",
  would_send_flagged: "sends, line flagged",
  held: "HELD",
  already_sent: "already sent this week",
  deferred: "not reached in time",
  opted_out: "opted out",
  flag_off: "email flag off",
  no_email: "no email address",
  undeliverable: "address undeliverable",
  no_unsubscribe_link: "no unsubscribe link",
  no_read: "league read failed",
  nothing_to_set: "nothing to set this week",
  duplicate: "skipped, repeats another account",
  test_account: "skipped, test account",
};

export function report(body) {
  const rows = body.audit ?? [];
  const count = (s) => rows.filter((r) => r.status === s).length;
  const held = rows.filter((r) => r.status === "held");
  const other = Object.keys(LABEL)
    .filter((s) => !["would_send", "would_send_flagged", "held", "already_sent", "deferred"].includes(s) && count(s) > 0)
    .map((s) => `${count(s)} ${LABEL[s]}`);
  const head = `**${count("would_send") + count("would_send_flagged")} of ${rows.length} would send** (${count("would_send_flagged")} with a flagged line), **${held.length} held**, ${count("already_sent")} already sent, ${count("deferred")} not reached in time${other.length ? `, ${other.join(", ")}` : ""}. Template ${body.template ?? "?"}, ${body.week ?? ""}.`;
  const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const table = rows.length
    ? ["| Person | Result | Leagues | Why held | Flagged lines | Repeats cut | Shortened to fit |", "| --- | --- | --- | --- | --- | --- | --- |",
       ...rows.map((r) => `| ${esc(r.user)} | ${LABEL[r.status] ?? r.status} | ${r.leagues ?? ""} | ${esc((r.block ?? []).join("; "))} | ${esc((r.warn ?? []).join("; "))} | ${(r.repaired ?? []).length} | ${esc((r.compacted ?? []).join("; "))} |`)].join("\n")
    : "_No recipients rendered._";
  return { head, table, held };
}

async function main() {
  if (!TOKEN) {
    console.error("[ops:email-dry-run] HEALTH_TOKEN is not set; cannot run the practice run.");
    process.exit(1);
  }
  const origin = await canonicalOrigin((env.PROD_URL || "https://www.dynastygeneral.app").replace(/\/$/, ""));
  const res = await fetch(`${origin}/api/ops/email-dry-run?email=${EMAIL}`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(320_000) });
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}, unreadable body` }));
  const when = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  let text;
  let held = [];
  if (!res.ok || body.ok === false || !Array.isArray(body.audit)) {
    text = `### ${when}: practice run did not complete\n\n\`${JSON.stringify({ status: res.status, error: body.error, note: body.note, reason: body.reason })}\``;
  } else {
    const r = report(body);
    held = r.held;
    text = `### ${when}\n\n${r.head}\n\n${r.table}`;
  }
  console.log(text);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
  if (DRY || !env.GITHUB_REPOSITORY) return;

  const repo = env.GITHUB_REPOSITORY;
  const found = JSON.parse(gh(["api", `repos/${repo}/issues?state=open&per_page=100`, "--jq", `[.[] | select(.title == "${EMAIL_LOG_TITLE}") | .number]`]) || "[]");
  let num = found[0];
  if (!num) {
    num = JSON.parse(gh(["api", `repos/${repo}/issues`, "-f", `title=${EMAIL_LOG_TITLE}`, "-f", `body=Every ${EMAIL_NAME} practice run (scripts/ops/email-dry-run.mjs) comments here. It renders each person's email and never sends.`])).number;
  }
  gh(["api", `repos/${repo}/issues/${num}/comments`, "-F", "body=@-"], text);
  if (held.length) {
    const title = `Email practice run: ${held.length} ${EMAIL_NAME}${held.length === 1 ? "" : "s"} would be held`;
    const why = [...new Set(held.flatMap((h) => h.block))].map((b) => `- ${b}`).join("\n");
    gh(["api", `repos/${repo}/issues`, "-f", `title=${title}`, "-f", "labels[]=incident", "-F", "body=@-"],
      `The practice run found emails that would be held. Fix before the send.\n\n${why}\n\nFull table: #${num}`);
  }
  if (!res.ok || body.ok === false) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
