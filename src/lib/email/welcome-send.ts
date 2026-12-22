/**
 * Builds and sends the welcome brief (welcome-brief.ts) for one account,
 * right after a homepage signup.
 *
 * Gates, all required or nothing is sent:
 * - RESEND_API_KEY, the mailing address, EMAIL_REPLY_TO and an unsubscribe
 *   secret are configured,
 * - the send guard (auto-send unless held, 2026-12-01): signups get the
 *   deployed WELCOME_BRIEF_TEMPLATE_VERSION once its preview notice (Hold
 *   button, sent by the daily /api/cron/welcome-notice run) went to the
 *   admin list at least HOLD_LEAD_HOURS earlier and nobody tapped Hold.
 *   Until then the welcome is held: the signup is marked pending and the
 *   hourly welcome-notice run sends it once the version clears
 *   (sendPendingWelcomes), so a signup in a new version's hold window
 *   still gets its welcome, only later (#444),
 * - the account has not opted out and was never sent a welcome,
 * - the content lint is clean.
 *
 * Never throws: a signup must never fail because its welcome could not go.
 * Every failure path logs a `[welcome-brief:*]` tag, so it becomes an incident.
 */

import { emailReaderToken } from "@/lib/auth/home-preview";
import { audienceConfigFromEnv, audienceFor, markForAudience } from "@/lib/email/audience";
import { loadLeagueScout, type LeagueScout } from "@/lib/scout/league-scout";
import { buildWelcomeReads, tradesInSeason, type WelcomeRead } from "@/lib/email/welcome-read";
import { planSells } from "@/lib/strategy/posture/plan-read";
import { MAX_HTML_BYTES } from "@/lib/email/trade-desk/lint";
import { classifyLint } from "@/lib/email/lint-policy";
import { getAdminClient } from "@/lib/supabase/admin";
import { getNflState } from "@/lib/sleeper";
import { briefOwnerName, buildBriefLeagues } from "@/lib/email/build-brief";
import { buildTradeDeskModel, type BriefTier } from "@/lib/email/trade-desk/model";
import { buildDecisionItems } from "@/lib/decisions/items";
import { loadLineupDesk } from "@/lib/decisions/week-decisions";
import type { LineupDesk } from "@/lib/email/game-day/panel";
import { WELCOME_BRIEF_TEMPLATE_VERSION, composeWelcomeBrief, type ComposedWelcome } from "@/lib/email/welcome-brief";
import { briefRenderTier } from "@/lib/email/weekly-brief";
import { previewRecipients, resolveSendMode } from "@/lib/email/send-guard";
import { WELCOME_SLOT, holdUrl, readSendGate, recordNotice, withHoldBanner, type SendSlot } from "@/lib/email/holds";
import { resolveMailingAddress } from "@/lib/email/mailing-address";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { founderProSoldOut } from "@/lib/billing/founder-pro-seats";
import { briefFrom } from "@/lib/email/sender";
import { isDeliverableAddress } from "@/lib/email/recipient";
import { OPT_OUT, unsubscribeUrl } from "@/lib/email/unsubscribe";
import { isSubscribed, optOutKinds } from "@/lib/email/subscriptions";
import { flagOn } from "@/lib/flags/server";
import { effectiveTier } from "@/lib/auth/session";
import { siteOrigin } from "@/lib/site-url";
import { tradeClockWeek } from "@/lib/strategy/verdict/trade-window";

/** notifications.kind for a sent welcome (one per account, ever). */
export const WELCOME_KIND = "welcome_brief";
/** notifications.status for a signup whose welcome is waiting on the send guard. */
export const WELCOME_PENDING = "pending";
/** Outcomes that end a pending welcome without sending (the row is closed so the sweep stops retrying). */
const WELCOME_TERMINAL: ReadonlySet<WelcomeOutcome> = new Set(["opted_out", "already_sent", "no_account", "no_leagues", "lint_blocked"]);
/** Pending welcomes the hourly run tries per pass (each builds the user's leagues from Sleeper). */
export const WELCOME_SWEEP_LIMIT = 40;
/**
 * The hourly run also enqueues every homepage signup since the welcome
 * shipped (PR #175, 2026-11-28) that has no welcome row at all: a signup
 * whose held welcome predates the pending mark, or whose after() never ran.
 * Insert-only, so a sent or closed welcome is never repeated. A fixed date,
 * not a rolling window: a signup held on Dec 2 is as owed as one held today.
 */
