/**
 * THE word for a pickup or bench player who is not a lineup fix (#983).
 *
 * "Stash" means a player held for what he will be worth later, so it prints only when the engine's own
 * measure says he is still rising: he is under his position's peak window (`isPrePeak`, the canonical age
 * curve: QB 27, RB 23, WR 25, TE 25). Anyone else, or a player with no age on file, is bench depth.
 * Council run 5 read "Kyler Murray, Courtland Sutton and Mark Andrews ... are stashes" as wrong advice for
 * a patient build. Every claim, hold and chip line (brief, /home, league page) takes its word from here.
 */
import { isPrePeak } from "@/lib/players/age-curve";

/** True when his case is future value: under his position's peak window. */
export const isStash = (p: { position?: string | null; age?: number | null } | null | undefined): boolean =>
  !!p?.position && isPrePeak(p.position, p.age ?? null);

const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "Mac Jones is bench depth, not a lineup fix" / "A and B are bench depth and C is a stash, not lineup fixes". */
export function notLineupFix(adds: readonly { label: string; stash: boolean }[]): string {
  const depth = adds.filter((a) => !a.stash).map((a) => a.label);
  const stash = adds.filter((a) => a.stash).map((a) => a.label);
  const parts: string[] = [];
  if (depth.length) parts.push(`${joinAnd(depth)} ${depth.length > 1 ? "are" : "is"} bench depth`);
  if (stash.length) parts.push(`${joinAnd(stash)} ${stash.length > 1 ? "are stashes" : "is a stash"}`);
  return `${parts.join(" and ")}, not ${adds.length > 1 ? "lineup fixes" : "a lineup fix"}`;
}

/** Why a bench player with no projected points is kept: "a young stash to hold" / "bench depth to hold". */
export const keepWord = (stash: boolean) => (stash ? "a young stash to hold" : "bench depth to hold");

type Add = { name: string; stash?: boolean };
/**
 * Detection (#983): the wording faults in one league's claim or hold line. A free agent never "has N games
 * for you", and an add past his peak window is never called a stash. The brief lint holds a send on either.
 */
export function waiverWordingFindings(line: string, adds: readonly Add[]): string[] {
  const out: string[] = [];
  for (const a of adds) {
    for (const n of ["no games", "\\d+ games?"]) {
      const esc = a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`${esc} has ${n} for you`).test(line)) out.push(`[brief:waiver-wording] ${a.name} is a free agent but the line counts his games for you`);
    }
  }
  for (const m of line.matchAll(/(?:is a|are) (?:value )?stash(?:es)?\b/g)) {
    const clause = line.slice(0, m.index).split("bench depth").pop() ?? "";
    for (const a of adds) if (!a.stash && clause.includes(a.name)) out.push(`[brief:waiver-wording] ${a.name} is past his position's rising years but the line calls him a stash`);
  }
  return [...new Set(out)];
}
