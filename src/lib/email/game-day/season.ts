/**
 * When Game Day runs, and how it stands down (issue #264, slice 2).
 *
 * Game Day is a regular-season email: the weekly brief carries the
 * offseason (#660). Three places have to agree on that, or the offseason
 * fills the incident log while nothing is wrong:
 *
 * 1. The cron exits before its send gate outside the regular season
 *    (`gameDayRuns`), with `GAME_DAY_OFF_SEASON_NOTE` as its result.
 * 2. The pre-send check the hourly incident watch reads
 *    (/api/ops/email-approvals) expects no Game Day preview while Game Day
 *    stands down. Before this, every Saturday from the NFL playoffs to
 *    September opened "the preview notice never went out" for an email
 *    that was never due.
 * 3. The Send now page reads the same note and says why nothing was sent.
 *
 * The last weeks of the season are the other stand-down. When every league
 * of every preview recipient is settled (eliminated, champion, bye) the
 * notice run used to send nothing and write no notice row, so Saturday's
 * broadcast fell to preview-only and opened an incident, and managers still
 * playing a title game got no email. Now the owner gets a short Hold notice
 * instead (`ownerSettledNotice`), recorded in the send ledger with its
 * reason, and the broadcast reaches whoever still has a lineup to set.
 */

import type { SendSlot } from "@/lib/email/holds";

/** The cron's result note when Game Day stands down for the season. */
export const GAME_DAY_OFF_SEASON_NOTE = "regular_season_only";

/** The send ledger's reason on a notice row that carried no preview render. */
export const SETTLED_NOTICE_REASON = "owner_leagues_settled";

/** True while Game Day sends: the NFL regular season, with a week number. */
export function gameDayRuns(nfl: { season_type?: string | null; week?: number | null } | null | undefined): boolean {
  return !!nfl && nfl.season_type === "regular" && !!nfl.week;
}

/** What the Send now page says when the cron stood down for the season. */
export const GAME_DAY_OFF_SEASON_LINE =
  "Game Day is a regular-season email, so it is off until week 1. The Tuesday brief carries the offseason.";

/**
 * A notice run that reached no preview recipient with a lineup to set: it
 * sent nobody a render, failed nobody, and at least one preview recipient
 * was skipped only because every league they have is settled.
 */
export function noticeNeedsSettledFallback(r: { sent: number; failed: number; eligible: number; lint_blocked: number; settledPreview: number }): boolean {
  return r.sent === 0 && r.failed === 0 && r.eligible === 0 && r.lint_blocked === 0 && r.settledPreview > 0;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The owner's Hold notice when their own leagues have nothing to set this
 * week. It keeps the Hold and Send now buttons (the reason a notice exists)
 * and says plainly that there is no sample to look at.
 */
export function ownerSettledNotice(n: { slot: SendSlot; when: string; week: number; holdUrl: string; sendNowUrl: string | null; unsubscribeUrl: string; mailingAddress: string }): { subject: string; html: string; text: string } {
  const subject = `[Preview] Game Day week ${n.week}: no sample this week`;
  const lines = [
    `Game Day version ${n.slot.version} goes out ${n.when} to every manager who still has a lineup to set in week ${n.week}.`,
    "Your own leagues are all settled this week (out of the playoffs, a bye or the title won), so there is no sample email for you to check.",
    "Managers with nothing to set get nothing. If nobody has a lineup to set, nothing sends.",
    "Nothing to do if that is right.",
  ];
  const button = (label: string, href: string, dark: boolean) =>
    `<td bgcolor="${dark ? "#15181D" : "#F2A93B"}" style="background-color:${dark ? "#15181D" : "#F2A93B"};border-radius:6px;"><a href="${esc(href)}" style="display:inline-block;padding:10px 16px;border-radius:6px;color:${dark ? "#FFFFFF" : "#15181D"};font-weight:700;text-decoration:none;">${esc(label)}</a></td>`;
  const html = `<!doctype html><html><body style="margin:0;background:#EFEBE3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#15181D;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px;"><table role="presentation" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#FFFFFF;border-radius:10px;"><tr><td style="padding:22px 20px;">
<div style="font:700 11px/1 'SFMono-Regular',Menlo,monospace;letter-spacing:.16em;color:#B8730B;">DYNASTY GENERAL</div>
<h1 style="font:700 24px/1.25 Georgia,serif;margin:12px 0 0;">Game Day week ${n.week}: no sample this week</h1>
${lines.map((l) => `<p style="font-size:16px;line-height:1.5;color:#46505E;margin:12px 0 0;">${esc(l)}</p>`).join("\n")}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:18px;"><tr>${button("Hold this send", n.holdUrl, false)}${n.sendNowUrl ? `<td width="10" style="width:10px;"></td>${button("Send now", n.sendNowUrl, true)}` : ""}</tr></table>
<p style="font-size:12px;line-height:1.5;color:#7A828E;margin:22px 0 0;">${esc(n.mailingAddress)} · <a href="${esc(n.unsubscribeUrl)}" style="color:#7A828E;">Unsubscribe from Game Day</a></p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [
    `PREVIEW. Game Day week ${n.week}: no sample this week.`,
    "",
    ...lines,
    "",
    `Hold this send: ${n.holdUrl}`,
    ...(n.sendNowUrl ? [`Send to everyone now: ${n.sendNowUrl}`] : []),
    "",
    n.mailingAddress,
    `Unsubscribe from Game Day: ${n.unsubscribeUrl}`,
  ].join("\n");
  return { subject, html, text };
}
