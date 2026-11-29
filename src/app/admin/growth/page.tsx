import { redirect } from "next/navigation";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { getAdminUser } from "@/lib/auth/admin";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  FUNNEL_OUTCOMES,
  isMissingTableError,
  summarizeFunnel,
  type AccountSource,
  type FunnelEvent,
  type FunnelOutcome,
} from "@/lib/growth/funnel";

/**
 * Signup funnel by day and channel (issue #231). Visits, form starts,
 * submits, results by outcome (first-party `funnel_events`), and accounts
 * created (auth users with signup_source landing_brief, grouped by
 * signup_utm). Gated by ADMIN_EMAILS. Plain table, no chart library.
 */
export const metadata = {
  title: "Growth · Admin",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const WINDOW_DAYS = 30;
const MAX_EVENTS = 50_000;
const USER_PAGE = 1000;
const MAX_USER_PAGES = 20;

type EventRow = {
  created_at: string;
  event: FunnelEvent;
  outcome: FunnelOutcome | null;
  visit_id: string | null;
  utm_source: string | null;
  referrer_host: string | null;
};

export default async function GrowthAdminPage() {
  const admin = await getAdminUser();
  if (!admin) redirect("/login?next=/admin/growth");

  const supabase = getAdminClient();
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();

  const { data, error } = await supabase
    .from("funnel_events")
    .select("created_at, event, outcome, visit_id, utm_source, referrer_host")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(MAX_EVENTS);

  // Migration 0020 not applied yet: show a plain note, log nothing.
  const tableMissing = isMissingTableError(error);
  const accounts: AccountSource[] = [];
  let accountsError: string | null = null;
  try {
    for (let page = 1; page <= MAX_USER_PAGES; page++) {
      const { data: u, error: uErr } = await supabase.auth.admin.listUsers({
        page,
        perPage: USER_PAGE,
      });
      if (uErr) {
        accountsError = uErr.message;
        break;
      }
      for (const user of u.users) {
        const meta = (user.user_metadata ?? {}) as {
          signup_source?: string;
          signup_utm?: { utm_source?: string; referrer_host?: string };
        };
        if (meta.signup_source !== "landing_brief") continue;
        if (user.created_at < since) continue;
        accounts.push({
          created_at: user.created_at,
          utm_source: meta.signup_utm?.utm_source ?? null,
          referrer_host: meta.signup_utm?.referrer_host ?? null,
        });
      }
      if (u.users.length < USER_PAGE) break;
    }
  } catch (err) {
    console.error(
      "[admin:growth:accounts]",
      err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err),
    );
    accountsError = "Account lookup failed.";
  }

  const rows = summarizeFunnel((data ?? []) as EventRow[], accounts);

  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <section className="mx-auto max-w-6xl px-6 py-12">
          <Ticker label="Admin · signup funnel" />
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Signup funnel by channel.
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-muted">
            Last {WINDOW_DAYS} days, UTC days. Visits, form starts and submits
            count distinct anonymous visit ids. Results count every server
            outcome. Accounts are homepage signups grouped by the channel
            stored on the account. Channel is utm_source, else the referring
            site, else direct.
          </p>
          {tableMissing && (
            <div className="mt-4 rounded-md border border-border-soft bg-surface px-4 py-3 text-xs text-muted">
              Funnel tracking is not collecting yet: migration 0020 (funnel_events) has not been applied to this database.
            </div>
          )}
          {error && !tableMissing && (
            <pre className="mt-4 rounded-md border border-danger/40 bg-danger/5 px-4 py-3 text-xs text-danger">
              funnel_events failed to load: {error.message}. Apply migration
              0020 if the table is missing.
            </pre>
          )}
          {accountsError && (
            <pre className="mt-4 rounded-md border border-danger/40 bg-danger/5 px-4 py-3 text-xs text-danger">
              Accounts column incomplete: {accountsError}
            </pre>
          )}
          {rows.length === 0 ? (
            <div className="mt-8 rounded-md border border-border-soft bg-surface px-5 py-8 text-center text-sm text-muted">
              No funnel events in the last {WINDOW_DAYS} days.
            </div>
          ) : (
            <div className="mt-6 overflow-x-auto rounded-lg border border-border-soft">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-surface font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
                  <tr>
                    <th className="px-3 py-2">Day</th>
                    <th className="px-3 py-2">Channel</th>
                    <th className="px-3 py-2 text-right">Visits</th>
                    <th className="px-3 py-2 text-right">Form starts</th>
                    <th className="px-3 py-2 text-right">Submits</th>
                    {FUNNEL_OUTCOMES.map((o) => (
                      <th key={o} className="px-3 py-2 text-right">
                        {o.replace("_", " ")}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right text-accent">Accounts</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.day}|${r.channel}`} className="border-t border-border-soft">
                      <td className="px-3 py-2 font-mono text-xs">{r.day}</td>
                      <td className="px-3 py-2">{r.channel}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.visits}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.form_starts}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.submits}</td>
                      {FUNNEL_OUTCOMES.map((o) => (
                        <td key={o} className="px-3 py-2 text-right tabular-nums">
                          {r.results[o]}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-accent">
                        {r.accounts}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
