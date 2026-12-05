/**
 * One-time sign-in link for the browser journeys' test account
 * (src/lib/auth/journey-signin.ts). Requires `Authorization: Bearer
 * <HEALTH_TOKEN>`, the token the incident watch and email dry run already
 * use. Returns the /auth/confirm URL; the journey opens it and presses the
 * button, exactly as a user does from the email. Never sends mail.
 */

import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { buildConfirmUrl } from "@/lib/auth/signin-link";
import { bearerMatches, journeyAccount } from "@/lib/auth/journey-signin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.HEALTH_TOKEN)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const email = journeyAccount(url.searchParams.get("email"));
  if (!email) return NextResponse.json({ ok: false, error: "not_a_journey_account" }, { status: 400 });
  try {
    const { data, error } = await getAdminClient().auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) {
      console.error("[ops:journey-signin]", error?.message ?? "no hashed_token");
      return NextResponse.json({ ok: false, error: "generate_failed" }, { status: 502 });
    }
    const next = url.searchParams.get("next") ?? "/home";
    return NextResponse.json(
      { ok: true, confirm_url: buildConfirmUrl(url.origin, tokenHash, next) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[ops:journey-signin]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
