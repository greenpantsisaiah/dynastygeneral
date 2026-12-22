/**
 * Reads the sentence `blendInputs` prints (src/lib/email/game-day/expected-words.ts) and checks that the
 * inputs it names make the expected points the line printed (OR39, #858, #860). Shared by the waiver and
 * lineup evals so "the inputs a line names produce the number it prints" is one check.
 */
import { PROJ_BLEND } from "../src/lib/email/game-day/lineup";

const n = (s: string) => Number(s);
/** Printed rounding is one decimal on each input and on the result, so allow 0.1 of slack. */
const close = (a: number, b: number) => Math.abs(a - b) <= 0.1 + 1e-9;

/**
 * `expected` maps each name to the expected points the line printed; `sleeper(name)` is Sleeper's real
 * projection (rounded to one decimal) or NaN when unknown. Returns ok plus why it failed.
 */
export function traceInputs(raw: string, expected: Map<string, number>, sleeper: (name: string) => number): { ok: boolean; why: string } {
  // His recent rate (#1022) prints beside a season rate for context and is no input to the blend.
  const sentence = withoutRecentRate(raw);
  const projOk = (name: string, p: number) => { const r = sleeper(name); return Number.isNaN(r) || close(r, p); };
  // A number printed as "Sleeper's alone" is the expected number itself: it must print as the same string.
  const same = (name: string, shown: string) => expected.has(name) && expected.get(name)!.toFixed(1) === shown;
  const strip = (name: string) => name.replace(/ \(\d+ games? on your roster earlier this season\)$/, "");
  let m = sentence.match(/^It blends each player's Sleeper projection with his season rate: (.+?) ([\d.]+) and ([\d.]+), (.+?) ([\d.]+) and ([\d.]+)\./);
  if (m) {
    const a = strip(m[1]), b = strip(m[4]);
    const [pa, ra, pb, rb] = [m[2], m[3], m[5], m[6]].map(n);
    const ok = expected.has(a) && expected.has(b) && close(expected.get(a)!, PROJ_BLEND * pa + (1 - PROJ_BLEND) * ra) && close(expected.get(b)!, PROJ_BLEND * pb + (1 - PROJ_BLEND) * rb) && projOk(a, pa) && projOk(b, pb);
    return { ok, why: ok ? "" : `both blended: ${sentence}` };
  }
  m = sentence.match(/^It blends Sleeper's ([\d.]+) for (.+?) with his season rate of ([\d.]+) a game; (.+?) (?:is a free agent|has (?:no games|\d+ games?) for you), so his ([\d.]+) is Sleeper's alone/);
  if (m) {
    const [, p, rr, rate, u, q] = m;
    const r = strip(rr);
    const ok = expected.has(r) && close(expected.get(r)!, PROJ_BLEND * n(p) + (1 - PROJ_BLEND) * n(rate)) && same(u, q) && projOk(r, n(p)) && projOk(u, n(q));
    return { ok, why: ok ? "" : `one blended: ${sentence}` };
  }
  m = sentence.match(/both are Sleeper's projections \((.+?) ([\d.]+), (.+?) ([\d.]+)\)/);
  if (m) {
    const [, a, pa, b, pb] = m;
    const ok = same(a, pa) && same(b, pb) && projOk(a, n(pa)) && projOk(b, n(pb));
    return { ok, why: ok ? "" : `projections alone: ${sentence}` };
  }
  return { ok: false, why: `no inputs sentence: ${sentence}` };
}

/** Drops the recent-rate aside ("(5.4 over his last 8 games)" or ", 5.4 over his last 8 games") a season rate can carry (#1022). */
export const withoutRecentRate = (s: string) => s.replace(/(?: \(|, )[\d.]+ over his last (?:\d+ games|game)\)?/g, "");

/**
 * A line that prints a player's raw "averages N" and a season rate must say what separates them
 * ("adjusted for sample size"): one player never reads as two numbers with no word on why.
 */
export const rawBesideRateExplained = (line: string) => !(/averages [\d.]+/.test(line) && /season rate/.test(line)) || /adjusted for sample size/.test(line);
