/**
 * Can this address receive mail at all? One rule for every send to a user
 * (weekly brief, game day, welcome, sign-in link, AAR notice).
 *
 * Reserved names (RFC 2606 and RFC 6761) never deliver: example.com /
 * example.net / example.org, and anything under .example, .test, .invalid
 * or .localhost. Resend refuses them with a validation_error, which logged
 * as a failed send and opened an incident on every broadcast (#445, an
 * account signed up with an example.com address). A send skips them and
 * counts them as undeliverable, silently: it is not a fault to fix.
 *
 * Resend's own test inbox (`delivered+label@resend.dev`) is deliverable on
 * purpose: agents use it for signups that only need the preview.
 */

const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org"]);
const RESERVED_TLDS = new Set(["example", "test", "invalid", "localhost"]);

export function isDeliverableAddress(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0 || at === e.length - 1) return false;
  const domain = e.slice(at + 1).replace(/\.$/, "");
  if (!domain.includes(".")) return false;
  if (RESERVED_DOMAINS.has(domain)) return false;
  for (const d of RESERVED_DOMAINS) if (domain.endsWith(`.${d}`)) return false;
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  return !RESERVED_TLDS.has(tld);
}
