/**
 * Ends a sentence with one period. A name that already ends in one ("Brian Thomas Jr.", "Kenneth Walker Sr.",
 * "D.J. Moore") keeps it: `${name}.` printed "Jr.." (#695). Use it wherever a sentence's last word is a player,
 * manager or team name.
 */
export const endSentence = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);
