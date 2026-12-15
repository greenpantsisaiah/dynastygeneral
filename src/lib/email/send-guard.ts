/**
 * Broadcast guard for bulk email. Auto-send unless Isaiah vetoes
 * (2026-12-01): a template version on main has passed QA and the reviewer,
 * so it reaches users on schedule, provided its preview notice (with the
 * Hold button, src/lib/email/holds.ts) went to the admin list at least
 * HOLD_LEAD_HOURS earlier and nobody tapped Hold. The 2026-11-25 stale
 * template class stays impossible: the preview names the exact version,
 * and a version merged after its preview has no notice, so it cannot send.
 *
 * Pure: the cron reads the send gate from the database and passes it in.
 */

export type SendMode =
  | { mode: "broadcast" }
  | { mode: "preview"; to: string[]; reason: string }
  | { mode: "held"; reason: string }
  | { mode: "refuse"; reason: string };

/** A preview notice must reach the admin list at least this long before users get the email. */
export const HOLD_LEAD_HOURS = 12;
/**
 * A Send now tap (holds.ts sendNowKind) authorizes a broadcast for this
 * long. Short on purpose: a Wednesday tap must not pre-approve next
 * Tuesday's scheduled send, which names the same slot date.
 */
export const SEND_NOW_WINDOW_HOURS = 6;

export interface SendGuardInput {
  /** The template version compiled into this deployment. */
  templateVersion: string;
  /** EMAIL_PREVIEW_TO (comma list), else EMAIL_REPLY_TO; the owner's inbox is always added (previewRecipients). */
  previewTo: string | undefined;
  replyTo: string | undefined;
  /** `?mode=preview` forces preview. */
  requestedMode: string | null;
  /** From readSendGate: when this version's preview notice for this send went out. */
  noticeSentAt: Date | null;
  /** From readSendGate: someone tapped Hold on that preview. */
  held: boolean;
  /** From readSendGate: when the owner tapped Send now for this version and send. */
  sendNowAt?: Date | null;
  now: Date;
}

export function parseEmailList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

/**
 * The owner's own inbox. Every preview, with its Hold and Send now buttons,
 * lands here as the rendered body (Isaiah's standing rule, 2026-12-01).
 */
export const OWNER_PREVIEW_EMAIL = "isaiah@nextupleader.com";

/**
 * Who gets a preview: the owner's inbox always, plus EMAIL_PREVIEW_TO, or
 * EMAIL_REPLY_TO when that is unset. The one recipient rule for every guarded
 * email (weekly brief, game day, welcome) and the admin preview routes.
 * Before 2026-12-05 the list fell back to EMAIL_REPLY_TO alone, the team
 * inbox, so previews and their Hold button never reached Isaiah.
 */
export function previewRecipients(env: { previewTo: string | undefined; replyTo: string | undefined }): string[] {
  const to = parseEmailList(env.previewTo);
  const extra = to.length > 0 ? to : parseEmailList(env.replyTo);
  return [...new Set([OWNER_PREVIEW_EMAIL, ...extra])];
}

export function resolveSendMode(input: SendGuardInput): SendMode {
  const previewList = previewRecipients(input);
  const preview = (reason: string): SendMode =>
    previewList.length > 0
      ? { mode: "preview", to: previewList, reason }
      : { mode: "refuse", reason: `${reason}; no preview address (set EMAIL_PREVIEW_TO)` };

  if (input.requestedMode === "preview") return preview("preview_requested");
  if (input.held) return { mode: "held", reason: `held from the preview (version ${input.templateVersion})` };
  // Send now: the owner approved this exact version moments ago, so the
  // 12-hour Hold window is moot. Only a fresh tap counts.
  if (input.sendNowAt) {
    const age = input.now.getTime() - input.sendNowAt.getTime();
    if (age >= 0 && age <= SEND_NOW_WINDOW_HOURS * 3_600_000) return { mode: "broadcast" };
  }
  if (!input.noticeSentAt) return preview(`no_preview_notice (version ${input.templateVersion} never went out as a preview with a Hold button)`);
  const leadHours = (input.now.getTime() - input.noticeSentAt.getTime()) / 3_600_000;
  if (leadHours < HOLD_LEAD_HOURS) return preview(`preview_too_recent (${leadHours.toFixed(1)}h of ${HOLD_LEAD_HOURS}h to hold)`);
  return { mode: "broadcast" };
}

