/**
 * Activation and week-2 return per signup cohort (#365), shown on
 * /admin/growth. Pure: takes rows from summarizeProductEvents.
 */
import { shareLine, type CohortRow } from "@/lib/growth/product-events";

export function CohortTable({ title, rows, showSource }: { title: string; rows: CohortRow[]; showSource: boolean }) {
  if (rows.length === 0) {
    return (
      <div className="mt-6 rounded-md border border-border-soft bg-surface px-5 py-6 text-center text-sm text-muted">
        {title}: no accounts in this window.
      </div>
    );
  }
  return (
    <div className="mt-6">
      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">{title}</div>
      <div className="mt-2 overflow-x-auto rounded-lg border border-border-soft">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-surface font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
            <tr>
              <th className="px-3 py-2">Week of</th>
              {showSource && <th className="px-3 py-2">Source</th>}
              <th className="px-3 py-2 text-right">Accounts</th>
              <th className="px-3 py-2 text-right text-accent">Activated</th>
              <th className="px-3 py-2 text-right">Brief link</th>
              <th className="px-3 py-2 text-right text-accent">Week 2</th>
              <th className="px-3 py-2 text-right">Coach</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.week_start_ms}|${r.source}`} className="border-t border-border-soft">
                <td className="px-3 py-2 font-mono text-xs">{r.week}</td>
                {showSource && <td className="px-3 py-2">{r.source}</td>}
                <td className="px-3 py-2 text-right tabular-nums">{r.accounts}</td>
                <td className="px-3 py-2 text-right tabular-nums">{shareLine(r.activated, r.accounts)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{shareLine(r.opened_brief, r.accounts)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {shareLine(r.week2_returned, r.accounts)}
                  {r.week2_open ? " (open)" : ""}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{shareLine(r.coach_users, r.accounts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
