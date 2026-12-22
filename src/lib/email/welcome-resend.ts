/**
 * Re-sends the deployed welcome to one campaign's recent signups, and reports
 * how they engage with it (Isaiah 2026-12-18, thread "Make the welcome email
 * worth opening": send the characterize-first welcome to the 10 search-ad
 * signups, then "monitor and report on how the new signups engage with it").
 *
 * POST /api/ops/welcome-resend (Bearer HEALTH_TOKEN), workflow "Ops welcome resend":
 * - mode=preview: renders each cohort member's welcome and sends it to the
 *   owner only (OWNER_PREVIEW_EMAIL), subject "[Preview i of N]". Nothing is
 *   recorded; customers get nothing.
 * - mode=send&expect=N: sends to the cohort. Refuses unless the deployed
 *   welcome version has cleared its Hold (the same send guard as a signup)
 *   and the cohort is exactly N people, so a signup who joined since the
 *   preview is never mailed unseen.
 * - mode=report (GET): counts only.
 *
 * Skips: opted out of the welcome list, team or internal accounts, an
 * undeliverable address, anyone who already has this version (a resend row
 * for it, or a first welcome sent after its preview notice), no leagues, a
 * lint block. One resend per account per version: notifications kind
 * `welcome_resend:{version}`. Returns counts, never an email or id.
 */

import { emailReaderToken } from "@/lib/auth/home-preview";
import { audienceConfigFromEnv, audienceFor, markForAudience } from "@/lib/email/audience";
import { classifyLint } from "@/lib/email/lint-policy";
import { getAdminClient } from "@/lib/supabase/admin";
import { WELCOME_BRIEF_TEMPLATE_VERSION } from "@/lib/email/welcome-brief";
import { WELCOME_KIND, WELCOME_SEND_SLOT, buildWelcomeBrief } from "@/lib/email/welcome-send";
import { briefRenderTier } from "@/lib/email/weekly-brief";
import { OWNER_PREVIEW_EMAIL, resolveSendMode } from "@/lib/email/send-guard";
import { readSendGate } from "@/lib/email/holds";
import { resolveMailingAddress } from "@/lib/email/mailing-address";
import { briefFrom } from "@/lib/email/sender";
import { isDeliverableAddress } from "@/lib/email/recipient";
import { OPT_OUT, unsubscribeUrl } from "@/lib/email/unsubscribe";
import { isSubscribed, optOutKinds } from "@/lib/email/subscriptions";
import { flagOn } from "@/lib/flags/server";
import { effectiveTier } from "@/lib/auth/session";
import { siteOrigin } from "@/lib/site-url";
import { parseSignupSource } from "@/lib/growth/signup-source";
import { cohortChannel } from "@/lib/growth/signup-cohort";
import { excludedEmails, isInternalAccount } from "@/lib/growth/weekly-funnel";

export const resendKind = (version: string) => `welcome_resend:${version}`;
/** Members built at once (each reads its leagues from Sleeper). */
const PARALLEL = 3;
/** Cohort window cap: a resend is for recent signups, never the whole list. */
export const MAX_DAYS = 30;

export interface CohortUser {
  id: string;
  email?: string | null;
  created_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
}

/** Homepage signups from one campaign in the window, team and internal accounts left out. Ids, oldest first. */
export function resendCohort(users: CohortUser[], args: { campaign: string; sinceMs: number; untilMs: number; excluded: ReadonlySet<string> }): string[] {
  return users
    .filter((u) => (u.user_metadata as { signup_source?: string } | null)?.signup_source === "landing_brief")
    .filter((u) => (u.app_metadata as { dg_team?: boolean } | null)?.dg_team !== true)
    .filter((u) => !isInternalAccount(u.email, args.excluded))
    .filter((u) => cohortChannel(parseSignupSource((u.user_metadata as { signup_utm?: unknown } | null)?.signup_utm)) === args.campaign)
    .map((u) => ({ id: u.id, t: u.created_at ? Date.parse(u.created_at) : NaN }))
    .filter((u) => Number.isFinite(u.t) && u.t >= args.sinceMs && u.t <= args.untilMs)
    .sort((a, b) => a.t - b.t)
    .map((u) => u.id);
}