/**
 * Idempotency key for one send. Broadcasts key on week + template version,
 * so a re-send to everyone in the same week happens only when Isaiah
 * approves a NEW version (never via a URL flag). Previews key separately
 * so they never mark the real send done.
 */
export function briefSendKind(weekKind: string, templateVersion: string, mode: "broadcast" | "preview"): string {
  return mode === "preview" ? `${weekKind}_preview_${templateVersion}` : `${weekKind}_${templateVersion}`;
}

/** `force` (resend to people already sent) is honored on preview runs only. */
export function honorForce(force: boolean, mode: "broadcast" | "preview"): boolean {
  return force && mode === "preview";
}

/** The date prefix of a template version ("2026-11-30.desk18" -> Date), or null. */
export function versionDate(version: string | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})\./.exec(version?.trim() ?? "");
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Hours before a weekly send by which its preview notice must have gone out (it goes about 24h ahead). */
export const NOTICE_ALERT_HOURS = 20;

/**
 * A signup whose welcome was held (no preview notice yet, or inside the
 * HOLD_LEAD_HOURS window) is marked pending and sent by the hourly
 * welcome-notice run once the version clears. With an hourly notice that is
 * at most about 13 hours; a signup still waiting after this long means the
 * catch-up is broken, so the watch opens an incident.
 */
export const WELCOME_WAIT_ALERT_HOURS = 24;

export interface EmailSendStatusRow {
  email: "weekly-brief" | "game-day" | "welcome";
  deployed: string;
  /** The send the status is about: YYYY-MM-DD for weekly emails, "live" for welcome. */
  slot: string;
  /** Next scheduled send (ISO), or null for an email sent on signup. */
  next_send: string | null;
  notice_sent: boolean;
  held: boolean;
  /** Welcome only: when the longest-waiting held signup signed up (ISO), or null when nobody waits. */
  waiting_since: string | null;
  /**
   * True when users will miss the send: a weekly send within
   * NOTICE_ALERT_HOURS with no notice, or (welcome) a signup still waiting
   * for its welcome after WELCOME_WAIT_ALERT_HOURS. The welcome rule reads
   * real waiting signups, not the version's date prefix: a flag flip (the
   * ".fp" Founder Pro suffix, 2026-12-06) changes the version without a new
   * date, and the old rule fired within the hour (#444).
   */
  alert: boolean;
}

/**
 * Pre-send check read by the hourly incident watch through
 * /api/ops/email-approvals: opens an incident when a preview notice is
 * missing, so a send never goes quietly preview-only.
 */
export function emailSendStatus(args: {
  now: Date;
  rows: Array<{ email: EmailSendStatusRow["email"]; deployed: string; slot: string; nextSend: Date | null; noticeSentAt: Date | null; held: boolean; waitingSince?: Date | null }>;
}): EmailSendStatusRow[] {
  return args.rows.map((r) => {
    const noticed = r.noticeSentAt != null;
    const waiting = r.waitingSince ?? null;
    let alert = false;
    if (!r.held) {
      if (r.nextSend) alert = !noticed && r.nextSend.getTime() - args.now.getTime() <= NOTICE_ALERT_HOURS * 3_600_000;
      else alert = waiting != null && args.now.getTime() - waiting.getTime() > WELCOME_WAIT_ALERT_HOURS * 3_600_000;
    }
    return { email: r.email, deployed: r.deployed, slot: r.slot, next_send: r.nextSend?.toISOString() ?? null, notice_sent: noticed, held: r.held, waiting_since: waiting?.toISOString() ?? null, alert };
  });
}
