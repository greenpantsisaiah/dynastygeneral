/**
 * One-time sign-in link for the browser journeys' test account
 * (src/lib/auth/journey-signin.ts). Requires `Authorization: Bearer
 * <HEALTH_TOKEN>`, the token the incident watch and email dry run already
 * use. On a Vercel preview the protection bypass secret is also accepted
 * (journeyAuth, #593), so a PR's preview gets its signed-in journeys. Returns the /auth/confirm URL; the journey opens it and presses the
 * button, exactly as a user does from the email. Never sends mail.
 */

import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { buildConfirmUrl } from "@/lib/auth/signin-link";
import { journeyAccount, journeyAuth, journeyLinkSecret, journeyLinkTag } from "@/lib/auth/journey-signin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const auth = journeyAuth(req.headers.get("authorization"), {
    HEALTH_TOKEN: process.env.HEALTH_TOKEN,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_AUTOMATION_BYPASS_SECRET: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
  });
  if (!auth.ok) {
    // A preview 401 means the runner's secret and the preview's disagree:
    // tagged, so the failure says which secret is missing. Production 401s
    // stay quiet (anyone on the internet can POST here).
    if (process.env.VERCEL_ENV === "preview" || auth.reason === "no_secret_configured") {
      console.error("[ops:journey-signin]", `401 ${auth.reason} on ${process.env.VERCEL_ENV ?? "local"}`);
    }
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
      { ok: true, confirm_url: buildConfirmUrl(url.origin, tokenHash, next, journeyLinkTag(tokenHash, journeyLinkSecret({ HEALTH_TOKEN: process.env.HEALTH_TOKEN, VERCEL_AUTOMATION_BYPASS_SECRET: process.env.VERCEL_AUTOMATION_BYPASS_SECRET }))) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[ops:journey-signin]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