/** Did this account already get the deployed version? A resend row for it, or a first welcome sent after its notice. */
export function hasVersion(marks: Array<{ kind: string; status: string; sent_at?: string | null }>, version: string, noticeSentAt: Date | null): boolean {
  if (marks.some((m) => m.kind === resendKind(version) && m.status === "sent")) return true;
  const notice = noticeSentAt ? noticeSentAt.getTime() : NaN;
  return marks.some((m) => m.kind === WELCOME_KIND && m.status === "sent" && Number.isFinite(notice) && m.sent_at != null && Date.parse(m.sent_at) >= notice);
}

type Db = ReturnType<typeof getAdminClient>;

async function listAllUsers(db: Db): Promise<CohortUser[]> {
  const out: CohortUser[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    out.push(...(data.users as CohortUser[]));
    if (data.users.length < 1000) break;
  }
  return out;
}

export type ResendMode = "preview" | "send";
export interface ResendResult {
  ok: boolean;
  error?: string;
  mode: ResendMode;
  version: string;
  cohort: number;
  sent: number;
  skipped: Record<string, number>;
  failed: number;
}

/** The cohort for a campaign over the last `days` days, with the exclusion set every report uses. */
export async function loadResendCohort(db: Db, campaign: string, days: number, now = new Date()): Promise<string[]> {
  const users = await listAllUsers(db);
  const excluded = excludedEmails(process.env, users.map((u) => ({ email: u.email ?? null, team: (u.app_metadata as { dg_team?: boolean } | null)?.dg_team === true })));
  return resendCohort(users, { campaign, sinceMs: now.getTime() - Math.min(days, MAX_DAYS) * 86_400_000, untilMs: now.getTime(), excluded });
}

