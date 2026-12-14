/**
 * Activation and week-2 return per signup week and source (issue #365), for
 * the Monday report. Same numbers as /admin/growth (summarizeProductEvents).
 *
 *   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     npx tsx --tsconfig tsconfig.json scripts/report-product-events.ts [--days=56]
 *
 * Read-only. Prints counts only, never an email or account id.
 */
import { createClient } from "@supabase/supabase-js";
import { isMissingTableError } from "../src/lib/growth/funnel";
import {
  shareLine,
  summarizeProductEvents,
  type CohortAccount,
  type CohortRow,
  type ProductEventRead,
} from "../src/lib/growth/product-events";
import { excludedEmailsFromEnv, isInternalAccount } from "../src/lib/growth/weekly-funnel";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const days = Number(process.argv.find((a) => a.startsWith("--days="))?.split("=")[1] ?? 56);
  const nowMs = Date.now();
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  const sb = createClient(url, key);
  const excluded = excludedEmailsFromEnv(process.env);

  const accounts: CohortAccount[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      if (u.created_at < since || isInternalAccount(u.email, excluded)) continue;
      const utm = (u.user_metadata as { signup_utm?: { utm_source?: string; referrer_host?: string } } | null)?.signup_utm;
      accounts.push({ id: u.id, created_at: u.created_at, utm_source: utm?.utm_source ?? null, referrer_host: utm?.referrer_host ?? null });
    }
    if (data.users.length < 1000) break;
  }

  const events: ProductEventRead[] = [];
  for (let from = 0; from < 200_000; from += 1000) {
    const { data, error } = await sb
      .from("product_events")
      .select("created_at, user_id, event, source")
      .gte("created_at", since)
      .order("created_at")
      .range(from, from + 999);
    if (error) {
      if (isMissingTableError(error)) {
        console.log("product_events is not collecting yet: migration 0022 has not been applied.");
        return;
      }
      throw new Error(error.message);
    }
    events.push(...((data ?? []) as ProductEventRead[]));
    if (!data || data.length < 1000) break;
  }

  const s = summarizeProductEvents(events, accounts, nowMs);
  const table = (rows: CohortRow[], withSource: boolean) => {
    const L = [
      `| Week of |${withSource ? " Source |" : ""} Accounts | Activated | Brief link | Week 2 | Coach |`,
      `|---|${withSource ? "---|" : ""}---:|---:|---:|---:|---:|`,
    ];
    for (const r of rows) {
      L.push(
        `| ${r.week} |${withSource ? ` ${r.source} |` : ""} ${r.accounts} | ${shareLine(r.activated, r.accounts)} | ${shareLine(r.opened_brief, r.accounts)} | ${shareLine(r.week2_returned, r.accounts)}${r.week2_open ? " (open)" : ""} | ${shareLine(r.coach_users, r.accounts)} |`,
      );
    }
    return L.join("\n");
  };
  console.log(`## Activation and week-2 return (accounts from the last ${days} days, team and test accounts left out)\n`);
  console.log(table(s.weeks, false));
  console.log("\n### By source\n");
  console.log(table(s.bySource, true));
}

main().catch((err) => {
  console.error("[report-product-events]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
  process.exit(1);
});
