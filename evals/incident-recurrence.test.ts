/**
 * An incident that recurs after its fix goes back in the on-call queue (#821).
 *
 *   npx tsx --tsconfig tsconfig.json evals/incident-recurrence.test.ts
 *
 * Runs the real watch script against a local stand-in for production with a
 * fake `gh`, so it locks what the watch does to the issue, not how it is
 * written: a closed issue whose fault came back is reopened without the failed
 * fix's labels, and an open issue someone is working keeps them.
 */
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const WATCH = resolve("scripts/ops/incident-watch.mjs");
const HOUR = 3_600_000;

/** One watch run with one logged incident; returns every `gh` call it made. */
async function runWatch(issue: { state: string; closedAt: string | null; labels: string[] }): Promise<string[][]> {
  const dir = mkdtempSync(join(tmpdir(), "watch-"));
  const now = Date.now();
  const incident = { fingerprint: "8adc0763", source: "logged_error", key: "my-league:slow", message: "scout took 3559 ms", context: "{}", count: 9, first_seen: now - HOUR, last_seen: now - HOUR / 2, commit: "155baef" };
  const server = createServer((req, res) => {
    const json = (body: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url?.startsWith("/api/ops/incidents")) return json({ store: "test", commit: "155baef", incidents: [incident], cron_last_ok: {} });
    if (req.url?.startsWith("/api/ops/email-approvals")) return json({ emails: [] });
    if (req.url?.startsWith("/api/ops/stripe-prices")) return json({ ready: true, prices: {} });
    if (req.url?.startsWith("/api/ops/stripe-webhook")) return json({ ok: true, healthy: true });
    res.writeHead(200, { "content-type": "text/plain" }).end("ok");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const calls = join(dir, "calls.jsonl");
  const listed = JSON.stringify([{ number: 821, state: issue.state, closedAt: issue.closedAt, labels: issue.labels.map((name) => ({ name })) }]);
  // The stand-in returns only the --json fields asked for, as gh does.
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(a) + "\\n");
if (a[0] === "issue" && a[1] === "list") {
  const f = a[a.indexOf("--json") + 1].split(",");
  console.log(JSON.stringify(${listed}.map((i) => Object.fromEntries(f.map((k) => [k, i[k]])))));
}
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  try {
    const { port } = server.address() as AddressInfo;
    // cwd is the temp dir, so the run finds no snapshot and probes only the base pages.
    const child = spawn(process.execPath, [WATCH], {
      cwd: dir,
      env: { NODE_ENV: "test", PATH: `${dir}${delimiter}${process.env.PATH}`, PROD_URL: `http://127.0.0.1:${port}`, HEALTH_TOKEN: "t", GITHUB_EVENT_NAME: "schedule" },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const code = await new Promise((done) => child.on("close", done));
    if (code !== 0 || !existsSync(calls)) throw new Error(`watch exited ${code}\n${out}`);
    return readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const has = (calls: string[][], verb: string) => calls.some((c) => c[0] === "issue" && c[1] === verb);
const removed = (calls: string[][]) =>
  calls.flatMap((c) => c.flatMap((a, i) => (c[i - 1] === "--remove-label" ? a.split(",") : []))).sort().join(",");

async function main() {
  const closedAt = new Date(Date.now() - 24 * HOUR).toISOString();
  console.log("1. #821: the fault came back after its fix shipped");
  const back = await runWatch({ state: "CLOSED", closedAt, labels: ["incident", "severity:amber", "fix-in-progress", "lane:surfaces", "shipped", "verified"] });
  check("the issue is reopened", has(back, "reopen"));
  check("the failed fix's labels come off, so on-call sees it", removed(back) === "fix-in-progress,shipped,verified", removed(back) || "none removed");

  console.log("2. A recurrence with no fix labels asks to remove none");
  const plain = await runWatch({ state: "CLOSED", closedAt, labels: ["incident", "severity:amber"] });
  check("reopened, no label removed", has(plain, "reopen") && removed(plain) === "", removed(plain));

  console.log("3. An open issue being worked keeps its claim");
  const open = await runWatch({ state: "OPEN", closedAt: null, labels: ["incident", "severity:amber", "fix-in-progress"] });
  check("updated, not reopened, no label removed", has(open, "edit") && !has(open, "reopen") && removed(open) === "", removed(open));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
