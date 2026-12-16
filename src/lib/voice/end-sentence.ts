/**
 * Ends a sentence with one period. A name that already ends in one ("Brian Thomas Jr.", "Kenneth Walker Sr.",
 * "D.J. Moore") keeps it: `${name}.` printed "Jr.." (#695). Use it wherever a sentence's last word is a player,
 * manager or team name.
 */
export const endSentence = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

/**
 * A name that ends in a period ("777.", "12 Man.") never takes a colon straight after it (a comma after one
 * is ordinary, as after "Jr."):
 * "No claim in 777.: checked ..." (design-qa on #739, the "Jr.." class). When such a name would sit before a
 * mark, a short bridge goes between them ("No claim in 777. this week: ..."); other names print as they are.
 */
export const beforeMark = (name: string, bridge = " this week") => {
  const n = name.trim();
  return /\.$/.test(n) ? `${n}${bridge}` : n;
};

