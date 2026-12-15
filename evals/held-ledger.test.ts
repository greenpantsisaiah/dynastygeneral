/**
 * Held recipients never go missing (2026-12-07, coordinator via the Game Day
 * thread). On Sat Dec 5 the content check held the game-day email for the
 * Dynasty Equity & Inclusion manager (a false hold, fixed in #443). The cron
 * counted the hold but wrote no ledger row, so nothing afterwards could say
 * that person never got the email.
 *
 * Locks: a held send writes a `held` row and never overwrites a sent one; a
 * later run can claim a held row; one helper says who is held and still not
 * sent; the Send now result, the daily stats and the practice run all read
 * it; every cron's hold branch writes the row.
 *
 *   npm run test:held-ledger
 */
import { readFileSync } from "node:fs";
import { HELD_STATUS, heldWithoutSend, ledgerWeek } from "../src/lib/email/held-ledger";
import { claimSend, recordHeld } from "../src/lib/email/send-claim";
import { sendNowResultView } from "../src/lib/email/send-now-result";
import { buildDailyFunnel, renderDailyMarkdown, type DailyFunnelInput } from "../src/lib/growth/daily-funnel";

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok" : "FAIL"}  ${name}${ok || detail === "" ? "" : `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ---------- the ledger helper ----------
const GD = "game_day_2026_w14_2026-12-05.gd9";
const DEI_REASON = 'lineup button "Fix Dynasty Equity Inclusion lineup" does not say which league it opens';
check("ledgerWeek: game day broadcast", JSON.stringify(ledgerWeek(GD)) === JSON.stringify({ email: "game_day", week: "game_day_2026_w14" }), ledgerWeek(GD));
check("ledgerWeek: preview is not a send", ledgerWeek("game_day_2026_w14_preview_2026-12-05.gd9") === null);
check("ledgerWeek: weekly brief", ledgerWeek("weekly_brief_2026_w14_2026-12-01.desk20")?.week === "weekly_brief_2026_w14");
check("ledgerWeek: opt-out and notice rows are not sends", ledgerWeek("weekly_brief_optout") === null && ledgerWeek("send_notice_game-day_x") === null);

const dec5 = heldWithoutSend([
  { user_id: "dei", kind: GD, status: HELD_STATUS, error_message: JSON.stringify([DEI_REASON]) },
  { user_id: "a", kind: GD, status: "sent" },
  { user_id: "b", kind: GD, status: HELD_STATUS, error_message: "[]" },
  { user_id: "b", kind: "game_day_2026_w14_2026-12-06.gd10", status: "sent" },
  { user_id: "c", kind: "game_day_2026_w14_preview_x", status: HELD_STATUS },
]);
check("Dec 5: the held manager is listed with the check's reason", dec5.length === 1 && dec5[0].user_id === "dei" && dec5[0].reasons[0] === DEI_REASON, dec5);
check("a hold cleared by a later send of the same week (any version) is not listed", !dec5.some((h) => h.user_id === "b"));
check("a held preview is not a missing recipient", !dec5.some((h) => h.user_id === "c"));
check("welcome: a closed held welcome counts", heldWithoutSend([{ user_id: "w", kind: "welcome_brief", status: "skipped_lint_blocked" }]).length === 1);

// ---------- recordHeld / claimSend against a fake table ----------
type Row = { user_id: string; league_id: string; kind: string; status: string; sent_at: string; error_message: string | null };
function fakeDb(rows: Map<string, Row>) {
  const key = (r: { user_id: string; league_id: string; kind: string }) => `${r.user_id}|${r.league_id}|${r.kind}`;
  return {
    from: () => ({
      upsert: (row: Row, opts: { ignoreDuplicates?: boolean }) => ({
        select: async () => {
          if (rows.has(key(row)) && opts.ignoreDuplicates) return { data: [], error: null };
          rows.set(key(row), { ...row });
          return { data: [{ user_id: row.user_id }], error: null };
        },
      }),
      update: (patch: Partial<Row>) => {
        const f: Record<string, string> = {};
        let allowed: string[] | null = null;
        let orExpr = "";
        const run = async () => {
          const r = rows.get(`${f.user_id}|${f.league_id}|${f.kind}`);
          if (!r) return { data: [], error: null };
          let ok = true;
          if (allowed) ok = allowed.includes(r.status);
          if (orExpr) {
            const stale = /sent_at\.lt\."([^"]+)"/.exec(orExpr)?.[1] ?? "";
            const eqs = [...orExpr.matchAll(/(?:^|,)status\.eq\.(\w+)(?=,|$)/g)].map((m) => m[1]);
            ok = eqs.includes(r.status) || (r.status === "sending" && r.sent_at < stale);
          }
          if (!ok) return { data: [], error: null };
          Object.assign(r, patch);
          return { data: [{ user_id: r.user_id }], error: null };
        };
        const chain: Record<string, unknown> = {
          eq: (c: string, v: string) => ((f[c] = v), chain),
          in: (_c: string, v: string[]) => ((allowed = v), chain),
          or: (e: string) => ((orExpr = e), chain),
          select: run,
          then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => run().then(res, rej),
        };
        return chain;
      },
    }),
  };
}

