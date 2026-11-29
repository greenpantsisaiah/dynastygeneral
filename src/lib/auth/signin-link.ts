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
import { safeNextPath } from "@/lib/auth/safe-next";

export const SIGNIN_FROM = "Dynasty General <login@dynastygeneral.app>";

export function buildConfirmUrl(appUrl: string, tokenHash: string, next: string): string {
  const q = new URLSearchParams({
    token_hash: tokenHash,
    type: "magiclink",
    next: safeNextPath(next),
  });
  return `${appUrl.replace(/\/+$/, "")}/auth/confirm?${q.toString()}`;
}

export function composeSignInEmail(url: string): { subject: string; text: string; html: string } {
  const subject = "Your Dynasty General sign-in link";
  const text = [
    "Open this link to sign in to Dynasty General. It works on any device and expires in one hour.",
    "",
    url,
    "",
    "If you did not ask for this, ignore this email. Nothing happens until you tap the sign-in button on the page it opens.",
  ].join("\n");
  const html = `<p>Open this link to sign in to Dynasty General. It works on any device and expires in one hour.</p><p><a href="${url}">Sign in to Dynasty General</a></p><p style="color:#666;font-size:12px">If you did not ask for this, ignore this email. Nothing happens until you tap the sign-in button on the page it opens.</p>`;
  return { subject, text, html };
}

export type SignInLinkOutcome = "sent" | "unconfigured" | "failed";

/** Best-effort: never throws. Call only for an address that has an account. */
export async function sendSignInLink(email: string, next = "/home"): Promise<SignInLinkOutcome> {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      console.error("[signin-link:config]", "RESEND_API_KEY missing");
      return "unconfigured";
    }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://dynastygeneral.app";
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
