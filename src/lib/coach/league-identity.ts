/**
 * Who is who in a league, and who owns which player, resolved from the
 * fresh Sleeper rosters Coach already loads every turn.
 *
 * Why this exists (founder report 2026-11-28, The Final Countdown):
 * the user wrote "KnewJack just offered me Darren Waller." Coach's
 * context named roster 11 only by its team name, "Mud Crabs", because the
 * snapshot's owner label prefers the team name and drops the handle. KnewJack
 * IS Mud Crabs, and Waller is on that roster (drafted 30.05 and still held).
 * Coach could not connect the two names, so it told the user Waller was on
 * "Mud Crabs, not KnewJack, per the snapshot" and asked him to check who
 * really sent the offer. The roster data was right; the identity join was
 * missing.
 *
 * Fix at the source:
 *   1. The snapshot carries team_name and manager_name separately.
 *   2. Coach gets every label a manager answers to (managerIdentities).
 *   3. Before the model runs, the managers and players the user named are
 *      resolved against the live rosters and handed to Coach as a fact
 *      block (buildIdentityCheck). Coach states ownership from that block
 *      or from the named rosters, never from memory or web search.
 *   4. After the model runs, findOwnershipContradictions flags any reply
 *      that pins a player on a team that does not hold him, or treats two
 *      names for one manager as two different teams. The route logs it
 *      with a [coach:ownership] tag so an incident opens.
 *
 * Pure functions, no IO. Locked by evals/coach-league-identity.test.ts.
 */

import { bareSurname } from "@/lib/players/short-name";

export interface IdentityRoster {
  roster_id: number;
  owner_name?: string | null;
  team_name?: string | null;
  manager_name?: string | null;
  co_manager_names?: string[];
  is_me: boolean;
}

export interface ManagerIdentity {
  roster_id: number;
  /** Sleeper team name, when the manager set one. */
  team_name: string | null;
  /** The primary owner's Sleeper display name (the handle on trade offers and the draft board). */
  manager: string | null;
  co_managers: string[];
  /** Every name this roster answers to, distinct, in display order. */
  labels: string[];
  /** "Mud Crabs (KnewJack)" style label for copy. */
  display: string;
  is_me: boolean;
}

/** The fields a single manager label reads. Every snapshot roster satisfies it. */
export interface LabelRoster {
  roster_id: number;
  owner_name?: string | null;
  team_name?: string | null;
  manager_name?: string | null;
  co_manager_names?: string[];
}

/**
 * THE display label for one roster, on every surface (email, /home, league
 * page, Coach). "Mud Crabs (KnewJack)" when the team name and the handle
 * differ, the one name otherwise, "Roster N" only when Sleeper gives no name
 * at all. Same string as `managerIdentities(...).display`.
 *
 * Why (issue #187, 2026-11-29): Coach named a manager "Team (handle)" while
 * the email, /home and the trade card named him by team name alone, so the
 * Tuesday email could say "KnewJack" where the app said "Mud Crabs". Do not
 * write `owner_name ?? \`Roster ...\`` inline; call this.
 */
export function managerLabel(r: LabelRoster): string {
  const team = clean(r.team_name);
  const manager = clean(r.manager_name);
  // "Texas Mustangs" and "TexasMustangs" are one name, not two: compare
  // letters and digits only, so the handle is added only when it tells the
  // reader something the team name does not.
  if (team && manager && compact(team) !== compact(manager)) return `${team} (${manager})`;
  const co = (r.co_manager_names ?? []).map(clean).find((x): x is string => !!x) ?? null;
  return team ?? manager ?? co ?? clean(r.owner_name) ?? `Roster ${r.roster_id}`;
}

export function managerIdentities(rosters: IdentityRoster[]): ManagerIdentity[] {
  return rosters.map((r) => {
    const team = clean(r.team_name);
    const manager = clean(r.manager_name);
    const co = (r.co_manager_names ?? []).map(clean).filter((x): x is string => !!x);
    const fallback = clean(r.owner_name);
    const labels = distinct([team, manager, ...co, fallback]);
    const display = managerLabel(r);
    return {
      roster_id: r.roster_id,
      team_name: team,
      manager,
      co_managers: co,
      labels,
      display,
      is_me: r.is_me,
    };
  });
}

export interface RosteredPlayer {
  player_id: string;
  name: string;
  roster_id: number;
}

