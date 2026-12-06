/**
 * Design contracts: what an approved mockup promises, written as checks a
 * rendered email must pass (Isaiah, 2026-12-05: the shipped Game Day kept the
 * old root-for list though he approved option A, and no seat compared them).
 *
 * A contract is read from the mockup and is checked against the mockup itself
 * first, so a contract that the approved design would fail cannot ship.
 * Then the real email, rendered from the real-league snapshot, must pass it.
 */

import { decodeEntities } from "../../src/lib/email/trade-desk/lint";

/** Visible text of an email or mockup, one block element per line. */
export function visibleLines(html: string): string[] {
  // Hidden blocks (the inbox preheader) are not on the page, so they are not compared.
  const body = html.replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, "").replace(/<(div|span)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, "");
  const text = decodeEntities(body.replace(/<br\s*\/?>|<\/(div|tr|p|h\d|li|table)>/gi, "\n").replace(/<[^>]+>/g, ""));
  return text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export type Section = {
  name: string;
  /** Matches the section's first line. */
  start: RegExp;
  /** Required: the section must appear. Otherwise it is checked only when present. */
  required?: boolean;
  /** Every line of the section's body (start excluded, up to the next section) must match one of these. */
  lineShapes?: RegExp[];
  /** No line in the section may match these. */
  forbidden?: RegExp[];
  /** No raw HTML inside the section may match these (layout elements the mockup does not have). */
  forbiddenHtml?: RegExp[];
  /** Each of these must match at least one body line (a part of the design that must be there). */
  mustInclude?: RegExp[];
};

export type DesignContract = { name: string; mockup: string; sections: Section[] };

/** Returns one plain line per way the html breaks the contract; empty when it matches. */
export function checkDesignContract(html: string, c: DesignContract): string[] {
  const lines = visibleLines(html);
  const errs: string[] = [];
  const found = c.sections.map((s) => ({ s, at: lines.findIndex((l) => s.start.test(l)) }));
  for (const { s, at } of found) if (s.required && at < 0) errs.push(`${c.name}: section "${s.name}" is missing`);
  const present = found.filter((f) => f.at >= 0);
  for (let i = 1; i < present.length; i++)
    if (present[i].at < present[i - 1].at) errs.push(`${c.name}: "${present[i].s.name}" comes before "${present[i - 1].s.name}"; the approved order is the other way`);
  const sorted = [...present].sort((a, b) => a.at - b.at);
  for (const { s, at } of present) {
    const next = sorted.find((f) => f.at > at)?.at ?? lines.length;
    const body = lines.slice(at + 1, next);
    for (const l of body) {
      if (s.forbidden?.some((r) => r.test(l))) errs.push(`${c.name} / ${s.name}: "${l}" is not in the approved design`);
      else if (s.lineShapes && !s.lineShapes.some((r) => r.test(l))) errs.push(`${c.name} / ${s.name}: "${l}" does not match an approved row shape`);
    }
    for (const r of s.mustInclude ?? []) if (!body.some((l) => r.test(l))) errs.push(`${c.name} / ${s.name}: the approved line ${r.source} is missing`);
    if (s.forbiddenHtml?.length) {
      const startText = lines[at];
      const nextText = lines[next];
      const from = html.indexOf(startText.slice(0, 20));
      const to = nextText ? html.indexOf(nextText.slice(0, 20), from + 1) : html.length;
      const chunk = from >= 0 ? html.slice(from, to > from ? to : html.length) : "";
      for (const r of s.forbiddenHtml) if (r.test(chunk)) errs.push(`${c.name} / ${s.name}: has a layout element the approved design does not (${r.source})`);
    }
  }
  return errs;
}
