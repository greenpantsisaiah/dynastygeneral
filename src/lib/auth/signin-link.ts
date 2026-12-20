/**
 * Cross-device sign-in link for accounts the homepage signup creates
 * (no password, no session).
 *
 * Why not the other two ways:
 * - Supabase's /otp REST endpoint called from the server returns an
 *   implicit-flow link that /auth/callback rejects ("Missing confirmation
 *   code").
 * - The client `signInWithOtp` link is PKCE: it only works in the browser
 *   that asked for it.
 * So the server mints the token with `admin.auth.admin.generateLink`, which
 * returns a `hashed_token`, and the email links to /auth/confirm, which calls
 * `verifyOtp({ token_hash, type })`. That works on any device. Mailed through
 * Resend from login@dynastygeneral.app.
 */

import { getAdminClient } from "@/lib/supabase/admin";
import { isDeliverableAddress } from "@/lib/email/recipient";
import { safeNextPath } from "@/lib/auth/safe-next";
import { siteOrigin } from "@/lib/site-url";

export const SIGNIN_FROM = "Dynasty General <login@dynastygeneral.app>";

export function buildConfirmUrl(appUrl: string, tokenHash: string, next: string, journeyTag?: string | null): string {
  const q = new URLSearchParams({
    token_hash: tokenHash,
    type: "magiclink",
    next: safeNextPath(next),
  });
  // Journey test links only (#653): see journeyLinkTag.
  if (journeyTag) q.set("j", journeyTag);
  return `${appUrl.replace(/\/+$/, "")}/auth/confirm?${q.toString()}`;
}

const MAIL = { bg: "#07080A", card: "#0D0F13", line: "#2A2F3A", fg: "#E7E9EE", muted: "#A3A8B4", accent: "#F59E0B" };
const SANS = "-apple-system,Segoe UI,Helvetica,Arial,sans-serif";

export function composeSignInEmail(url: string): { subject: string; text: string; html: string } {
  const subject = "Your Dynasty General sign-in link";
  const text = [
    "Open this link to sign in to Dynasty General. It works on any device, and only once.",
    "",
    url,
    "",
    "If you did not ask for this, ignore this email. Nothing happens until you tap the sign-in button on the page it opens.",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:${MAIL.bg};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${MAIL.bg};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${MAIL.card};border:1px solid ${MAIL.line};border-radius:10px;"><tr><td style="padding:24px 22px;font-family:${SANS};color:${MAIL.fg};">
<div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;font-weight:700;letter-spacing:.16em;color:${MAIL.accent};">DYNASTY GENERAL</div>
<h1 style="margin:16px 0 8px;font-size:20px;line-height:1.3;color:${MAIL.fg};">Your sign-in link</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:${MAIL.muted};">Tap the button to sign in. It works on any device, and only once.</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="center" style="background:${MAIL.accent};border-radius:8px;"><a href="${url}" style="display:block;padding:14px 20px;font-size:16px;font-weight:700;color:#000000;text-decoration:none;">Sign in to Dynasty General</a></td></tr></table>
<p style="margin:20px 0 4px;font-size:12px;color:${MAIL.muted};">Button not working? Paste this link into your browser:</p>
<p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;"><a href="${url}" style="color:${MAIL.accent};">${url}</a></p>
<p style="margin:0;padding-top:16px;border-top:1px solid ${MAIL.line};font-size:12px;line-height:1.5;color:${MAIL.muted};">If you did not ask for this, ignore this email. Nothing happens until you tap the sign-in button on the page it opens.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export type SignInLinkOutcome = "sent" | "unconfigured" | "failed" | "undeliverable";

/** Best-effort: never throws. Call only for an address that has an account. */
export async function sendSignInLink(email: string, next = "/home"): Promise<SignInLinkOutcome> {
  try {
    if (!isDeliverableAddress(email)) return "undeliverable";
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      console.error("[signin-link:config]", "RESEND_API_KEY missing");
      return "unconfigured";
    }
    const appUrl = siteOrigin();
    const { data, error } = await getAdminClient().auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) {
      console.error("[signin-link:generate]", error?.message ?? "no hashed_token");
      return "failed";
    }
    const msg = composeSignInEmail(buildConfirmUrl(appUrl, tokenHash, next));
    const { Resend } = await import("resend");
    const { error: sendErr } = await new Resend(apiKey).emails.send({
      from: process.env.SIGNIN_EMAIL_FROM?.trim() || SIGNIN_FROM,
      to: [email],
      ...msg,
    });
    if (sendErr) {
      console.error("[signin-link:send]", sendErr.message);
      return "failed";
    }
    return "sent";
  } catch (err) {
    console.error("[signin-link:error]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return "failed";
  }
}