export interface ManagerMention {
  mention: string;
  roster_id: number;
  display: string;
  is_me: boolean;
}

export interface PlayerMention {
  mention: string;
  player_id: string;
  name: string;
  /** null = not on any roster in this league right now. */
  roster_id: number | null;
}

/** Managers the text names, by any of their labels (word-bounded, case-insensitive). */
export function findManagerMentions(text: string, ids: ManagerIdentity[]): ManagerMention[] {
  const out: ManagerMention[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    for (const label of id.labels) {
      if (label.length < 3) continue;
      if (!containsPhrase(text, label)) continue;
      const key = `${id.roster_id}:${norm(label)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ mention: label, roster_id: id.roster_id, display: id.display, is_me: id.is_me });
    }
  }
  return out;
}

/**
 * Players the text names. Full name first; a last name alone counts when
 * it is at least 4 letters and the full name did not already match (users
 * misspell first names: "Shadeur Sanders"). A last name shared by several
 * rostered players returns every one of them, so the reader sees the
 * ambiguity instead of a guess.
 */
export function findPlayerMentions(text: string, players: RosteredPlayer[]): PlayerMention[] {
  const out: PlayerMention[] = [];
  const matchedIds = new Set<string>();
  for (const p of players) {
    if (containsPhrase(text, p.name)) {
      out.push({ mention: p.name, player_id: p.player_id, name: p.name, roster_id: p.roster_id });
      matchedIds.add(p.player_id);
    }
  }
  const byLast = new Map<string, RosteredPlayer[]>();
  for (const p of players) {
    const last = lastName(p.name);
    if (!last || last.length < 4) continue;
    const list = byLast.get(last) ?? [];
    list.push(p);
    byLast.set(last, list);
  }
  for (const [last, list] of byLast) {
    if (list.some((p) => matchedIds.has(p.player_id))) continue;
    if (!containsPhrase(text, last)) continue;
    for (const p of list.slice(0, 4)) {
      out.push({ mention: last, player_id: p.player_id, name: p.name, roster_id: p.roster_id });
      matchedIds.add(p.player_id);
    }
  }
  return out;
}

/**
 * The pre-model fact block. Null when the message names no manager and
 * no rostered player (nothing to resolve, nothing to add).
 */
export function buildIdentityCheck(args: {
  message: string;
  identities: ManagerIdentity[];
  players: RosteredPlayer[];
  fetchedAt: string;
}): string | null {
  const managers = findManagerMentions(args.message, args.identities);
  const players = findPlayerMentions(args.message, args.players);
  if (managers.length === 0 && players.length === 0) return null;
  const byId = new Map(args.identities.map((i) => [i.roster_id, i]));
  const lines: string[] = [];
  lines.push(
    `[IDENTITY CHECK] Resolved from Sleeper rosters fetched ${args.fetchedAt}. Treat these as facts; they override anything said earlier in the chat.`,
  );
  for (const m of managers) {
    const id = byId.get(m.roster_id);
    const also = id ? id.labels.filter((l) => norm(l) !== norm(m.mention)) : [];
    lines.push(
      `- "${m.mention}" = roster ${m.roster_id}${m.is_me ? " (the user)" : ""}${
        also.length ? `, also shown as ${also.map((a) => `"${a}"`).join(", ")}` : ""
      }. Same manager, same team.`,
    );
  }
  for (const p of players) {
    if (p.roster_id == null) {
      lines.push(`- ${p.name}: not on any roster in this league right now.`);
      continue;
    }
    const id = byId.get(p.roster_id);
    const owner = id?.is_me ? "the user's roster" : `roster ${p.roster_id}, ${id?.display ?? "unknown manager"}`;
    lines.push(`- ${p.name}: on ${owner}.`);
  }
  return lines.join("\n");
}

export interface OwnershipIssue {
  kind: "wrong_owner" | "alias_split";
  detail: string;
}

// Present tense only: "had" / "owned" / "rostered" describe history, which
// is not a claim about today's roster.
const OWN_VERBS = "has|have|rosters|owns|holds";
// A sentence about a proposed or hypothetical move describes a future
// roster, not today's. Never read ownership out of it.
const HYPOTHETICAL =
  /\b(?:if|after|once|would|will|could|should|accept|accepts|accepted|post-trade|trade|trading|offer|offers|offered|swap|send|sends|receive|receives|get|gets)\b|'d\b|'ll\b/i;

/**
 * Post-model check. Two failure shapes, both seen in the 2026-11-28 reply:
 *   wrong_owner: "<team> (who actually) rostered <player>" where that team
 *     does not hold the player.
 *   alias_split: one sentence names a manager by two labels of the SAME
 *     roster and negates one ("Mud Crabs ... not KnewJack").
 * Conservative on purpose: it only reads "<label> [who] [actually|already]
 * <verb> <player>" so a sentence that merely mentions both never trips.
 */
export function findOwnershipContradictions(
  reply: string,
  identities: ManagerIdentity[],
  players: RosteredPlayer[],
): OwnershipIssue[] {
  const issues: OwnershipIssue[] = [];
  // Initials and suffixes ("C.J. Stroud", "Allen Jr. (3.9)") do not end a sentence.
  const sentences = reply.split(/(?<=[.!?\n])(?<!(?:^|[\s(])(?:\p{Lu}\.){1,3}|\b(?:Jr|Sr|St|Mt)\.)\s+/u);
  const playerByName = new Map<string, RosteredPlayer>();
  const lastCount = new Map<string, number>();
  for (const p of players) {
    playerByName.set(norm(p.name), p);
    const last = lastName(p.name);
    if (last) lastCount.set(norm(last), (lastCount.get(norm(last)) ?? 0) + 1);
  }
  // A last name alone resolves only when exactly one rostered player has it.
  for (const p of players) {
    const last = lastName(p.name);
    if (last && last.length >= 4 && lastCount.get(norm(last)) === 1 && !playerByName.has(norm(last))) {
      playerByName.set(norm(last), p);
    }
  }
  const me = identities.find((x) => x.is_me) ?? null;
  for (let si = 0; si < sentences.length; si++) {
    const s = sentences[si];
    const hypothetical = HYPOTHETICAL.test(s);
    if (me && !hypothetical) {
      for (const named of yourClaims(s, si > 0 ? sentences[si - 1] : "", playerByName, players)) {
        if (named.roster_id === me.roster_id) continue;
        const holder = identities.find((x) => x.roster_id === named.roster_id);
        issues.push({
          kind: "wrong_owner",
          detail: `${named.name} is on ${holder?.display ?? `roster ${named.roster_id}`}, not your roster.`,
        });
      }
    }
    for (const id of identities) {
      for (const label of id.labels) {
        if (hypothetical) break;
        if (label.length < 3) continue;
        const re = new RegExp(
          `${boundary(label)}\\s*\\(?\\s*(?:who\\s+)?(?:actually\\s+|already\\s+|still\\s+)?(?:${OWN_VERBS})\\s+([\\p{L}][\\p{L}.'-]*(?:\\s+[\\p{L}][\\p{L}.'-]*){0,3})`,
          "iu",
        );
        const m = s.match(re);
        if (!m) continue;
        const named = findPlayerInPhrase(m[1], playerByName);
        if (named && named.roster_id !== id.roster_id) {
          const holder = identities.find((x) => x.roster_id === named.roster_id);
          issues.push({
            kind: "wrong_owner",
            detail: `${named.name} is on ${holder?.is_me ? "your roster" : holder?.display ?? `roster ${named.roster_id}`}, not ${label}.`,
          });
        }
      }
      const present = id.labels.filter((l) => l.length >= 3 && containsPhrase(s, l));
      if (present.length >= 2) {
        const negated = present.find((l) =>
          new RegExp(`(?:\\bnot|n't)\\s+${boundary(l)}`, "iu").test(s),
        );
        if (negated) {
          issues.push({
            kind: "alias_split",
            detail: `${present.join(" and ")} are the same manager.`,
          });
        }
      }
    }
  }
  const seen = new Set<string>();
  return issues.filter((i) => (seen.has(i.detail) ? false : (seen.add(i.detail), true)));
}

