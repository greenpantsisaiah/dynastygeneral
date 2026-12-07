/**
 * Email open/click tracking on the sending domain (Resend).
 *
 *   GET  /api/ops/email-tracking  -> where tracking stands
 *   POST /api/ops/email-tracking  -> switch open + click tracking on
 *                                    (idempotent) and re-check the DNS record
 *
 * Bearer HEALTH_TOKEN. Called by the "Funnel daily" workflow before it
 * reads the morning stats, so tracking is turned on by the platform, never
 * by hand. Returns the DNS record still needed, if any.
 */
import { NextResponse } from "next/server";
import { readResendTracking } from "@/lib/growth/resend-tracking";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const token = process.env.HEALTH_TOKEN?.trim();
  return Boolean(token) && req.headers.get("authorization")?.trim() === `Bearer ${token}`;
}

async function handle(req: Request, ensure: boolean) {
  if (!authorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const out = await readResendTracking({ ensure });
  return NextResponse.json(out, { status: out.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  return handle(req, false);
}
export async function POST(req: Request) {
  return handle(req, true);
}
