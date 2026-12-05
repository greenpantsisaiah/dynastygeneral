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

/** Verify and parse; null on a bad signature or a malformed payload. */
export function readMapQuery(d: string | null, s: string | null, key = secret()): MapPayload | null {
  if (!d || !s || !key || d.length > 20000) return null;
  const want = Buffer.from(sign(d, key));
  const got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(d, "base64url").toString("utf8")) as MapPayload;
    const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
    if (!Array.isArray(p.o) || !Array.isArray(p.m) || p.o.length + p.m.length > MAP_MAX_POINTS) return null;
    if (!p.o.every((x) => Array.isArray(x) && num(x[0]) && num(x[1]))) return null;
    if (!p.m.every((x) => Array.isArray(x) && num(x[0]) && num(x[1]) && num(x[2]) && typeof x[3] === "string" && x[3].length <= LABEL_MAX && typeof x[4] === "string" && x[4].length <= LINE_MAX && typeof x[5] === "string" && !!unpackRooms(x[5]))) return null;
    return p;
  } catch {
    return null;
  }
}
