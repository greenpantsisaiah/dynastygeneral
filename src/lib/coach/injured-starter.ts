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
// A sentence that already says why he does not play now.
const STATUS_ACK_RE =
  /\b(out|IR|injur(?:ed|y|ies)|hurt|reserve|PUP|suspend(?:ed|ion)|inactive|not active|when (?:he'?s |he is )?healthy|once (?:he'?s |he is )?(?:back|healthy)|returns?|return(?:ing)?|later|next (?:season|year)|offseason|202[7-9]|can'?t play|cannot play|won'?t play|not (?:playing|a starter|usable))\b/i;
// Negated starter claims ("not a starter", "no longer starts") read as honest.
const NEGATED_RE = /\b(not|no longer|isn'?t|aren'?t|never|can'?t|cannot|won'?t)\b[^.\n]{0,25}\b(starter|start|starting|usable|playable)/i;

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Post-model check. A sentence that names an unavailable player (full name,
 * or a surname no other rostered player shares) as a starter or a usable
 * piece, without saying his status, is an issue. One issue per player.
 */
export function findInjuredStarterClaims(reply: string, players: StatusedPlayer[]): InjuredStarterIssue[] {
  const hurt = players.filter((p) => isUnavailable(p.injury_status));
  if (hurt.length === 0) return [];
  const surnameCount = new Map<string, number>();
  for (const p of players) {
    const s = bareSurname(p.name, { suffix: false });
    surnameCount.set(s, (surnameCount.get(s) ?? 0) + 1);
  }
  const sentences = reply.split(/(?<=[.!?])\s+|\n+/);
  const out: InjuredStarterIssue[] = [];
  const seen = new Set<string>();
  for (const p of hurt) {
    if (seen.has(p.name)) continue;
    const last = bareSurname(p.name, { suffix: false });
    const names = [reEsc(p.name)];
    if (last && last !== p.name && (surnameCount.get(last) ?? 0) === 1) names.push(reEsc(last));
    const nameRe = new RegExp(`\\b(${names.join("|")})\\b`);
    const flagged = sentences.some(
      (t) => nameRe.test(t) && STARTER_RE.test(t) && !STATUS_ACK_RE.test(t) && !NEGATED_RE.test(t),
    );
    if (!flagged) continue;
    seen.add(p.name);
    const status = p.injury_status as string;
    out.push({
      name: p.name,
      status,
      detail: `${p.name} is ${statusWords(status)} in Sleeper, so he does not play this week; any value above is for when he returns.`,
    });
  }
  return out;
}

export function injuredStarterCorrection(issues: InjuredStarterIssue[]): string {
  return issues.length ? `\n\nCorrection from Sleeper's injury report: ${issues.map((i) => i.detail).join(" ")}` : "";
}
