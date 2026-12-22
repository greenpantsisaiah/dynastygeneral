/**
 * Content lint for the Tuesday Trade Desk (BUILD_SPEC "Content lint").
 * Runs where the cron calls the renderer; any failure blocks the
 * broadcast (previews still go to the admin list, with the failures
 * listed on top so Isaiah sees exactly what would have been blocked).
 * Lines a machine can check live here; judgment lines are design-qa's.
 */

import { waiverWordingFindings } from "@/lib/roster/stash-word";
import { withoutHiddenPreheader } from "@/lib/email/lint-policy";
import { cardTitle, deskSubject, hasLookBack, heroHeadline } from "./render";
import { AMBIGUOUS_STATUS_RULES } from "@/lib/copy/owner-rules";
import type { TradeDeskModel } from "./model";
import { itemSentences, type DecisionItem } from "@/lib/decisions/items";
import { isSharedPlayoffLine } from "@/lib/sleeper/playoff-status";
import { PLAN_NAME } from "@/lib/strategy/posture/plan";
import { LIVE_PLAYOFF_TIER, stakesTier } from "@/lib/decisions/lead-stakes";

export const MAX_HTML_BYTES = 95 * 1024;

export const BANNED: Array<[RegExp, string]> = [
  [/\u2014/, "em dash"],
  [/!/, "exclamation point"],
  [/\bpush/i, "the word \"push\""],
  [/title odds/i, "the phrase \"title odds\""],
  [/\bEV\b/, "bare \"EV\""],
  [/receipts/i, "the word \"receipts\""],
  // #587: a hold with no reason. The plan card names the trade window or why it is unknown.
  [/no trade read/i, "a bare \"no trade read\" hold"],
  // Owner rule OR5: one definition, shared with src/lib/copy/owner-rules.ts.
  ...AMBIGUOUS_STATUS_RULES,
];

/**
 * Sentence boundary for the "same sentence twice" checks: a period or
 * question mark then whitespace, but not after a name suffix or title.
 * Splitting at "Sr." cut "2 claims worth making: add Anthony Richardson Sr."
 * out of both the inbox preheader and the hero, which say the same move in
 * different words, and blocked 15 briefs on 2026-12-02.
 */
// A period followed by a lowercase word or a digit is not a sentence end
// either: a league name like "12 Man." or "777." sits mid-sentence ("your
// 12 Man. bench").
export const SENTENCE_END = /(?<!\b(?:Jr|Sr|St|Mr|Mrs|Dr|vs)\.)(?<=[.?])\s+(?![a-z0-9])/;

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "\u00b7", rarr: "\u2192", hellip: "\u2026" };

/**
 * Decodes the HTML entities our emails print, in one pass, so "&amp;lt;" stays
 * "&lt;" and never becomes "<". Numeric entities (&#39;, &#x27;) decode to their
 * character; a named entity outside the table above (&copy;) reads as a space. Every check that
 * reads text back out of an email's HTML goes through this, so a league named
 * "Dynasty Equity & Inclusion" reads back as itself (2026-12-05 Send now: the
 * lineup-link check turned "&amp;" into a space and held a correct email).
 */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (_m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? " ";
  });
}

/**
 * The form two names are compared in when a check asks "does this text name
 * that league": Unicode-normalized, runs of whitespace as one space, trimmed,
 * case-folded. A league name and the HTML it was printed into differ in spacing
 * (visibleText collapses it) and in entities, never in meaning.
 */
