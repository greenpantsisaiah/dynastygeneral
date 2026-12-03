/**
 * Auth callback. Supabase redirects here with a `code` query param
 * after OAuth (Google) or email confirmation. We exchange it for a
 * session cookie, then redirect into the app.
 */

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/auth/safe-next";
import { isNewAccount, methodForProvider, withSignupFlag } from "@/lib/growth/signup-event";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  // Same-origin gate: rejects ?next=https://evil.example phishing.
  const next = safeNextPath(url.searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(
      new URL(`/login?error=Missing+confirmation+code`, url),
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(
      new URL(
        `/login?error=${encodeURIComponent(error.message)}`,
        url,
      ),
    );
  }

  // A brand-new account gets a one-time flag so the browser can send GA4
  // `sign_up` (src/lib/growth/signup-event.ts). Any doubt = plain redirect.
  let dest = next;
  try {
    const user = data?.user ?? data?.session?.user;
    if (user && isNewAccount(user.created_at, Date.now())) {
      dest = withSignupFlag(next, methodForProvider(user.app_metadata?.provider, "google"));
    }
  } catch {
    dest = next;
  }
  return NextResponse.redirect(new URL(dest, url));
}
