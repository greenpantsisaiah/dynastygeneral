/**
 * The /auth/confirm landing page and its CSRF checks.
 *
 * GET must NOT consume the one-time token: email scanners (Outlook Safe
 * Links and similar) prefetch every link, and a verifyOtp on GET burns it
 * before the person clicks. GET renders this page; only the button's POST
 * verifies and sets the session.
 *
 * Login CSRF: the POST must come from our own origin AND carry the token the
 * GET page set in a cookie (double submit), so another site cannot post an
 * attacker's token_hash and sign a visitor into the attacker's account.
 */

export const CONFIRM_CSRF_COOKIE = "dg_confirm_csrf";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function renderConfirmHtml(args: {
  tokenHash: string;
  type: string;
  next: string;
  csrf: string;
  /** Journey test links only (#653), posted back so a spent one is not an incident. */
  journeyTag?: string | null;
}): string {
  const { tokenHash, type, next, csrf, journeyTag } = args;
  const tagField = journeyTag ? `\n<input type="hidden" name="j" value="${esc(journeyTag)}">` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Sign in</title>
<style>
:root{--bg:#07080a;--fg:#e7e9ee;--muted:#a3a8b4;--card:#0d0f13;--line:#2a2f3a;--accent:#f59e0b;--onaccent:#000}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{width:100%;max-width:420px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px}
h1{font-size:20px;margin:0 0 8px}p{margin:0 0 20px;color:var(--muted)}
button{width:100%;min-height:48px;border:0;border-radius:8px;background:var(--accent);color:var(--onaccent);font:inherit;font-weight:600;cursor:pointer}
button:focus-visible{outline:3px solid var(--fg);outline-offset:2px}
.b{font:700 12px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.16em;color:var(--accent);margin-bottom:12px}
.s{margin:16px 0 0;font-size:13px;color:var(--muted)}
</style></head><body><main>
<div class="b">DYNASTY GENERAL</div>
<h1>Finish signing in</h1>
<p>One tap opens your leagues on this device. The link works once.</p>
<form method="post" action="/auth/confirm">
<input type="hidden" name="token_hash" value="${esc(tokenHash)}">
<input type="hidden" name="type" value="${esc(type)}">
<input type="hidden" name="next" value="${esc(next)}">
<input type="hidden" name="csrf" value="${esc(csrf)}">${tagField}
<button type="submit">Sign in to Dynasty General</button>
</form>
<p class="s">Did not ask for this? Close the tab. Nothing happens until you tap the button.</p>
</main></body></html>`;
}

/** True when Origin (or, failing that, Referer) is our own host. Missing both fails. */
export function sameOriginPost(req: Request): boolean {
  const host = new URL(req.url).host;
  const origin = req.headers.get("origin");
  const src = origin && origin !== "null" ? origin : req.headers.get("referer");
  if (!src) return false;
  try {
    return new URL(src).host === host;
  } catch {
    return false;
  }
}

/** Constant-shape check: cookie and form field both present and equal. */
export function csrfMatches(cookie: string | undefined | null, field: string | undefined | null): boolean {
  return !!cookie && !!field && cookie.length >= 16 && cookie === field;
}
