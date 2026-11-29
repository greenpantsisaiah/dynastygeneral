/**
 * Cross-device sign-in. The emailed link carries a `token_hash` minted by
 * `admin.auth.admin.generateLink` (src/lib/auth/signin-link.ts); verifying it
 * here sets the session cookie in whatever browser opened the link, so it does
 * not need the browser that asked for it (unlike the PKCE /auth/callback).
 */

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/auth/safe-next";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const next = safeNextPath(url.searchParams.get("next"));

  if (!tokenHash || type !== "magiclink") {
    return NextResponse.redirect(new URL("/login?error=That+sign-in+link+is+incomplete.+Request+a+new+one.", url));
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error) {
    console.error("[auth:confirm]", error.message);
    return NextResponse.redirect(new URL("/login?error=That+sign-in+link+expired+or+was+already+used.+Request+a+new+one.", url));
  }
  return NextResponse.redirect(new URL(next, url));
}
