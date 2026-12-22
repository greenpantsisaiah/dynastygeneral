/**
 * Send-safety regression for email Send now (PR #335 review, 2026-12-02).
 *
 *   npx tsx --tsconfig tsconfig.json evals/send-claim.test.ts
 *
 * Locks: overlapping broadcast runs never email one person twice (the
 * per-recipient claim), a preview's Send now link is bound to the send it
 * previewed, a tokenless admin POST must be same-origin, and both crons
 * claim before they call Resend.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { claimSend, STALE_CLAIM_MINUTES } from "../src/lib/email/send-claim";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Row = { user_id: string; league_id: string; kind: string; status: string; sent_at: string; error_message: string | null };

/**
 * In-memory stand-in for the two Supabase calls claimSend makes, with
 * Postgres semantics that matter here: the insert-or-ignore and the
 * conditional update each apply atomically, and each yields to the event
 * loop first so two runs interleave like two requests would.
 */
function fakeDb(rows: Map<string, Row>) {
  const key = (r: { user_id: string; league_id: string; kind: string }) => `${r.user_id}|${r.league_id}|${r.kind}`;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return {
    from: () => ({
      upsert: (row: Row, opts: { ignoreDuplicates?: boolean }) => ({
        select: async () => {
          await tick();
          if (rows.has(key(row))) {
            if (opts.ignoreDuplicates) return { data: [], error: null };
          }
          rows.set(key(row), { ...row });
          return { data: [{ user_id: row.user_id }], error: null };
        },
      }),
      update: (patch: Partial<Row>) => {
        const f: Record<string, string> = {};
        let orExpr = "";
        const chain = {
          eq: (c: string, v: string) => ((f[c] = v), chain),
          or: (e: string) => ((orExpr = e), chain),
          select: async () => {
            await tick();
            const r = rows.get(`${f.user_id}|${f.league_id}|${f.kind}`);
            if (!r) return { data: [], error: null };
            const stale = /sent_at\.lt\."([^"]+)"/.exec(orExpr)?.[1] ?? "";
            const ok = r.status === "failed" || (r.status === "sending" && r.sent_at < stale);
            if (!ok) return { data: [], error: null };
            Object.assign(r, patch);
            return { data: [{ user_id: r.user_id }], error: null };
          },
        };
        return chain;
      },
    }),
  };
}

async function main() {
  console.log("\n── per-recipient send claim ──");
  {
    const rows = new Map<string, Row>();
    const db = fakeDb(rows);
    const results = await Promise.all([claimSend(db, "u1", "wb_w13_v"), claimSend(db, "u1", "wb_w13_v")]);
    check("two runs claiming the same person at once: exactly one sends", results.filter(Boolean).length === 1, JSON.stringify(results));
    const many = await Promise.all(Array.from({ length: 5 }, () => claimSend(db, "u2", "wb_w13_v")));
    check("five overlapping runs: exactly one sends", many.filter(Boolean).length === 1);
    check("a different person is unaffected", await claimSend(db, "u3", "wb_w13_v"));
    check("a different week or version is a new claim", await claimSend(db, "u1", "wb_w14_v"));
  }
  {
    const now = new Date("2026-12-03T02:00:00Z");
    const rows = new Map<string, Row>();
    const db = fakeDb(rows);
    const put = (status: string, ageMin: number) =>
      rows.set("u1|*|k", { user_id: "u1", league_id: "*", kind: "k", status, error_message: null, sent_at: new Date(now.getTime() - ageMin * 60_000).toISOString() });
    put("sent", 1);
    check("already sent: no second send", !(await claimSend(db, "u1", "k", now)));
    put("sending", 1);
    check("another run is sending right now: skip", !(await claimSend(db, "u1", "k", now)));
    put("sending", STALE_CLAIM_MINUTES + 1);
    check("a claim stuck past the stale limit (run died) can be retried", await claimSend(db, "u1", "k", now));
    put("failed", 1);
    const twice = await Promise.all([claimSend(db, "u1", "k", now), claimSend(db, "u1", "k", now)]);
    check("a failed send is retried by exactly one run", twice.filter(Boolean).length === 1, JSON.stringify(twice));
  }

  console.log("\n── crons claim before Resend ──");
  for (const f of ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"]) {
    const src = readFileSync(join(process.cwd(), f), "utf8");
    const claimAt = src.indexOf("await claimSend(");
    const sendAt = src.indexOf("resend.emails.send(");
    check(`${f.split("/")[4]}: broadcast claims the recipient before calling Resend`, claimAt > 0 && sendAt > claimAt);
    check(`${f.split("/")[4]}: a lost claim skips the send`, /if \(!claimed\) \{\s*result\.skipped\+\+;\s*return;/.test(src));
  }

  console.log("\n── Send now page ──");
  const page = readFileSync(join(process.cwd(), "src/app/api/email/send-now/route.ts"), "utf8");
  check("a preview link only sends the send it previewed (slot must be the current one)", /slot !== slotDate\(cronFor\(email\), new Date\(\)\)\) return \{ error: "stale"/.test(page));
  check("a tokenless admin POST must be same-origin", /method === "POST" && !sameOrigin\(request, url\)/.test(page) && /sec-fetch-site/.test(page));

  // The list moved into the shared result view (evals/send-now-result.test.ts checks its wording).
  const view = readFileSync(join(process.cwd(), "src/lib/email/send-now-result.ts"), "utf8");
  check("a blocked send lists what the content check flagged", /sendNowResultView\(result\)/.test(page) && /lint_reasons/.test(view) && /What the content check flagged/.test(view));
  for (const f of ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"]) {
    check(`${f.split("/")[4]}: counts each content-check failure`, /result\.lint_reasons\[(r|f)\] = \(result\.lint_reasons\[\1\] \?\? 0\) \+ 1/.test(readFileSync(join(process.cwd(), f), "utf8")));
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
