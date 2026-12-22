/**
 * "Export my data" returns the signed-in user's rows and nobody else's (#361).
 *
 *   npx tsx --tsconfig tsconfig.json evals/account-export.test.ts
 *
 * Runs buildAccountExport over an in-memory store holding two users in the same
 * league, so a table scoped by league alone would leak. Checks every exported
 * table, the child table (path_chronicle through path_commitments), paging past
 * one read, the waitlist email match and a failed read.
 */
import { buildAccountExport, type ExportReader } from "../src/lib/account/export";
import { EXPORT_PAGE, EXPORT_TABLES } from "../src/lib/account/export-plan";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

const ME = "user-me";
const OTHER = "user-other";
const LEAGUE = "league-shared";
const store: Record<string, Record<string, unknown>[]> = {};
let seq = 0;
function row(table: string, owner: string, extra: Record<string, unknown> = {}) {
  const r = { id: `${table}-${owner}-${seq++}`, user_id: owner, league_id: LEAGUE, created_at: `2026-12-${String(10 + (seq % 9)).padStart(2, "0")}`, ...extra };
  (store[table] ??= []).push(r);
  return r;
}
for (const t of EXPORT_TABLES) {
  if (t.scope.by !== "user_id") continue;
  row(t.table, ME);
  row(t.table, OTHER);
}
store.profiles = [{ id: ME, sleeper_username: "me" }, { id: OTHER, sleeper_username: "other" }];
store.waitlist = [{ id: "w1", email: "Me@Example.org" }, { id: "w2", email: "someone@example.org" }];
const myPath = store.path_commitments.find((r) => r.user_id === ME)!;
const otherPath = store.path_commitments.find((r) => r.user_id === OTHER)!;
store.path_chronicle = [
  { id: "c1", commitment_id: myPath.id, event_at: "2026-12-11" },
  { id: "c2", commitment_id: otherPath.id, event_at: "2026-12-12" },
];
// More product events than one read returns, to prove paging.
for (let i = 0; i < EXPORT_PAGE + 5; i++) row("product_events", ME, { event: "home_view" });

const reads: string[] = [];
let failTable: string | null = null;
const reader: ExportReader = async (q) => {
  reads.push(q.table);
  if (q.table === failTable) return { data: null, error: { message: "boom" } };
  const rows = (store[q.table] ?? []).filter((r) =>
    q.caseless ? String(r[q.column]).toLowerCase() === q.values[0].toLowerCase() : q.values.includes(String(r[q.column])),
  );
  return { data: rows.slice(q.from, q.to + 1), error: null };
};

(async () => {
  const out = await buildAccountExport(reader, { id: ME, email: "me@example.org" });
  for (const t of EXPORT_TABLES) {
    const rows = out.tables[t.table];
    check(`${t.table} is in the export`, Array.isArray(rows));
    check(`${t.table} holds only the user's rows`, (rows ?? []).every((r) => r.user_id === undefined || r.user_id === ME), JSON.stringify(rows?.find((r) => r.user_id !== ME)));
  }
  check("profile is the user's own", out.tables.profiles.length === 1 && out.tables.profiles[0].id === ME);
  check("path_chronicle reads only the user's commitments", out.tables.path_chronicle.length === 1 && out.tables.path_chronicle[0].id === "c1");
  check("waitlist matches the account email in any case", out.tables.waitlist.length === 1 && out.tables.waitlist[0].id === "w1");
  check("product_events pages past one read", out.tables.product_events.length === EXPORT_PAGE + 6, `got ${out.tables.product_events.length}`);
  check("nothing failed", out.failed.length === 0);

  failTable = "path_commitments";
  const errOut = await buildAccountExport(reader, { id: ME, email: null });
  check("a failed read is named, not printed empty", errOut.failed.includes("path_commitments") && !("path_commitments" in errOut.tables));
  check("its child table is named too", errOut.failed.includes("path_chronicle"));
  check("no email means no waitlist read", errOut.tables.waitlist.length === 0);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
