/**
 * The signed payload behind the brief's build map image
 * (`/api/img/build-map?d=...&s=...`). The brief builds it at send time from
 * DeskLeague.builds; the route only draws what it is handed, so it never
 * fetches Sleeper, and the signature stops it drawing anything else.
 * Same secret as the unsubscribe links.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { BUILD_DOTS } from "./geometry";
import { mapLabelText, unpackRooms } from "./bands";

export const MAP_MAX_POINTS = 300;
const LABEL_MAX = 18;
const LINE_MAX = 80;

export interface MapPayload {
  /** Other rosters: [age x10, top share x1000]. */
  o: Array<[number, number]>;
  /** The reader's teams: [age x10, top share x1000, dot index, label, name line, packed rooms]. */
  m: Array<[number, number, number, string, string, string]>;
}

function secret(): string | null {
  return process.env.EMAIL_UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || null;
}
const sign = (d: string, key: string) => createHmac("sha256", `build-map:${key}`).update(d).digest("base64url").slice(0, 22);

/** Image labels keep text only: an emoji in a league name would make the renderer fetch an emoji font at send time. */
export function mapLabel(name: string): string {
  return mapLabelText(name, LABEL_MAX);
}

export function mapPayload(teams: Array<{ age: number; topShare: number; mine: { dot: string; label: string; nameLine: string; rooms: string } | null }>): MapPayload {
  const o: MapPayload["o"] = [];
  const m: MapPayload["m"] = [];
  for (const t of teams) {
    const a = Math.round(t.age * 10);
    const s = Math.round(t.topShare * 1000);
    if (t.mine) m.push([a, s, Math.max(0, BUILD_DOTS.indexOf(t.mine.dot)), mapLabel(t.mine.label), t.mine.nameLine.slice(0, LINE_MAX), t.mine.rooms]);
    else o.push([a, s]);
  }
  return { o: o.slice(0, Math.max(0, MAP_MAX_POINTS - m.length)), m: m.slice(0, MAP_MAX_POINTS) };
}

/** The query string for the image, or null when there is no signing secret (the brief then skips the image). */
export function signedMapQuery(p: MapPayload, key = secret()): string | null {
  if (!key) return null;
  const d = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `d=${d}&s=${sign(d, key)}`;
}

/** Why a map query was refused, so a refusal in production names its cause (incident #533). */
export type MapRejectReason = "missing" | "no_key" | "too_long" | "signature" | "json" | "shape" | "too_many_points" | "other_point" | "my_point";

/** Verify and parse, with the reason on a refusal. */
export function readMapQueryWhy(d: string | null, s: string | null, key = secret()): { payload: MapPayload } | { reason: MapRejectReason } {
  if (!d || !s) return { reason: "missing" };
  if (!key) return { reason: "no_key" };
  if (d.length > 20000) return { reason: "too_long" };
  const want = Buffer.from(sign(d, key));
  const got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { reason: "signature" };
  let p: MapPayload;
  try {
    p = JSON.parse(Buffer.from(d, "base64url").toString("utf8")) as MapPayload;
  } catch {
    return { reason: "json" };
  }
  const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  if (!p || !Array.isArray(p.o) || !Array.isArray(p.m)) return { reason: "shape" };
  if (p.o.length + p.m.length > MAP_MAX_POINTS) return { reason: "too_many_points" };
  if (!p.o.every((x) => Array.isArray(x) && num(x[0]) && num(x[1]))) return { reason: "other_point" };
  if (!p.m.every((x) => Array.isArray(x) && num(x[0]) && num(x[1]) && num(x[2]) && typeof x[3] === "string" && x[3].length <= LABEL_MAX && typeof x[4] === "string" && x[4].length <= LINE_MAX && typeof x[5] === "string" && !!unpackRooms(x[5]))) return { reason: "my_point" };
  return { payload: p };
}

/** Verify and parse; null on a bad signature or a malformed payload. */
export function readMapQuery(d: string | null, s: string | null, key = secret()): MapPayload | null {
  const r = readMapQueryWhy(d, s, key);
  return "payload" in r ? r.payload : null;
}

/**
 * A short token for a map payload (size fallback step 5, #534). The long signed
 * link carries the payload in the URL and prints three times; the token names a
 * stored copy instead. It is content-addressed: an HMAC of the payload under the
 * email secret, so the same payload always gets the same token (a re-composed
 * brief never orphans a row), the id cannot be guessed without the secret, and a
 * stored row is checked against its token before it is drawn.
 */
export const MAP_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export function mapToken(p: MapPayload, key = secret()): string | null {
  if (!key) return null;
  const d = Buffer.from(JSON.stringify(p)).toString("base64url");
  return createHmac("sha256", `build-map-token:${key}`).update(d).digest("base64url").slice(0, 22);
}
/** The item id the token's payload is stored under (emailed_decision_items, kind "build_map"). */
export const mapTokenItemId = (token: string) => `buildmap:${token}`;
/** True when `p` is the payload this token names (the stored row is read back and checked before it is drawn). */
export function mapTokenMatches(token: string, p: MapPayload, key = secret()): boolean {
  if (!MAP_TOKEN_PATTERN.test(token)) return false;
  const want = mapToken(p, key);
  if (!want) return false;
  const a = Buffer.from(want), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