export const WELCOME_LAUNCHED_AT = Date.parse("2026-11-28T00:00:00Z");
/**
 * Welcome rows that failed before the catch-up existed are retried once by
 * reopening them. Later failures stay failed (they log [welcome-brief:send]
 * and open an incident) so a hard bounce is never retried every hour.
 */
export const WELCOME_RETRY_FAILED_BEFORE = "2026-12-06T04:00:00Z";
const USER_PAGE = 200;
const MAX_USER_PAGES = 10;

/** Strips a +tag: "isaiah+dgtest@x.com" -> "isaiah@x.com". */
function baseAddress(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0) return e;
  return `${e.slice(0, at).split("+")[0]}${e.slice(at)}`;
}

/**
 * Homepage signups (signup_source landing_brief) created at or after
 * `sinceMs` that are owed a welcome. Test aliases of the admin preview list
 * (isaiah+dgtest@...) are left out: they already see every version as a
 * preview, and a backfill would flood that inbox.
 */
export function owedLandingSignups(
  users: Array<{ id: string; email?: string | null; created_at?: string | null; user_metadata?: Record<string, unknown> | null }>,
  sinceMs: number,
  adminList: string[] = [],
): string[] {
  const admins = new Set(adminList.map(baseAddress));
  return users
    .filter((u) => (u.user_metadata as { signup_source?: string } | null)?.signup_source === "landing_brief")
    .filter((u) => {
      const t = u.created_at ? Date.parse(u.created_at) : NaN;
      return Number.isFinite(t) && t >= sinceMs;
    })
    .filter((u) => !(u.email && admins.has(baseAddress(u.email)) && u.email.includes("+")))
    .map((u) => u.id);
}

// Minimal structural type of the Supabase admin client calls used here.
type Db = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Marks a signup's welcome as waiting. Never overwrites an existing row (a sent welcome stays sent). */
export async function markWelcomePending(db: Db, userId: string): Promise<void> {
  const { error } = await db.from("notifications").upsert(
    { user_id: userId, league_id: OPT_OUT.league_id, kind: WELCOME_KIND, status: WELCOME_PENDING, error_message: null, sent_at: new Date().toISOString() },
    { onConflict: "user_id,league_id,kind", ignoreDuplicates: true },
  );
  if (error) console.error("[welcome-pending:mark]", userId, error.message);
}

/** When the longest-waiting held signup signed up, or null when nobody waits. Throws on a query error. */
export async function oldestWaitingWelcome(db: Db): Promise<Date | null> {
  const { data, error } = await db
    .from("notifications")
    .select("sent_at")
    .eq("league_id", OPT_OUT.league_id)
    .eq("kind", WELCOME_KIND)
    .eq("status", WELCOME_PENDING)
    .order("sent_at", { ascending: true })
    .limit(1);
  if (error) throw new Error(`pending welcome read failed: ${error.message}`);
  const t = data?.[0]?.sent_at ? Date.parse(data[0].sent_at as string) : NaN;
  return Number.isFinite(t) ? new Date(t) : null;
}

