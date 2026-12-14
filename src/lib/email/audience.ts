/**
 * Who an email is really for: a customer, the founder's own account, or a
 * team test account. One rule for every user email (weekly brief, game
 * day, welcome).
 *
 * Bug class (Isaiah, 2026-12-08, Week 13 brief): six briefs landed in his
 * inbox in one minute, four to his test aliases (isaiah+adwalk1/2/3,
 * isaiah+dgtest) with subjects identical to a customer's, so he could not
 * tell a test from a real send or whether anything was wrong. Two rules:
 *
 * 1. A test account's email says so: subject starts "[Test]" and a banner
 *    on top names the test account and the Sleeper user it reads. Test
 *    account = isInternalAccount (the growth funnel's one test filter)
 *    over the team address list, except an exact team address, which is a
 *    person's own real account (the founder's brief is not a test).
 * 2. One email per person per send. Accounts that read the same Sleeper
 *    user into the same inbox (plus tags and Gmail dots ignored) get one
 *    copy, and a test account that reads a customer's Sleeper user is
 *    skipped: its email would be a duplicate of a real one.
 */

import { isInternalAccount } from "@/lib/growth/weekly-funnel";
import { JOURNEY_TEST_ACCOUNTS } from "@/lib/auth/journey-signin";

export type Audience = "customer" | "test";

export interface AudienceConfig {
  /** Team addresses: the founder and the team. Exact match = real account, plus alias = test. */
  team: ReadonlySet<string>;
}

const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.includes("@"));

/** Team addresses from env: ADMIN_EMAILS, FUNNEL_EXCLUDE_EMAILS, EMAIL_PREVIEW_TO, EMAIL_REPLY_TO. */
export function audienceConfigFromEnv(env: Record<string, string | undefined> = process.env): AudienceConfig {
  return { team: new Set([env.ADMIN_EMAILS, env.FUNNEL_EXCLUDE_EMAILS, env.EMAIL_PREVIEW_TO, env.EMAIL_REPLY_TO].flatMap(list)) };
}

/** The journey test account's own inbox is a team address too, so its other aliases read as tests without env. */
const JOURNEY_INBOXES = () => JOURNEY_TEST_ACCOUNTS.map((a) => inboxKey(a));

/** The inbox an address delivers to: lowercased, plus tag dropped, Gmail dots dropped. */
export function inboxKey(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus > 0) local = local.slice(0, plus);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

export function audienceFor(email: string, cfg: AudienceConfig): Audience {
  const e = email.trim().toLowerCase();
  if (JOURNEY_TEST_ACCOUNTS.includes(e)) return "test";
  // The founder's own address is his real account, not a test.
  const team = new Set([...cfg.team, ...JOURNEY_INBOXES()]);
  if (team.has(e)) return "customer";
  return isInternalAccount(e, team) ? "test" : "customer";
}

export interface AudienceRow {
  userId: string;
  email: string | null;
  sleeperUsername: string | null;
}

export interface AudiencePlan {
  audience: Audience;
  /** Set when this account's email would repeat another account's: skip it. */
  duplicateOf: string | null;
}

/**
 * Plan a send: each account's audience and, for a duplicate, the account
 * that gets the one copy. Customers win over test accounts, then the
 * address that sorts first, so the plan does not depend on query order.
 */
export function planAudience(rows: readonly AudienceRow[], cfg: AudienceConfig): Map<string, AudiencePlan> {
  const out = new Map<string, AudiencePlan>();
  const withEmail = rows.filter((r): r is AudienceRow & { email: string } => !!r.email);
  const ranked = withEmail
    .map((r) => ({ ...r, audience: audienceFor(r.email, cfg) }))
    .sort((a, b) => (a.audience === b.audience ? a.email.localeCompare(b.email) : a.audience === "customer" ? -1 : 1));
  const keeper = new Map<string, string>();
  const customerSleeper = new Map<string, string>();
  for (const r of ranked) {
    const user = r.sleeperUsername?.trim().toLowerCase() || null;
    let duplicateOf: string | null = null;
    if (user) {
      const key = `${inboxKey(r.email)}|${user}`;
      duplicateOf = keeper.get(key) ?? null;
      if (!duplicateOf && r.audience === "test") duplicateOf = customerSleeper.get(user) ?? null;
      if (!duplicateOf) {
        keeper.set(key, r.userId);
        if (r.audience === "customer" && !customerSleeper.has(user)) customerSleeper.set(user, r.userId);
      }
    }
    out.set(r.userId, { audience: r.audience, duplicateOf });
  }
  return out;
}

export const TEST_SUBJECT_PREFIX = "[Test]";

export function testSubject(subject: string): string {
  return subject.startsWith(TEST_SUBJECT_PREFIX) ? subject : `${TEST_SUBJECT_PREFIX} ${subject}`;
}

/** A banner on top of a test account's email: which account, which Sleeper user, and that no customer got this copy. */
export function withTestBanner(html: string, text: string, t: { email: string; sleeperUsername: string | null }): { html: string; text: string } {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const reads = t.sleeperUsername ? `, reading Sleeper user ${t.sleeperUsername}` : "";
  const line = `Test account email. Sent to the team test account ${t.email}${reads}. No customer got this copy.`;
  const banner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#5B2A86" style="background-color:#5B2A86;"><tr><td align="center" bgcolor="#5B2A86" style="background-color:#5B2A86;padding:12px;"><table role="presentation" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;"><tr><td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#FFFFFF;"><b>TEST.</b> ${esc(line.replace(/^Test account email\. /, ""))}</td></tr></table></td></tr></table>`;
  const out = /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (b) => `${b}\n${banner}`) : banner + html;
  return { html: out, text: `TEST. ${line.replace(/^Test account email\. /, "")}\n\n${text}` };
}

/** Subject + body for one account: test accounts get the prefix and the banner, customers get the email as rendered. */
export function markForAudience(
  m: { subject: string; html: string; text: string },
  a: { audience: Audience; email: string; sleeperUsername: string | null },
): { subject: string; html: string; text: string } {
  if (a.audience !== "test") return m;
  return { subject: testSubject(m.subject), ...withTestBanner(m.html, m.text, a) };
}
