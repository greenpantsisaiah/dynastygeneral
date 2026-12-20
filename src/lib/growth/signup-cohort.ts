/**
 * Who the new accounts are, by the channel that sent them (Isaiah
 * 2026-12-18: "how many dynasty teams do they have, what was their flow,
 * are we sure they're not bots?").
 *
 * The daily report counts accounts per campaign but stops there. This read
 * goes one step past the account for each real signup in the window:
 *
 * - their Sleeper leagues this season, and how many are dynasty or keeper
 *   (league kinds come from `leagueKind`, passed in by the loader);
 * - whether they opened the app (a home or league page), came back on a
 *   later Central day, clicked an email link, or asked Coach
 *   (`product_events`);
 * - the search keyword their ad matched, when the ad link carries
 *   `utm_term` (`signup-source.ts`).
 *
 * A bot can't fake the league count: signup checks that the Sleeper
 * username exists, and a made-up or random username has no leagues. So
 * "has at least one Sleeper league" is the bot check the report prints.
 *
 * Pure and counts only: no email, id or username leaves this file. The
 * loader (`funnel-load.ts` `loadSignupCohort`) does the reads.
 */
import { channelOf } from "./funnel";
import type { SignupSource } from "./signup-source";

export type CohortLeagueKind = "dynasty" | "keeper" | "redraft" | "best_ball";

export interface CohortAccount {
  created_at: string;
  signup_utm: SignupSource | null;
  /** Kinds of the account's Sleeper leagues this season; null when Sleeper could not be read. */
  leagues: CohortLeagueKind[] | null;
  /** product_events rows for this account since signup. */
  events: Array<{ created_at: string; event: string }>;
}

export interface CohortGroup {
  /** utm_campaign, else utm_source / referring site / direct (channelOf). */
  channel: string;
  accounts: number;
  /** Accounts whose leagues could be read. */
  leagues_read: number;
  with_any_league: number;
  with_dynasty: number;
  /** Median Sleeper leagues per read account, and the range. */
  leagues_median: number | null;
  leagues_max: number | null;
  /** Median dynasty or keeper leagues among accounts that have one. */
  dynasty_median: number | null;
  opened_app: number;
  came_back: number;
  clicked_email: number;
  asked_coach: number;
  /** Search keywords (utm_term), most common first. */
  terms: Array<{ term: string; accounts: number }>;
}

export interface SignupCohort {
  days: number;
  groups: CohortGroup[];
  total: number;
}

const centralDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function cohortChannel(src: SignupSource | null): string {
  return src?.utm_campaign || channelOf(src ?? {});
}

const isLongTerm = (k: CohortLeagueKind) => k === "dynasty" || k === "keeper";

export function buildSignupCohort(accounts: CohortAccount[], days: number): SignupCohort {
  const by = new Map<string, CohortAccount[]>();
  for (const a of accounts) {
    const ch = cohortChannel(a.signup_utm);
    by.set(ch, [...(by.get(ch) ?? []), a]);
  }
  const groups: CohortGroup[] = [];
  for (const [channel, list] of by) {
    const read = list.filter((a) => a.leagues != null);
    const counts = read.map((a) => a.leagues!.length);
    const dyn = read.map((a) => a.leagues!.filter(isLongTerm).length).filter((n) => n > 0);
    const termCount = new Map<string, number>();
    for (const a of list) {
      const t = a.signup_utm?.utm_term;
      if (t) termCount.set(t, (termCount.get(t) ?? 0) + 1);
    }
    const has = (a: CohortAccount, ev: string[]) => a.events.some((e) => ev.includes(e.event));
    groups.push({
      channel,
      accounts: list.length,
      leagues_read: read.length,
      with_any_league: counts.filter((n) => n > 0).length,
      with_dynasty: dyn.length,
      leagues_median: median(counts),
      leagues_max: counts.length ? Math.max(...counts) : null,
      dynasty_median: median(dyn),
      opened_app: list.filter((a) => has(a, ["home_view", "league_view"])).length,
      came_back: list.filter((a) => {
        const first = centralDay(a.created_at);
        return a.events.some((e) => centralDay(e.created_at) > first);
      }).length,
      clicked_email: list.filter((a) => has(a, ["email_open_click"])).length,
      asked_coach: list.filter((a) => has(a, ["coach_turn"])).length,
      terms: [...termCount].map(([term, n]) => ({ term, accounts: n })).sort((a, b) => b.accounts - a.accounts || a.term.localeCompare(b.term)),
    });
  }
  groups.sort((a, b) => b.accounts - a.accounts || a.channel.localeCompare(b.channel));
  return { days, groups, total: accounts.length };
}

const MAX_TERMS = 8;
const num = (x: number | null) => (x == null ? "n/a" : Number.isInteger(x) ? String(x) : x.toFixed(1));

/** The report section. Empty string when nobody signed up in the window. */
export function renderCohortMarkdown(c: SignupCohort): string {
  if (!c.total) return "";
  const L: string[] = [];
  L.push(`**Who signed up, last ${c.days} days (${c.total} real ${c.total === 1 ? "account" : "accounts"})**`);
  L.push("");
  L.push("| Came from | Accounts | Has a Sleeper league | Leagues each (median, most) | Has a dynasty or keeper league | Dynasty or keeper leagues (median) | Opened the app | Came back a later day | Clicked an email | Asked Coach |");
  L.push("|---|---|---|---|---|---|---|---|---|---|");
  for (const g of c.groups) {
    const leagues = g.leagues_read ? `${num(g.leagues_median)}, ${num(g.leagues_max)}` : "Sleeper not read";
    const any = g.leagues_read ? `${g.with_any_league} of ${g.leagues_read}` : "n/a";
    const dyn = g.leagues_read ? `${g.with_dynasty} of ${g.leagues_read}` : "n/a";
    L.push(`| ${g.channel} | ${g.accounts} | ${any} | ${leagues} | ${dyn} | ${num(g.dynasty_median)} | ${g.opened_app} | ${g.came_back} | ${g.clicked_email} | ${g.asked_coach} |`);
  }
  L.push("");
  const read = c.groups.reduce((s, g) => s + g.leagues_read, 0);
  const none = c.groups.reduce((s, g) => s + (g.leagues_read - g.with_any_league), 0);
  L.push(
    read
      ? `- Bot check: ${none} of ${read} accounts have no Sleeper league this season. Signup only accepts a Sleeper username that exists, and a made-up one has no leagues, so a scripted signup shows up here.`
      : "- Bot check: Sleeper could not be read today, so league counts are missing.",
  );
  const terms = c.groups.flatMap((g) => g.terms.map((t) => ({ ...t, channel: g.channel })));
  if (terms.length) {
    const top = terms.sort((a, b) => b.accounts - a.accounts).slice(0, MAX_TERMS);
    L.push(`- Search keywords the ads matched: ${top.map((t) => `"${t.term}" ${t.accounts} (${t.channel})`).join(", ")}.`);
  } else {
    L.push("- Search keywords: none recorded. A search ad's link needs `utm_term={keyword}` in its tracking template for the keyword to reach the signup.");
  }
  L.push("- Opened the app, came back, clicked an email and Coach count signed-in page loads since signup.");
  return L.join("\n");
}
