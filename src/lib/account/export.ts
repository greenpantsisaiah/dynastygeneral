/**
 * Builds the "Export my data" file from EXPORT_TABLES (issue #361). Pure over a
 * row reader so `evals/account-export.test.ts` can run it against two users'
 * rows and prove only the signed-in user's come back.
 */
import { EXPORT_PAGE, EXPORT_TABLES, type ExportTable } from "./export-plan";

export interface ExportRead {
  table: string;
  column: string;
  values: string[];
  order: string[];
  from: number;
  to: number;
  /** Match `values[0]` ignoring case (emails are stored as typed). */
  caseless?: boolean;
}

export type ExportReader = (q: ExportRead) => Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>;

export interface ExportResult {
  tables: Record<string, Record<string, unknown>[]>;
  /** Tables whose read failed; the file says so rather than printing an empty list as complete. */
  failed: string[];
}

async function readAll(read: ExportReader, t: ExportTable, column: string, values: string[], caseless = false): Promise<Record<string, unknown>[] | null> {
  if (values.length === 0) return [];
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += EXPORT_PAGE) {
    const res = await read({ table: t.table, column, values, order: t.order, from, to: from + EXPORT_PAGE - 1, ...(caseless ? { caseless } : {}) });
    if (res.error) {
      console.error(`[account-export:${t.table}]`, res.error.message);
      return null;
    }
    const rows = res.data ?? [];
    out.push(...rows);
    if (rows.length < EXPORT_PAGE) return out;
  }
}

export async function buildAccountExport(read: ExportReader, user: { id: string; email: string | null }): Promise<ExportResult> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  const failed: string[] = [];
  // Parents first, so a child table reads only ids the user's own rows carry.
  for (const t of EXPORT_TABLES) {
    const s = t.scope;
    const [column, values] =
      s.by === "user_id" ? ["user_id", [user.id]]
      : s.by === "id" ? ["id", [user.id]]
      : s.by === "email" ? ["email", user.email ? [user.email] : []]
      : [s.column, (tables[s.parent] ?? []).map((r) => String(r.id))];
    if (s.by === "parent" && failed.includes(s.parent)) {
      failed.push(t.table);
      continue;
    }
    const rows = await readAll(read, t, column, values, s.by === "email");
    if (rows === null) failed.push(t.table);
    else tables[t.table] = rows;
  }
  return { tables, failed };
}
