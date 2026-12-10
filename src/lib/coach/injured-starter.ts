/**
 * Coach never calls an Out / IR player a starter or a usable piece this week
 * (issue #563, coach-quality r003: a trade answer in Dynasty Disasters called
 * Drake Maye a usable starter while Sleeper listed him Out).
 *
 * Three layers (INVARIANTS "three-layer fixes"):
 *   1. Context: every rostered player Coach can price carries `injury_status`
 *      (`me.players[]` via my-roster.ts, `opponents[i].roster[]` via
 *      build-prompt.ts), read from the same Sleeper players blob
 *      (`resolvePlayers`) the lineup call reads. No second status source.
 *   2. Prompt: the "Injured players in trades" rule names that field.
 *   3. Post-model: `findInjuredStarterClaims` below; the route logs
 *      `[coach:injured-starter]` (opens an incident) and appends
 *      `injuredStarterCorrection`.
 *
 * The unavailable set is the trade desk's (`UNAVAILABLE_STATUSES`, ask.ts),
 * so the brief's seller line and Coach agree on who cannot play.
 */
import { UNAVAILABLE_STATUSES } from "@/lib/strategy/verdict/ask";
import { bareSurname } from "@/lib/players/short-name";

export interface StatusedPlayer {
  name: string;
  injury_status: string | null;
}

export interface InjuredStarterIssue {
  name: string;
  status: string;
  detail: string;
}

/** Sleeper status words as a reader says them. */
export function statusWords(status: string): string {
  switch (status) {
    case "IR":
      return "on IR";
    case "PUP":
      return "on the PUP list";
    case "Suspended":
      return "suspended";
    case "COV":
      return "on the COVID list";
    case "NA":
      return "not active";
    default:
      return status;
  }
}

/** True when Sleeper's tag means the player cannot play this week. */
export function isUnavailable(status: string | null | undefined): status is string {
  return !!status && UNAVAILABLE_STATUSES.has(status);
}

// A sentence that treats the player as a piece who plays this week.
const STARTER_RE =
  /\b(starters?|starting|starts?|start him|plug(?:s|ged)? (?:him )?in|usable|playable|in (?:your|their|his) lineup|every week|this week'?s? (?:QB|RB|WR|TE)|(?:QB|RB|WR|TE)[123]\b|weekly (?:QB|RB|WR|TE|starter)|locked[- ]in (?:QB|RB|WR|TE|starter))\b/i;
// A sentence that already says why he does not play now. The words are tied
// to the player's status, never bare: "out" and "return" are everyday trade
// words ("the return here is thin", "sell Stroud out of your lineup"), and a
// sentence-wide match silenced the check in the exact trade answers #563 is
// about (design-qa on #574).
const STATUS_ACK_RE = new RegExp(
  [
    // out as a status
    String.raw`\b(?:is|'s|are|was|been|ruled|sits?|sitting|listed|stays?|remains?)\s+out\b`,
    String.raw`\bout\s+(?:this|for|with|until|through|indefinitely|again)\b`,
    String.raw`\(\s*out\s*\)`,
    // his return
    String.raw`\b(?:when|once|until|after|before)\s+(?:he\s+)?(?:returns?|is back|'s back|gets back|comes back)\b`,
    String.raw`\bhis return\b`,
    String.raw`\breturn(?:s|ing)? from\b`,
    String.raw`\bonce (?:he'?s |he is )?(?:back|healthy)\b`,
    String.raw`\bwhen (?:he'?s |he is )?healthy\b`,
    // status words with no trade meaning
    String.raw`\b(?:IR|PUP|injur(?:ed|y|ies)|hurt|reserve|suspend(?:ed|ion)|inactive|not active)\b`,
    String.raw`\b(?:can'?t|cannot|won'?t) play\b`,
    String.raw`\bnot (?:playing|a starter|usable)\b`,
    // the horizon is later than this week. No bare year: "their 2027 1st"
    // is a trade ask, not a horizon (design-qa round 2 on #574).
    String.raw`\b(?:next (?:season|year)|offseason|for 202[7-9])\b`,
  ].join("|"),
  "i",
);
// Negated starter claims ("not a starter", "no longer starts") read as honest.
const NEGATED_RE = /\b(not|no longer|isn'?t|aren'?t|never|can'?t|cannot|won'?t)\b[^.\n]{0,25}\b(starter|start|starting|usable|playable)/i;

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Clause breaks inside a sentence. The check reads the clause that names the
// player, so a status word or a pick year about someone else in the same
// sentence ("Maye starts for you, and Stroud is hurt") cannot silence it.
const CLAUSE_SPLIT_RE = /\s*[;,:]\s*|\s+(?:and|but|while|whereas|so)\s+/i;

function nameRegex(p: StatusedPlayer, surnameCount: Map<string, number>): RegExp {
  const last = bareSurname(p.name, { suffix: false });
  const names = [reEsc(p.name)];
  if (last && last !== p.name && (surnameCount.get(last) ?? 0) === 1) names.push(reEsc(last));
  return new RegExp(`\\b(${names.join("|")})\\b`);
}

/**
 * Post-model check. A clause that names an unavailable player (full name, or
 * a surname no other rostered player shares) as a starter or a usable piece,
 * without saying his status, is an issue. The player's clause runs on through
 * the clauses after it until one names another rostered player, so "Maye is
 * your starter, but he is out this week" still reads as honest. One issue per
 * player.
 */
export function findInjuredStarterClaims(reply: string, players: StatusedPlayer[]): InjuredStarterIssue[] {
  const hurt = players.filter((p) => isUnavailable(p.injury_status));
  if (hurt.length === 0) return [];
  const surnameCount = new Map<string, number>();
  for (const p of players) {
    const s = bareSurname(p.name, { suffix: false });
    surnameCount.set(s, (surnameCount.get(s) ?? 0) + 1);
  }
  const nameRes = new Map(players.map((p) => [p.name, nameRegex(p, surnameCount)] as const));
  const sentences = reply.split(/(?<=[.!?])\s+|\n+/).map((t) => t.split(CLAUSE_SPLIT_RE).filter(Boolean));
  const out: InjuredStarterIssue[] = [];
  const seen = new Set<string>();
  for (const p of hurt) {
    if (seen.has(p.name)) continue;
    const nameRe = nameRes.get(p.name) as RegExp;
    const others = players.filter((o) => o.name !== p.name).map((o) => nameRes.get(o.name) as RegExp);
    let flagged = false;
    for (const clauses of sentences) {
      for (let i = 0; i < clauses.length && !flagged; i++) {
        if (!nameRe.test(clauses[i])) continue;
        const group = [clauses[i]];
        for (let j = i + 1; j < clauses.length; j++) {
          if (nameRe.test(clauses[j]) || others.some((re) => re.test(clauses[j]))) break;
          group.push(clauses[j]);
        }
        const text = group.join(", ");
        if (STARTER_RE.test(text) && !STATUS_ACK_RE.test(text) && !NEGATED_RE.test(text)) flagged = true;
      }
      if (flagged) break;
    }
    if (!flagged) continue;
    seen.add(p.name);
    const status = p.injury_status as string;
    out.push({
      name: p.name,
      status,
      detail: `${p.name} is ${statusWords(status)}, so he does not play this week; any value above is for when he returns.`,
    });
  }
  return out;
}

export function injuredStarterCorrection(issues: InjuredStarterIssue[]): string {
  return issues.length ? `\n\nCorrection from Sleeper's injury report: ${issues.map((i) => i.detail).join(" ")}` : "";
}
