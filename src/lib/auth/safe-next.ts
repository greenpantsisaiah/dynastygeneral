/**
 * Same-origin guard for `next` redirect params used in the auth flow.
 * Prevents open-redirect phishing where an attacker shares
 * `https://www.dynastygeneral.app/login?next=https://evil.example` and the user
 * lands on evil.example after sign-in.
 *
 * Rule: `next` must be ONE path that starts with a single "/". After decoding
 * (repeatedly, so double-encoded values are caught) it must contain no "//"
 * at the start, no backslash (browsers treat "/\evil.com" as "//evil.com"),
 * no control characters and no scheme or host. Anything else falls back to
 * the supplied default (typically "/home").
 *
 * Per security-auditor 2026-04-23 (the only HIGH finding in the auth flow)
 * and PR #235 review (backslash variant).
 */

const MAX_DECODES = 4;

function isSinglePath(s: string): boolean {
  if (!s.startsWith("/")) return false;
  if (s.startsWith("//")) return false;
  if (s.includes("\\")) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(s)) return false;
  // A scheme or host smuggled in front of the first slash can't happen once
  // the value starts with "/", but reject "/@host" style authority tricks.
  if (/^\/[^/?#]*@/.test(s.split("?")[0].split("#")[0]) && s.split("?")[0].includes("@")) return false;
  return true;
}

export function safeNextPath(
  raw: string | null | undefined,
  fallback = "/home",
): string {
  if (typeof raw !== "string" || raw.length === 0) return fallback;
  if (raw.length > 256) return fallback; // bound the size too
  let cur = raw;
  for (let i = 0; i <= MAX_DECODES; i++) {
    if (!isSinglePath(cur)) return fallback;
    let next: string;
    try {
      next = decodeURIComponent(cur);
    } catch {
      return fallback;
    }
    if (next === cur) return raw;
    cur = next;
  }
  return fallback;
}
