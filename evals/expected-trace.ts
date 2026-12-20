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
export function traceInputs(sentence: string, expected: Map<string, number>, sleeper: (name: string) => number): { ok: boolean; why: string } {
  const names = [...expected.keys()];
  const projOk = (name: string, p: number) => { const r = sleeper(name); return Number.isNaN(r) || close(r, p); };
  let m = sentence.match(/^It blends Sleeper's projections \(([\d.]+) and ([\d.]+)\) with the engine's season rates \(([\d.]+) and ([\d.]+) a game\)/);
  if (m) {
    const [pa, pb, ra, rb] = m.slice(1).map(n);
    const [a, b] = names;
    const ok = close(expected.get(a)!, PROJ_BLEND * pa + (1 - PROJ_BLEND) * ra) && close(expected.get(b)!, PROJ_BLEND * pb + (1 - PROJ_BLEND) * rb) && projOk(a, pa) && projOk(b, pb);
    return { ok, why: ok ? "" : `both blended: ${sentence}` };
  }
  m = sentence.match(/^It blends Sleeper's ([\d.]+) for (.+?) with his season rate of ([\d.]+) a game; (.+?) (?:is a free agent|has (?:no games|\d+ games?) for you), so his ([\d.]+) is Sleeper's alone/);
  if (m) {
    const [, p, r, rate, u, q] = m;
    const ok = expected.has(r) && expected.has(u) && close(expected.get(r)!, PROJ_BLEND * n(p) + (1 - PROJ_BLEND) * n(rate)) && close(expected.get(u)!, n(q)) && projOk(r, n(p)) && projOk(u, n(q));
    return { ok, why: ok ? "" : `one blended: ${sentence}` };
  }
  m = sentence.match(/both are Sleeper's projections \((.+?) ([\d.]+), (.+?) ([\d.]+)\)/);
  if (m) {
    const [, a, pa, b, pb] = m;
    const ok = expected.has(a) && expected.has(b) && close(expected.get(a)!, n(pa)) && close(expected.get(b)!, n(pb)) && projOk(a, n(pa)) && projOk(b, n(pb));
    return { ok, why: ok ? "" : `projections alone: ${sentence}` };
  }
  return { ok: false, why: `no inputs sentence: ${sentence}` };
}
