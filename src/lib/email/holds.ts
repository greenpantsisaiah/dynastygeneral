/**
 * Auto-send unless Isaiah vetoes (2026-12-01, replaces the
 * EMAIL_*_APPROVED_VERSION env vars). A template version on main has passed
 * QA and the reviewer, so it sends on schedule. A day ahead, a preview
 * "notice" goes to the admin list as the rendered email with a Hold button;
 * one tap on the Hold page stops that send.
 *
 * Both facts live in the existing `notifications` table (no migration):
 * - notice: one row per preview recipient, kind `email_notice:{email}:{version}:{slot}`
 *   (weekly brief: `email_notice_owner:...`, written only for the owner's own inbox),
 *   written when the preview went out. No notice, no broadcast.
 * - hold: one row, kind `email_hold:{email}:{version}:{slot}`, written by the
 *   Hold page for the signed-in-by-link recipient. Any hold row stops the send.
 *
 * `slot` is the scheduled send date (YYYY-MM-DD, UTC) for the weekly emails,
 * or "live" for the welcome email, which sends on every signup.
 */

import { SEND_NOW_WINDOW_HOURS } from "@/lib/email/send-guard";
import { unsubscribeToken, verifyUnsubscribeToken, OPT_OUT } from "@/lib/email/unsubscribe";

export type GuardedEmail = "weekly-brief" | "game-day" | "welcome";
export const GUARDED_EMAILS: readonly GuardedEmail[] = ["weekly-brief", "game-day", "welcome"];
export const isGuardedEmail = (s: string | null): s is GuardedEmail => !!s && (GUARDED_EMAILS as readonly string[]).includes(s);

export const WELCOME_SLOT = "live";
export const EMAIL_LABEL: Record<GuardedEmail, string> = { "weekly-brief": "weekly brief", "game-day": "game-day email", welcome: "welcome email" };

/**
 * Emails that send only a version the owner approved (2026-12-22). For these
 * silence is a no: a version with no approval row is held, whatever its
 * preview. Once approved, that exact version keeps sending each week, with a
 * preview and a Hold button before every send. The weekly read's version is
 * the fingerprint of its sealed file (sealed-read/seal.ts), so any change to
 * the email is a new version that starts out unapproved.
 */
export const HELD_UNTIL_APPROVED: readonly GuardedEmail[] = ["weekly-brief"];
export const needsApproval = (email: GuardedEmail): boolean => HELD_UNTIL_APPROVED.includes(email);

export interface SendSlot {
  email: GuardedEmail;
  version: string;
  slot: string;
}

const SLOT_RE = /^(\d{4}-\d{2}-\d{2}|live)$/;
export const isSlot = (s: string | null): s is string => !!s && SLOT_RE.test(s);

/**
 * The weekly brief's row means the owner's own inbox got the preview. The
 * plain kind was also written for other preview addresses, so on 2026-12-28 it
 * read "sent" while the Approve button had reached nobody.
 */
export const noticeKind = (s: SendSlot) => `${s.email === "weekly-brief" ? "email_notice_owner" : "email_notice"}:${s.email}:${s.version}:${s.slot}`;
export const holdKind = (s: SendSlot) => `email_hold:${s.email}:${s.version}:${s.slot}`;
/**
 * Send now (2026-12-02): the owner tapped "Send now" on a preview, so this
 * version goes to everyone immediately instead of waiting for the slot. The
 * row only counts for SEND_NOW_WINDOW_HOURS (send-guard.ts) after it was written, so a send
 * now on a Wednesday can never pre-approve next Tuesday's scheduled send
 * (that one still needs its own preview and Hold window).
 */
export const sendNowKind = (s: SendSlot) => `email_sendnow:${s.email}:${s.version}:${s.slot}`;

/** The owner's Approve tap on one version. Not tied to a week: it stands until the version changes. */
export const approvalKind = (s: Pick<SendSlot, "email" | "version">) => `email_approved:${s.email}:${s.version}`;

/**
 * The date of a weekly send slot for a run at `now`: the slot weekday on or
 * after today (UTC), so a Monday preview and every Tuesday run of the brief
 * name the same send.
 */