export function nameKey(s: string): string {
  return s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

export function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      // Cell and block ends become line breaks, so a stat tile never fuses with a sentence.
      .replace(/<\/(td|div|p|h2|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  ).replace(/[ \t\u00a0]+/g, " ");
}

/**
 * Every name a user or their league chose (league, team, manager, player).
 * The copy rules police OUR words: a team called "Pushkin" or "100% Juice"
 * must never block that user's brief every week (coordinator, 2026-11-26).
 */
export function userSuppliedNames(m: Pick<TradeDeskModel, "ownerName" | "leagues">): string[] {
  const names = new Set<string>();
  const add = (n: string | null | undefined) => {
    const t = n?.trim();
    if (t) names.add(t);
  };
  add(m.ownerName);
  for (const l of m.leagues) {
    add(l.leagueName);
    // The welcome tile and /home name the top rival from the team character.
    add(l.character?.rival?.manager);
    const r = l.week?.result;
    if (r?.kind === "h2h") add(r.opp_label);
    for (const n of l.week?.managers ?? []) add(n);
    // In the fantasy playoffs a league has no week read, so its managers come from its rosters (#1067).
    for (const n of Object.keys(l.playersByManager ?? {})) add(n);
    for (const sh of l.week?.shifts ?? []) {
      add(sh.manager);
      add(sh.injury?.player);
      for (const n of sh.action_players ?? []) add(n);
    }
    for (const s of l.lookBack?.lineup?.swaps ?? []) {
      add(s.sat.name);
      add(s.started?.name);
    }
    for (const c of l.lookBack?.checked ?? []) add(c.leagueName);
    for (const w of l.waivers ?? []) {
      add(w.add.name);
      add(w.drop?.name);
    }
    for (const c of l.lookBack?.calls ?? []) {
      add(c.player);
      add(c.buyer);
      add(c.leagueName);
    }
    for (const c of l.verdict?.candidates ?? []) {
      add(c.player.name);
      for (const b of c.buyers) {
        add(b.label);
        for (const r of [b.ask?.floor, b.ask?.fair, b.ask?.great]) {
          add(r?.name);
          add(r?.plus?.name);
        }
      }
    }
  }
  return [...names].sort((a, b) => b.length - a.length);
}

/**
 * Every name a Sleeper league member answers to: the handle and the team name. Game Day prints
 * opponents as "Team (handle)" and your own team by its team name (`teamLabel` / `myTeamName`), so
 * both are user-supplied words the copy rules must not police. Incident #629 (2026-12-12): a team
 * name with a "!" tripped the Game Day lint because only handles were exempted (#548 was the brief).
 */
export function leagueUserNames(users: ReadonlyArray<{ display_name?: string | null; metadata?: Record<string, unknown> | null } | null | undefined>): string[] {
  const out = new Set<string>();
  for (const u of users) {
    const handle = u?.display_name?.trim();
    if (handle) out.add(handle);
    const team = u?.metadata?.team_name;
    if (typeof team === "string" && team.trim()) out.add(team.trim());
  }
  return [...out];
}

/**
 * Text with every user-supplied name blanked out, for the copy checks. A name is blanked only as a whole
 * word (no letter or digit touching either end), so a team called "EV" or "Go" never hides our own "EV"
 * or the "go" inside "good" (#632). Longest first (exemptNames sorts), so a name containing another is
 * blanked whole.
 */
export function withoutNames(text: string, names: string[]): string {
  let out = text;
  for (const n of names) {
    if (!n) continue;
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const word = `(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`;
    // A name that is nothing but a word our rules ban ("EV", "Push") reads the same as our own copy, so it is
    // blanked only where the renderers print a name: the label "EV (handle)", "(EV)", "EV's", "vs EV".
    // Anywhere else the word is ours and the lint sees it; a false block is loud, a hidden "EV" is silent.
    const re = new RegExp(isBannedWordName(n) ? `(?<=\\bvs )${word}|(?<=\\()${word}(?=\\))|${word}(?= \\(|'s\\b)` : word, "gu");
    out = out.replace(re, " ");
  }
  return out;
}

/** A name with no letter or digit left once the banned words are taken out ("EV", "PUSH", "Push!"). */
function isBannedWordName(n: string): boolean {
  if (!BANNED.some(([re]) => re.test(n))) return false;
  const rest = BANNED.reduce((t, [re]) => t.replace(new RegExp(re.source, re.flags.replace("g", "") + "g"), ""), n);
  return !/[\p{L}\p{N}]/u.test(rest);
}

/**
 * Names the copy rules never police: the user's own names plus our approved plan vocabulary
 * (PLAN_NAME; a plan name ending in "push" would trip the \bpush rule). Longest first, so a name containing
 * another is blanked whole. Every email lint (weekly brief, welcome, Game Day) reads this one list:
 * on the Dec 12 snapshot the welcome lint flagged "Finders Keepers (Win-now push)" while the brief
 * lint, which already exempted plan names, passed the same words.
 */
export function exemptNames(userNames: Array<string | null | undefined>): string[] {
  return [...new Set([...userNames.map((n) => n?.trim()).filter((n): n is string => !!n), ...Object.values(PLAN_NAME)])].sort((a, b) => b.length - a.length);
}

/** The BANNED findings ("contains ...") in our own words: user names and plan names blanked first. */
export function bannedCopy(texts: string[], userNames: Array<string | null | undefined>): string[] {
  const names = exemptNames(userNames);
  const ours = texts.map((t) => withoutNames(t, names));
  const found = BANNED.filter(([re]) => ours.some((t) => re.test(t))).map(([, what]) => `contains ${what}`);
  // Read before names are blanked: "the The Final Countdown" is our article in front of the user's name.
  if (texts.some((t) => /\bthe The\b/.test(t))) found.push(`contains a doubled article ("the The ..."): a name that starts with The takes no extra "the"`);
  return found;
}

/**
 * Drops final-score pairs the renderers write ("W 174.3-0.0", "Lost 0.0-134.6
 * to X", "Beat X 88.2-0.0", "after a 0.0-121.4 loss", "Scored 0.0, now 14-12"), so a real 0.0 score
 * passes the lint. Only those shapes: a bare "12.0-0.0" elsewhere still blocks.
 */
const SCORE = String.raw`\d+\.\d\s*[-–]\s*\d+\.\d\b`;
const SCORE_PAIRS = [
  new RegExp(String.raw`\b(?:W|L|T|Lost|after a)\s+` + SCORE, "g"),
  new RegExp(String.raw`\b(?:Beat|Tied)\s+[^\n]{1,60}?\s` + SCORE, "g"),
  // A best-ball or points-only week has no opponent: "Scored 0.0, now 14-12" (an empty lineup's real score).
  /\bScored\s+0\.0(?=,)/g,
];
export function withoutScorePairs(text: string): string {
  return SCORE_PAIRS.reduce((t, re) => t.replace(re, " "), text);
}

/**
 * Every sentence (over 40 characters) the reader sees more than once, in
 * full. The lint reports the first; the send repairs them all
 * (lint-policy.ts dropRepeatedSentences).
 */
export function repeatedSentences(body: string, facts?: LeagueFacts): string[] {
  const sentences = body.split(new RegExp(`${SENTENCE_END.source}|\\n`)).map((s) => s.trim()).filter((s) => s.length > 40 && /[.?]$/.test(s));
  const count = (s: string) => sentences.filter((x) => x === s).length;
  return [...new Set(sentences.filter((s, i) => sentences.indexOf(s) !== i && !isSharedPlayoffLine(s) && !(facts && isHonestCrossLeagueRepeat(s, count(s), facts))))];
}

/**
 * The first line that prints a value of zero ("worth 0", "0 points"), or null. A zero that is only part of
 * a number is not one: "15.0 points a game" and "about 0.5" raised three false alarms in one send (#1063, #1065, #1066).
 */
export function zeroValueLine(body: string): string | null {
  return body.match(/[^\n]{0,60}(?:(?<![\d.,])0 (?:value )?(?:points|pts)\b|(?:about|worth) 0\b(?!\.\d))[^\n]{0,20}/)?.[0].trim() ?? null;
}

/** Sentence to the leagues whose own section prints it. */
export type LeagueFacts = Map<string, Set<string>>;

/**
 * A fact can be true in two leagues: "The picks are in place: 5 future 1sts
 * through 2031." on two plan cards, or "At <2% to make the playoffs, Zay
 * Flowers is worth more to them as a trade chip." on two seller lines
 * (2026-12-08 send, incidents #539 to #543). Those are not template
 * repeats, and the repair used to cut the second league's line, so that
 * league lost its plan verdict. A repeat is honest when each copy belongs to
 * a different league's own section and the sentence is a fact (leagueFacts
 * keeps only those). A fact printed twice inside one league, or echoed
 * again by the hero, still counts as a repeat.
 *
 * What a league's own card says about that league (its plan's move, its waiver
 * check, a graded call quoted back) is a fact even with no number in it: the
 * repair cut a second league's "No waiver claim clears the bar" line, and the
 * opening of its quoted call in the plain-text copy (2026-12-22 send, #1064, #1068, #1070).
 */
export function isHonestCrossLeagueRepeat(sentence: string, occurrences: number, facts: LeagueFacts): boolean {
  return (facts.get(sentence)?.size ?? 0) >= occurrences;
}

/**
 * A sentence that states a fact: it carries a number or names a player,
 * manager or league. A line with neither ("Keep playing your best lineup
 * every week.") is filler, and filler printed twice is a template repeat
 * even across leagues (desk1 review, 2026-11-26).
 */
export function isFactSentence(sentence: string, names: string[]): boolean {
  return /\d/.test(sentence) || names.some((n) => n.length >= 3 && sentence.includes(n));
}

export function leagueFacts(m: Pick<TradeDeskModel, "plans"> & { leagues?: TradeDeskModel["leagues"] }, items: DecisionItem[], names: string[]): LeagueFacts {
  const out: LeagueFacts = new Map();
  const add = (league: string, raw: string | null | undefined, own = false) => {
    if (!raw) return;
    for (const s of raw.split(SENTENCE_END).map((x) => x.trim()).filter((x) => x && (own || isFactSentence(x, names)))) {
      const set = out.get(s) ?? new Set<string>();
      set.add(league);
      out.set(s, set);
    }
  };
  for (const item of items) {
    if (!item.league_id) continue;
    for (const raw of itemSentences(item)) add(item.league_id, raw);
    // A claim card's reason and drop lines are its league's own facts too.
    if (item.kind === "claim") for (const raw of [item.reason, item.value_line, item.drop_line]) add(item.league_id, raw);
  }
  for (const e of m.plans?.entries ?? []) {
    const c = e.card;
    for (const raw of [c.means, c.ranks, c.definitionLine, c.lineupNote]) add(e.leagueId, raw);
    for (const raw of [c.verdictLine, c.statLine, c.move.text, c.rootLine]) add(e.leagueId, raw, true);
  }
  for (const x of m.plans?.middles ?? []) for (const raw of [x.line, x.slots]) add(x.leagueId, raw, true);
  for (const e of m.plans?.seasons ?? []) {
    const c = e.card;
    // The email prints the move after a bold "Move." or "Hold.", so its first sentence starts with a capital.
    const move = c.move.text.replace(/^(Move|Hold): /, "").replace(/^./, (x) => x.toUpperCase());
    for (const raw of [c.means, c.standing, c.path, c.rooms, move]) add(e.leagueId, raw, true);
  }
  // A graded call prints in quotation marks, so its first sentence carries the opening one.
  for (const l of m.leagues ?? []) for (const c of l.lookBack?.checked ?? []) for (const raw of [`"${c.quote}"`, c.did, c.why]) add(l.leagueId, raw, true);
  return out;
}

const PLACEHOLDER_ADDRESS = /\[mailing address|\(mailing address\)/i;

/**
 * A league name ending in "." ("777.", "12 Man.") with a mark straight after it: "No claim in 777.: checked"
 * (design-qa on #739), "the claim in 777.?" (#829). And never mid-sentence before "bench" (#828: "your
 * 12 Man. bench" reads as a sentence end on a phone). `beforeMark` (voice/end-sentence.ts) is the fix.
 */
export function leagueNameMarkFindings(leagueNames: string[], texts: string[]): string[] {
  const out: string[] = [];
  for (const name of leagueNames) {
    const n = name.trim();
    if (!n.endsWith(".")) continue;
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`[^\\n]{0,40}${esc}(?:[:?]| bench\\b)[^\\n]{0,20}`);
    const hit = texts.map((t) => t.match(re)).find(Boolean);
    if (hit) out.push(`a mark or "bench" after a league name ending in ".": "${hit[0]}"`);
  }
  return out;
}

export function lintTradeDesk(args: {
  model: TradeDeskModel;
  html: string;
  text: string;
  subject: string;
  /** nfl_state.week at send time. */
  nflWeek: number;
  /** Every league id the user is in (from Sleeper), to catch silent drops. */
  expectedLeagueIds: string[];
  unsubscribeUrl: string;
  mailingAddress: string;
  /** Sentences each league prints in its own section (leagueFacts), so a fact true in two leagues is not a repeat. */
  facts?: LeagueFacts;
}): string[] {
  const f: string[] = [];
  const m = args.model;
  const body = visibleText(args.html);

  if (m.ownerName.includes("@")) f.push("greeting contains \"@\"");
  if (m.aheadWeek !== m.resultsWeek + 1) f.push("ahead week is not results week + 1");
  if (m.resultsWeek !== args.nflWeek && m.resultsWeek !== args.nflWeek - 1) {
    f.push(`results week ${m.resultsWeek} disagrees with nfl_state week ${args.nflWeek}`);
  }

  f.push(...approvedSections(m, body));
  f.push(...buttonContrast(args.html));

  for (const c of m.cards) {
    if (!c.verdict.trade_window.open) f.push(`trade card in ${c.leagueName}, whose trade window is closed`);
    if (!c.buyer) f.push(`trade card in ${c.leagueName} has no buyer`);
    // #612: never ask a buyer for the seller's own pick (they gain when the seller loses).
    const a = c.buyer?.ask;
    for (const r of a ? [a.floor, a.fair, a.great].flatMap((x) => (x ? [x, ...(x.plus ? [x.plus] : [])] : [])) : []) {
      if (r.kind === "pick" && r.from === c.verdict.roster_id) {
        console.error("[trade-desk:own-pick-ask]", c.leagueName, r.name);
        f.push(`trade card in ${c.leagueName} asks ${c.buyer.label} for your own ${r.name}`);
      }
    }
  }
  const ids = m.cards.map((c) => c.leagueId);
  if (new Set(ids).size !== ids.length) f.push("a league has two trade cards");
  // Each decision once: a card title appears exactly as often as cards carry it.
  const titles = m.cards.map(cardTitle);
  for (const t of new Set(titles)) {
    const want = titles.filter((x) => x === t).length;
    const seen = body.split(t).length - 1;
    if (seen !== want) f.push(`card title "${t}" appears ${seen} times`);
  }

  // Zero / NaN / out-of-range probability checks on what a reader sees.
  if (/\bNaN\b|undefined|\bnull\b/.test(body)) f.push("NaN, undefined or null rendered");
  // A real final score can be 0.0 (an abandoned or empty lineup: "Lost
  // 0.0-134.6"), so score pairs are exempt; any other 0.0 is a missing value.
  // Before this exemption one abandoned roster blocked the whole Tuesday
  // send (scenario matrix, 2026-11-29).
  if (/\b0\.0\b/.test(withoutScorePairs(body))) f.push("\"0.0\" rendered");
  // The plan names are our own approved vocabulary (the win-now one would trip the \bpush rule), blanked like a user's names.
  const names = exemptNames(userSuppliedNames(m));
  const ours = withoutNames(body, names);
  if (/(^|[^\d.<>])(0|100)%/.test(ours)) f.push("a 0% or 100% probability (use <2% / >98%)");
  // Quote the line, so a blocked send names it (2026-12-02: "a zero value line" alone could not be traced).
  const zero = zeroValueLine(body);
  if (zero) f.push(`a zero value line: "${zero}"`);
  // OR18 (#316): the look-back grades only final scores and says "games", so neither phrase ever reaches a reader.
  const notFinal = body.match(/[^\n]{0,40}\b(?:not final|final games)\b[^\n]{0,20}/i);
  if (notFinal) f.push(`look-back on unfinished scores: "${notFinal[0].trim()}"`);

  // Same sentence twice, analyst lines included: each card's analysts must
  // cite that league's own facts (desk1 review, 2026-11-26).
  // The hidden preheader repeats the subject on purpose; a league name ending in "." ("12 Man.") made it a full sentence that matched the hero.
  const dup = repeatedSentences(visibleText(withoutHiddenPreheader(args.html)), args.facts)[0];
  if (dup) f.push(`sentence rendered twice: "${dup.slice(0, 80)}"`);

  const rendered = new Set(m.leagues.map((l) => l.leagueId));
  for (const id of args.expectedLeagueIds) if (!rendered.has(id)) f.push(`league ${id} is neither rendered nor explained`);
  const bodyKey = nameKey(body);
  for (const l of m.leagues) if (!bodyKey.includes(nameKey(l.leagueName))) f.push(`league "${l.leagueName}" missing from the body`);

  f.push(...bannedCopy([body, args.text, args.subject], names));
  f.push(...leagueNameMarkFindings(m.leagues.map((l) => l.leagueName), [body, args.text, args.subject]));

  if (Buffer.byteLength(args.html, "utf8") > MAX_HTML_BYTES) f.push(`HTML is ${Math.round(Buffer.byteLength(args.html, "utf8") / 1024)} KB (limit 95)`);
  if (!args.text.trim()) f.push("missing plain-text part");
  if (!args.unsubscribeUrl || !args.html.includes(args.unsubscribeUrl.replace(/&/g, "&amp;")) && !args.html.includes(args.unsubscribeUrl)) f.push("missing unsubscribe link");
  if (!args.mailingAddress || !body.includes(args.mailingAddress)) f.push("missing postal address");
  else if (PLACEHOLDER_ADDRESS.test(args.mailingAddress)) f.push("postal address is a placeholder (no address found in the environment)");
  if (args.subject !== deskSubject(m)) f.push("subject does not match the first card");
  if (BANNED_SUBJECT_LEAD.test(args.subject.trim())) f.push("subject leads with the product name instead of the decision");
  const lead = subjectLeadStakesFinding(m, args.subject);
  if (lead) f.push(lead);
  // #983: a free agent counted as the reader's player, or a veteran called a stash, holds the send.
  for (const c of m.claims ?? []) f.push(...waiverWordingFindings(c.reason, [c.add]));
  for (const h of m.claimHolds ?? []) f.push(...waiverWordingFindings(h.line, [h.add, ...(h.alsoAdds ?? [])]));
  return f;
}

/**
 * Detection for #977: the subject names a league with less at stake while another league plays a live
 * playoff game, and names none of the live ones. WARN (lint-policy.ts): the send goes out and the count
 * lands in the cron's lint_reasons under this tag.
 */
export function subjectLeadStakesFinding(m: Pick<TradeDeskModel, "leagues">, subject: string): string | null {
  const tier = (l: TradeDeskModel["leagues"][number]) => stakesTier(l.playoff?.status ? { kind: l.playoff.status.kind, final: l.playoff.status.final } : null);
  const top = Math.max(0, ...m.leagues.map(tier));
  if (top < LIVE_PLAYOFF_TIER) return null;
  const named = m.leagues.filter((l) => l.leagueName.trim() && subject.includes(l.leagueName.trim()));
  // A results recap that names no league hides the live game as surely as naming the wrong league does.
  if (!named.length && /^Week \d+ is in\b/.test(subject)) return "[brief:lead-stakes] subject recaps last week while a playoff game is live this week";
  if (!named.length || named.some((l) => tier(l) >= top)) return null;
  return `[brief:lead-stakes] subject names ${named[0].leagueName.trim()} while a playoff game is live elsewhere`;
}

/** Subjects lead with the decision or the hook (Isaiah, 2026-11-26). */
export const BANNED_SUBJECT_LEAD = /^(weekly brief|brief|dynasty general)\b/i;

/**
 * The same copy rules over the shared decision items (BUILD_SPEC: the lint
 * runs once on the items, then once more on the email), so /home inherits
 * every rule the email follows.
 */
export function lintDecisionItems(items: DecisionItem[], names: string[]): string[] {
  const f: string[] = [];
  const ids = items.map((i) => i.id);
  if (new Set(ids).size !== ids.length) f.push("two decision items share an id");
  const sentences: string[] = [];
  const exempt = exemptNames(names);
  for (const item of items) {
    for (const raw of itemSentences(item)) {
      const ours = withoutNames(raw, exempt);
      for (const c of bannedCopy([raw], names)) f.push(`item ${item.id} ${c}`);
      if (/\bNaN\b|undefined|\bnull\b/.test(raw)) f.push(`item ${item.id} renders NaN, undefined or null`);
      if (/(^|[^\d.<>])(0|100)%/.test(ours)) f.push(`item ${item.id} has a 0% or 100% probability`);
      // The repeat rule is for the email; app-only items (e.g. two leagues past
      // the same deadline) may honestly share a sentence.
      if (item.delivery.emailed) sentences.push(...raw.split(SENTENCE_END).map((x) => x.trim()).filter((x) => x.length > 40 && /[.?]$/.test(x)));
    }
  }
  // A fact true in two leagues is not a repeat (isHonestCrossLeagueRepeat).
  const facts = leagueFacts({ plans: null }, items.filter((i) => i.delivery.emailed), names);
  const count = (s: string) => sentences.filter((x) => x === s).length;
  const dup = sentences.find((x, i) => sentences.indexOf(x) !== i && !isSharedPlayoffLine(x) && !isHonestCrossLeagueRepeat(x, count(x), facts));
  if (dup) f.push(`item sentence repeated: "${dup.slice(0, 80)}"`);
  return [...new Set(f)];
}

/**
 * Approved-section check (Isaiah, 2026-12-01: "I just got sent what looks
 * like the pre-feedback version"). Each section he signed off on must be in
 * the rendered body whenever its data exists, so a preview or a send that
 * drops one fails here instead of in his inbox.
 */
export function approvedSections(m: TradeDeskModel, body: string): string[] {
  const f: string[] = [];
  const has = (t: string) => body.toLowerCase().includes(t.toLowerCase());
  // A built look-back that the render drops (the "pre-feedback version" miss, 2026-12-01).
  // That a look-back gets built at all is checked on the real snapshot in evals/look-back.test.ts.
  if (hasLookBack(m)) {
    if (!has(`Week ${m.resultsWeek}, checked`)) f.push(`approved section missing: "Week ${m.resultsWeek}, checked"`);
    // "Lineups in hindsight" and "Checked waivers" were removed by Isaiah (2026-12-07): they must not come back unnoticed.
    if (has("Lineups in hindsight")) f.push(`removed section is back: "Lineups in hindsight"`);
  }
  if (has("Checked waivers")) f.push(`removed section is back: "Checked waivers"`);
  for (const c of m.claims ?? []) {
    if (!has("Worth claiming")) f.push(`approved section missing: "Worth claiming"`);
    else if (!has(`Add ${c.add.name}`)) f.push(`waiver claim for ${c.add.name} is in the model but not in the email`);
  }
  // Playoff weeks lead with the bracket (design-qa PR #241); the claims still render below.
  const playoffLead = m.cards.length === 0 && m.leagues.some((l) => l.playoff);
  if ((m.claims ?? []).length && !playoffLead && !/claim/i.test(heroHeadline(m))) f.push("hero does not count the waiver claims");
  return [...new Set(f)];
}

/**
 * Button legibility (Isaiah, 2026-12-01: "styling issue on the buttons causes
 * them to be illegible"). Gmail dropped the `background:` shorthand, so the
 * dark button fill vanished and white text sat on a white card. Every link
 * with light text must carry its own `background-color` (Gmail keeps the
 * longhand), the shorthand is banned, and the text must clear WCAG AA (4.5:1)
 * against that fill. Also fails a button with no visible label.
 */
export function buttonContrast(html: string): string[] {
  const f: string[] = [];
  if (/[;"\s]background:/i.test(html)) f.push("uses the background: shorthand, which Gmail strips (use background-color)");
  const re = /<a\b[^>]*style="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (let x = re.exec(html); x; x = re.exec(html)) {
    const style = x[1];
    const fg = /(?:^|;)\s*color:\s*(#[0-9a-f]{3,6})/i.exec(style)?.[1];
    const bg = /background-color:\s*(#[0-9a-f]{3,6})/i.exec(style)?.[1];
    if (!fg || luminance(fg) < 0.5) continue; // dark text reads on the white card
    const label = x[2].replace(/<[^>]+>/g, "").replace(/&[a-z]+;/gi, "x").trim();
    if (!label) f.push("a button has no visible label");
    if (!bg) f.push(`button "${label.slice(0, 40)}" has light text but no background-color of its own`);
    else if (contrast(fg, bg) < 4.5) f.push(`button "${label.slice(0, 40)}" text contrast ${contrast(fg, bg).toFixed(1)}:1 is under 4.5:1`);
  }
  return [...new Set(f)];
}
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const ch = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
