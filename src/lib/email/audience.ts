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
 * 2. One email per person per broadcast. Accounts that read the same Sleeper
 *    user into the same inbox (plus tags and Gmail dots ignored) get one
 *    copy. The founder's own Sleeper user gets one copy across all inboxes,
 *    and test accounts get none (Isaiah, 2026-12-26: five Game Day emails at
 *    10:00, three of them tests). Rule 1 still marks a preview or welcome.
 */

import { isInternalAccount } from "@/lib/growth/weekly-funnel";
import { isDeliverableAddress } from "@/lib/email/recipient";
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

/**
 * Sleeper users that are the founder's own. Every account reading one is a
 * copy of his own email, whatever inbox it uses, so he gets one per send.
 * Everyone else keeps the narrower same-inbox rule: a Sleeper name is not
 * verified, so two inboxes on one name can be two people.
 */
export const FOUNDER_SLEEPER_USERS: ReadonlySet<string> = new Set(["izzydabomb"]);

export interface AudienceRow {
  userId: string;
  email: string | null;
  sleeperUsername: string | null;
  /** The rest only picks which founder account keeps the one copy. */
  /** Marked as a team account (app_metadata.dg_team). */
  teamAccount?: boolean;
  lastSignInAt?: string | null;
  /** Turned this email off. */
  optedOut?: boolean;
  /** Already got this send, so nobody else in the group may. */
  alreadySent?: boolean;
}

export interface AudiencePlan {
  audience: Audience;
  /** Why a broadcast passes this account over; null = it sends. */
  skip: "test" | "duplicate" | null;
  /** For a duplicate: the account that gets the one copy. */
  duplicateOf: string | null;
  /** For a founder duplicate: why the other account was chosen. The practice run prints it. */
  keptBecause?: "already sent" | "team account" | "latest sign-in";
}

/**
 * Plan a broadcast: each account's audience and whether it gets a copy.
 * Test accounts never do. The plan does not depend on query order.
 */
export function planAudience(rows: readonly AudienceRow[], cfg: AudienceConfig): Map<string, AudiencePlan> {
  const out = new Map<string, AudiencePlan>();
  const customers: Array<AudienceRow & { email: string; user: string | null }> = [];
  for (const r of rows) {
    if (!r.email) continue;
    const audience = audienceFor(r.email, cfg);
    if (audience === "test") out.set(r.userId, { audience, skip: "test", duplicateOf: null });
    else customers.push({ ...r, email: r.email, user: r.sleeperUsername?.trim().toLowerCase() || null });
  }

  // The founder's keeper: whoever already got this send, then an account
  // that can get it, then a known team account, then the latest sign-in.
  const isTeam = (r: { email: string; teamAccount?: boolean }) => cfg.team.has(r.email.trim().toLowerCase()) || !!r.teamAccount;
  const rank = (r: (typeof customers)[number]) => [r.alreadySent, !r.optedOut && isDeliverableAddress(r.email), isTeam(r)].map((yes) => (yes ? 0 : 1));
  const signedIn = (r: AudienceRow) => Date.parse(r.lastSignInAt ?? "") || 0;
  const founderKeeper = customers
    .filter((r) => r.user && FOUNDER_SLEEPER_USERS.has(r.user))
    .sort((a, b) => {
      const [x, y] = [rank(a), rank(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || signedIn(b) - signedIn(a) || a.email.localeCompare(b.email);
    })[0];
  const keptBecause = founderKeeper?.alreadySent ? "already sent" : founderKeeper && isTeam(founderKeeper) ? "team account" : "latest sign-in";

  const keeper = new Map<string, string>();
  for (const r of customers.sort((a, b) => a.email.localeCompare(b.email))) {
    let keptBy = r.userId;
    const founder = !!r.user && FOUNDER_SLEEPER_USERS.has(r.user);
    if (founder) keptBy = founderKeeper.userId;
    else if (r.user) {
      const key = `${inboxKey(r.email)}|${r.user}`;
      keptBy = keeper.get(key) ?? r.userId;
      keeper.set(key, keptBy);
    }
    const duplicate = keptBy !== r.userId;
    out.set(r.userId, { audience: "customer", skip: duplicate ? "duplicate" : null, duplicateOf: duplicate ? keptBy : null, ...(duplicate && founder ? { keptBecause } : {}) });
  }
  return out;
}

/**
 * The profile the owner's preview is built from: his address's own account
 * when it has a Sleeper name, else the founder account that keeps his one
 * copy. His address may have no account, and the preview must still reach it.
 */
export function ownerPreviewProfile<P extends { id: string; sleeper_username: string | null }>(
  profiles: readonly P[],
  audience: { emails: ReadonlyMap<string, string>; plan: ReadonlyMap<string, AudiencePlan> },
  ownerEmail: string,
): P | null {
  const named = profiles.filter((p) => p.sleeper_username);
  return (
    named.find((p) => audience.emails.get(p.id) === ownerEmail) ??
    named.find((p) => FOUNDER_SLEEPER_USERS.has(p.sleeper_username!.trim().toLowerCase()) && audience.plan.get(p.id)?.skip === null) ??
    null
  );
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