// "you have Stroud", "your Stroud", "Stroud is on your roster", "Stroud is your
// starter", and "He's your scoring engine" right after a sentence that names
// one player. 2026-12-14, Isaiah (Dynasty Disasters): Coach called Stroud "your
// scoring engine" four days after Isaiah traded him to Chris.
const YOU_HAVE = /\b(?:you|you've)\s+(?:still\s+|already\s+)?(?:have|own|roster|hold)\s+([\p{L}][\p{L}.'-]*(?:\s+[\p{L}][\p{L}.'-]*){0,3})/giu;
const YOUR_NAME = /\b[Yy]our\s+([\p{Lu}][\p{L}.'-]*(?:\s+[\p{Lu}][\p{L}.'-]*){0,3})/gu;
const ROLE_WORD = "(?:roster|team|bench|lineup|starter|start|engine|scoring engine|QB\\d?|RB\\d?|WR\\d?|TE\\d?|anchor|best player|guy)";
const IS_YOURS = new RegExp(`^\\s*(?:is|stays)\\s+(?:on\\s+)?(?:yours\\b|your\\s+(?:\\p{L}+\\s+){0,2}${ROLE_WORD}\\b)`, "iu");
const HE_IS_YOURS = new RegExp(`^\\s*(?:He's|He is|He stays)\\s+(?:on\\s+)?(?:yours\\b|your\\s+(?:\\p{L}+\\s+){0,2}${ROLE_WORD}\\b)`, "iu");

function yourClaims(
  sentence: string,
  previous: string,
  byName: Map<string, RosteredPlayer>,
  players: RosteredPlayer[],
): RosteredPlayer[] {
  const out: RosteredPlayer[] = [];
  const add = (p: RosteredPlayer | null) => {
    if (p && !out.includes(p)) out.push(p);
  };
  for (const m of sentence.matchAll(YOU_HAVE)) add(findPlayerInPhrase(m[1], byName));
  for (const m of sentence.matchAll(YOUR_NAME)) {
    // "your Loveland deal" names a trade, not a roster spot.
    const after = sentence.slice((m.index ?? 0) + m[0].length);
    if (/^\s*(?:deal|offer|trade|package|counter|ask|talks?|pitch|target)\b/i.test(after)) continue;
    const words = m[1].split(/\s+/);
    if (/^(?:deal|offer|trade|package|counter|ask|talks?|pitch|target)$/i.test(words[words.length - 1] ?? "")) {
      add(findPlayerInPhrase(words.slice(0, -1).join(" "), byName));
      continue;
    }
    add(findPlayerInPhrase(m[1], byName));
  }
  for (const [key, p] of byName) {
    const re = new RegExp(boundary(key), "iu");
    const m = re.exec(sentence);
    if (m && IS_YOURS.test(sentence.slice(m.index + m[0].length))) add(p);
  }
  if (HE_IS_YOURS.test(sentence)) {
    const named = new Map(findPlayerMentions(previous, players).map((x) => [x.player_id, x]));
    if (named.size === 1) {
      const only = [...named.values()][0];
      add(players.find((p) => p.player_id === only.player_id) ?? null);
    }
  }
  return out;
}

function findPlayerInPhrase(phrase: string, byName: Map<string, RosteredPlayer>): RosteredPlayer | null {
  const raw = phrase.split(/\s+/).filter(Boolean);
  // Keep the dots of initials ("C.J."); drop other trailing punctuation.
  const kept = raw.map((w) => w.replace(/^[^\p{L}]+/u, "").replace(/[^\p{L}.]+$/u, ""));
  const bare = raw.map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""));
  for (let n = Math.min(4, raw.length); n >= 1; n--) {
    for (const words of [kept, bare]) {
      const hit = byName.get(norm(words.slice(0, n).join(" ")));
      if (hit) return hit;
    }
  }
  return null;
}

function clean(s: string | null | undefined): string | null {
  const t = s?.trim();
  return t ? t : null;
}

function compact(s: string): string {
  return norm(s).replace(/[^\p{L}\p{N}]/gu, "");
}

function norm(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function distinct(xs: Array<string | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of xs) {
    if (!x) continue;
    const k = norm(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out;
}

/** The surname a user may type for a player (null for a one-word name); one rule with copy (#530). */
function lastName(full: string): string | null {
  const t = full.trim();
  const last = bareSurname(t, { suffix: false });
  return last === t ? null : last;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function boundary(label: string): string {
  // \b fails next to non-word chars (emoji, punctuation in team names), so
  // anchor on "not a letter or digit" instead.
  return `(?<![\\p{L}\\p{N}])${escapeRe(label)}(?![\\p{L}\\p{N}])`;
}

function containsPhrase(text: string, phrase: string): boolean {
  return new RegExp(boundary(phrase), "iu").test(text);
}
