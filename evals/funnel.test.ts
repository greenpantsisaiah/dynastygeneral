/**
 * First-party funnel regression (issue #231).
 *
 *   npx tsx --tsconfig tsconfig.json evals/funnel.test.ts
 *
 * Locks the outcome mapping, per-field salvage of client events, the
 * "an event write failure never fails a signup" rule, and the daily
 * per-channel summary the admin page renders.
 */
import { readFileSync } from "node:fs";
import {
  FUNNEL_OUTCOMES,
  buildFunnelRow,
  outcomeForBranch,
  parseClientFunnelEvent,
  isMissingTableError,
  recordFunnelEvent,
  summarizeFunnel,
  type SignupBranch,
} from "../src/lib/growth/funnel";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("\n── outcome mapping ──");
  const expected: Record<SignupBranch, string> = {
    created: "ok",
    existing: "existing",
    rate_limited: "rate_limited",
    unreadable_body: "invalid",
    invalid_email: "invalid",
    invalid_username: "invalid",
    username_not_found: "bad_username",
    sleeper_down: "sleeper_down",
    offline: "server_error",
    create_failed: "server_error",
  };
  for (const [branch, outcome] of Object.entries(expected)) {
    check(`${branch} -> ${outcome}`, outcomeForBranch(branch as SignupBranch) === outcome);
  }
  check(
    "every outcome is reachable from some branch",
    FUNNEL_OUTCOMES.every((o) => Object.values(expected).includes(o)),
  );

  console.log("\n── client event parsing (salvage per field) ──");
  check("unknown event rejected", parseClientFunnelEvent({ event: "x" }) === null);
  check(
    "signup_result is server-only",
    parseClientFunnelEvent({ event: "signup_result", outcome: "ok" }) === null,
  );
  check("non-object rejected", parseClientFunnelEvent("landing_view") === null);
  const bad = parseClientFunnelEvent({
    event: "landing_view",
    visit_id: "../../etc",
    source: { utm_source: "Reddit", utm_medium: "<script>" },
  });
  check("bad visit id dropped, event kept", bad?.event === "landing_view" && bad.visit_id === null);
  check(
    "good source field kept, bad one dropped",
    bad?.utm_source === "reddit" && bad.utm_medium === null,
  );
  const good = parseClientFunnelEvent({ event: "signup_submit", visit_id: "abcdef1234567890" });
  check("valid visit id kept", good?.visit_id === "abcdef1234567890");
  check(
    "row carries no email, ip, or username field",
    Object.keys(buildFunnelRow({ event: "landing_view" })).every(
      (k) => !/email|ip|username/i.test(k),
    ),
  );

  console.log("\n── write failure never fails a signup ──");
  const origErr = console.error;
  console.error = () => {};
  let threw = false;
  try {
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => {
      throw new Error("no service role key");
    });
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => ({
      from: () => ({ insert: () => Promise.reject(new Error("network down")) }),
    }));
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => ({
      from: () => ({
        insert: async () => ({ error: { message: 'relation "funnel_events" does not exist' } }),
      }),
    }));
  } catch {
    threw = true;
  }
  console.error = origErr;
  check("recordFunnelEvent swallows throw, reject, and DB error", !threw);

  console.log("\n── missing funnel_events table (migration 0020 not applied) stays silent ──");
  {
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void logged.push(a);
    let t = false;
    const dbErr = (error: { message: string; code?: string }) => () => ({
      from: () => ({ insert: async () => ({ error }) }),
    });
    try {
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "x", code: "42P01" }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "x", code: "PGRST205" }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "Could not find the table 'public.funnel_events' in the schema cache" }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: 'relation "funnel_events" does not exist' }));
      await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), () => ({
        from: () => ({ insert: () => Promise.reject({ code: "42P01", message: "undefined table" }) }),
      }));
    } catch {
      t = true;
    }
    const quiet = logged.length;
    await recordFunnelEvent(buildFunnelRow({ event: "landing_view" }), dbErr({ message: "permission denied", code: "42501" }));
    console.error = orig;
    check("missing-table errors (42P01, PGRST205, message forms, thrown) neither throw nor console.error", !t && quiet === 0, `logged ${quiet}`);
    check("a different DB error is still logged", logged.length === 1);
    check("isMissingTableError rejects unrelated errors", !isMissingTableError({ code: "23505", message: "duplicate key" }) && !isMissingTableError(null) && !isMissingTableError("x"));
    const admin = readFileSync("src/app/admin/growth/page.tsx", "utf8");
    check("/admin/growth treats a missing table as a plain note, not an error box", /isMissingTableError\(error\)/.test(admin) && /error && !tableMissing/.test(admin));
    check("/admin/growth never console.errors on the events query", !/console\.error\([^)]*funnel_events/.test(admin) && !/if \(error\) console/.test(admin));
  }

  const route = readFileSync("src/app/api/brief-signup/route.ts", "utf8");
  check("brief-signup writes results after the response", /after\(write\)/.test(route));
  check(
    "brief-signup has no un-wrapped Response.json return",
    !/^\s*return Response\.json/m.test(route),
  );
  const funnelRoute = readFileSync("src/app/api/funnel/route.ts", "utf8");
  check("/api/funnel always answers 204", !/status: (4|5)\d\d/.test(funnelRoute));

  console.log("\n── summary ──");
  const ev = (
    t: string,
    event: "landing_view" | "signup_form_start" | "signup_submit" | "signup_result",
    visit_id: string | null,
    utm_source: string | null,
    referrer_host: string | null,
    outcome: "ok" | "bad_username" | null = null,
  ) => ({ created_at: `2026-11-29T${t}Z`, event, outcome, visit_id, utm_source, referrer_host });
  const rows = summarizeFunnel(
    [
      ev("10:00:00", "landing_view", "v1", "reddit", null),
      ev("10:01:00", "landing_view", "v1", "reddit", null),
      ev("10:02:00", "landing_view", "v2", null, "google.com"),
      ev("10:03:00", "signup_form_start", "v1", "reddit", null),
      ev("10:04:00", "signup_submit", "v1", "reddit", null),
      ev("10:04:05", "signup_result", "v1", "reddit", null, "ok"),
      ev("10:05:00", "signup_result", null, null, null, "bad_username"),
    ],
    [{ created_at: "2026-11-29T10:04:05Z", utm_source: "reddit" }],
  );
  const reddit = rows.find((r) => r.channel === "reddit");
  check("repeat views by one visit count once", reddit?.visits === 1);
  check(
    "reddit funnel row",
    reddit?.form_starts === 1 &&
      reddit.submits === 1 &&
      reddit.results.ok === 1 &&
      reddit.accounts === 1,
  );
  check(
    "referrer host is the channel when no utm",
    rows.some((r) => r.channel === "google.com" && r.visits === 1),
  );
  check(
    "no source is direct",
    rows.find((r) => r.channel === "direct")?.results.bad_username === 1,
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
