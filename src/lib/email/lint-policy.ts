/**
 * Lint policy for every bulk email (2026-12-02 send audit, thread "Audit why
 * sending emails is so hard"). Before this, any lint string stopped that
 * person's whole email: one repeated sentence cost a manager every league's
 * brief, and on 2026-12-02 two Send now taps sent to 0 of 25.
 *
 * Now a lint result splits in two:
 * - BLOCK: the email would be wrong or non-compliant (no unsubscribe link,
 *   no postal address, NaN / undefined on the page, the wrong week, a league
 *   silently dropped, a trade card in a closed window, no lineup read).
 *   That one person's email is held, the rest still send.
 * - WARN: a style or copy rule (a repeated sentence, a banned word, a zero
 *   value line, a section heading missing, a button contrast). The email
 *   sends and the warning logs under a tagged line, which opens an incident
 *   so the template gets fixed.
 *
 * Unknown reasons BLOCK: a new lint rule is treated as serious until someone
 * adds it to WARN_RULES on purpose.
 */

/** Lint reasons that never hold an email. Matched against the reason text. */
export const WARN_RULES: RegExp[] = [
  /^sentence rendered twice:/,
  /^item sentence repeated:/,
  /^a zero value line/,
  /^item \S+ has a 0% or 100% probability$/,
  /^a 0% or 100% probability/,
  /^contains /,
  /^item \S+ contains /,
  /^card title ".*" appears \d+ times$/,
  /^approved section missing:/,
  /^hero does not count the waiver claims$/,
  /^subject does not match the first card$/,
  /^subject leads with the product name/,
  /^\[brief:lead-stakes\]/,
  /^uses the background: shorthand/,
  /^button ".*" (has light text|text contrast)/,
  /^a button has no visible label$/,
];

export interface LintVerdict {
  /** Hold this person's email: it would be wrong or non-compliant. */
  block: string[];
  /** Send anyway, log for a template fix. */
  warn: string[];
}

export function classifyLint(reasons: string[]): LintVerdict {
  const block: string[] = [];
  const warn: string[] = [];
  for (const r of reasons) (WARN_RULES.some((re) => re.test(r)) ? warn : block).push(r);
  return { block, warn };
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Remove the LAST occurrence of `needle` (and one following space) when it occurs at least twice. */
function dropLastRepeat(hay: string, needle: string): { out: string; changed: boolean } {
  const first = hay.indexOf(needle);
  const last = hay.lastIndexOf(needle);
  if (first < 0 || first === last) return { out: hay, changed: false };
  let end = last + needle.length;
  if (hay[end] === " ") end++;
  return { out: hay.slice(0, last) + hay.slice(end), changed: true };
}

/**
 * Repair "sentence rendered twice": delete the later copy of each repeated
 * sentence from the HTML and the plain text, where it appears verbatim.
 * A sentence split across markup is left alone (the warning still logs).
 * Returns the sentences it removed.
 */
export function dropRepeatedSentences(
  html: string,
  text: string,
  sentences: string[],
): { html: string; text: string; removed: string[] } {
  const removed: string[] = [];
  for (const s of new Set(sentences)) {
    const h = dropLastRepeat(html, escHtml(s));
    const t = dropLastRepeat(text, s);
    if (h.changed) html = h.out;
    if (t.changed) text = t.out;
    if (h.changed || t.changed) removed.push(s);
  }
  return { html, text, removed };
}

/** The HTML with its hidden inbox preheader (display:none block) removed. */
export function withoutHiddenPreheader(html: string): string {
  return html.replace(/<div style="display:none[^"]*">[\s\S]*?<\/div>/gi, "");
}
