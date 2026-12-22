/**
 * The Hold page behind the button on every preview notice (auto-send unless
 * held, 2026-12-01). GET shows what the hold stops and one button; only the
 * POST writes, because mail scanners open links and a GET-triggered hold
 * would stop real sends by accident. The link is signed for one recipient,
 * email, version and send (holds.ts), so it cannot be forged or reused for
 * another send. A hold can be released from the same page.
 */

import { getAdminClient } from "@/lib/supabase/admin";
import { BRIEF_CRON, GAME_DAY_CRON } from "@/lib/email/brief-schedule";
import { EMAIL_LABEL, isGuardedEmail, isSlot, needsApproval, readSendGate, sendLabel, setHold, verifyHold, type SendSlot } from "@/lib/email/holds";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VERSION_RE = /^[A-Za-z0-9._-]{3,64}$/;

function parse(url: URL): { userId: string; slot: SendSlot; token: string } | null {
  const userId = url.searchParams.get("u") ?? "";
  const email = url.searchParams.get("e");
  const version = url.searchParams.get("v") ?? "";
  const slot = url.searchParams.get("s");
  const token = url.searchParams.get("t") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !isGuardedEmail(email) || !VERSION_RE.test(version) || !isSlot(slot)) return null;
  if (!verifyHold(userId, { email, version, slot }, token)) return null;
  return { userId, slot: { email, version, slot }, token };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>
<body style="margin:0;background:#EFEBE3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#15181D;">
<main style="max-width:520px;margin:40px auto;padding:24px 20px;background:#fff;border-radius:10px;">
<div style="font:700 11px/1 'SFMono-Regular',Menlo,monospace;letter-spacing:.16em;color:#B8730B;">DYNASTY GENERAL</div>
<h1 style="font:700 24px/1.25 Georgia,serif;margin:12px 0 0;">${esc(title)}</h1>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

const p = (t: string) => `<p style="font-size:15px;line-height:1.55;color:#46505E;margin:12px 0 0;">${t}</p>`;
const btn = (label: string, action: "hold" | "release", primary: boolean) =>
  `<form method="post" style="margin-top:18px;"><input type="hidden" name="action" value="${action}"><button type="submit" style="font:700 15px -apple-system,Helvetica,Arial,sans-serif;padding:12px 18px;border-radius:6px;border:1px solid #15181D;background:${primary ? "#15181D" : "#fff"};color:${primary ? "#fff" : "#15181D"};cursor:pointer;">${label}</button></form>`;

function describe(s: SendSlot): string {
  const hour = s.email === "game-day" ? GAME_DAY_CRON.hourUtc : BRIEF_CRON.hourUtc;
  return s.email === "welcome"
    ? `the ${EMAIL_LABEL[s.email]}, version ${s.version}, for new signups`
    : `the ${EMAIL_LABEL[s.email]}, version ${s.version}, set for ${sendLabel(s.slot, hour)}`;
}

const WAITING = (s: SendSlot) => page("This email is on hold", p(`Nobody gets ${esc(describe(s))} until you approve a version. There is nothing to do here.`));
const INVALID = () => page("This link does not work", p("The Hold link is incomplete or was changed. Use the button in the latest preview email."), 400);

export async function GET(request: Request): Promise<Response> {
  const parsed = parse(new URL(request.url));
  if (!parsed) return INVALID();
  if (needsApproval(parsed.slot.email)) return WAITING(parsed.slot);
  const gate = await readSendGate(getAdminClient(), parsed.slot).catch((err) => {
    console.error("[email:hold:read]", err instanceof Error ? err.message : err);
    return null;
  });
  if (!gate) return page("Could not read this send", p("The database did not answer. Try again in a minute."), 503);
  if (gate.held) return page("This send is held", p(`Nobody gets ${esc(describe(parsed.slot))}.`) + btn("Release the hold", "release", false));
  return page("Hold this send?", p(`Holding stops ${esc(describe(parsed.slot))}. Users get nothing until a new version goes out or you release the hold.`) + btn("Hold this send", "hold", true));
}

export async function POST(request: Request): Promise<Response> {
  const parsed = parse(new URL(request.url));
  if (!parsed) return INVALID();
  if (needsApproval(parsed.slot.email)) return WAITING(parsed.slot);
  const form = await request.formData().catch(() => null);
  const action = form?.get("action");
  if (action !== "hold" && action !== "release") return INVALID();
  const ok = await setHold(getAdminClient(), parsed.userId, parsed.slot, action === "hold");
  if (!ok) return page("That did not save", p("The database did not answer. Try again in a minute."), 503);
  console.info("[email:hold]", action, parsed.slot.email, parsed.slot.version, parsed.slot.slot);
  return action === "hold"
    ? page("Held", p(`Nobody gets ${esc(describe(parsed.slot))}. Reply to the preview to say what to change.`) + btn("Release the hold", "release", false))
    : page("Released", p(`${esc(describe(parsed.slot)).replace(/^the/, "The")} goes out as scheduled.`) + btn("Hold this send", "hold", true));
}
