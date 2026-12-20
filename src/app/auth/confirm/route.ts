/**
 * Cross-device sign-in. The emailed link carries a `token_hash` minted by
 * `admin.auth.admin.generateLink` (src/lib/auth/signin-link.ts). Verifying it
 * sets the session cookie in whatever browser does it, so it does not need
 * the browser that asked for it (unlike the PKCE /auth/callback).
 *
 * GET only renders a confirm page. Email scanners prefetch links, so GET must
 * never call verifyOtp. The button's POST verifies, after a same-origin and
 * CSRF-token check (see confirm-page.ts).
 */

import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/auth/safe-next";
import { isNewAccount, withSignupFlag } from "@/lib/growth/signup-event";
import { confirmFailure, journeyLinkSecret } from "@/lib/auth/journey-signin";
import { CONFIRM_CSRF_COOKIE, csrfMatches, renderConfirmHtml, sameOriginPost } from "@/lib/auth/confirm-page";

const INCOMPLETE = "/login?error=That+sign-in+link+is+incomplete.+Request+a+new+one.";
const EXPIRED = "/login?error=That+sign-in+link+expired+or+was+already+used.+Request+a+new+one.";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  if (!tokenHash || type !== "magiclink") return NextResponse.redirect(new URL(INCOMPLETE, url));
  const csrf = randomBytes(24).toString("base64url");
  const res = new NextResponse(
    renderConfirmHtml({
      tokenHash,
      type,
      next: safeNextPath(url.searchParams.get("next")),
      csrf,
      journeyTag: url.searchParams.get("j"),
    }),
    { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
  res.cookies.set(CONFIRM_CSRF_COOKIE, csrf, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/auth/confirm",
    maxAge: 60 * 60,
  });
  return res;
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!sameOriginPost(req)) return NextResponse.redirect(new URL(INCOMPLETE, url), 303);
  const form = await req.formData().catch(() => null);
  const field = (k: string) => (typeof form?.get(k) === "string" ? (form!.get(k) as string) : null);
  const cookieHeader = req.headers.get("cookie") ?? "";
  const cookieVal = cookieHeader
    .split(/;\s*/)
    .find((c) => c.startsWith(`${CONFIRM_CSRF_COOKIE}=`))
    ?.slice(CONFIRM_CSRF_COOKIE.length + 1);
  if (!csrfMatches(cookieVal, field("csrf"))) return NextResponse.redirect(new URL(INCOMPLETE, url), 303);

  const tokenHash = field("token_hash");
  if (!tokenHash || field("type") !== "magiclink") return NextResponse.redirect(new URL(INCOMPLETE, url), 303);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error) {
    // A journey test link spent by an overlapping run is test traffic, not a
    // user locked out (#653): warn, so it stays out of the incident log.
    const who = confirmFailure({ tokenHash, tag: field("j"), secret: journeyLinkSecret({ HEALTH_TOKEN: process.env.HEALTH_TOKEN, VERCEL_AUTOMATION_BYPASS_SECRET: process.env.VERCEL_AUTOMATION_BYPASS_SECRET }) });
    if (who === "journey") console.warn("[auth:confirm] journey test link already used:", error.message);
    else console.error("[auth:confirm]", error.message);
    return NextResponse.redirect(new URL(EXPIRED, url), 303);
  }
  // A brand-new account gets a one-time flag for GA4 `sign_up`
  // (src/lib/growth/signup-event.ts). Any doubt = plain redirect.
  const next = safeNextPath(field("next"));
  let dest = next;
  try {
    const user = data?.user ?? data?.session?.user;
    if (user && isNewAccount(user.created_at, Date.now())) dest = withSignupFlag(next, "email_link");
  } catch {
    dest = next;
  }
  const res = NextResponse.redirect(new URL(dest, url), 303);
  res.cookies.delete({ name: CONFIRM_CSRF_COOKIE, path: "/auth/confirm" });
  return res;
}
