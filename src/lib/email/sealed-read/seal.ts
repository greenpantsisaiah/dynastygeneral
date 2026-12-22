/**
 * Opens the sealed weekly read (sealed/team-read.cjs), or refuses.
 *
 * The file's sha256 is its version. It runs only when that exact fingerprint
 * is the one the owner approved. A merge can add a new sealed file, but it
 * cannot approve it: the approval is a row the owner's own tap writes, never
 * something in this repository. A refusal logs [email:sealed-refused], which
 * opens an incident, and nothing sends.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import Module, { createRequire, isBuiltin } from "node:module";
import path from "node:path";
import type { TeamReadArgs, TeamReadResult } from "./build";

export const SEALED_PATH = "sealed/team-read.cjs";
export type SealedRead = { buildTeamRead: (a: TeamReadArgs) => Promise<TeamReadResult> };
export type Opened = { ok: true; version: string; read: SealedRead } | { ok: false; version: string; reason: "no_approval" | "not_approved" };

export const fingerprint = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export const readSealedFile = (root = process.cwd()) => readFileSync(path.join(root, SEALED_PATH));

/** Runs the very bytes that were fingerprinted, never a second read of the file. */
export function openSealed(bytes: Buffer, approved: string | null): Opened {
  const version = fingerprint(bytes);
  if (approved !== version) {
    const reason = approved ? "not_approved" : "no_approval";
    console.error("[email:sealed-refused]", reason, version.slice(0, 12), approved?.slice(0, 12) ?? "none");
    return { ok: false, version, reason };
  }
  const file = path.join(process.cwd(), SEALED_PATH);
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
