/**
 * Send now (2026-12-02). The second button on every preview notice, and the
 * button on /admin/email. One tap sends the deployed version of the weekly
 * brief or game-day email to everyone right away, with the server's own
 * secrets: no terminal, no SQL, no laptop.
 *
 * Why it exists: on 2026-12-02 a new brief version merged after its Monday
 * preview, so the guard (correctly) refused to broadcast a version nobody had
 * previewed, and sending it meant hand-inserting a notice row in Supabase.
 *
 * Safety:
 * - GET only shows what would send; the POST writes and sends, because mail
 *   scanners open links and a GET-triggered send would go out by accident.
 * - Who may press: the preview recipient the link was signed for (holds.ts
 *   sendNowUrl), or a signed-in admin (ADMIN_EMAILS) on /admin/email.
 * - The tap names one version and one send. If a newer version deployed
 *   since, or the send it previewed has passed, it refuses.
 * - A tokenless (admin) POST must be same-origin (Sec-Fetch-Site / Origin).
 * - Each recipient is claimed before sending (send-claim.ts), so overlapping
 *   runs never email anyone twice.
 * - The tap counts for SEND_NOW_WINDOW_HOURS only (send-guard.ts), so it can
 *   never pre-approve a later scheduled send that skips its preview.
 * - The send itself is the normal cron run (same lint, opt-outs, flag and
 *   per-week dedupe), so a second tap never emails anyone twice.
 */

import { getAdminClient } from "@/lib/supabase/admin";
import { getAdminUser } from "@/lib/auth/admin";
import { BRIEF_CRON, GAME_DAY_CRON } from "@/lib/email/brief-schedule";
import { WEEKLY_BRIEF_TEMPLATE_VERSION } from "@/lib/email/weekly-brief";
import { GAME_DAY_TEMPLATE_VERSION } from "@/lib/email/game-day/email";
import { EMAIL_LABEL, isSlot, recordSendNow, slotDate, verifySendNow, type SendSlot } from "@/lib/email/holds";
import { GET as runWeeklyBrief } from "@/app/api/cron/weekly-brief/route";
import { GET as runGameDay } from "@/app/api/cron/game-day/route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// The send is the cron run itself, which keeps a 240s budget inside 300s.
export const maxDuration = 300;

type SendNowEmail = "weekly-brief" | "game-day";
const isSendNowEmail = (s: string | null): s is SendNowEmail => s === "weekly-brief" || s === "game-day";
const VERSION_RE = /^[A-Za-z0-9._-]{3,64}$/;

function deployedVersion(email: SendNowEmail): string {
  return email === "weekly-brief" ? WEEKLY_BRIEF_TEMPLATE_VERSION : GAME_DAY_TEMPLATE_VERSION;
}
const cronFor = (email: SendNowEmail) => (email === "weekly-brief" ? BRIEF_CRON : GAME_DAY_CRON);

/** The send the cron will run right now for this email (its slot is computed at run time). */
function currentSlot(email: SendNowEmail, now: Date): SendSlot {
  return { email, version: deployedVersion(email), slot: slotDate(cronFor(email), now) };
}

/**
 * Who is pressing. A signed preview link names its recipient; without one,
 * the caller must be a signed-in admin. Returns null when neither holds.
 */
async function authorize(url: URL, request: Request, method: "GET" | "POST"): Promise<{ userId: string; email: SendNowEmail; version: string } | { error: "invalid" | "stale"; email?: SendNowEmail } | null> {
  const email = url.searchParams.get("e");
  if (!isSendNowEmail(email)) return { error: "invalid" };
  const token = url.searchParams.get("t");
  if (token) {
    const userId = url.searchParams.get("u") ?? "";
    const version = url.searchParams.get("v") ?? "";
    const slot = url.searchParams.get("s");
    if (!/^[0-9a-f-]{36}$/i.test(userId) || !VERSION_RE.test(version) || !isSlot(slot)) return { error: "invalid" };
    if (!verifySendNow(userId, { email, version, slot }, token)) return { error: "invalid" };
    if (version !== deployedVersion(email)) return { error: "stale", email };
    // A preview link sends only the send it previewed: once the cron's slot
    // moves on (the next week), an old link with the same version is dead.
    if (slot !== slotDate(cronFor(email), new Date())) return { error: "stale", email };
    return { userId, email, version };
  }
  // Tokenless means a signed-in admin. A POST must come from our own page,
  // or a cross-site form could send email with the admin's session.
  if (method === "POST" && !sameOrigin(request, url)) return { error: "invalid" };
  const admin = await getAdminUser();
  if (!admin) return null;
  return { userId: admin.id, email, version: deployedVersion(email) };
}

/** True when the browser says this request came from our own origin. */
function sameOrigin(request: Request, url: URL): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  return !!origin && origin === url.origin;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0;background:#EFEBE3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#15181D;">
<main style="max-width:520px;margin:40px auto;padding:24px 20px;background:#fff;border-radius:10px;">
<div style="font:700 11px/1 'SFMono-Regular',Menlo,monospace;letter-spacing:.16em;color:#B8730B;">DYNASTY GENERAL</div>
<h1 style="font:700 24px/1.25 Georgia,serif;margin:12px 0 0;">${esc(title)}</h1>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