async function main() {
  const rows = new Map<string, Row>();
  const db = fakeDb(rows);
  await recordHeld(db, "dei", GD, [DEI_REASON]);
  const r = [...rows.values()][0];
  check("held send writes a held row with the reasons", r?.status === HELD_STATUS && JSON.parse(r.error_message ?? "[]")[0] === DEI_REASON, r);
  check("the next run (check fixed) can claim the held person", await claimSend(db, "dei", GD));
  check("the claim turns the row into sending", r.status === "sending", r.status);
  r.status = "sent";
  await recordHeld(db, "dei", GD, ["late hold"]);
  check("a hold never overwrites a sent row", r.status === "sent", r.status);
  check("a second run cannot claim a sent row", !(await claimSend(db, "dei", GD)));

  // ---------- Send now result ----------
  const v = sendNowResultView({ sent: 20, skipped: 2, held_without_send: [{ user: "deiman", reasons: [DEI_REASON] }] });
  check("Send now: a run that sent everyone it reached still names who is held", v.title === "Sent to 20, 1 held this week" && v.tone === "partial", v);
  check("Send now: the held person is named with the reason", v.lines.some((l) => l.startsWith("Held this week and still without it: deiman (") && l.includes(DEI_REASON)), v.lines);
  const unread = sendNowResultView({ sent: 20, held_without_send: null });
  check("Send now: an unreadable ledger is said, not hidden", unread.lines.some((l) => /could not be read/.test(l)), unread.lines);
  const clean = sendNowResultView({ sent: 22, held_without_send: [] });
  check("Send now: nobody held reads as done", clean.title === "Sent to everyone (22)" && clean.status === "Done");

  // ---------- daily stats ----------
  const D = (d: string, t: string) => new Date(`${d}T${t}:00-06:00`).toISOString();
  const input: DailyFunnelInput = {
    nowMs: Date.parse(D("2026-12-07", "05:45")),
    days: 8,
    excluded: new Set(),
    users: [
      { id: "dei", email: "dei@gmail.com", created_at: "2026-11-01T00:00:00.000Z", has_sleeper: true },
      { id: "a", email: "a@gmail.com", created_at: "2026-11-01T00:00:00.000Z", has_sleeper: true },
      { id: "t1", email: "dg-reviewer-1@example.com", created_at: "2026-11-01T00:00:00.000Z", has_sleeper: true },
    ],
    events: [],
    coach: [],
    sends: [
      { user_id: "dei", kind: GD, status: HELD_STATUS, sent_at: D("2026-12-05", "10:00") },
      { user_id: "a", kind: GD, status: "sent", sent_at: D("2026-12-05", "10:00") },
      { user_id: "t1", kind: GD, status: HELD_STATUS, sent_at: D("2026-12-05", "10:00") },
    ],
    activeUsersByDay: null,
    resend: null,
    tracking: null,
    paid: null,
    checkouts: null,
    offerOpen: true,
    cleanSinceMs: 0,
  };
  const f = buildDailyFunnel(input);
  check("daily stats: the held real account is counted, the team account is not", f.held_without_send.game_day === 1 && f.held_without_send.weekly_brief === 0, f.held_without_send);
  const md = renderDailyMarkdown(f);
  check("daily stats: the report says who is held and still not sent", /\*\*Held, still not sent:\*\* 1 game day/i.test(md), md.split("\n").find((l) => l.includes("Held")));
  const none = renderDailyMarkdown(buildDailyFunnel({ ...input, sends: input.sends.filter((s) => s.status === "sent") }));
  check("daily stats: nobody held says so", none.includes("**Held, still not sent:** nobody."));
  check("daily stats: no username or id in the report", !/dei@|\bdei\b/.test(md));

  // ---------- every cron writes the row, the practice run covers game day ----------
  const gd = readFileSync("src/app/api/cron/game-day/route.ts", "utf8");
  const wb = readFileSync("src/app/api/cron/weekly-brief/route.ts", "utf8");
  check("game day: the hold branch records the held row", /result\.lint_blocked\+\+[\s\S]{0,600}recordHeld\(admin, userId, sendKind, verdict\.block\)/.test(gd));
  check("weekly brief: the hold branch records the held row", /\[cron:weekly-brief:lint\][\s\S]{0,300}recordHeld\(admin, userId, sendKind, verdict\.block\)/.test(wb));
  check("both crons return held_without_send from the ledger", gd.includes("loadHeldWithoutSend(admin, weekPrefix)") && wb.includes("loadHeldWithoutSend(admin, `${weekKind}_`)"));
  const dry = readFileSync("src/app/api/ops/email-dry-run/route.ts", "utf8");
  check("practice run accepts the game-day email", dry.includes('"game-day"') && /runGameDay/.test(dry));
  check("game day practice run lists every person, eligible or not", /audit \? \{ audit: auditRows \}/.test(gd) && /note\("nothing_to_set"\)/.test(gd) && /note\("no_read"\)/.test(gd));
  const wf = readFileSync(".github/workflows/email-dry-run.yml", "utf8");
  check("practice run workflow can be dispatched for game day", /options: \[weekly-brief, game-day\]/.test(wf) && /EMAIL: \$\{\{ inputs\.email/.test(wf));
  const { report } = await import("../scripts/ops/email-dry-run.mjs");
  const rep = report({ template: "gd10", week: 15, audit: [{ user: "deiman", status: "would_send", block: [], warn: [] }, { user: "x", status: "nothing_to_set", block: [], warn: [] }] });
  check("practice run report reads game-day rows", /1 of 2 would send/.test(rep.head) && /1 nothing to set this week/.test(rep.head) && rep.table.includes("deiman"), rep.head);

  const words = [v, unread, clean].flatMap((x) => [x.title, x.status, ...x.lines]).join(" ") + md + none;
  check("no em dash", !words.includes("—"));
  console.log(failed ? `\n${failed} failed` : "\nheld ledger: all checks passed");
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
