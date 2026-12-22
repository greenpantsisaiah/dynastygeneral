/**
 * Render drift between an email's preview notice and its broadcast (#696).
 *
 *   npx tsx --tsconfig tsconfig.json evals/render-drift.test.ts
 *
 * The Tue Dec 15 brief broadcast code from seven PRs merged after its
 * preview, under the same template version, and nothing could tell. Now the
 * build stamps a fingerprint of the code each guarded email renders with, the
 * notice stores it, and the broadcast compares: a different fingerprint logs
 * `[email:render-drift]` (an incident) and the send still goes.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { judgeRenderDrift, checkRenderDrift, recordRenderStamp, renderKind, parseRenderStamp, currentRenderStamp } from "../src/lib/email/render-drift";
import type { SendSlot } from "../src/lib/email/holds";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fp = require("../scripts/lib/render-fingerprint.cjs") as {
  RENDER_ENTRIES: Record<string, string>;
  renderFiles: (root: string, entry: string) => string[];
  renderFingerprint: (root: string, entry: string) => string;
  renderFingerprints: (root: string) => Record<string, string>;
};

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

/** A fake notifications table: upsert by (user, league, kind), select by kind. */
function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
    from: () => ({
      upsert: async (row: Record<string, unknown>) => {
        rows.set(`${row.user_id}|${row.league_id}|${row.kind}`, row);
        return { error: null };
      },
      select: () => {
        const f: Record<string, string> = {};
        const q = {
          eq: (k: string, v: string) => {
            f[k] = v;
            return Object.keys(f).length === 2 ? Promise.resolve({ data: [...rows.values()].filter((r) => Object.entries(f).every(([kk, vv]) => r[kk] === vv)), error: null }) : q;
          },
        };
        return q;
      },
    }),
  };
}

function captureErrors<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => lines.push(a.map(String).join(" "));
  return fn().then(
    (out) => {
      console.error = orig;
      return { out, lines };
    },
    (e) => {
      console.error = orig;
      throw e;
    },
  );
}

