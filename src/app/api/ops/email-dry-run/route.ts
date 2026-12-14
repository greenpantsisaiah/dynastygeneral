/**
 * Email practice run (2026-12-02 send audit). Renders this week's weekly
 * brief (or, with ?email=game-day, the game-day email) for every recipient exactly as a broadcast would, whatever the Hold
 * or preview state, and returns each one's content-check verdict:
 * would_send, would_send_flagged, held (with the reasons), already_sent or
 * deferred. It never sends and never writes a send row.
 *
 * Requires `Authorization: Bearer <HEALTH_TOKEN>` (read-only, the same token
 * as /api/ops/incidents), so the GitHub Action .github/workflows/email-dry-run.yml
 * can run it on a schedule or on demand and post the result where the team
 * reads it. Nobody needs a send-capable secret, the owner's taps, or the
 * Vercel logs to know what Tuesday will do.
 */

import { NextResponse } from "next/server";
import { GET as runWeeklyBrief } from "@/app/api/cron/weekly-brief/route";
import { GET as runGameDay } from "@/app/api/cron/game-day/route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const token = process.env.HEALTH_TOKEN?.trim();
  const auth = req.headers.get("authorization")?.trim();
  if (!token || auth !== `Bearer ${token}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const email = url.searchParams.get("email") ?? "weekly-brief";
  if (email !== "weekly-brief" && email !== "game-day") return NextResponse.json({ ok: false, error: "unsupported_email", supported: ["weekly-brief", "game-day"] }, { status: 400 });

  const cronUrl = new URL(`/api/cron/${email}?dry=1&audit=1`, url.origin);
  const headers: Record<string, string> = {};
  if (process.env.CRON_SECRET) headers.authorization = `Bearer ${process.env.CRON_SECRET}`;
  try {
    const res = await (email === "game-day" ? runGameDay : runWeeklyBrief)(new Request(cronUrl, { headers }));
    const body = await res.json().catch(() => ({ ok: false, error: "unreadable_result" }));
    return NextResponse.json({ email, ...body }, { status: res.status, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[ops:email-dry-run]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return NextResponse.json({ ok: false, error: "dry_run_failed" }, { status: 500 });
  }
}