const p = (t: string) => `<p style="font-size:15px;line-height:1.55;color:#46505E;margin:12px 0 0;">${t}</p>`;
const btn = (label: string) =>
  `<form method="post" style="margin-top:18px;"><button type="submit" style="font:700 15px -apple-system,Helvetica,Arial,sans-serif;padding:12px 18px;border-radius:6px;border:1px solid #15181D;background:#15181D;color:#fff;cursor:pointer;">${esc(label)}</button></form>`;

const INVALID = () => page("This link does not work", p("The Send now link is incomplete or was changed. Use the button in the latest preview email, or /admin/email."), 400);
const STALE = (email: SendNowEmail) =>
  page("A newer version is live", p(`This preview is for an older version or an earlier send of the ${EMAIL_LABEL[email]}. Use the button in the newest preview, or send the live version from /admin/email.`), 409);
const SIGN_IN = () => page("Sign in first", p("Send now from this page needs an admin sign-in. The button in a preview email works without one."), 401);

export async function GET(request: Request): Promise<Response> {
  const who = await authorize(new URL(request.url), request, "GET");
  if (!who) return SIGN_IN();
  if ("error" in who) return who.error === "stale" && who.email ? STALE(who.email) : INVALID();
  return page(
    `Send the ${EMAIL_LABEL[who.email]} now?`,
    p(`This sends version ${esc(who.version)} to every subscriber right away, instead of at its scheduled time. Anyone who already got this version this week is skipped. Opt-outs are respected. It takes up to 5 minutes.`) +
      btn("Send to everyone now"),
  );
}

interface CronResult {
  ok?: boolean;
  mode?: string;
  error?: string;
  reason?: string;
  note?: string;
  eligible?: number;
  sent?: number;
  failed?: number;
  skipped?: number;
  deferred?: number;
  lint_blocked?: number;
  /** Sent with a style finding (a repeated line, a banned word); the team gets an incident. */
  lint_warned?: number;
  /** Each content-check failure and how many briefs it blocked. */
  lint_reasons?: Record<string, number>;
  flag_off?: number;
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const who = await authorize(url, request, "POST");
  if (!who) return SIGN_IN();
  if ("error" in who) return who.error === "stale" && who.email ? STALE(who.email) : INVALID();
  if (who.version !== deployedVersion(who.email)) return STALE(who.email);

  // Record the tap on the send the cron computes right now (the preview's
  // slot can be an earlier day), then run that cron in this request.
  const slot = currentSlot(who.email, new Date());
  const ok = await recordSendNow(getAdminClient(), who.userId, slot);
  if (!ok) return page("That did not save", p("The database did not answer. Nothing was sent. Try again in a minute."), 503);
  console.info("[email:send-now]", slot.email, slot.version, slot.slot);

  const cronUrl = new URL(`/api/cron/${who.email}`, url.origin);
  const headers: Record<string, string> = {};
  if (process.env.CRON_SECRET) headers.authorization = `Bearer ${process.env.CRON_SECRET}`;
  const run = who.email === "weekly-brief" ? runWeeklyBrief : runGameDay;
  let result: CronResult = {};
  try {
    const res = await run(new Request(cronUrl, { headers }));
    result = (await res.json().catch(() => ({}))) as CronResult;
  } catch (err) {
    console.error("[email:send-now:run]", err instanceof Error ? err.message : err, err instanceof Error ? err.stack : "");
    return page("The send did not finish", p("The server hit an error mid-send. Press the button again: anyone already sent is skipped."), 500);
  }
  console.log("[email:send-now:result]", JSON.stringify({ email: who.email, version: slot.version, ...result }));

  if (result.ok === false || result.mode !== "broadcast") {
    const why = result.note === "not_regular_season" ? "It is not the NFL regular season." : result.mode === "held" ? "This send is held. Release it from the Hold link first." : `The send was refused (${esc(result.error ?? result.reason ?? result.mode ?? "unknown")}).`;
    return page("Nothing was sent", p(why), 409);
  }
  const n = (x: number | undefined) => x ?? 0;
  const lines = [
    `Sent to ${n(result.sent)} ${n(result.sent) === 1 ? "person" : "people"}.`,
    n(result.failed) ? `${n(result.failed)} failed to send.` : "No sends failed.",
    n(result.skipped) ? `${n(result.skipped)} skipped (already sent this week or opted out).` : "",
    n(result.lint_blocked) ? `${n(result.lint_blocked)} held by the content check.` : "",
    n(result.lint_warned) ? `${n(result.lint_warned)} sent with a flagged line; the team has an alert to fix it.` : "",
  ].filter(Boolean);
  // Show what the content check flagged, most common first, so a blocked
  // send says why instead of just a count.
  const reasons = Object.entries(result.lint_reasons ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const reasonList = reasons.length
    ? p("Held because:") +
      `<ul style="font-size:14px;line-height:1.5;color:#46505E;margin:8px 0 0;padding-left:20px;">${reasons.map(([r, c]) => `<li>${esc(r)} (${c} ${c === 1 ? "brief" : "briefs"})</li>`).join("")}</ul>`
    : "";
  const more = n(result.deferred) > 0;
  return page(
    more ? "Partly sent" : "Sent",
    p(esc(lines.join(" "))) + reasonList + (more ? p(`${n(result.deferred)} more were not reached in time.`) + btn("Send to the rest") : ""),
  );
}
