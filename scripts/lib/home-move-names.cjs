/**
 * Reads the players out of a /home lineup line, for the browser journeys.
 *
 * /home writes a player by full name or by surname alone ("start Johnson for
 * Barkley (out) by Thu 7:15 PM CT. Then start Fields for Tate (out)"), so the
 * names are read from the shape of the move, never from capital letters: the
 * old reader took "CT. Then" and "CT. Daniels" for players (#1099).
 */
const WORD = "[A-Z][\\w.'\u2019-]*";
const NAME = `${WORD}(?:\\s+${WORD})*`;
/** The move shapes `lineupMoves` prints (src/lib/email/game-day/panel.ts). A replace with no free agent names only who comes out. */
const SHAPES = [
  { re: new RegExp(`\\b[Ss]tart\\s+(${NAME})\\s+(?:over|for)\\s+(${NAME})`, "g"), read: (m) => ({ in: m[1], out: m[2] }) },
  { re: new RegExp(`\\b[Rr]eplace\\s+(${NAME})(?:\\s+\\([^)]*\\))?(?:\\s+with\\s+free agent\\s+(${NAME}))?`, "g"), read: (m) => ({ in: m[2] ?? null, out: m[1] }) },
  { re: new RegExp(`\\b[Pp]ut\\s+(${NAME})\\s+in the empty`, "g"), read: (m) => ({ in: m[1], out: null }) },
  { re: new RegExp(`\\b[Ff]ill the empty\\s+\\S+(?:\\s+\\S+)?\\s+with\\s+free agent\\s+(${NAME})`, "g"), read: (m) => ({ in: m[1], out: null }) },
];
const SUFFIX = /^(?:Jr|Sr|II|III|IV|V)\.?$/;

/** Every move in the line, in order: who goes in, who comes out (null when the move names nobody there). */
function lineupMoves(line) {
  const text = line || "";
  return SHAPES.flatMap(({ re, read }) => [...text.matchAll(re)].map((m) => ({ at: m.index, ...read(m) })))
    .sort((a, b) => a.at - b.at)
    .map((m) => ({ in: m.in, out: m.out }));
}

/**
 * The player each move is about: who goes in, or who comes out when nobody
 * does. A page or a Coach answer that carries the move names one of them.
 */
function movePlayers(line) {
  return lineupMoves(line).map((m) => m.in ?? m.out).filter(Boolean);
}

/** "Chris Rodriguez Jr." is "Rodriguez": the part every surface prints. */
function surname(name) {
  const parts = name.split(/\s+/).filter((w) => !SUFFIX.test(w));
  return parts[parts.length - 1] ?? name;
}

/** True when the text names the player, by full name or surname, as a whole word. */
function namesPlayer(text, name) {
  const escaped = surname(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(text);
}

module.exports = { lineupMoves, movePlayers, namesPlayer };
