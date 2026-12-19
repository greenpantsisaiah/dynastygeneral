/**
 * Re-send the deployed welcome to one campaign's recent signups, or report
 * their engagement (src/lib/email/welcome-resend.ts). Bearer HEALTH_TOKEN.
 * Run by the "Ops welcome resend" workflow. Counts only, never an email or id.
 *
 *   POST ?mode=preview&campaign=dg_search_t1&days=14         renders to the owner only
 *   POST ?mode=send&campaign=dg_search_t1&days=14&expect=10  sends (version cleared, cohort == expect)
 *   GET  ?campaign=dg_search_t1&days=14                      engagement report
 */
import { NextResponse } from "next/server";
import { runWelcomeResend, welcomeEngagementReport } from "@/lib/email/welcome-resend";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const CAMPAIGN = /^[a-z0-9_.-]{1,64}$/;

function authorized(req: Request): boolean {
  const token = process.env.HEALTH_TOKEN?.trim();
  return Boolean(token) && req.headers.get("authorization")?.trim() === `Bearer ${token}`;
}

function params(req: Request) {
  const q = new URL(req.url).searchParams;
  const campaign = (q.get("campaign") ?? "").trim().toLowerCase();
  const days = Number.parseInt(q.get("days") ?? "14", 10);
  const expectRaw = q.get("expect");
  const expect = expectRaw == null ? null : Number.parseInt(expectRaw, 10);
  return { mode: q.get("mode"), campaign, days, expect };
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { mode, campaign, days, expect } = params(req);
  if (mode !== "preview" && mode !== "send") return NextResponse.json({ ok: false, error: "mode=preview|send required" }, { status: 400 });
  if (!CAMPAIGN.test(campaign)) return NextResponse.json({ ok: false, error: "campaign required" }, { status: 400 });
  if (!Number.isInteger(days) || days < 1) return NextResponse.json({ ok: false, error: "days must be a positive number" }, { status: 400 });
  if (mode === "send" && (expect == null || !Number.isInteger(expect) || expect < 1)) return NextResponse.json({ ok: false, error: "expect=N required to send" }, { status: 400 });
  try {
    const out = await runWelcomeResend({ mode, campaign, days, expect });
    const status = out.error?.startsWith("count_mismatch") || out.error?.startsWith("version_not_cleared") ? 409 : out.error ? 503 : 200;
    return NextResponse.json(out, { status, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[ops:welcome-resend]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "resend_failed" }, { status: 503 });
  }
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { campaign, days } = params(req);
  if (!CAMPAIGN.test(campaign)) return NextResponse.json({ ok: false, error: "campaign required" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await welcomeEngagementReport({ campaign, days: Number.isInteger(days) && days > 0 ? days : 14 })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[ops:welcome-resend:report]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "report_failed" }, { status: 503 });
  }
}
