import { redirect } from "next/navigation";
import { SiteNav } from "@/components/site-nav";
import { Ticker } from "@/components/ui/ticker";
import { getAdminUser } from "@/lib/auth/admin";
import { getAdminClient } from "@/lib/supabase/admin";
import { loadStripePaid } from "@/lib/growth/funnel-load";
import { excludedEmails, isInternalAccount } from "@/lib/growth/weekly-funnel";
import {
  FUNNEL_OUTCOMES,
  isMissingTableError,
  summarizeFunnel,
  type AccountSource,
  type FunnelEvent,
  type FunnelOutcome,
} from "@/lib/growth/funnel";
import {
  summarizeProductEvents,
  type CohortAccount,
  type ProductEventRead,
} from "@/lib/growth/product-events";
import { CohortTable } from "@/components/admin/cohort-table";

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
/** Signup cohorts shown for activation and week-2 return (#365). */
const COHORT_DAYS = 56;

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
  const cohortSince = new Date(Date.now() - COHORT_DAYS * 86_400_000).toISOString();
  const cohortAccounts: CohortAccount[] = [];
  const cohortCandidates: Array<{ email: string | null; account: CohortAccount }> = [];
  // Every account's email, for naming who is behind each paying subscription.
  const accountByEmail = new Map<string, { id: string; created_at: string; sleeper: string | null; team: boolean }>();
  const teamUsers: Array<{ email: string | null; team: boolean }> = [];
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
          sleeper_username?: string;
          signup_source?: string;
          signup_utm?: { utm_source?: string; referrer_host?: string };
        };
        const team = (user.app_metadata as { dg_team?: boolean } | undefined)?.dg_team === true;
        if (team) teamUsers.push({ email: user.email ?? null, team: true });
        if (user.email) accountByEmail.set(user.email.trim().toLowerCase(), { id: user.id, created_at: user.created_at, sleeper: meta.sleeper_username ?? null, team });
        if (user.created_at >= cohortSince) {
          cohortCandidates.push({
            email: user.email ?? null,
            account: {
              id: user.id,
              created_at: user.created_at,
              utm_source: meta.signup_utm?.utm_source ?? null,
              referrer_host: meta.signup_utm?.referrer_host ?? null,
            },
          });
        }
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

  // Paying customers (live Stripe subscriptions), named, admins only.
  const PAYING = new Set(["active", "trialing", "past_due"]);
  const excluded = excludedEmails(process.env, teamUsers);
  // Team-marked accounts (dg_team) leave the cohort too, so the excluded set
  // is built after the user loop and the cohort is filtered here.
  for (const c of cohortCandidates) {
    if (!isInternalAccount(c.email, excluded)) cohortAccounts.push(c.account);
  }
  const stripeRows = await loadStripePaid();
  const paying = (stripeRows ?? [])
    .filter((p) => PAYING.has(p.status))
    .sort((a, b) => a.created_ms - b.created_ms)
    .map((p) => {
      const email = (p.email ?? "").trim().toLowerCase();
      const acct = email ? accountByEmail.get(email) : undefined;
      return {
        email: p.email ?? "(no email on the Stripe customer)",
        sleeper: acct?.sleeper ?? null,
        accountSince: acct?.created_at.slice(0, 10) ?? null,
        started: new Date(p.created_ms).toISOString().slice(0, 10),
        plan: p.amount_cents == null ? "unknown price" : `$${(p.amount_cents / 100).toFixed(p.amount_cents % 100 ? 2 : 0)} a ${p.interval ?? "period"}`,
        status: p.status,
        counted: !!acct && !isInternalAccount(email, excluded),
        userId: acct?.id ?? null,
        marked: acct?.team === true,
      };
    });

  const rows = summarizeFunnel((data ?? []) as EventRow[], accounts);

  const { data: pe, error: peError } = await supabase
    .from("product_events")
    .select("created_at, user_id, event, source")
    .gte("created_at", cohortSince)
    .order("created_at", { ascending: false })
    .limit(MAX_EVENTS);
  const peMissing = isMissingTableError(peError);
  if (peError && !peMissing) console.error("[admin:growth:product-events]", peError.message);
  const cohorts = summarizeProductEvents((pe ?? []) as ProductEventRead[], cohortAccounts, Date.now());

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
          <h2 className="mt-8 text-lg font-semibold text-foreground">Paying customers</h2>
          {stripeRows == null ? (
            <p className="mt-2 text-sm text-muted">Stripe could not be read.</p>
          ) : paying.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No live subscriptions.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs text-muted">
                <thead className="font-mono uppercase tracking-[0.12em] text-muted-2">
                  <tr>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Sleeper</th>
                    <th className="py-2 pr-4">Plan</th>
                    <th className="py-2 pr-4">Paying since</th>
                    <th className="py-2 pr-4">Account since</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">In the daily count</th>
                    <th className="py-2 pr-4">Team account</th>
                  </tr>
                </thead>
                <tbody>
                  {paying.map((p, i) => (
                    <tr key={i} className="border-t border-border-soft">
                      <td className="py-2 pr-4 text-foreground">{p.email}</td>
                      <td className="py-2 pr-4">{p.sleeper ?? "none"}</td>
                      <td className="py-2 pr-4">{p.plan}</td>
                      <td className="py-2 pr-4">{p.started}</td>
                      <td className="py-2 pr-4">{p.accountSince ?? "no account"}</td>
                      <td className="py-2 pr-4">{p.status.replace("_", " ")}</td>
                      <td className="py-2 pr-4">{p.counted ? "yes" : "no (team, test or no account)"}</td>
                      <td className="py-2 pr-4">
                        {p.userId ? (
                          <form action={setTeamAccountAction}>
                            <input type="hidden" name="user_id" value={p.userId} />
                            <input type="hidden" name="team" value={p.marked ? "0" : "1"} />
                            <button type="submit" className="underline text-foreground">
                              {p.marked ? "Undo team" : "Mark as team"}
                            </button>
                          </form>
                        ) : (
                          "no account"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
          <h2 className="mt-12 text-xl font-semibold tracking-tight text-foreground">
            Activation and week-2 return.
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Accounts created in the last {COHORT_DAYS} days, team and test accounts left out, grouped by the Central week they
            signed up. Activated: opened /home or a league page within 24 hours of signup. Week 2: came back on days 8 to 14.
            Brief link: opened a brief or welcome email link. A week marked open is under 14 days old, so its week-2 count can
            still grow.
          </p>
          {peMissing && (
            <div className="mt-4 rounded-md border border-border-soft bg-surface px-4 py-3 text-xs text-muted">
              Usage tracking is not collecting yet: migration 0022 (product_events) has not been applied to this database.
            </div>
          )}
          {peError && !peMissing && (
            <pre className="mt-4 rounded-md border border-danger/40 bg-danger/5 px-4 py-3 text-xs text-danger">
              product_events failed to load: {peError.message}
            </pre>
          )}
          <CohortTable title="By signup week" rows={cohorts.weeks} showSource={false} />
          <CohortTable title="By signup week and source" rows={cohorts.bySource} showSource />
        </section>
      </main>
    </>
  );
}

/**
 * Mark one account as team or test (app_metadata.dg_team), so every report
 * and this page stop counting it as a customer. Admin only; names one account
 * at a time (Isaiah 2026-12-08: Minhaj's test purchases).
 */
async function setTeamAccountAction(form: FormData) {
  "use server";
  const me = await getAdminUser();
  if (!me) redirect("/login?next=/admin/growth");
  const userId = String(form.get("user_id") ?? "");
  const team = form.get("team") === "1";
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return;
  const supabase = getAdminClient();
  const { data, error: getErr } = await supabase.auth.admin.getUserById(userId);
  if (getErr || !data.user) {
    console.error("[admin:growth:team]", getErr?.message ?? "no user", userId);
    return;
  }
  const { error } = await supabase.auth.admin.updateUserById(userId, {
    app_metadata: { ...(data.user.app_metadata ?? {}), dg_team: team },
  });
  if (!error) console.info(`[admin:growth:team] ${team ? "marked" : "unmarked"} by admin`);
  else console.error("[admin:growth:team]", error.message, userId);
  redirect("/admin/growth");
}
