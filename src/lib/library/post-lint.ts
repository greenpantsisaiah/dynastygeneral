/**
 * Checks for every analyst post in the Library (the daily series approved
 * by Isaiah 2026-12-19). Two rules:
 *
 * 1. Every number in the post comes from its facts. A facts module
 *    (`src/lib/library/facts/`) runs the engine's own canonicals and returns
 *    every number the post may print. A digit in the text that no fact
 *    produces fails the post, so prose can never invent a statistic, and an
 *    engine change that moves a number fails the post until it is updated.
 *
 * 2. No LLM tells. The reader is a cynical 30 to 50 year old man (ICP,
 *    2026-12-15) and copy that sounds like AI costs trust (voice rule
 *    2026-11-28). Phrases below fail the post; add one the day it is flagged.
 */

import type { LibraryArticle, LibraryTable } from "./types";

export type PostFacts = Record<string, string | number | ReadonlyArray<string | number>>;

/** Phrases that mark text as machine-written. Lowercase substrings. */
export const LLM_TELLS: ReadonlyArray<string> = [
  "delve",
  "in today's",
  "it's worth noting",
  "it is worth noting",
  "landscape",
  "game-changer",
  "game changer",
  "let's dive",
  "dive in",
  "deep dive",
  "unlock",
  "navigate the",
  "navigating",
  "in conclusion",
  "at the end of the day",
  "buckle up",
  "here's the thing",
  "the quiet part",
  "let me be clear",
  "honestly",
  "it depends",
  "there are several factors",
  "elevate",
  "supercharge",
  "journey",
  "tapestry",
  "robust",
  "seamless",
  "crucial",
  "key takeaway",
  "in the world of",
  "when it comes to",
  "not just",
  "more than just",
  "fantasy football is",
];

/** Every string a reader sees on the post page. */
export function postText(a: LibraryArticle): string[] {
  const table = (t?: LibraryTable) => (t ? [...t.head, ...t.rows.flat(), t.caption ?? ""] : []);
  return [
    a.title,
    a.question ?? "",
    a.thesis,
    ...table(a.hero_table),
    ...(a.hero_chart ? [a.hero_chart.caption] : []),
    ...a.beats.flatMap((b) => [b.heading, b.body, ...table(b.table)]),
    a.unknowns,
    a.implications,
    ...(a.sources ?? []).map((s) => s.label),
  ];
}

const NUM = /\d+(?:\.\d+)?/g;

/** Number tokens in a string ("7-3" gives 7 and 3; "1.04" stays 1.04). */
export function numberTokens(s: string): string[] {
  return s.match(NUM) ?? [];
}

/** Every number token the facts can print, in the forms a writer uses. */
export function allowedNumbers(facts: PostFacts): Set<string> {
  const out = new Set<string>();
  const add = (v: string | number) => {
    if (typeof v === "number") {
      out.add(String(v));
      out.add(String(Math.round(v)));
      out.add(String(Math.round(v * 10) / 10));
      return;
    }
    for (const t of numberTokens(v)) out.add(t);
  };
  for (const v of Object.values(facts)) {
    if (Array.isArray(v)) v.forEach(add);
    else add(v as string | number);
  }
  return out;
}

export type PostIssue = { kind: "number" | "tell" | "em_dash" | "exclamation"; detail: string };

export function lintPost(a: LibraryArticle, facts: PostFacts): PostIssue[] {
  const issues: PostIssue[] = [];
  const allowed = allowedNumbers(facts);
  for (const s of postText(a)) {
    for (const t of numberTokens(s)) {
      if (!allowed.has(t)) issues.push({ kind: "number", detail: `${t} in "${s.slice(0, 80)}"` });
    }
    const low = s.toLowerCase();
    for (const tell of LLM_TELLS) if (low.includes(tell)) issues.push({ kind: "tell", detail: `"${tell}" in "${s.slice(0, 80)}"` });
    if (s.includes("\u2014")) issues.push({ kind: "em_dash", detail: s.slice(0, 80) });
    if (s.includes("!")) issues.push({ kind: "exclamation", detail: s.slice(0, 80) });
  }
  return issues;
}