/** The welcome for one Sleeper username, from the same builders /home uses. */
export async function buildWelcomeBrief(args: {
  username: string;
  displayName?: string | null;
  tier: BriefTier;
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  logTag: string;
  now?: Date;
  preview?: boolean;
  /** Signed reader token for the recipient (`emailReaderToken`), so links open signed out. */
  readerToken?: string | null;
}): Promise<ComposedWelcome | { error: "nfl_state_unavailable" }> {
  const nfl = await getNflState();
  if (!nfl || !nfl.week) return { error: "nfl_state_unavailable" };
  const now = args.now ?? new Date();
  // This week's lineup calls, the same read /home and the Game Day email print
  // (loadLineupDesk): a new signup's first email names the decision in front
  // of him, not only where his teams stand (Isaiah 2026-12-18: "thin").
  const [{ leagues, resultsWeek }, lineups] = await Promise.all([
    buildBriefLeagues({
      username: args.username,
      season: nfl.season,
      nflWeek: nfl.week,
      seasonType: nfl.season_type,
      logTag: args.logTag,
      now,
      withCharacter: true,
    }),
    nfl.season_type === "regular"
      ? loadLineupDesk({ username: args.username, season: nfl.season, week: nfl.week, logTag: `${args.logTag}:lineups`, now })
      : Promise.resolve(null),
  ]);
  // Every team in each dynasty or keeper league (plans, your rooms, the
  // offseason read): the characterize-first cards (welcome-read.ts). A league
  // whose scout fails still gets its card from the brief facts.
  const scouts = new Map<string, LeagueScout | null>();
  await Promise.all(
    leagues
      .filter((l) => (l.kind === "dynasty" || l.kind === "keeper") && l.plan)
      .map(async (l) => {
        try {
          const r = await loadLeagueScout({ username: args.username, leagueId: l.leagueId, season: nfl.season, nflWeek: tradeClockWeek(nfl), seasonType: nfl.season_type, seasonStartDate: nfl.season_start_date ?? null, now });
          scouts.set(l.leagueId, r.ok ? r.scout : null);
        } catch (err) {
          console.error(`[${args.logTag}:scout]`, l.leagueId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
          scouts.set(l.leagueId, null);
        }
      }),
  );
  // No pitch for a seat nobody can buy: checkout refuses a full set (409), so the email must not invite it (claims steward on #749).
  const soldOut = founderProOpen() ? await founderProSoldOut().catch(() => false) : false;
  return composeWelcomeFromLeagues({ ...args, leagues, lineups, scouts, resultsWeek, season: nfl.season, seasonStartDate: nfl.season_start_date, now, founderPro: founderProOpen() && !soldOut, pendingResearch: flagOn("welcome_wr_research", "welcome") });
}

/**
 * The welcome from already-built leagues (the second half of
 * `buildWelcomeBrief`). The eval composes one-league accounts from a real
 * multi-league snapshot through here, the same path a signup takes.
 */
export function composeWelcomeFromLeagues(args: {
  username: string;
  displayName?: string | null;
  tier: BriefTier;
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  preview?: boolean;
  leagues: Awaited<ReturnType<typeof buildBriefLeagues>>["leagues"];
  /** This week's lineup desk (`loadLineupDesk`), or null outside the regular season or when it did not load. */
  lineups?: LineupDesk | null;
  resultsWeek: number;
  season: string;
  seasonStartDate?: string | null;
  now: Date;
  /** Pitch Founder Pro: on sale and seats left. Defaults to `founderProOpen()` (the send path also checks seats). */
  founderPro?: boolean;
  /** Each dynasty or keeper league's scout (`loadLeagueScout`), for the characterize-first cards. Omitted: no cards. */
  scouts?: Map<string, LeagueScout | null>;
  /** Map-image signing key override (tests); defaults to the env secret. */
  mapKey?: string | null;
  /** Print the research findings awaiting Isaiah's yes (flag `welcome_wr_research`, off). */
  pendingResearch?: boolean;
  /** Signed reader token for the recipient (`emailReaderToken`); never on a preview to someone else. */
  readerToken?: string | null;
}): ComposedWelcome {
  const ownerName = briefOwnerName(args.displayName, args.username);
  const model = buildTradeDeskModel({
    ownerName,
    sleeperUsername: args.username,
    tier: args.tier,
    resultsWeek: args.resultsWeek,
    leagues: args.leagues,
    seasonStartDate: args.seasonStartDate ?? undefined,
    now: args.now,
  });
  const { items } = buildDecisionItems({ model, season: args.season });
  const compose = (reads: WelcomeRead[] | undefined, readCards?: number) => composeWelcomeBrief({
    ownerName,
    leagues: args.leagues,
    items,
    lineups: args.lineups ?? null,
    username: args.username,
    appUrl: args.appUrl,
    unsubscribeUrl: args.unsubscribeUrl,
    mailingAddress: args.mailingAddress,
    preview: args.preview,
    founderPro: args.founderPro ?? founderProOpen(),
    reads,
    readCards,
    season: args.season,
    readerToken: args.readerToken,
  });
  const reads = args.scouts ? buildWelcomeReads(args.leagues, args.scouts, args.mapKey, { pendingResearch: args.pendingResearch }) : undefined;
  for (const m of sellMismatches(args.leagues, reads ?? [], args.scouts ?? new Map())) console.error("[welcome:sell-mismatch]", m);
  // Size fallback (Gmail clips past ~102 KB; the lint holds anything over
  // MAX_HTML_BYTES): an account with many dynasty leagues drops each card's
  // second finding, then all findings. A typical account sends unchanged.
  let out = compose(reads);
  for (const step of WELCOME_COMPACT_STEPS) {
    if (!reads || Buffer.byteLength(out.html, "utf8") <= MAX_HTML_BYTES) break;
    out = compose(reads.map(step));
  }
  // Still over: full cards for the first teams only (buyers first), the rest stay rows in the list.
  const last = reads ? WELCOME_COMPACT_STEPS.reduce((rs, step) => rs.map(step), reads) : undefined;
  for (let n = (last?.length ?? 0) - 1; last && n >= 1 && Buffer.byteLength(out.html, "utf8") > MAX_HTML_BYTES; n--) out = compose(last, n);
  return out;
}

/**
 * Leagues where the welcome's move, the scout card and the plan the brief and
 * league page print name a different first sale (#995). Logged as
 * `[welcome:sell-mismatch]`, so a future split opens an incident; the send
 * goes on, because each line still follows its own plan read.
 */
export function sellMismatches(
  leagues: Awaited<ReturnType<typeof buildBriefLeagues>>["leagues"],
  reads: WelcomeRead[],
  scouts: Map<string, LeagueScout | null>,
): string[] {
  const out: string[] = [];
  for (const r of reads) {
    const l = leagues.find((x) => x.leagueId === r.leagueId);
    if (!l?.plan) continue;
    const s = scouts.get(r.leagueId) ?? null;
    const plan = planSells(l.plan, { inSeason: tradesInSeason(l, s) })[0]?.name ?? null;
    const scoutMove = s?.offseason?.move ?? null;
    const scout = scoutMove ? (scoutMove.sells[0]?.name ?? null) : plan;
    const welcome = r.move ? r.move.sell : plan;
    if (welcome !== plan || scout !== plan) out.push(`${r.leagueId} plan=${plan ?? "hold"} welcome=${welcome ?? "hold"} scout=${scout ?? "hold"}`);
  }
  return out;
}

/** Each step shortens every card a little more; welcome-characterize.test.ts checks the 40-league case fits. */
export const WELCOME_COMPACT_STEPS: Array<(r: WelcomeRead) => WelcomeRead> = [
  (r) => ({ ...r, research: r.research.slice(0, 1) }),
  (r) => ({ ...r, research: [] }),
  (r) => ({ ...r, research: [], mix: null, firsts: null }),
];

export const WELCOME_SEND_SLOT: SendSlot = { email: "welcome", version: WELCOME_BRIEF_TEMPLATE_VERSION, slot: WELCOME_SLOT };

export type WelcomeOutcome =
  | "sent"
  | "held_unapproved"
  | "unconfigured"
  | "already_sent"
  | "opted_out"
  | "no_account"
  | "no_leagues"
  | "lint_blocked"
  | "failed";

export async function sendWelcomeBriefIfDue(userId: string): Promise<WelcomeOutcome> {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    const mailingAddress = resolveMailingAddress()?.value;
    const replyTo = process.env.EMAIL_REPLY_TO?.trim();
    const appUrl = siteOrigin();
    const unsub = unsubscribeUrl(appUrl, userId, "welcome");
    if (!apiKey || !mailingAddress || !replyTo || !unsub) {
      console.error("[welcome-brief:config]", JSON.stringify({ RESEND_API_KEY: !apiKey, mailing: !mailingAddress, EMAIL_REPLY_TO: !replyTo, unsubscribe: !unsub }));
      return "unconfigured";
    }
    const admin = getAdminClient();
    const gate = await readSendGate(admin, WELCOME_SEND_SLOT);
    const guard = resolveSendMode({
      templateVersion: WELCOME_BRIEF_TEMPLATE_VERSION,
      previewTo: process.env.EMAIL_PREVIEW_TO,
      replyTo,
      requestedMode: null,
      noticeSentAt: gate.noticeSentAt,
      held: gate.held,
      now: new Date(),
    });
    if (guard.mode !== "broadcast") {
      // Expected in the 12 hours after a new version's preview, or while held: not an incident.
      console.info("[welcome-brief:held]", userId, guard.reason, WELCOME_BRIEF_TEMPLATE_VERSION);
      if (guard.mode === "preview") await markWelcomePending(admin, userId);
      return "held_unapproved";
    }

    const [{ data: profile }, { data: marks }, { data: sub }] = await Promise.all([
      admin.from("profiles").select("sleeper_username, display_name").eq("id", userId).maybeSingle(),
      admin
        .from("notifications")
        .select("kind, status")
        .eq("user_id", userId)
        .eq("league_id", OPT_OUT.league_id)
        .in("kind", [...optOutKinds("welcome"), WELCOME_KIND]),
      admin.from("subscriptions").select("tier, status").eq("user_id", userId).maybeSingle(),
    ]);
    if (!isSubscribed((marks ?? []).map((m) => m.kind as string), "welcome")) return "opted_out";
    if ((marks ?? []).some((m) => m.kind === WELCOME_KIND && m.status === "sent")) return "already_sent";
    const username = (profile?.sleeper_username as string | null) ?? null;
    const { data: authUser } = await admin.auth.admin.getUserById(userId);
    const email = authUser?.user?.email ?? null;
    if (!username || !email) {
      console.error("[welcome-brief:account]", userId, JSON.stringify({ username: !!username, email: !!email }));
      return "no_account";
    }
    // A reserved address (example.com, .test) has no inbox: nothing to send to (#445).
    if (!isDeliverableAddress(email)) return "no_account";

    const brief = await buildWelcomeBrief({
      username,
      displayName: (profile?.display_name as string | null) ?? null,
      tier: briefRenderTier(effectiveTier(sub ?? null), flagOn("brief_pro_split", userId)),
      appUrl,
      unsubscribeUrl: unsub,
      mailingAddress,
      logTag: "welcome-brief",
      readerToken: emailReaderToken(userId, username, Date.now()),
    });
    if ("error" in brief) {
      console.error("[welcome-brief:nfl]", userId, brief.error);
      return "failed";
    }
    if (brief.tiles.length === 0 && !brief.firstCall) {
      // Nothing to characterize yet; the Tuesday brief carries the connect nudge.
      console.info("[welcome-brief:no-leagues]", userId);
      return "no_leagues";
    }
    // Only a BLOCK finding holds the welcome; style findings send and open
    // an incident (lint-policy.ts, 2026-12-02 audit).
    const verdict = classifyLint(brief.lint);
    if (verdict.block.length > 0) {
      console.error("[welcome-brief:lint]", userId, JSON.stringify(verdict.block));
      return "lint_blocked";
    }
    if (verdict.warn.length > 0) console.error("[email:lint-warn]", "welcome", userId, JSON.stringify(verdict.warn));

    // A team test account's welcome says so (audience.ts, 2026-12-08).
    const marked = markForAudience(
      { subject: brief.subject, html: brief.html, text: brief.text },
      { audience: audienceFor(email, audienceConfigFromEnv()), email, sleeperUsername: username },
    );
    const { Resend } = await import("resend");
    const { error: sendErr } = await new Resend(apiKey).emails.send({
      from: briefFrom(),
      to: email,
      replyTo,
      subject: marked.subject,
      html: marked.html,
      text: marked.text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    await admin.from("notifications").upsert(
      {
        user_id: userId,
        league_id: OPT_OUT.league_id,
        kind: WELCOME_KIND,
        status: sendErr ? "failed" : "sent",
        error_message: sendErr?.message ?? null,
        sent_at: new Date().toISOString(),
      },
      { onConflict: "user_id,league_id,kind" },
    );
    if (sendErr) {
      console.error("[welcome-brief:send]", userId, sendErr.name ?? "", sendErr.message);
      return "failed";
    }
    console.info("[welcome-brief:sent]", userId, WELCOME_BRIEF_TEMPLATE_VERSION);
    return "sent";
  } catch (err) {
    console.error("[welcome-brief:error]", userId, err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return "failed";
  }
}

/**
 * The welcome preview notice (daily cron): when the deployed welcome version
 * has no notice yet, render it for each admin-list account that has a
 * Sleeper username and send it with the Hold banner. The notice row starts
 * the HOLD_LEAD_HOURS clock after which signups get this version.
 */
export async function sendWelcomeNotice(): Promise<{ ok: boolean; note: string; sent: number }> {
  const apiKey = process.env.RESEND_API_KEY;
  const mailingAddress = resolveMailingAddress()?.value;
  const replyTo = process.env.EMAIL_REPLY_TO?.trim();
  const appUrl = siteOrigin();
  const list = new Set(previewRecipients({ previewTo: process.env.EMAIL_PREVIEW_TO, replyTo }));
  if (!apiKey || !mailingAddress || !replyTo || list.size === 0) {
    console.error("[welcome-notice:config]", JSON.stringify({ RESEND_API_KEY: !apiKey, mailing: !mailingAddress, EMAIL_REPLY_TO: !replyTo, preview_list: list.size === 0 }));
    return { ok: false, note: "email_unconfigured", sent: 0 };
  }
  const admin = getAdminClient();
  const gate = await readSendGate(admin, WELCOME_SEND_SLOT);
  if (gate.noticeSentAt || gate.held) return { ok: true, note: gate.held ? "held" : "notice_already_sent", sent: 0 };
  const { data: profiles, error } = await admin.from("profiles").select("id, sleeper_username, display_name").not("sleeper_username", "is", null);
  if (error) {
    console.error("[welcome-notice:profiles]", error.message);
    return { ok: false, note: "profiles_query_failed", sent: 0 };
  }
  const { Resend } = await import("resend");
  const resend = new Resend(apiKey);
  let sent = 0;
  for (const p of profiles ?? []) {
    const userId = p.id as string;
    const { data } = await admin.auth.admin.getUserById(userId);
    const email = data?.user?.email?.toLowerCase();
    if (!email || !list.has(email)) continue;
    const unsub = unsubscribeUrl(appUrl, userId, "welcome");
    const hold = holdUrl(appUrl, userId, WELCOME_SEND_SLOT);
    if (!unsub || !hold) continue;
    const brief = await buildWelcomeBrief({
      username: p.sleeper_username as string,
      displayName: (p.display_name as string | null) ?? null,
      tier: "pro",
      appUrl,
      unsubscribeUrl: unsub,
      mailingAddress,
      logTag: "welcome-notice",
      preview: true,
    });
    if ("error" in brief) {
      console.error("[welcome-notice:nfl]", userId, brief.error);
      continue;
    }
    const body = withHoldBanner(brief.html, brief.text, { email: "welcome", version: WELCOME_BRIEF_TEMPLATE_VERSION, when: "every new signup", holdUrl: hold });
    const { error: sendErr } = await resend.emails.send({ from: briefFrom(), to: email, replyTo, subject: `[Preview] ${brief.subject}`, html: body.html, text: body.text });
    await recordNotice(admin, userId, WELCOME_SEND_SLOT, sendErr?.message ?? null);
    if (sendErr) console.error("[welcome-notice:send]", userId, sendErr.name ?? "", sendErr.message);
    else sent++;
  }
  if (sent === 0) console.error("[welcome-notice:none]", "no admin-list account with a Sleeper username got the welcome preview", WELCOME_BRIEF_TEMPLATE_VERSION);
  return { ok: sent > 0, note: "notice_sent", sent };
}

/**
 * Sends every waiting welcome once the deployed version clears the send
 * guard (hourly, after the notice). Oldest first, WELCOME_SWEEP_LIMIT per
 * run. A send writes the row as sent or failed; a skip (opted out, no
 * leagues, lint block) closes it as `skipped_<outcome>`; anything else
 * (Sleeper down, config) leaves it pending for the next hour.
 */
export async function sendPendingWelcomes(): Promise<{ waiting: number; sent: number; skipped: number; note: string }> {
  const admin = getAdminClient();
  try {
    const adminList = previewRecipients({ previewTo: process.env.EMAIL_PREVIEW_TO, replyTo: process.env.EMAIL_REPLY_TO });
    const owed: string[] = [];
    for (let page = 1; page <= MAX_USER_PAGES; page++) {
      const { data: u, error: uErr } = await admin.auth.admin.listUsers({ page, perPage: USER_PAGE });
      if (uErr) {
        console.error("[welcome-pending:backfill]", uErr.message);
        break;
      }
      owed.push(...owedLandingSignups(u.users, WELCOME_LAUNCHED_AT, adminList));
      if (u.users.length < USER_PAGE) break;
    }
    for (const id of owed) await markWelcomePending(admin, id);
    if (owed.length) {
      const { error: reErr } = await admin
        .from("notifications")
        .update({ status: WELCOME_PENDING, error_message: null, sent_at: new Date().toISOString() })
        .eq("league_id", OPT_OUT.league_id)
        .eq("kind", WELCOME_KIND)
        .eq("status", "failed")
        .lt("sent_at", WELCOME_RETRY_FAILED_BEFORE)
        .in("user_id", owed);
      if (reErr) console.error("[welcome-pending:retry-failed]", reErr.message);
    }
  } catch (err) {
    console.error("[welcome-pending:backfill]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
  }
  const gate = await readSendGate(admin, WELCOME_SEND_SLOT);
  const guard = resolveSendMode({
    templateVersion: WELCOME_BRIEF_TEMPLATE_VERSION,
    previewTo: process.env.EMAIL_PREVIEW_TO,
    replyTo: process.env.EMAIL_REPLY_TO?.trim(),
    requestedMode: null,
    noticeSentAt: gate.noticeSentAt,
    held: gate.held,
    now: new Date(),
  });
  const { data, error } = await admin
    .from("notifications")
    .select("user_id, sent_at")
    .eq("league_id", OPT_OUT.league_id)
    .eq("kind", WELCOME_KIND)
    .eq("status", WELCOME_PENDING)
    .order("sent_at", { ascending: true })
    .limit(WELCOME_SWEEP_LIMIT);
  if (error) {
    console.error("[welcome-pending:read]", error.message);
    return { waiting: 0, sent: 0, skipped: 0, note: "pending_read_failed" };
  }
  const rows = (data ?? []) as Array<{ user_id: string }>;
  if (guard.mode !== "broadcast") return { waiting: rows.length, sent: 0, skipped: 0, note: `waiting: ${guard.reason}` };
  let sent = 0;
  let skipped = 0;
  for (const r of rows) {
    const outcome = await sendWelcomeBriefIfDue(r.user_id);
    if (outcome === "sent") sent++;
    else if (WELCOME_TERMINAL.has(outcome)) {
      skipped++;
      const { error: e } = await admin
        .from("notifications")
        .update({ status: `skipped_${outcome}` })
        .eq("user_id", r.user_id)
        .eq("league_id", OPT_OUT.league_id)
        .eq("kind", WELCOME_KIND)
        .eq("status", WELCOME_PENDING);
      if (e) console.error("[welcome-pending:close]", r.user_id, e.message);
    }
  }
  console.info("[welcome-pending:sweep]", JSON.stringify({ waiting: rows.length, sent, skipped }));
  return { waiting: rows.length, sent, skipped, note: "swept" };
}
