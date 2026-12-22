/**
 * The players a /home lineup row tells the manager to move, for the journeys
 * that compare /home with the league page and with Coach.
 *
 * The row (`rowLine` in src/lib/email/game-day/panel.ts) prints full names
 * while it is short and last names once it is long, so the reader follows the
 * row's own words ("start X for Y", "replace X with free agent Y") and returns
 * last names: Coach may write either form. The old reader took any two
 * capitalized words in a row, so "start Johnson for Barkley (out) by Thu 7:15
 * PM CT. Then start Fields" read as a player called "CT. Then" (#1099).
 *
 * evals/journey-move-names.test.ts reads every row the captured leagues print.
 */
const TOKEN = String.raw`\p{Lu}[\p{L}'’.-]*`;
const MOVE = new RegExp(String.raw`(?:\b[Ss]tart|\b[Pp]ut|\b[Rr]eplace|\bfree agent|\bover|\bfor)\s+(${TOKEN}(?:\s+${TOKEN})*)`, "gu");
// The moves are the first sentence and the "Then ..." after it. What follows (a hold, an if-out check, auto-subs) is not
// a change to make. The period in "St. Brown", "B. Allen" and "J.J. McCarthy" ends nothing.
const MOVES_END = /(?<!\bSt)(?<!(?:^|[\s.])\p{Lu})\.\s+(?!Then\b)(?=\p{Lu})/u;
const SUFFIX = /^(?:Jr|Sr|II|III|IV|V)\.?$/;
const INITIALS = /^(?:\p{Lu}\.)+$/u;

/** "Brian Thomas Jr." -> "Thomas"; "Amon-Ra St. Brown" -> "St. Brown"; "Tate. Then" -> "Tate". */
function lastName(run) {
  const words = [];
  for (const w of run.split(/\s+/)) {
    words.push(w);
    // A period ends the sentence unless it belongs to the name.
    if (w.endsWith(".") && w !== "St." && !SUFFIX.test(w) && !INITIALS.test(w)) break;
  }
  while (words.length > 1 && SUFFIX.test(words[words.length - 1])) words.pop();
  const last = words[words.length - 1].replace(/\.$/, "");
  return words[words.length - 2] === "St." ? `St. ${last}` : last;
}

/** Last names in the order the row prints them, each once. Empty when the row names nobody. */
function moveNames(move) {
  const row = String(move || "").split(MOVES_END)[0];
  return [...new Set([...row.matchAll(MOVE)].map((m) => lastName(m[1])))];
}

module.exports = { moveNames };