export async function runWelcomeResend(args: { mode: ResendMode; campaign: string; days: number; expect?: number | null }): Promise<ResendResult> {
  const version = WELCOME_BRIEF_TEMPLATE_VERSION;
  const result: ResendResult = { ok: false, mode: args.mode, version, cohort: 0, sent: 0, skipped: {}, failed: 0 };
  const skip = (why: string) => (result.skipped[why] = (result.skipped[why] ?? 0) + 1);
  const apiKey = process.env.RESEND_API_KEY;
  const mailingAddress = resolveMailingAddress()?.value;
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  const appUrl = siteOrigin();
  if (!apiKey || !mailingAddress || !replyTo) {
    console.error("[welcome-resend:config]", JSON.stringify({ RESEND_API_KEY: !apiKey, mailing: !mailingAddress, EMAIL_REPLY_TO: !replyTo }));
    return { ...result, error: "unconfigured" };
  }
  const db = getAdminClient();
  const gate = await readSendGate(db, WELCOME_SEND_SLOT);
  if (args.mode === "send") {
    const guard = resolveSendMode({ templateVersion: version, previewTo: process.env.EMAIL_PREVIEW_TO, replyTo, requestedMode: null, noticeSentAt: gate.noticeSentAt, held: gate.held, now: new Date() });
    if (guard.mode !== "broadcast") return { ...result, error: `version_not_cleared: ${guard.reason}` };
  }
  const ids = await loadResendCohort(db, args.campaign, args.days);
  result.cohort = ids.length;
  if (args.mode === "send" && args.expect !== ids.length) return { ...result, error: `count_mismatch: cohort ${ids.length}, expect ${args.expect ?? "missing"}` };

  const { Resend } = await import("resend");
  const resend = new Resend(apiKey);
  const one = async (userId: string, index: number) => {
    try {
      const [{ data: profile }, { data: marks }, { data: sub }, { data: authUser }] = await Promise.all([
        db.from("profiles").select("sleeper_username, display_name").eq("id", userId).maybeSingle(),
        db.from("notifications").select("kind, status, sent_at").eq("user_id", userId).eq("league_id", OPT_OUT.league_id).in("kind", [...optOutKinds("welcome"), WELCOME_KIND, resendKind(version)]),
        db.from("subscriptions").select("tier, status").eq("user_id", userId).maybeSingle(),
        db.auth.admin.getUserById(userId),
      ]);
      const rows = (marks ?? []) as Array<{ kind: string; status: string; sent_at: string | null }>;
      if (!isSubscribed(rows.map((m) => m.kind), "welcome")) return skip("opted_out");
      if (hasVersion(rows, version, gate.noticeSentAt)) return skip("already_has_version");
      const username = (profile?.sleeper_username as string | null) ?? null;
      const email = authUser?.user?.email ?? null;
      if (!username || !email || !isDeliverableAddress(email)) return skip("no_account");
      const unsub = unsubscribeUrl(appUrl, userId, "welcome");
      if (!unsub) return skip("no_unsubscribe");
      const brief = await buildWelcomeBrief({
        username,
        displayName: (profile?.display_name as string | null) ?? null,
        tier: briefRenderTier(effectiveTier(sub ?? null), flagOn("brief_pro_split", userId)),
        appUrl,
        unsubscribeUrl: unsub,
        mailingAddress,
        logTag: "welcome-resend",
        // Only the recipient's own copy carries their reader token; a preview to Isaiah does not.
        readerToken: args.mode === "send" ? emailReaderToken(userId, username, Date.now()) : null,
      });
      if ("error" in brief) {
        console.error("[welcome-resend:nfl]", userId, brief.error);
        result.failed++;
        return;
      }
      if (brief.tiles.length === 0 && !brief.firstCall) return skip("no_leagues");
      const verdict = classifyLint(brief.lint);
      if (verdict.block.length > 0) {
        console.error("[welcome-resend:lint]", userId, JSON.stringify(verdict.block));
        return skip("lint_blocked");
      }
      if (args.mode === "preview") {
        const { error } = await resend.emails.send({ from: briefFrom(), to: OWNER_PREVIEW_EMAIL, replyTo, subject: `[Preview ${index + 1} of ${ids.length}] ${brief.subject}`, html: brief.html, text: brief.text });
        if (error) {
          console.error("[welcome-resend:preview]", userId, error.message);
          result.failed++;
        } else result.sent++;
        return;
      }
      const marked = markForAudience({ subject: brief.subject, html: brief.html, text: brief.text }, { audience: audienceFor(email, audienceConfigFromEnv()), email, sleeperUsername: username });
      const { error: sendErr } = await resend.emails.send({
        from: briefFrom(),
        to: email,
        replyTo,
        subject: marked.subject,
        html: marked.html,
        text: marked.text,
        headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });
      await db.from("notifications").upsert(
        { user_id: userId, league_id: OPT_OUT.league_id, kind: resendKind(version), status: sendErr ? "failed" : "sent", error_message: sendErr?.message ?? null, sent_at: new Date().toISOString() },
        { onConflict: "user_id,league_id,kind" },
      );
      if (sendErr) {
        console.error("[welcome-resend:send]", userId, sendErr.name ?? "", sendErr.message);
        result.failed++;
      } else result.sent++;
    } catch (err) {
      console.error("[welcome-resend:error]", userId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
      result.failed++;
    }
  };
  for (let i = 0; i < ids.length; i += PARALLEL) await Promise.all(ids.slice(i, i + PARALLEL).map((id, k) => one(id, i + k)));
  console.info("[welcome-resend:result]", JSON.stringify(result));
  return { ...result, ok: result.failed === 0 };
}

export interface EngagementRow {
  label: string;
  accounts: number;
  got_welcome: number;
  clicked_email: number;
  opened_app: number;
  asked_coach: number;
  came_back: number;
}

/**
 * Engagement after the welcome, counts only. "Clicked" is an email_open_click
 * from a welcome link; "opened the app" is any home or league view; "came back"
 * is app activity on a later Central day than the first one after the welcome.
 */
export function engagementRow(
  label: string,
  members: Array<{ welcomeAt: string | null }>,
  eventsByMember: Array<Array<{ event: string; source: string | null; created_at: string }>>,
): EngagementRow {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const row: EngagementRow = { label, accounts: members.length, got_welcome: 0, clicked_email: 0, opened_app: 0, asked_coach: 0, came_back: 0 };
  members.forEach((m, i) => {
    if (!m.welcomeAt) return;
    row.got_welcome++;
    const after = (eventsByMember[i] ?? []).filter((e) => Date.parse(e.created_at) >= Date.parse(m.welcomeAt!));
    if (after.some((e) => e.event === "email_open_click" && e.source === "email_welcome")) row.clicked_email++;
    const app = after.filter((e) => e.event === "home_view" || e.event === "league_view" || e.event === "coach_turn");
    if (app.some((e) => e.event === "home_view" || e.event === "league_view")) row.opened_app++;
    if (app.some((e) => e.event === "coach_turn")) row.asked_coach++;
    if (new Set(app.map((e) => day(e.created_at))).size >= 2) row.came_back++;
  });
  return row;
}

/** Two rows: the campaign cohort that got the resend, and every signup since the version's notice (its first welcome). */
export async function welcomeEngagementReport(args: { campaign: string; days: number }): Promise<{ version: string; rows: EngagementRow[] }> {
  const version = WELCOME_BRIEF_TEMPLATE_VERSION;
  const db = getAdminClient();
  const gate = await readSendGate(db, WELCOME_SEND_SLOT);
  const users = await listAllUsers(db);
  const excluded = excludedEmails(process.env, users.map((u) => ({ email: u.email ?? null, team: (u.app_metadata as { dg_team?: boolean } | null)?.dg_team === true })));
  const now = Date.now();
  const cohort = resendCohort(users, { campaign: args.campaign, sinceMs: now - Math.min(args.days, MAX_DAYS) * 86_400_000, untilMs: now, excluded });
  const notice = gate.noticeSentAt ? gate.noticeSentAt.getTime() : now;
  const fresh = users
    .filter((u) => (u.user_metadata as { signup_source?: string } | null)?.signup_source === "landing_brief")
    .filter((u) => (u.app_metadata as { dg_team?: boolean } | null)?.dg_team !== true && !isInternalAccount(u.email, excluded))
    .filter((u) => u.created_at != null && Date.parse(u.created_at) >= notice)
    .map((u) => u.id);
  const load = async (ids: string[], kind: string) => {
    const members: Array<{ welcomeAt: string | null }> = [];
    const events: Array<Array<{ event: string; source: string | null; created_at: string }>> = [];
    for (const id of ids) {
      const [{ data: mark }, { data: ev }] = await Promise.all([
        db.from("notifications").select("status, sent_at").eq("user_id", id).eq("league_id", OPT_OUT.league_id).eq("kind", kind).maybeSingle(),
        db.from("product_events").select("event, source, created_at").eq("user_id", id).order("created_at", { ascending: true }).limit(500),
      ]);
      members.push({ welcomeAt: mark?.status === "sent" ? (mark.sent_at as string) : null });
      events.push((ev ?? []) as Array<{ event: string; source: string | null; created_at: string }>);
    }
    return { members, events };
  };
  const a = await load(cohort, resendKind(version));
  const b = await load(fresh, WELCOME_KIND);
  return {
    version,
    rows: [engagementRow(`${args.campaign} resend`, a.members, a.events), engagementRow("New signups since this version", b.members, b.events)],
  };
}
