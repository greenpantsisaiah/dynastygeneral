/**
 * Opens the sealed weekly read (sealed/team-read.cjs), or refuses.
 *
 * The file's fingerprint is its version. It runs only when that exact version
 * is the one the owner approved. A merge can add a new sealed file, but it
 * cannot approve it: the approval is a row the owner's own tap writes
 * (holds.ts `recordApproval`), never something in this repository.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import Module, { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import type { TeamReadArgs, TeamReadResult } from "./build";

export type SealedRead = { buildTeamRead: (a: TeamReadArgs) => Promise<TeamReadResult> };
export type Opened = { ok: true; version: string; read: SealedRead } | { ok: false; version: string; reason: "no_approval" | "not_approved" };

/** 160 bits of the sha256: short enough for a link and a database key. */
export const fingerprint = (bytes: Buffer) => `sealed-${createHash("sha256").update(bytes).digest("hex").slice(0, 40)}`;
/** "sealed-d020fead", for people. */
export const shortVersion = (version: string) => (version.startsWith("sealed-") ? version.slice(0, 15) : version);

const sealedFile = () => path.join(process.cwd(), "sealed", "team-read.cjs");
let cached: Buffer | null = null;
export const readSealedFile = (): Buffer => (cached ??= readFileSync(sealedFile()));
/** The version this deploy carries. Sending it still takes the owner's approval. */
export const sealedVersion = (): string => fingerprint(readSealedFile());

/** Runs the very bytes that were fingerprinted, never a second read of the file. */
export function openSealed(bytes: Buffer, approved: string | null): Opened {
  const version = fingerprint(bytes);
  if (approved !== version) return { ok: false, version, reason: approved ? "not_approved" : "no_approval" };
  const file = sealedFile();
  const real = createRequire(file);
  // Node's own modules only: a sealed copy can never reach back into code that changes.
  const guarded = (id: string) => {
    if (!isBuiltin(id)) throw new Error(`sealed copy asked for ${id}`);
    return real(id) as unknown;
  };
  const mod = { exports: {} as SealedRead };
  const wrapped = (Module as unknown as { wrap: (s: string) => string }).wrap(bytes.toString("utf8"));
  const run = (0, eval)(wrapped) as (e: unknown, r: unknown, m: unknown, f: string, d: string) => void;
  run(mod.exports, guarded, mod, file, path.dirname(file));
  return { ok: true, version, read: mod.exports };
}

/** Faults that hold one person's email, checked on the finished body outside the seal. */
export function readFaults(m: { subject: string; html: string; text: string }, unsubscribeUrl: string): string[] {
  const out: string[] = [];
  if (/undefined|NaN|\[object|Infinity/.test(`${m.subject}${m.html}${m.text}`)) out.push("broken value in the body");
  if (Buffer.byteLength(m.html) > 100_000) out.push("too long: Gmail would cut it off");
  if (!m.text.includes(unsubscribeUrl)) out.push("no unsubscribe link");
  return out;
}
