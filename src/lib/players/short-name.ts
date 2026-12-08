/**
 * Canonical short player name for copy (issue #530).
 *
 * A second mention of a player, or a line tight on space, prints the surname
 * ("Mason", "Thomas Jr."), but only when no other player in the same scope
 * (the user's roster in that league: starters, bench, IR and taxi) shares it.
 * Two rostered Williamses (Javonte and Jameson, The Final Countdown) keep
 * their full names, so "start Mason for Williams ... if Williams is ruled out"
 * can never name two different players with one word.
 *
 * Every surname shortening in src goes through here. Lint: "no inline surname
 * shortening (use shortNamer)" in evals/anti-patterns.test.ts.
 */

/** No-break space after an initial, so "L." never ends a line apart from "Allen Jr." on a phone. */
export const INITIAL_GAP = "\u00a0";

const SUFFIX = /^(Jr\.?|Sr\.?|II|III|IV|V)$/i;

/** The comparison key: last word that is not a suffix, lowercased ("Kenneth Walker III" -> "walker"). */
export function surnameKey(full: string): string {
  const parts = full.trim().split(/\s+/).filter((w) => !SUFFIX.test(w));
  return (parts.length ? parts[parts.length - 1] : full.trim()).toLowerCase();
}

/**
 * The bare surname. `suffix: true` (default) keeps a suffix and particles
 * ("Brian Thomas Jr." -> "Thomas Jr.", "Amon-Ra St. Brown" -> "St. Brown");
 * `suffix: false` drops the suffix ("Kenneth Walker III" -> "Walker").
 * A one-word name (a defense, "Bills") stays as it is.
 */
export function bareSurname(full: string, opts: { suffix?: boolean } = {}): string {
  const t = full.trim();
  if (opts.suffix === false) {
    const parts = t.split(/\s+/).filter((w) => !SUFFIX.test(w));
    return parts.length > 1 ? parts[parts.length - 1] : t;
  }
  const parts = t.split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(" ") : t;
}

/**
 * A namer for one scope: surname when it is unique among `scope`; when it is
 * shared, the first initial and surname if the initial tells them apart
 * ("L. Allen Jr."), else the full name ("Javonte Williams"). Names absent from the scope are still compared against it, so a
 * free agent sharing a rostered surname also keeps his full name.
 */
export function shortNamer(scope: Iterable<string | null | undefined>, opts: { suffix?: boolean } = {}): (full: string) => string {
  const byKey = new Map<string, Set<string>>();
  for (const n of scope) {
    if (!n || !n.trim()) continue;
    const k = surnameKey(n);
    const set = byKey.get(k) ?? new Set<string>();
    set.add(n.trim());
    byKey.set(k, set);
  }
  return (full: string) => {
    const t = full.trim();
    const others = [...(byKey.get(surnameKey(t)) ?? [])].filter((n) => n !== t);
    if (!others.length) return bareSurname(t, opts);
    // Shared surname: the first initial when it tells them apart ("L. Allen Jr." beside Josh Allen), else the full name
    // (Javonte and Jameson Williams are both "J.").
    const initial = (n: string) => n.charAt(0).toUpperCase();
    const bare = bareSurname(t, opts);
    return bare !== t && /[A-Za-z]/.test(t.charAt(0)) && others.every((n) => initial(n) !== initial(t)) ? `${initial(t)}.${INITIAL_GAP}${bare}` : t;
  };
}