export function slotDate(slot: { weekdayUtc: number }, now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + ((slot.weekdayUtc - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

/** The signed Hold page link for one preview recipient. */
export function holdUrl(appUrl: string, userId: string, s: SendSlot): string | null {
  const t = unsubscribeToken(userId, holdKind(s));
  if (!t) return null;
  const q = new URLSearchParams({ u: userId, e: s.email, v: s.version, s: s.slot, t });
  return `${appUrl.replace(/\/$/, "")}/api/email/hold?${q.toString()}`;
}

export function verifyHold(userId: string, s: SendSlot, token: string): boolean {
  return verifyUnsubscribeToken(userId, token, holdKind(s));
}

/** The signed Send now page link for one preview recipient. */
export function sendNowUrl(appUrl: string, userId: string, s: SendSlot): string | null {
  const t = unsubscribeToken(userId, sendNowKind(s));
  if (!t) return null;
  const q = new URLSearchParams({ u: userId, e: s.email, v: s.version, s: s.slot, t });
  return `${appUrl.replace(/\/$/, "")}/api/email/send-now?${q.toString()}`;
}

export function verifySendNow(userId: string, s: SendSlot, token: string): boolean {
  return verifyUnsubscribeToken(userId, token, sendNowKind(s));
}

/** The signed Approve page link for one preview recipient. */
export function approveUrl(appUrl: string, userId: string, s: SendSlot): string | null {
  const t = unsubscribeToken(userId, approvalKind(s));
  if (!t) return null;
  const q = new URLSearchParams({ u: userId, e: s.email, v: s.version, t });
  return `${appUrl.replace(/\/$/, "")}/api/email/approve?${q.toString()}`;
}

export function verifyApprove(userId: string, s: Pick<SendSlot, "email" | "version">, token: string): boolean {
  return verifyUnsubscribeToken(userId, token, approvalKind(s));
}

/**
 * Whether a preview notice run may go out at `now`: the 24 hours before the
 * scheduled send. The notice cron runs hourly across that window so a
 * version merged after the first preview still reaches the owner with Hold
 * and Send now buttons; a notice already sent for the same version and send
 * is never repeated. After the send time a preview would describe a send
 * already past, so a later merge goes out through Send now (/admin/email).
 */
export function inNoticeWindow(cron: { weekdayUtc: number; hourUtc: number }, now: Date): boolean {
  const slot = slotDate(cron, now);
  const send = new Date(`${slot}T${String(cron.hourUtc).padStart(2, "0")}:00:00Z`).getTime();
  const ahead = send - now.getTime();
  return ahead >= 0 && ahead <= 24 * 3_600_000;
}

export interface SendGate {
  /** When the first preview notice went out, or null if none did. */
  noticeSentAt: Date | null;
  held: boolean;
  /** When the owner last tapped Send now for this version and send, or null. */
  sendNowAt: Date | null;
  /** The owner approved this exact version (any week). Only emails on HELD_UNTIL_APPROVED need it. */
  approved?: boolean;
}

/**
 * A real preview notice goes out the day before its send (the notice crons
 * run hourly on the two days around it). A notice row dated earlier than
 * this many hours before the send day began was not a preview of that send:
 * on 2026-12-02 a row hand-inserted for 2026-12-08 would otherwise have let
 * that Tuesday's brief skip its preview and Hold window. Ignoring it lets
 * Monday's real preview go out and overwrite the row.
 */
export const NOTICE_MAX_LEAD_HOURS = 48;

/**
 * True when a notice row sent at `sentAt` can be this send's preview. One
 * rule for the gate (gateFromRows) and for the notice runs' "already sent"
 * dedupe in both crons, so a stale row neither counts as the preview nor
 * stops the real preview from going out (#349 review).
 */
export function noticeCounts(s: SendSlot, sentAt: string | null | undefined): boolean {
  const t = sentAt ? Date.parse(sentAt) : NaN;
  if (!Number.isFinite(t)) return false;
  const dayStart = /^\d{4}-\d{2}-\d{2}$/.test(s.slot) ? Date.parse(`${s.slot}T00:00:00Z`) : NaN;
  return !Number.isFinite(dayStart) || t >= dayStart - NOTICE_MAX_LEAD_HOURS * 3_600_000;
}

/**
 * Who a run treats as already sent: a "sent" row of this run's kind. In a
 * notice run the row must also pass noticeCounts, so a stale notice for the
 * preview recipient never stops Monday's real preview. Shared by both crons.
 */
export function alreadySentIds(
  marks: Array<{ user_id: string; kind: string; status: string; sent_at?: string | null }>,
  o: { kind: string; notice: boolean; slot: SendSlot; force: boolean },
): Set<string> {
  if (o.force) return new Set();
  return new Set(
    marks.filter((m) => m.kind === o.kind && m.status === "sent" && (!o.notice || noticeCounts(o.slot, m.sent_at))).map((m) => m.user_id),
  );
}

export function gateFromRows(s: SendSlot, rows: Array<{ kind: string; status: string; sent_at: string }>): SendGate {
  const notices = rows
    .filter((r) => r.kind === noticeKind(s) && r.status === "sent" && noticeCounts(s, r.sent_at))
    .map((r) => Date.parse(r.sent_at));
  const sendNows = rows.filter((r) => r.kind === sendNowKind(s) && r.status === "sent").map((r) => Date.parse(r.sent_at)).filter(Number.isFinite);
  return {
    noticeSentAt: notices.length ? new Date(Math.min(...notices)) : null,
    held: rows.some((r) => r.kind === holdKind(s)),
    sendNowAt: sendNows.length ? new Date(Math.max(...sendNows)) : null,
    approved: rows.some((r) => r.kind === approvalKind(s) && r.status === "sent"),
  };
}

/** Reads an email on the approval list as held unless this version was approved, or Send now was tapped within its window. */
export function applyApproval(s: SendSlot, gate: SendGate, now: Date, list: readonly GuardedEmail[] = HELD_UNTIL_APPROVED): SendGate {
  if (gate.held || gate.approved || !list.includes(s.email)) return gate;
  const age = gate.sendNowAt ? now.getTime() - gate.sendNowAt.getTime() : NaN;
  const tapped = age >= 0 && age <= SEND_NOW_WINDOW_HOURS * 3_600_000;
  return { ...gate, held: !tapped };
}

// Minimal structural type of the Supabase admin client calls used here.
type Db = {
  from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** Reads the notice and hold rows for one send. Throws on a query error (the caller logs and refuses). */
export async function readSendGate(db: Db, s: SendSlot, now: Date = new Date()): Promise<SendGate> {
  const { data, error } = await db
    .from("notifications")
    .select("kind, status, sent_at")
    .eq("league_id", OPT_OUT.league_id)
    .in("kind", [noticeKind(s), holdKind(s), sendNowKind(s), approvalKind(s)]);
  if (error) throw new Error(`send gate read failed: ${error.message}`);
  return applyApproval(s, gateFromRows(s, data ?? []), now);
}

/** Records the owner's Approve tap on one version. Returns false on a write error. */
export async function recordApproval(db: Db, userId: string, s: Pick<SendSlot, "email" | "version">): Promise<boolean> {
  const { error } = await db.from("notifications").upsert(
    { user_id: userId, league_id: OPT_OUT.league_id, kind: approvalKind(s), status: "sent", error_message: null, sent_at: new Date().toISOString() },
    { onConflict: "user_id,league_id,kind" },
  );
  if (error) console.error("[email:approve]", approvalKind(s), error.message);
  return !error;
}

export async function recordNotice(db: Db, userId: string, s: SendSlot, error: string | null): Promise<void> {
  const { error: e } = await db.from("notifications").upsert(
    { user_id: userId, league_id: OPT_OUT.league_id, kind: noticeKind(s), status: error ? "failed" : "sent", error_message: error, sent_at: new Date().toISOString() },
    { onConflict: "user_id,league_id,kind" },
  );
  if (e) console.error("[email:notice-record]", noticeKind(s), e.message);
}

export async function setHold(db: Db, userId: string, s: SendSlot, held: boolean): Promise<boolean> {
  const q = held
    ? db.from("notifications").upsert(
        { user_id: userId, league_id: OPT_OUT.league_id, kind: holdKind(s), status: "sent", error_message: null, sent_at: new Date().toISOString() },
        { onConflict: "user_id,league_id,kind" },
      )
    : db.from("notifications").delete().eq("league_id", OPT_OUT.league_id).eq("kind", holdKind(s));
  const { error } = await q;
  if (error) {
    console.error("[email:hold]", held ? "set" : "release", holdKind(s), error.message);
    return false;
  }
  return true;
}

/**
 * Records a Send now tap and releases any hold on the same send (the owner
 * pressing Send now overrides an earlier Hold). Returns false on a write error.
 */
export async function recordSendNow(db: Db, userId: string, s: SendSlot): Promise<boolean> {
  const released = await setHold(db, userId, s, false);
  if (!released) return false;
  const { error } = await db.from("notifications").upsert(
    { user_id: userId, league_id: OPT_OUT.league_id, kind: sendNowKind(s), status: "sent", error_message: null, sent_at: new Date().toISOString() },
    { onConflict: "user_id,league_id,kind" },
  );
  if (error) {
    console.error("[email:send-now]", sendNowKind(s), error.message);
    return false;
  }
  return true;
}

/** "Tue Dec 8, 7:00 AM CT" for a slot date and UTC hour. */
export function sendLabel(slot: string, hourUtc: number): string {
  if (slot === WELCOME_SLOT) return "every new signup";
  const d = new Date(`${slot}T${String(hourUtc).padStart(2, "0")}:00:00Z`);
  const f = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }).formatToParts(d);
  const g = (t: string) => f.find((x) => x.type === t)?.value ?? "";
  return `${g("weekday")} ${g("month")} ${g("day")}, ${g("hour")}:${g("minute")} ${g("dayPeriod")} CT`;
}

/**
 * Puts the hold banner on top of a rendered preview (HTML after `<body>`,
 * text on the first lines). Same banner for all three emails.
 */
export function withHoldBanner(html: string, text: string, n: { email: GuardedEmail; version: string; when: string; holdUrl: string; sendNowUrl?: string | null; note?: string }): { html: string; text: string } {
  const what = n.email === "welcome" ? `This ${EMAIL_LABEL[n.email]} starts going to ${n.when} 12 hours after this preview` : `This ${EMAIL_LABEL[n.email]} goes to everyone ${n.when}`;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const banner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#15181D" style="background-color:#15181D;"><tr><td align="center" bgcolor="#15181D" style="background-color:#15181D;padding:14px 12px;"><table role="presentation" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;"><tr><td style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#FFFFFF;">
<b style="color:#F2A93B;">Preview.</b> ${esc(what)} (version ${esc(n.version)}). Nothing to do if it looks right.${n.note ? ` ${esc(n.note)}` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px;"><tr><td bgcolor="#F2A93B" style="background-color:#F2A93B;border-radius:6px;"><a href="${esc(n.holdUrl)}" style="display:inline-block;padding:9px 14px;border-radius:6px;background-color:#F2A93B;color:#15181D;font-weight:700;text-decoration:none;">Hold this send</a></td>${n.sendNowUrl ? `<td width="10" style="width:10px;"></td><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border-radius:6px;"><a href="${esc(n.sendNowUrl)}" style="display:inline-block;padding:9px 14px;border-radius:6px;background-color:#FFFFFF;color:#15181D;font-weight:700;text-decoration:none;">Send now</a></td>` : ""}</tr></table></td></tr></table></td></tr></table>`;
  const out = /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (b) => `${b}\n${banner}`) : banner + html;
  return {
    html: out,
    text: `PREVIEW. ${what} (version ${n.version}). Nothing to do if it looks right.${n.note ? ` ${n.note}` : ""}\nHold this send: ${n.holdUrl}${n.sendNowUrl ? `\nSend to everyone now: ${n.sendNowUrl}` : ""}\n\n${text}`,
  };
}

/**
 * The banner on a preview of a version nobody has approved yet. Silence keeps
 * it from users, which is the opposite of the Hold banner, so it says so.
 */
export function withApproveBanner(html: string, text: string, n: { version: string; when: string; approveUrl: string | null }): { html: string; text: string } {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const line = `No user has this email yet (version ${n.version}), and none will until you approve it. Approve it and it goes to everyone each Tuesday, starting ${n.when}.`;
  const banner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#15181D" style="background-color:#15181D;"><tr><td align="center" style="padding:14px 12px;"><table role="presentation" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;"><tr><td style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#FFFFFF;"><b style="color:#F2A93B;">Preview.</b> ${esc(line)}${n.approveUrl ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px;"><tr><td bgcolor="#F2A93B" style="background-color:#F2A93B;border-radius:6px;"><a href="${esc(n.approveUrl)}" style="display:inline-block;padding:9px 14px;border-radius:6px;background-color:#F2A93B;color:#15181D;font-weight:700;text-decoration:none;">Approve this email</a></td></tr></table>` : ""}</td></tr></table></td></tr></table>`;
  return { html: html.replace(/<body[^>]*>/i, (b) => `${b}\n${banner}`), text: `PREVIEW. ${line}${n.approveUrl ? `\nApprove this email: ${n.approveUrl}` : ""}\n\n${text}` };
}
