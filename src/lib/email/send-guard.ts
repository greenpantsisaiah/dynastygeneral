/**
 * Broadcast guard for bulk email (weekly brief first). A bulk send is red
 * tier in the team charter, and the 2026-11-25 first send went out on a
 * stale template from an older deployment. This guard makes that class
 * impossible: nothing reaches users unless the deployed template version
 * is the one Isaiah approved, and every new version goes to the admin
 * preview list first.
 *
 * Pure: the cron passes env + request params in and acts on the result.
 */

export type SendMode =
  | { mode: "broadcast" }
  | { mode: "preview"; to: string[]; reason: string }
  | { mode: "refuse"; reason: string };

export interface SendGuardInput {
  /** The template version compiled into this deployment. */
  templateVersion: string;
  /** EMAIL_BRIEF_APPROVED_VERSION: the version Isaiah approved for users. */
  approvedVersion: string | undefined;
  /** EMAIL_PREVIEW_TO (comma list); falls back to EMAIL_REPLY_TO (Isaiah's inbox). */
  previewTo: string | undefined;
  replyTo: string | undefined;
  /** `?mode=preview` forces preview even when the version is approved. */
  requestedMode: string | null;
}

export function parseEmailList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export function resolveSendMode(input: SendGuardInput): SendMode {
  const to = parseEmailList(input.previewTo);
  const previewList = to.length > 0 ? to : parseEmailList(input.replyTo);
  const preview = (reason: string): SendMode =>
    previewList.length > 0
      ? { mode: "preview", to: previewList, reason }
      : { mode: "refuse", reason: `${reason}; no preview address (set EMAIL_PREVIEW_TO)` };

  if (input.requestedMode === "preview") return preview("preview_requested");
  const approved = input.approvedVersion?.trim();
  if (!approved) return preview("no_approved_version");
  if (approved !== input.templateVersion) {
    return preview(`approved_version_mismatch (approved ${approved}, deployed ${input.templateVersion})`);
  }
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

/** Days after which an unapproved deployed version is an incident (issue #281). */
export const APPROVAL_STALE_DAYS = 7;

/**
 * Issue #281: a scheduled send that falls back to preview because the
 * approved version is behind main means users got nothing this week. When
 * the approval has lagged the deployed template by more than
 * APPROVAL_STALE_DAYS (or nothing was ever approved), return a message the
 * cron logs under a tag so the incident watch opens an amber incident
 * instead of the send going quietly preview-only. Null when the run is a
 * broadcast, a requested preview, or the lag is still inside the window
 * (a version merged this week is waiting on the Monday approval ask).
 */
export function staleApprovalWarning(args: {
  email: string;
  templateVersion: string;
  approvedVersion: string | undefined;
  requestedMode: string | null;
  mode: SendMode["mode"];
}): string | null {
  if (args.mode === "broadcast" || args.requestedMode === "preview") return null;
  const approved = args.approvedVersion?.trim();
  if (approved === args.templateVersion) return null;
  const deployed = versionDate(args.templateVersion);
  const approvedAt = versionDate(approved);
  const lagDays =
    deployed && approvedAt ? Math.round((deployed.getTime() - approvedAt.getTime()) / 86_400_000) : null;
  if (approved && lagDays !== null && lagDays <= APPROVAL_STALE_DAYS) return null;
  return `${args.email}: users got a preview-only send; approved ${approved ?? "none"} is ${
    lagDays === null ? "unknown days" : `${lagDays} days`
  } behind deployed ${args.templateVersion}. Put the approval ask in the next owner brief.`;
}

/** Hours before a scheduled send in which an unapproved version is an incident. */
export const APPROVAL_ALERT_HOURS = 48;

export interface EmailApprovalRow {
  email: "weekly-brief" | "game-day" | "welcome";
  env: string;
  deployed: string;
  approved: string | null;
  match: boolean;
  /** Next scheduled send (ISO), or null for an email sent on signup. */
  next_send: string | null;
  /**
   * True when users will get only a preview at the next send: the versions
   * differ and the send is within APPROVAL_ALERT_HOURS (or, for welcome,
   * any time, since it sends on every signup).
   */
  alert: boolean;
}

/**
 * Pre-send approval check (follow-up to #281). Read by /api/ops/incidents so
 * the hourly incident watch opens an issue up to two days BEFORE a send whose
 * deployed version Isaiah has not approved, instead of the send quietly going
 * preview-only (2026-11-30: desk18 merged a day before the Tuesday send).
 */
export function emailApprovalStatus(args: {
  now: Date;
  rows: Array<{ email: EmailApprovalRow["email"]; env: string; deployed: string; approved: string | undefined; nextSend: Date | null }>;
}): EmailApprovalRow[] {
  return args.rows.map((r) => {
    const approved = r.approved?.trim() || null;
    const match = approved === r.deployed;
    const soon = r.nextSend == null || r.nextSend.getTime() - args.now.getTime() <= APPROVAL_ALERT_HOURS * 3_600_000;
    return { email: r.email, env: r.env, deployed: r.deployed, approved, match, next_send: r.nextSend?.toISOString() ?? null, alert: !match && soon };
  });
}
