/**
 * Coach replies are read on a phone by a person, not a developer. A
 * context field name in a reply ("`taxi_advisable` flags him as
 * active-roster caliber") reads as broken software (Isaiah, 2026-12-03,
 * Europa: "it's almost incomprehensible").
 *
 * Three layers, like every Coach correctness rule: (1) the context carries
 * the facts, (2) the system prompt's "Write for a phone" rule bans field
 * names, (3) this post-model pass rewrites any that slip through into plain
 * words and reports them, so the route logs `[coach:field-leak]` (opens an
 * incident).
 */

/** Plain words for the fields Coach is most tempted to cite. */
import { BANNED_PHRASES } from "@/lib/voice/tagline-rules";

/**
 * Banned voice phrases (BANNED_PHRASES, OR20 and the voice rule) found in a
 * Coach reply. The route logs `[coach:voice]` (opens an incident); the reply
 * still ships, because a rewrite of a phrase could change its meaning.
 */
export function bannedPhrasesIn(reply: string): string[] {
  const low = reply.toLowerCase();
  return BANNED_PHRASES.filter((b) => low.includes(b.phrase)).map((b) => b.phrase);
}

const PLAIN: Record<string, string> = {
  taxi_advisable: "his role read",
  taxi_advisable_reason: "his role read",
  taxi_eligible: "taxi eligibility",
  drop_candidates: "your drop list",
  drop_voices: "the three analysts",
  roster_room: "your roster room",
  drops_for_one_add: "drops needed",
  lost_job: "lost his job",
  out_this_week: "out this week",
  system_decision: "our call",
  league_state: "the league clock",
  trade_window: "the trade window",
  format_rules: "your league settings",
  startable_counts: "startable depth",
  contend_or_sell: "the contend-or-sell read",
  snap_share: "snap share",
  player_values_present: "player values",
};

/** Every object key in a context payload (recursive). */
export function contextKeys(payload: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(payload)) for (const x of payload) contextKeys(x, out);
  else if (payload && typeof payload === "object")
    for (const [k, v] of Object.entries(payload)) {
      out.add(k);
      contextKeys(v, out);
    }
  return out;
}

/**
 * Rewrites snake_case context keys in a reply into plain words. Returns the
 * cleaned text and the keys it found. Only keys that exist in the context
 * (or the PLAIN map) count, so an ordinary word is never touched. Backticks
 * around a rewritten key go too.
 */
export function scrubFieldNames(reply: string, keys: ReadonlySet<string>): { text: string; leaked: string[] } {
  const leaked = new Set<string>();
  const text = reply.replace(/`?\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b`?/g, (m, key: string) => {
    if (!keys.has(key) && !(key in PLAIN)) return m;
    leaked.add(key);
    return PLAIN[key] ?? key.replace(/_/g, " ");
  });
  // Voice A has no em dashes; the model still writes one now and then (live
  // probe on #392, best ball: "No lineup moves needed or possible, the
  // platform..."). A comma keeps the sentence readable.
  // The chat renders plain text, so markdown bold printed as raw asterisks
  // (live 390px check after #392: "**start LeQuint Allen Jr. for Tank Bigsby**").
  const plain = text.replace(/\s*\u2014\s*/g, ", ").replace(/\*\*([^*]+?)\*\*/g, "$1").replace(/\*\*/g, "");
  return { text: plain, leaked: [...leaked] };
}

/**
 * Stock framing lines: a sentence that restates or reframes the user's
 * question instead of answering it ("The question behind the question is
 * whether..."). The system prompt used to REQUIRE one ("What the user is
 * really asking"), so Coach opened nearly every reply the same way; Isaiah
 * (2026-12-10, again 2026-12-14): "literally every time I prompt it. It's
 * annoying and causing distrust." The rule is gone ("Answer first, no
 * framing line"); this pass removes any that still slip through, anywhere
 * in the reply, and the route logs `[coach:stock-opener]` (opens an
 * incident). Locked by evals/coach-stock-opener.test.ts.
 */
const STOCK_FRAMING: ReadonlyArray<RegExp> = [
  /\bquestions? behind (?:the|your) questions?\b/i,
  /\b(?:what|the thing) you(?:'re| are) (?:really|actually) (?:asking|checking|wondering|after)\b/i,
  /\byou(?:'re| are) (?:really|actually) asking\b/i,
  /\bunderneath(?:,| that| this| it)?,? (?:you(?:'re| are)|the (?:real )?question)\b/i,
  /\bthe (?:real|underlying|deeper|bigger) question (?:here )?(?:is|you(?:'re| are))\b/i,
  /\bthe read you (?:actually|really) want\b/i,
  // Only the bare compliment, never a sentence that goes on to answer.
  /^(?:great|good|fair|solid) question[.!]*$/i,
  /^here(?:'s| is) both[.:!]*$/i,
];

/**
 * True when one sentence is a whole stock framing line. A sentence that
 * carries a number or answers after a colon ("You asked about Pollard
 * too: hold him") is content, never framing (QA on #662).
 */
export function isStockFraming(sentence: string): boolean {
  const s = sentence.trim().replace(/^[*_>#\s-]+/, "").replace(/[*_\s]+$/, "");
  if (!s) return false;
  if (/\d/.test(s)) return false;
  // An answer after a colon is content; a restated question after one is not.
  if (/:\s*\S/.test(s) && !/\?["')\]]*$/.test(s)) return false;
  return STOCK_FRAMING.some((re) => re.test(s));
}

/**
 * Splits a line into sentences, each with its trailing space. A boundary is
 * end punctuation followed by space, so "10.3 points", "C.J. Stroud" and
 * "Allen Jr. (3.9)" stay whole.
 */
export function splitSentences(line: string): string[] {
  const out: string[] = [];
  const re = /(?<!\b(?:[A-Z]|Jr|Sr|St|Mt|vs))[.!?]+["')\]*_]*\s+/g;
  let start = 0;
  for (const m of line.matchAll(re)) {
    const end = (m.index ?? 0) + m[0].length;
    out.push(line.slice(start, end));
    start = end;
  }
  if (start < line.length) out.push(line.slice(start));
  return out;
}

/**
 * Removes stock framing sentences from a reply. Returns the cleaned text
 * and the sentences it removed. A paragraph left empty is dropped. If
 * removing them would leave nothing, the reply is returned unchanged.
 */
export function stripStockFraming(reply: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const paragraphs = reply.split(/\n{2,}/).map((para) => {
    const lines = para.split("\n").map((line) => {
      // "The question behind the question: is X worth more to Y? He is." keeps
      // the plain question, so the short answer after it still has a subject.
      const sentences = splitSentences(line).map((s) => {
        const q = s.match(/^([^:]*):\s*([^:]+\?["')\]]*\s*)$/);
        if (!q || !isStockFraming(s)) return s;
        removed.push(q[1].trim());
        return q[2].charAt(0).toUpperCase() + q[2].slice(1);
      });
      const kept = sentences.filter((s) => {
        if (!s.trim()) return true;
        if (isStockFraming(s)) {
          removed.push(s.trim());
          return false;
        }
        return true;
      });
      return kept.join("").trim();
    });
    return lines.filter((l, i, all) => l.length > 0 || all.length === 1).join("\n").trim();
  });
  const text = paragraphs.filter((p) => p.length > 0).join("\n\n");
  if (!text.trim()) return { text: reply, removed: [] };
  // A reply whose opener was cut starts mid-thought only if it began with a
  // connective; capitalize the new first letter.
  const fixed = text.replace(/^([a-z])/, (c) => c.toUpperCase());
  return { text: removed.length ? fixed : reply, removed };
}
