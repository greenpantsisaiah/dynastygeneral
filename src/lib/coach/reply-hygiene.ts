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
import { VARIANT_LABELS } from "@/lib/players/projections";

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
  // The pool, the draft log and ADP sources (coach-eval hard fails
  // 2026-12-04 / 12-06: q015 adp_variant, isaiah-017 top_available,
  // isaiah-050 player_id).
  top_available: "the players still available",
  picks_made: "the draft log",
  player_id: "player",
  adp_variant: "ADP source",
  adp_source: "ADP source",
  adp_alternatives: "the other ADP sources",
  board_candidates: "the board's options",
  player_values: "player values",
  pick_values: "pick values",
  ...Object.fromEntries(
    Object.entries(VARIANT_LABELS).map(([key, label]) => [key, `${label} ADP`]),
  ),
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
