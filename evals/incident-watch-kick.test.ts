/**
 * The incident watch keeps running when GitHub drops its schedule (issue #522).
 *
 *   npx tsx --tsconfig tsconfig.json evals/incident-watch-kick.test.ts
 *
 * Locks: (1) a last run 3 hours ago logs `[incident-watch:gap]` and that line
 * becomes an incident; (2) a run this hour dedupes, an older one dispatches
 * the same workflow; (3) a failed dispatch is tagged; (4) vercel.json has the
 * hourly kick and the GitHub schedule stays as the backstop; (5) every
 * wrapped cron and the watch itself are read by the watch (CRON_NAMES) and
 * have an allowed gap in the watch's table; (6) the watch stamps its run.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { CRON_NAMES, incidentFromConsoleArgs } from "../src/lib/ops/incidents";
import { WATCH_HEARTBEAT, WATCH_KICK_HEARTBEAT, checkWatchGap, dispatchWatch, runWatchKick, shouldKick, watchGap } from "../src/lib/ops/watch-kick";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

function captureErrors<T>(fn: () => T): { out: T; lines: unknown[][] } {
  const lines: unknown[][] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => lines.push(a);
  try {
    return { out: fn(), lines };
  } finally {
    console.error = orig;
  }
}
async function captureErrorsAsync<T>(fn: () => Promise<T>): Promise<{ out: T; lines: unknown[][] }> {
  const lines: unknown[][] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => lines.push(a);
  try {
    return { out: await fn(), lines };
  } finally {
    console.error = orig;
  }
}

const H = 3_600_000;
const NOW = Date.parse("2026-12-20T15:37:00Z");

async function main() {
  console.log("1. gap check");
  const { out: gap3, lines } = captureErrors(() => checkWatchGap(NOW - 3 * H, NOW));
  check("a last run 3 hours ago is a gap", gap3.stale && gap3.hours === 3, JSON.stringify(gap3));
  check("it logs [incident-watch:gap]", lines.length === 1 && lines[0][0] === "[incident-watch:gap]");
  const inc = lines[0] ? incidentFromConsoleArgs(lines[0]) : null;
  check("that line records an incident keyed incident-watch:gap", inc?.key === "incident-watch:gap", JSON.stringify(inc));
  const { lines: quiet } = captureErrors(() => checkWatchGap(NOW - 1.5 * H, NOW));
  check("90 minutes is inside the allowed gap, no line", quiet.length === 0);
  check("never stamped is not a gap (the stamp ships with this change)", !watchGap(null, NOW).stale);

  console.log("2. dedupe and dispatch");
  check("a run 20 minutes ago covers the hour", !shouldKick(NOW - 20 * 60_000, NOW));
  check("a run 50 minutes ago does not", shouldKick(NOW - 50 * 60_000, NOW));
  check("never stamped dispatches", shouldKick(null, NOW));
  let calls = 0;
  const recent = await runWatchKick({ lastRunMs: NOW - 10 * 60_000, nowMs: NOW, dispatch: async () => (calls++, { kicked: true }) });
  check("a covered hour does not dispatch", calls === 0 && recent.kick.kicked === false && "reason" in recent.kick && recent.kick.reason === "recent_run");
  const { out: late, lines: lateLines } = await captureErrorsAsync(() => runWatchKick({ lastRunMs: NOW - 3 * H, nowMs: NOW, dispatch: async () => (calls++, { kicked: true }) }));
  check("a 3-hour gap logs the gap and dispatches", calls === 1 && late.kick.kicked && lateLines.some((l) => l[0] === "[incident-watch:gap]"));

  let seen: { url: string; init: RequestInit } | null = null;
  const okFetch = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  const ok = await dispatchWatch({ token: "t", repo: "greenpantsisaiah/dynastygeneral", fetchImpl: okFetch });
  const s = seen as { url: string; init: RequestInit } | null;
  check("dispatch posts workflow_dispatch for incident-watch.yml on main", ok.kicked && !!s && s.url.endsWith("/actions/workflows/incident-watch.yml/dispatches") && s.init.method === "POST" && JSON.parse(String(s.init.body)).ref === "main");
  const none = await dispatchWatch({ token: undefined, repo: "x/y", fetchImpl: okFetch });
  check("no token: no call, says why", !none.kicked && none.reason === "no_token");
  const { out: bad, lines: badLines } = await captureErrorsAsync(() => dispatchWatch({ token: "t", repo: "x/y", fetchImpl: (async () => new Response("Bad credentials", { status: 401 })) as unknown as typeof fetch }));
  check("a refused dispatch is tagged [incident-watch:dispatch]", !bad.kicked && badLines.some((l) => l[0] === "[incident-watch:dispatch]"));

  console.log("3. schedules");
  const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
  const kick = vercel.crons.find((c) => c.path === "/api/cron/incident-watch");
  check("vercel.json runs the kick every hour", !!kick && /^\d{1,2} \* \* \* \*$/.test(kick.schedule), kick?.schedule);
  const wf = readFileSync(".github/workflows/incident-watch.yml", "utf8");
  check("the GitHub schedule stays as the backstop", /schedule:\s*\n\s*- cron: "7 \* \* \* \*"/.test(wf));
  check("the workflow accepts workflow_dispatch", /workflow_dispatch:/.test(wf));
  const kickMin = kick ? Number(kick.schedule.split(" ")[0]) : -1;
  check("the kick runs well apart from the GitHub minute (:07), so dedupe sees that run", Math.abs(kickMin - 7) >= 20, String(kickMin));

  console.log("4. every heartbeat is read and has an allowed gap");
  const watch = readFileSync("scripts/ops/incident-watch.mjs", "utf8");
  const gapTable = watch.match(/const CRON_MAX_GAP_HOURS = \{([^}]*)\}/)?.[1] ?? "";
  const wrapped: string[] = [];
  function walk(dir: string) {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name === "route.ts") {
        const src = readFileSync(p, "utf8");
        for (const m of src.matchAll(/withCronIncidents\(\s*"([^"]+)"/g)) wrapped.push(m[1]);
        if (/withCronIncidents\(\s*WATCH_KICK_HEARTBEAT/.test(src)) wrapped.push(WATCH_KICK_HEARTBEAT);
      }
    }
  }
  if (existsSync("src/app/api/cron")) walk("src/app/api/cron");
  check("found the wrapped crons", wrapped.length >= 5, wrapped.join(", "));
  for (const name of [...wrapped, WATCH_HEARTBEAT]) {
    check(`${name} is in CRON_NAMES`, (CRON_NAMES as readonly string[]).includes(name));
    check(`${name} has an allowed gap in the watch`, new RegExp(`"${name}":`).test(gapTable));
  }
  check("the watch's own gap is 2 hours", /"incident-watch": 2\b/.test(gapTable));
  check("a watch gap issue carries the [incident-watch:gap] tag", watch.includes("[incident-watch:gap]"));

  console.log("5. the watch stamps its run");
  check("the watch POSTs its heartbeat after a real run", /async function stampRun\(\)/.test(watch) && /await stampRun\(\);/.test(watch) && /if \(DRY \|\| !HEALTH_TOKEN\) return;/.test(watch));
  const route = readFileSync("src/app/api/ops/incidents/route.ts", "utf8");
  check("POST /api/ops/incidents stamps incident-watch behind HEALTH_TOKEN", /export async function POST/.test(route) && /markCronOk\(WATCH_HEARTBEAT\)/.test(route) && /if \(!authorized\(req\)\)/.test(route));

  console.log("6. Dec 20 (#944, #945): the gap says why the kick could not restart the watch, once");
  const WATCH_LAST = Date.parse("2026-12-20T07:55:00Z");
  const KICK_AT = Date.parse("2026-12-20T13:37:00Z");
  const { out: dec20, lines: dec20Lines } = await captureErrorsAsync(() =>
    runWatchKick({ lastRunMs: WATCH_LAST, nowMs: KICK_AT, dispatch: () => dispatchWatch({ token: undefined, repo: "greenpantsisaiah/dynastygeneral" }) }),
  );
  const gapLine = dec20Lines.find((l) => l[0] === "[incident-watch:gap]");
  check("no token: the kick reports no_token", !dec20.kick.kicked && "reason" in dec20.kick && dec20.kick.reason === "no_token");
  check("the gap incident names the missing GH_WATCH_TOKEN", !!gapLine && String(gapLine[1]).includes("GH_WATCH_TOKEN is not set in Vercel"), String(gapLine?.[1]));
  const { lines: refusedLines } = await captureErrorsAsync(() =>
    runWatchKick({ lastRunMs: WATCH_LAST, nowMs: KICK_AT, dispatch: async () => ({ kicked: false, reason: "dispatch_failed", status: 403 }) }),
  );
  check("a refused dispatch: the gap names GitHub's status", refusedLines.some((l) => l[0] === "[incident-watch:gap]" && String(l[1]).includes("GitHub answered 403")));
  const { lines: startedLines } = await captureErrorsAsync(() =>
    runWatchKick({ lastRunMs: WATCH_LAST, nowMs: KICK_AT, dispatch: async () => ({ kicked: true }) }),
  );
  check("a started run: the gap says so", startedLines.some((l) => l[0] === "[incident-watch:gap]" && String(l[1]).includes("the kick started a watch run")));

  const helperSrc = watch.match(/function kickLoggedGap\(lastWatchMs, lastKickMs, maxH\) \{([\s\S]*?)\n\}/)?.[1];
  check("the watch has the one-fault-one-issue guard", !!helperSrc && /kickLoggedGap\(last, log\.cron\["incident-watch-kick"\], maxH\)/.test(watch));
  const kickLoggedGap = helperSrc ? (new Function("lastWatchMs", "lastKickMs", "maxH", helperSrc) as (a: number | null, b: number | null, c: number) => boolean) : () => false;
  check("kick ran at 13:37 after a 07:55 watch: the kick already filed it, no second issue", kickLoggedGap(WATCH_LAST, KICK_AT, 2));
  check("kick last ran before the gap passed 2 hours: the watch still files it", !kickLoggedGap(WATCH_LAST, WATCH_LAST + 1.5 * H, 2));
  check("kick never stamped (Vercel cron down): the watch still files it", !kickLoggedGap(WATCH_LAST, null, 2));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