async function main() {
  const root = path.join(__dirname, "..");
  const slot: SendSlot = { email: "weekly-brief", version: "2026-12-20.test", slot: "2026-12-22" };

  console.log("1. The judge (QA fixture: notice A, broadcast B)");
  const A = { fingerprint: "aaaa", sha: "1111111" };
  const B = { fingerprint: "bbbb", sha: "2222222" };
  check("A at notice, A at broadcast: same", judgeRenderDrift([A], A).status === "same");
  const d = judgeRenderDrift([A], B);
  check("A at notice, B at broadcast: drift", d.status === "drift");
  check("drift names both stamps and the commits merged in between", d.status === "drift" && d.notice.fingerprint === "aaaa" && d.current.fingerprint === "bbbb" && d.compare === "https://github.com/greenpantsisaiah/dynastygeneral/compare/1111111...2222222", d.status === "drift" ? d.compare ?? "" : "");
  check("two admins, one saw an older render: drift", judgeRenderDrift([B, A], B).status === "drift");
  check("no stamp stored: unknown, not drift", judgeRenderDrift([], A).status === "unknown");
  check("a build without a fingerprint: unknown", judgeRenderDrift([A], null).status === "unknown");
  check("a corrupt stamp reads as none", parseRenderStamp("{") === null && parseRenderStamp(null) === null && parseRenderStamp(JSON.stringify(A))?.fingerprint === "aaaa");

  console.log("\n2. Notice writes, broadcast reads (fake table)");
  const db = fakeDb();
  process.env.EMAIL_RENDER_FP_WEEKLY_BRIEF = "aaaa";
  process.env.EMAIL_RENDER_SHA = "1111111";
  await recordRenderStamp(db, "admin-1", "weekly-brief", slot);
  const stored = db.rows.get(`admin-1|*|${renderKind(slot)}`);
  check("the notice run stores the build's stamp on the render kind", !!stored && parseRenderStamp(stored.error_message as string)?.fingerprint === "aaaa", renderKind(slot));
  const same = await captureErrors(() => checkRenderDrift(db, "weekly-brief", slot));
  check("same build at broadcast: status same, nothing logged", same.out.status === "same" && same.lines.length === 0, same.lines.join(" | "));
  process.env.EMAIL_RENDER_FP_WEEKLY_BRIEF = "bbbb";
  process.env.EMAIL_RENDER_SHA = "2222222";
  const drift = await captureErrors(() => checkRenderDrift(db, "weekly-brief", slot));
  check("new build at broadcast: drift", drift.out.status === "drift");
  check("drift logs [email:render-drift] with version, both fingerprints and the compare page", drift.lines.length === 1 && drift.lines[0].startsWith("[email:render-drift]") && /2026-12-20\.test/.test(drift.lines[0]) && /aaaa/.test(drift.lines[0]) && /bbbb/.test(drift.lines[0]) && /compare\/1111111\.\.\.2222222/.test(drift.lines[0]), drift.lines[0]);
  const otherSlot = { ...slot, slot: "2026-12-29" };
  const none = await captureErrors(() => checkRenderDrift(db, "weekly-brief", otherSlot));
  check("a slot with no stored stamp: unknown, quiet outside production", none.out.status === "unknown" && none.lines.length === 0);
  process.env.VERCEL_ENV = "production";
  const prodNone = await captureErrors(() => checkRenderDrift(db, "weekly-brief", otherSlot));
  check("in production a missing stamp is an incident too ([email:render-stamp])", prodNone.lines.some((l) => l.startsWith("[email:render-stamp]")));
  delete process.env.VERCEL_ENV;
  delete process.env.EMAIL_RENDER_FP_WEEKLY_BRIEF;
  delete process.env.EMAIL_RENDER_SHA;
  check("no env, no stamp (tests and dev)", currentRenderStamp("weekly-brief") === null);

  console.log("\n3. The fingerprint follows the render code, not the data");
  const files = fp.renderFiles(root, fp.RENDER_ENTRIES["weekly-brief"]);
  // The weekly email renders from one sealed file, so the engine is out of its route on purpose.
  check("weekly closure opens the sealed file, never the old brief", files.includes("src/lib/email/sealed-read/seal.ts") && !files.includes("src/lib/email/weekly-brief.ts"));
  check("brief closure leaves out the landing page and Coach's route", !files.some((f) => f.startsWith("src/components/landing/") || f.startsWith("src/app/api/coach/")));
  const gd = fp.renderFiles(root, fp.RENDER_ENTRIES["game-day"]);
  check("game-day closure includes its email and lineup files", gd.includes("src/lib/email/game-day/email.ts") && gd.includes("src/lib/email/game-day/lineup.ts"));
  check("the fingerprint is stable run to run", fp.renderFingerprint(root, fp.RENDER_ENTRIES["weekly-brief"]) === fp.renderFingerprint(root, fp.RENDER_ENTRIES["weekly-brief"]));
  check("the two emails have their own fingerprints", (() => { const x = fp.renderFingerprints(root); return /^[0-9a-f]{16}$/.test(x["weekly-brief"]) && /^[0-9a-f]{16}$/.test(x["game-day"]) && x["weekly-brief"] !== x["game-day"]; })());
  // A small tree: the route imports a renderer through "@/", which imports a helper relatively.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "render-fp-"));
  const w = (rel: string, src: string) => {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), src);
  };
  w("src/app/route.ts", 'import { render } from "@/lib/render";\nexport const GET = () => render();\n');
  w("src/lib/render.ts", 'import { line } from "./line";\nimport type { X } from "@/lib/types";\nexport const render = () => line;\n');
  w("src/lib/line.ts", 'export const line = "Hold.";\n');
  w("src/lib/types.ts", "export type X = 1;\n");
  w("src/lib/unrelated.ts", "export const y = 1;\n");
  const before = fp.renderFingerprint(tmp, "src/app/route.ts");
  w("src/lib/unrelated.ts", "export const y = 2;\n");
  check("a file the email never imports does not move it", fp.renderFingerprint(tmp, "src/app/route.ts") === before);
  w("src/lib/line.ts", 'export const line = "Hold the core.";\n');
  check("a copy change two imports deep moves it", fp.renderFingerprint(tmp, "src/app/route.ts") !== before);
  fs.rmSync(tmp, { recursive: true, force: true });

  console.log("\n4. Wiring");
  const cfg = fs.readFileSync(path.join(root, "next.config.ts"), "utf8");
  check("next.config.ts stamps both fingerprints and the commit at build", /EMAIL_RENDER_FP_WEEKLY_BRIEF/.test(cfg) && /EMAIL_RENDER_FP_GAME_DAY/.test(cfg) && /EMAIL_RENDER_SHA:\s*process\.env\.VERCEL_GIT_COMMIT_SHA/.test(cfg) && /render-fingerprint\.cjs/.test(cfg));
  for (const [email, rel] of Object.entries(fp.RENDER_ENTRIES)) {
    // A sealed email cannot drift between preview and send: its version is the file.
    if (email === "weekly-brief") continue;
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    check(`${email}: the notice stores the stamp after a sent preview`, new RegExp(`if \\(notice && !sendErr && !dry\\) await recordRenderStamp\\(admin, userId, "${email}", slot\\)`).test(src));
    check(`${email}: the broadcast checks drift and reports it`, new RegExp(`checkRenderDrift\\(admin, "${email}", slot\\)`).test(src) && /render_drift: renderDrift/.test(src));
    check(`${email}: drift never returns early (the send still goes)`, !/renderDrift[^\n]*return NextResponse/.test(src));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
