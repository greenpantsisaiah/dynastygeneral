/**
 * Unsubscribe from one email list, or from every one (issue #371).
 *
 * GET shows a confirm page (link scanners prefetch GETs, so a GET never
 * unsubscribes on its own): one button for the email's own list, one to
 * stop everything. POST records the opt-out: from those buttons, or from a
 * mail client's RFC 8058 one-click (List-Unsubscribe-Post), which stops the
 * link's own list. The link is HMAC-signed per user and list, so it needs no
 * login and cannot unsubscribe someone else.
 *
 * Links sent before #371 carry no `v=2` and stop everything, as they promised.
 * So does a one-time email's link (the welcome): stopping only itself would
 * stop nothing the reader gets again.
 * Storage and list state: `@/lib/email/subscriptions`.
 */

import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { listDef, parseUnsubscribeLink, recordOptOut } from "@/lib/email/subscriptions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function page(body: string, status = 200): Response {
  return new Response(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title></head><body style="font-family:-apple-system,sans-serif;max-width:480px;margin:48px auto;padding:0 16px;background:#0a0a0a;color:#e5e5e5">${body}</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

const BUTTON = "padding:10px 16px;border:0;font-weight:600;cursor:pointer;margin:0 8px 8px 0";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const p = parseUnsubscribeLink(url);
  if (!p.valid || !p.l) return page("<p>This unsubscribe link is not valid. Reply to any email from us and we will remove you by hand.</p>", 400);
  const base = new URLSearchParams(url.searchParams);
  base.delete("scope");
  const action = (scope: "list" | "all") => {
    const q = new URLSearchParams(base);
    if (scope === "all") q.set("scope", "all");
    return `/api/email/unsubscribe?${q.toString()}`.replace(/"/g, "&quot;");
  };
  const def = listDef(p.l);
  const all = `<form method="post" action="${action("all")}" style="display:inline"><button type="submit" style="${BUTTON};background:#2a2a2a;color:#e5e5e5">Stop all emails</button></form>`;
  if (p.stopsAll) {
    return page(
      `<h1 style="font-size:20px">Stop all Dynasty General emails?</h1><p style="color:#bbb">You will stop getting the weekly brief, Game Day and every other email we send about your leagues. Your account and leagues are not affected. To keep some, choose them on your Account page after you sign in.</p>${all.replace("#2a2a2a;color:#e5e5e5", "#f5a524;color:#0a0a0a")}`,
    );
  }
  return page(
    `<h1 style="font-size:20px">${def.stop.title}</h1><p style="color:#bbb">${def.blurb} Your other emails, your account and your leagues are not affected. You can turn emails back on from your Account page.</p><form method="post" action="${action("list")}" style="display:inline"><button type="submit" style="${BUTTON};background:#f5a524;color:#0a0a0a">${def.stop.button}</button></form>${all}`,
  );
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const p = parseUnsubscribeLink(url);
  if (!p.valid || !p.l) return NextResponse.json({ ok: false, error: "invalid_link" }, { status: 400 });
  try {
    await recordOptOut(getAdminClient(), p.u, p.scope === "all" ? "all" : p.l);
  } catch (err) {
    console.error("[email:unsubscribe]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return page("<p>Unsubscribe failed on our side. Reply to any email from us and we will remove you by hand.</p>", 500);
  }
  const accept = request.headers.get("accept") ?? "";
  if (!accept.includes("text/html")) return NextResponse.json({ ok: true, scope: p.scope === "all" ? "all" : p.l });
  const what = p.scope === "all" ? "No more emails from Dynasty General." : `${listDef(p.l).stop.done} Your other emails keep coming.`;
  return page(`<h1 style="font-size:20px">Unsubscribed.</h1><p style="color:#bbb">${what} You can turn emails back on from your Account page.</p>`);
}
