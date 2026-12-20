/**
 * View-only /home preview for a homepage signup (no account session).
 *
 * The signup form verifies a Sleeper username, then sets this cookie so the
 * "Open my home" button shows that username's leagues right away. It is a
 * read of PUBLIC Sleeper data only: anyone can already look up any Sleeper
 * username's leagues. The cookie grants no Supabase session, no account
 * data (profile, Coach history, billing, export) and no writes. It is set the
 * same way for new and existing addresses, so it reveals nothing about
 * which emails have accounts.
 *
 * Format: `${base64url(username)}.${expiresAtMs}.${hmac}`. The HMAC only
 * stops a hand-edited cookie from becoming an open proxy for arbitrary
 * usernames on our compute; the data behind it is public either way.
 */

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const HOME_PREVIEW_COOKIE = "dg_home_preview";
/** How long the preview lasts before the visitor is asked to sign in. */
export const HOME_PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;

function secret(): string | null {
  return process.env.EMAIL_UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || null;
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(`home_preview:${payload}`).digest("base64url");
}

export function homePreviewToken(username: string, now: number, key = secret()): string | null {
  if (!key || !username) return null;
  const payload = `${Buffer.from(username, "utf8").toString("base64url")}.${now + HOME_PREVIEW_TTL_MS}`;
  return `${payload}.${sign(payload, key)}`;
}

/** The previewed Sleeper username, or null when missing, forged or expired. */
export function readHomePreview(token: string | undefined | null, now: number, key = secret()): string | null {
  if (!key || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [u, exp, mac] = parts;
  const expected = Buffer.from(sign(`${u}.${exp}`, key));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  const username = Buffer.from(u, "base64url").toString("utf8");
  return /^[A-Za-z0-9_.-]{1,64}$/.test(username) ? username : null;
}

/**
 * The signup address, kept in a second signed cookie so the preview banner can
 * send a fresh sign-in link without asking for the address again. HttpOnly, so
 * page scripts never read it, and the HMAC (a different domain tag from the
 * preview token) stops a hand-edited cookie from mailing an arbitrary address.
 * It is set the same way for new and existing addresses.
 */
export const SIGNUP_EMAIL_COOKIE = "dg_signup_email";

function signEmail(payload: string, key: string): string {
  return createHmac("sha256", key).update(`signup_email:${payload}`).digest("base64url");
}

export function signupEmailToken(email: string, now: number, key = secret()): string | null {
  if (!key || !email) return null;
  const payload = `${Buffer.from(email, "utf8").toString("base64url")}.${now + HOME_PREVIEW_TTL_MS}`;
  return `${payload}.${signEmail(payload, key)}`;
}

/** The signup email, or null when missing, forged or expired. */
export function readSignupEmail(token: string | undefined | null, now: number, key = secret()): string | null {
  if (!key || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [e, exp, mac] = parts;
  const expected = Buffer.from(signEmail(`${e}.${exp}`, key));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  const email = Buffer.from(e, "base64url").toString("utf8");
  return email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null;
}

/**
 * Email reader link (incident: Dec 19 welcome resend, 2 Resend clicks and 0
 * counted app views). A welcome email's links carry `r=<token>` so a reader
 * who is not signed in on that device opens their own read instead of a
 * sign-in wall, and the visit is counted against their account. Same
 * reasoning as the preview cookie: it shows PUBLIC Sleeper data for the
 * account's own username, grants no session, no account data, no writes.
 *
 * The token is opaque: AES-256-GCM over `userId:username:expiresAt` with a key
 * derived from the server secret, so a forwardee, a log line or a screenshot
 * shows neither the account id nor the username, and GCM's tag rejects any
 * edit. The proxy (src/proxy.ts) moves a valid `r` into the HttpOnly
 * EMAIL_READER_COOKIE and redirects to the same address without it, so the
 * token never stays in the address bar, a bookmark or a shared link.
 */
export const EMAIL_READER_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const EMAIL_READER_COOKIE = "dg_email_reader";

function readerKey(key: string): Buffer {
  return createHash("sha256").update(`email_reader_key:${key}`).digest();
}

export function emailReaderToken(userId: string, username: string, now: number, key = secret()): string | null {
  if (!key || !userId || !username) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", readerKey(key), iv);
  const body = Buffer.concat([cipher.update(`${userId}:${username}:${now + EMAIL_READER_TTL_MS}`, "utf8"), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url");
}

/** The emailed account, its Sleeper username and expiry, or null when missing, forged or expired. */
export function readEmailReader(
  token: string | undefined | null,
  now: number,
  key = secret(),
): { userId: string; username: string; expiresAt: number } | null {
  if (!key || !token || token.length > 512 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const raw = Buffer.from(token, "base64url");
  if (raw.length < 12 + 16 + 40) return null;
  let decoded: string;
  try {
    const decipher = createDecipheriv("aes-256-gcm", readerKey(key), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(raw.length - 16));
    decoded = Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
  const m = /^([0-9a-f-]{36}):([A-Za-z0-9_.-]{1,64}):(\d{10,16})$/i.exec(decoded);
  if (!m) return null;
  const expiresAt = Number(m[3]);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  return { userId: m[1], username: m[2], expiresAt };
}
