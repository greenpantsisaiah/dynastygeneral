/**
 * Welcome brief: the first email a homepage signup gets, right after the
 * signup (coordinator, 2026-11-28; Isaiah's core principles 2026-11-27:
 * characterize each team, then call the first decision).
 *
 * It is a teaser for /home, built from the same pieces /home renders:
 * - the team tiles (`teamTile` over `buildLeagueCharacter`), one row per team,
 * - the first call (`buildDecisionItems`, the same items and sentences /home
 *   and the Tuesday brief use), linked to that item on /home.
 * No sentence about a decision is written here; this file only lays out
 * what the shared builders already said.
 *
 * Compliance: every send carries a working unsubscribe link and the
 * mailing address (CAN-SPAM); `lintWelcomeBrief` fails without them.
 * Sending is gated by its own approved version (welcome-send.ts), so a new
 * template reaches users only after Isaiah approves that exact version.
 */

import { valuesCreditHtml, VALUES_CREDIT_PLAIN } from "@/lib/attribution/values-credit";
import type { DeskLeague } from "@/lib/email/trade-desk/model";
import { VOICE_COLOR, VOICE_NAME } from "@/lib/email/trade-desk/model";
import { esc, ordinal } from "@/lib/email/trade-desk/render";
import { bannedCopy, userSuppliedNames, visibleText } from "@/lib/email/trade-desk/lint";
import { decisionItemHref, type DecisionItem, type LeagueCallItem, type TradeItem } from "@/lib/decisions/items";
import { teamTile, type TeamTile } from "@/lib/decisions/character";
import { founderProCheckoutHref, founderProPitch } from "@/lib/billing/founder-pro-pitch";
import { FOUNDER_REPLY } from "@/lib/voice/reply-ask";
import { countNoun } from "@/lib/voice/count-noun";
import type { LineupDesk } from "@/lib/email/game-day/panel";
import { lineupPageHref } from "@/lib/email/game-day/links";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { tagEmailLinks } from "@/lib/email/link-source";

/** Bump on ANY change to the rendered email (a new version reaches signups 12h after its Hold preview; src/lib/email/holds.ts). */
// The Founder Pro line is part of the render, so the day the offer opens the
// version changes and the new email gets its own Hold preview first.
export const WELCOME_BRIEF_TEMPLATE_VERSION = `2026-12-18.welcome11${founderProOpen() ? ".fp" : ""}`;

/** Team rows shown before "and N more on your home". */
export const WELCOME_TEAMS_SHOWN = 6;

const C = {
  bg: "#EFEBE3", card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4",
  amber: "#B8730B", amberBg: "#FFF3DB", green: "#1D7447", red: "#AE3823", night: "#15181D", gold: "#F2A93B",
  track: "#ECE6DA",
};
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";

export type FirstCall = TradeItem | LeagueCallItem;

/**
 * The decision the email leads with: the top trade worth trying, else a
 * league call that asks for something this week, else the first league call.
 * Same ordering /home uses (items arrive priority-ordered from the builder).
 */
export function pickFirstCall(items: DecisionItem[]): FirstCall | null {
  const trades = items.filter((i): i is TradeItem => i.kind === "trade");
  if (trades.length) return [...trades].sort((a, b) => b.priority - a.priority)[0];
  const calls = items.filter((i): i is LeagueCallItem => i.kind === "league_call");
  return calls.find((c) => c.actionable) ?? [...calls].sort((a, b) => b.priority - a.priority)[0] ?? null;
}

/** Team tiles, best chance to win the league first (the /home order). */
export function welcomeTiles(leagues: DeskLeague[]): TeamTile[] {
  return leagues
    .flatMap((l) => {
      const t = l.character ? teamTile(l.leagueId, l.leagueName, l.character) : null;
      return t ? [t] : [];
    })
    .sort((a, b) => b.order - a.order);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const room = (r: { position: string; rank: number; total: number }) => `${r.position}, ${ordinal(r.rank)} of ${r.total}`;

/**
 * The rooms line under a tile adds only the rooms its note does not already
 * name (`TeamTile.noteRooms`). Europa read "Best WR room in the league, thin
 * at RB (9th of 10)" and then "Strongest WR, 1st of 10. Thinnest RB, 9th of 10."
 */
export function roomsNotInNote(t: TeamTile): { best: TeamTile["best"]; thinnest: TeamTile["thinnest"] } {
  const inNote = t.note ? t.noteRooms : undefined;
  return { best: inNote?.best ? null : t.best, thinnest: inNote?.thinnest ? null : t.thinnest };
}

/** One plain line about the top rival, the same facts the /home tile shows. */
export function rivalSentence(t: TeamTile): string | null {
  const r = t.rival;
  if (!r) return null;
  const gb = r.gamesBack;
  const gap = gb === 0 ? "level on record" : gb > 0 ? `${fmtGames(gb)} back of them` : `${fmtGames(-gb)} up on them`;
  const race =
    r.race === "level"
      ? `you are level in the title race at ${r.myTitleLabel} each`
      : r.race === "lead"
        ? `you lead the title race ${r.myTitleLabel} to ${r.titleLabel}`
        : `they lead the title race ${r.titleLabel} to your ${r.myTitleLabel}`;
  return `Top rival: ${r.manager} (${r.record}). You are ${r.myRecord}, ${gap}; ${race}.`;
}
function fmtGames(g: number): string {
  const s = Number.isInteger(g) ? String(g) : g.toFixed(1);
  return `${s} ${g === 1 ? "game" : "games"}`;
}

/**
 * The subject leads with a named move (a trade to try) or, when there is
 * none, the most interesting fact: your best title shot. Never a bare stance
 * label ("Keep going" was the welcome4 subject; Isaiah's voice rule bans
 * non-advice leads). `lintWelcomeBrief` fails a subject carrying a stance.
 */
export function welcomeSubject(tiles: TeamTile[], first: FirstCall | null, leagueCount: number, lineups: LineupDesk | null = null): string {
  const n = Math.max(tiles.length, leagueCount);
  if (n === 0) return "Connect your Sleeper leagues to get your first read";
  const stand = whereYourTeamsStand(n);
  // A lineup change locks this weekend, before any trade card's clock: it leads (the number first).
  if (first?.kind !== "trade" && lineups?.count && lineups.first) {
    const move = lineups.first.replace(/\.$/, "");
    return `${countNoun(lineups.count, "lineup change")} this week. First: ${move.charAt(0).toLowerCase()}${move.slice(1)}`;
  }
  if (first?.kind === "trade") {
    // Clock and place up front so a phone shows them (design-qa #249 F3, #250):
    // "First move by Thu 11:30 AM CT in Europa: offer Jaylen Warren to ladovina11".
    const move = first.title.split(", ")[0].replace(/\.$/, "");
    const clock = first.deadline_label?.startsWith("Trade before ")
      ? ` by ${first.deadline_label.slice("Trade before ".length).replace(/^(\w{3}) \w{3} \d{1,2}, /, "$1 ")}`
      : "";
    const where = first.league_name ? ` in ${first.league_name}` : "";
    return `First move${clock}${where}: ${move.charAt(0).toLowerCase()}${move.slice(1)}`;
  }
  const best = tiles.find((t) => t.title && t.title.pct >= 0.02);
  if (best?.title) {
    const record = best.rival?.myRecord ? `${best.rival.myRecord} and ` : "";
    // Lead with the number; one team is not a "best" shot (design-qa #249).
    // A league name that already ends a sentence ("777.") gets no extra period.
    const end = /[.!?]$/.test(best.leagueName) ? "" : ".";
    return `${n === 1 ? "" : "Your best shot: "}${record}${best.title.label} to win ${best.leagueName}${end} ${stand}`;
  }
  // No real title shot anywhere: the playoff chance is the next fact.
  const alive = tiles.find((t) => t.playoff && t.playoff.pct >= 0.02);
  if (alive?.playoff) {
    const record = alive.rival?.myRecord ? `${alive.rival.myRecord} and ` : "";
    const end = /[.!?]$/.test(alive.leagueName) ? "" : ".";
    return `${n === 1 ? "" : "Your best shot: "}${record}${alive.playoff.label} to make the playoffs in ${alive.leagueName}${end} ${stand}`;
  }
  // Out of the race everywhere: the best room is still a fact worth leading with.
  const room = tiles.find((t) => t.best);
  if (room?.best) {
    const r = room.best;
    const at = r.rank === 1 ? `Best ${r.position} room` : `${ordinal(r.rank)} of ${r.total} at ${r.position}`;
    return `${at} in ${room.leagueName}${/[.!?]$/.test(room.leagueName) ? "" : "."} ${stand}`;
  }
  return stand;
}

/** "Where your team stands" / "Where your 8 teams stand". */
export function whereYourTeamsStand(n: number): string {
  return n === 1 ? "Where your team stands" : `Where your ${n} teams stand`;
}

/** Stance labels are verdicts without a fact; they never lead a subject. */
export const SUBJECT_BANNED_STANCES = ["Keep going", "Lean keep", "Lean sell", "Sell now", "Split", "Nothing to trade"];

export interface WelcomeBriefArgs {
  ownerName: string;
  leagues: DeskLeague[];
  items: DecisionItem[];
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  /** Preview: list lint failures at the top instead of hiding them. */
  preview?: boolean;
  /** Founder Pro on sale (`founderProOpen()`): add the C-028 line under the founder note. */
  founderPro?: boolean;
  /**
   * This week's lineup desk (`loadLineupDesk`, the read /home and the Game
   * Day email print). Each team's call goes under its tile; null outside the
   * regular season or when the read failed (the email still sends).
   */
  lineups?: LineupDesk | null;
  /** Sleeper username, for the lineup page link (`lineupPageHref`). */
  username?: string;
}

/** One team's lineup call this week, as /home's lineup card prints it beside the league's button. */
export interface WeekCall {
  verb: "Fix" | "Check" | "Set";
  when: string;
  verdict: string;
  /** Why each change, one plain fact per move (the Game Day email's reason). Changes only. */
  why?: string[];
}

/** Per league, this week's lineup call: changes and checks first, then "nothing to change" verdicts. */
export function weekCalls(desk: LineupDesk | null | undefined): Map<string, WeekCall> {
  const out = new Map<string, WeekCall>();
  for (const r of desk?.rows ?? []) out.set(r.leagueId, { verb: r.verb, when: r.when, verdict: r.verdict, why: r.verb === "Fix" ? desk?.whys?.[r.leagueId] : undefined });
  for (const r of desk?.settledRows ?? []) if (!out.has(r.leagueId)) out.set(r.leagueId, { verb: r.verb, when: r.when, verdict: r.verdict });
  return out;
}

/**
 * The tiles the email shows: every team with a lineup change or check this
 * week (a call a reader misses because it sat under "and 2 more" is the worst
 * miss this email can make), then the best title shots up to WELCOME_TEAMS_SHOWN,
 * in the /home order.
 */
export function shownTiles(tiles: TeamTile[], calls: Map<string, WeekCall>): TeamTile[] {
  const must = tiles.filter((t) => { const v = calls.get(t.leagueId)?.verb; return v === "Fix" || v === "Check"; });
  const rest = tiles.filter((t) => !must.includes(t));
  const pick = new Set([...must, ...rest.slice(0, Math.max(0, WELCOME_TEAMS_SHOWN - must.length))]);
  return tiles.filter((t) => pick.has(t));
}

export interface ComposedWelcome {
  subject: string;
  html: string;
  text: string;
  lint: string[];
  tiles: TeamTile[];
  firstCall: FirstCall | null;
}

// ---------- kit ----------
const kicker = (t: string, color = C.mute) =>
  `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${color};">${t}</div>`;
const h = (t: string, size = 22, mt = 8) =>
  `<h2 style="margin:${mt}px 0 0;font-family:${SERIF};font-size:${size}px;line-height:1.25;font-weight:700;color:${C.ink};">${t}</h2>`;
const p = (t: string, size = 14, color = C.ink2, mt = 8) =>
  `<p style="margin:${mt}px 0 0;font-family:${SANS};font-size:${size}px;line-height:1.55;color:${color};">${t}</p>`;
const card = (inner: string, border?: string) =>
  `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.card};border-radius:10px;${border ? `border-top:4px solid ${border};` : ""}"><tr><td style="padding:20px 18px;">${inner}</td></tr></table></td></tr>`;
const button = (t: string, href: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.ink}" style="background-color:${C.ink};border-radius:6px;"><a href="${esc(href)}" style="display:inline-block;padding:11px 16px;font-family:${SANS};font-size:13px;font-weight:600;color:#ffffff;background-color:${C.ink};border-radius:6px;text-decoration:none;">${t}</a></td></tr></table>`;
const chip = (t: string) =>
  `<span style="display:inline-block;font-family:${SANS};font-size:11px;font-weight:600;line-height:1;padding:5px 8px;border-radius:999px;color:${C.amber};background-color:${C.amberBg};white-space:nowrap;">${esc(t)}</span>`;

/** A labeled percentage with a bar (the /home OddsMeter, email-safe). */
function meter(label: string, o: { pct: number; label: string } | null, color: string): string {
  if (!o) return `${kicker(label)}<div style="font:13px ${SANS};color:${C.mute};margin-top:4px;">No odds yet</div>`;
  const w = Math.max(3, Math.min(100, Math.round(o.pct * 100)));
  return `${kicker(label)}<div style="font:700 22px ${SERIF};color:${C.ink};margin-top:2px;">${esc(o.label)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;"><tr><td style="background-color:${C.track};border-radius:3px;font-size:0;line-height:0;"><div style="width:${w}%;height:6px;border-radius:3px;background-color:${color};font-size:0;line-height:0;">&nbsp;</div></td></tr></table>`;
}

/**
 * The odds row. In a playoff week the tile is a bracket read (#324): playoff
 * odds are gone and title odds exist only on the title path, so the row shows
 * the title meter alone, or nothing, and the sentence and game line say
 * where the team sits. Otherwise both meters, as on /home.
 */
function metersHtml(t: TeamTile): string {
  if (t.inBracket) {
    if (!t.title) return "";
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;table-layout:fixed;"><tr><td width="50%" valign="top" style="padding-right:10px;">${meter("Win the league", t.title, C.gold)}</td><td width="50%"></td></tr></table>`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;table-layout:fixed;"><tr><td width="50%" valign="top" style="padding-right:10px;">${meter("Playoffs", t.playoff, C.green)}</td><td width="50%" valign="top" style="padding-left:10px;">${meter("Win the league", t.title, C.gold)}</td></tr></table>`;
}

/**
 * The label over a team's call. A change already names its deadline in the
 * sentence, so the label does not repeat it; a check names when the lineup
 * locks, which the sentence does not; "nothing to change" carries no clock.
 */
export function weekCallLabel(c: WeekCall): string {
  if (c.verb === "Fix") return "This week · change";
  if (c.verb === "Check") return `This week · check${/^locks /.test(c.when) ? ` · ${c.when} CT` : ""}`;
  return "This week";
}

function callLine(c: WeekCall | undefined): string {
  if (!c) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;background-color:${c.verb === "Fix" ? C.amberBg : "#F6F3EC"};border-radius:8px;"><tr><td style="padding:10px 12px;">${kicker(esc(weekCallLabel(c)), c.verb === "Fix" ? C.amber : C.mute)}<div style="margin-top:4px;font:${c.verb === "Fix" ? 600 : 400} 14px/1.5 ${SANS};color:${C.ink};">${esc(c.verdict)}</div>${c.why?.length ? `<div style="margin-top:4px;font:13px/1.5 ${SANS};color:${C.ink2};">${esc(c.why.join(" "))}</div>` : ""}</td></tr></table>`;
}

function tileHtml(t: TeamTile, first: boolean, call?: WeekCall): string {
  const { best, thinnest } = roomsNotInNote(t);
  const rooms = [best ? `<b style="color:${C.ink};">Strongest</b> ${esc(room(best))}` : null, thinnest ? `<b style="color:${C.ink};">Thinnest</b> ${esc(room(thinnest))}` : null]
    .filter(Boolean)
    .join(` <span style="color:${C.mute};">·</span> `);
  const rival = rivalSentence(t);
  return `<tr><td style="padding:${first ? 4 : 16}px 0 16px;${first ? "" : `border-top:1px solid ${C.rule};`}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top" style="font:600 15px/1.3 ${SANS};color:${C.ink};">${esc(t.leagueName)}</td><td valign="top" align="right">${t.chip ? chip(t.chip) : ""}</td></tr></table>
${t.note ? p(esc(t.note), 13, C.ink2, 4) : ""}
${t.game ? p(esc(t.game), 13, C.ink, 8) : ""}${callLine(call)}${metersHtml(t)}
${rooms ? p(rooms, 13, C.ink2, 10) : ""}${rival ? p(esc(rival), 13, C.ink2, 6) : ""}
</td></tr>`;
}

function callHtml(c: FirstCall, appUrl: string): string {
  const voices = c.voices
    .map((x) => `<tr><td valign="top" width="26" style="padding:8px 10px 8px 0;"><div style="width:22px;height:22px;border-radius:11px;background-color:${VOICE_COLOR[x.voice]};color:#fff;font:700 10px/22px ${SANS};text-align:center;">${VOICE_NAME[x.voice][0]}</div></td><td style="padding:8px 0;border-top:1px solid ${C.rule};font-family:${SANS};font-size:13px;line-height:1.5;color:${C.ink2};"><b style="color:${C.ink};">${esc(VOICE_NAME[x.voice])} · ${esc(x.stance_label)}.</b> ${esc(x.line)}</td></tr>`)
    .join("");
  const body =
    c.kind === "trade"
      ? `${kicker(`${esc(c.league_name ?? "")}${c.deadline_label ? ` · ${esc(c.deadline_label)}` : ""}`, C.amber)}${h(esc(c.title), 21, 8)}`
      : `${kicker(`${esc(c.league_name ?? "")} · ${esc(c.context)}`, C.amber)}${h(esc(c.title), 21, 8)}${p(esc(c.reason), 14)}`;
  const verdict =
    c.kind === "trade"
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;background-color:${C.amberBg};border-radius:8px;"><tr><td style="padding:12px 14px;font:14px/1.5 ${SANS};color:${C.ink};">${esc(c.verdict)}</td></tr></table>`
      : "";
  return card(
    `${kicker("Your first call", C.amber)}<div style="margin-top:10px;">${body}</div>
${voices ? `<div style="margin-top:14px;">${kicker("Where the three analysts land")}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">${voices}</table>` : ""}
${verdict}
<div style="margin-top:16px;">${button(c.kind === "trade" ? "Open this trade on your home" : "Open this call on your home", decisionItemHref(appUrl, c.id))}</div>`,
    C.amber,
  );
}

const METHOD =
  "Playoff and league-winning chances come from simulated seasons of each league built from this season's scores. They are model estimates with no graded track record yet. Rooms rank each position's starters plus one backup by player value against every team in the league.";
const WHY = "You get this because you signed up for the Dynasty General weekly brief at dynastygeneral.app.";
/**
 * The hero's promise, built from what the email holds: rooms, a rival or a
 * playoff game are named only when a shown tile has one, and the first call
 * only when there is one (design-qa on #734: a playoff-week signup was
 * promised rooms, a rival and a first call that never came).
 */
function introLine(n: number, shown: TeamTile[], hasCall: boolean, hasLineups = false): string {
  const one = n === 1;
  const parts = [`${one ? "Your team's" : "Each team's"} record and title chances`];
  const best = shown.some((t) => t.best);
  const thin = shown.some((t) => t.thinnest);
  if (best || thin) parts.push(best && thin ? "its best and thinnest rooms" : best ? "its best room" : "its thinnest room");
  if (shown.some((t) => rivalSentence(t))) parts.push("the rival to watch");
  // t.game is a bracket line (a game, a bye or a consolation game), so name the bracket, never "playoff game" (design-qa on #832).
  if (shown.some((t) => t.game)) parts.push(one ? "where it sits in this week's playoffs" : "where each sits in this week's playoffs");
  const list = parts.length > 2 ? `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}` : parts.join(" and ");
  return [`${list}.`, hasLineups ? (one ? "Under your team: this week's lineup call." : "Under each team with a lineup decision: this week's call.") : null, hasCall ? "Then the first call worth making." : null, one ? "The full read, with the three analysts, is on your home page." : "The full read, with every league and the three analysts, is on your home page."]
    .filter(Boolean)
    .join(" ");
}

/** In a playoff week trades are closed, so the brief's promise is the next move, not a trade (design-qa on #734). */
const briefLine = (shown: TeamTile[]) =>
  shown.length > 0 && shown.every((t) => t.inBracket)
    ? shown.some((t) => t.game)
      ? "The weekly brief arrives every Tuesday with your playoff games and what to do next in each league."
      : "The weekly brief arrives every Tuesday with what to do next in each league."
    : "The weekly brief arrives every Tuesday during the season with the trades worth trying.";

/** In the regular season, the Saturday Game Day email is the next thing that lands (it carries the lineup calls above). */
const gameDayLine = "The Game Day email lands Saturday morning with that weekend's lineup calls.";

export function composeWelcomeBrief(a: WelcomeBriefArgs): ComposedWelcome {
  const tiles = welcomeTiles(a.leagues);
  const firstCall = pickFirstCall(a.items);
  const subject = welcomeSubject(tiles, firstCall, a.leagues.length, a.lineups ?? null);
  const home = `${a.appUrl.replace(/\/$/, "")}/home`;
  const calls = weekCalls(a.lineups);
  const shown = shownTiles(tiles, calls);
  const hidden = tiles.filter((t) => !shown.includes(t));
  const more = hidden.length;
  const changes = a.lineups?.count ?? 0;
  const missing = a.leagues.filter((l) => !tiles.some((t) => t.leagueId === l.leagueId));
  const n = a.leagues.length;

  const headline =
    n === 0
      ? "No Sleeper leagues found yet"
      : changes > 0
        ? `${countNoun(changes, "lineup change")} to make this week`
        : a.lineups
          ? "No lineup changes this week"
          : whereYourTeamsStand(n);
  const sub = n === 0 ? "Join or connect a Sleeper league and the first read lands on your home page." : introLine(n, shown, !!firstCall, calls.size > 0);
  // The button opens what it names (design-qa on #832, OR31): one change opens that league's lineup page.
  const fixLeagues = [...calls].filter(([, c]) => c.verb === "Fix").map(([id]) => id);
  const heroCta = n === 0 ? "Connect Sleeper" : changes === 1 ? "Open this lineup" : changes > 1 ? `See your ${changes} lineup changes` : "Open your home";
  const heroHref =
    n === 0 ? `${a.appUrl.replace(/\/$/, "")}/connect` : changes === 1 && fixLeagues.length === 1 && a.username ? lineupPageHref(a.appUrl.replace(/\/$/, ""), fixLeagues[0], a.username) : home;

  // ---------- HTML ----------
  const hero = card(`${kicker([a.ownerName, "Welcome"].filter(Boolean).map(esc).join(" · "))}
${h(esc(headline), 27)}
${p(esc(sub), 15)}
<div style="margin-top:14px;">${button(heroCta, heroHref)}</div>`, C.gold);
  const teams = shown.length
    ? card(`${kicker(shown.length === 1 ? "Your team" : "Your teams · best chance to win first")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${shown.map((t, i) => tileHtml(t, i === 0, calls.get(t.leagueId))).join("")}</table>
${more > 0 ? p(`<a href="${esc(home)}" style="color:${C.amber};font-weight:600;text-decoration:none;">${esc(`And ${plural(more, "more team")} on your home`)} &rarr;</a> <span style="color:${C.mute};">${esc(hidden.map((t) => t.leagueName).join(", "))}</span>`, 13, C.ink2, 4) : ""}${missing.length ? p(esc(`No read yet for ${missing.map((l) => l.leagueName).join(", ")}.`), 12, C.mute, 8) : ""}`)
    : "";
  const call = firstCall ? callHtml(firstCall, a.appUrl) : "";
  const closeLines = [FOUNDER_REPLY, briefLine(shown), calls.size > 0 ? gameDayLine : null].filter((x): x is string => !!x);
  const pitch = founderProPitch(n);
  const checkout = founderProCheckoutHref(a.appUrl, pitch.plan);
  const proHtml = a.founderPro
    ? `<div style="margin-top:16px;padding-top:14px;border-top:1px solid ${C.rule};">${kicker("Founder Pro", C.amber)}${p(`<b style="color:${C.ink};">${esc(pitch.head)}</b>`, 15, C.ink2, 6)}${p(esc(pitch.lines.join(" ")), 13, C.ink2, 6)}<div style="margin-top:12px;">${button(pitch.cta, checkout)}</div>${p(esc(pitch.terms), 11, C.mute, 8)}</div>`
    : "";
  const founder = card(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top" width="46"><div style="width:38px;height:38px;border-radius:19px;background-color:${C.ink};color:${C.gold};font:700 14px/38px ${SERIF};text-align:center;">I</div></td><td valign="top">${closeLines.map((l, i) => p(esc(l), i === 0 ? 14 : 13, C.ink2, i === 0 ? 0 : 6)).join("")}${p("Isaiah, founder", 13, C.mute, 8)}</td></tr></table>${proHtml}`);
  let html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Welcome to Dynasty General</title></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg};"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.night};border-radius:10px;"><tr><td style="padding:14px 16px;font-family:${MONO};font-size:11px;letter-spacing:.16em;color:${C.gold};font-weight:700;">DYNASTY GENERAL <span style="color:#7E8794;font-weight:400;">· YOUR FIRST READ · BETA</span></td></tr></table></td></tr>
${hero}${teams}${call}${founder}
<tr><td style="padding:6px 4px 0;font-family:${SANS};font-size:11px;line-height:1.6;color:${C.mute};">${esc(METHOD)}<br>${valuesCreditHtml(C.mute)}<br>${esc(WHY)} <a href="${esc(a.unsubscribeUrl)}" style="color:${C.mute};">Unsubscribe</a><br>Dynasty General · ${esc(a.mailingAddress)}</td></tr>
</table></td></tr></table></body></html>`;

  // ---------- text ----------
  const out: string[] = ["DYNASTY GENERAL · YOUR FIRST READ (BETA)", ""];
  out.push([a.ownerName, "Welcome"].filter(Boolean).join(" · "), headline, sub, `${heroCta}: ${heroHref}`, "");
  if (shown.length) {
    out.push(shown.length === 1 ? "YOUR TEAM" : "YOUR TEAMS · BEST CHANCE TO WIN FIRST");
    for (const t of shown) {
      out.push(`${t.leagueName}${t.chip ? ` (${t.chip})` : ""}`);
      if (t.note) out.push(`  ${t.note}`);
      if (!t.inBracket) out.push(`  Playoffs ${t.playoff?.label ?? "no odds yet"}. Win the league ${t.title?.label ?? "no odds yet"}.`);
      else if (t.title) out.push(`  Win the league: ${t.title.label}.`);
      if (t.game) out.push(`  ${t.game}`);
      const c = calls.get(t.leagueId);
      if (c) out.push(`  ${weekCallLabel(c)}: ${c.verdict}${c.why?.length ? ` ${c.why.join(" ")}` : ""}`);
      const nr = roomsNotInNote(t);
      const rooms = [nr.best ? `Strongest ${room(nr.best)}` : null, nr.thinnest ? `Thinnest ${room(nr.thinnest)}` : null].filter(Boolean).join(". ");
      if (rooms) out.push(`  ${rooms}.`);
      const rival = rivalSentence(t);
      if (rival) out.push(`  ${rival}`);
    }
    if (more > 0) out.push(`And ${plural(more, "more team")} on your home (${hidden.map((t) => t.leagueName).join(", ")}): ${home}`);
    if (missing.length) out.push(`No read yet for ${missing.map((l) => l.leagueName).join(", ")}.`);
    out.push("");
  }
  if (firstCall) {
    out.push("YOUR FIRST CALL");
    if (firstCall.kind === "trade") {
      out.push(`${firstCall.league_name ?? ""}${firstCall.deadline_label ? ` · ${firstCall.deadline_label}` : ""}`, firstCall.title);
    } else {
      out.push(`${firstCall.league_name ?? ""} · ${firstCall.context}`, firstCall.title, firstCall.reason);
    }
    for (const v of firstCall.voices) out.push(`  ${VOICE_NAME[v.voice]} · ${v.stance_label}. ${v.line}`);
    if (firstCall.kind === "trade") out.push(firstCall.verdict);
    out.push(`Open it on your home: ${decisionItemHref(a.appUrl, firstCall.id)}`, "");
  }
  out.push(...closeLines, "Isaiah, founder", "");
  if (a.founderPro) out.push("FOUNDER PRO", pitch.head, pitch.lines.join(" "), `${pitch.cta}: ${checkout}`, pitch.terms, "");
  out.push(METHOD, VALUES_CREDIT_PLAIN, WHY, `Unsubscribe: ${a.unsubscribeUrl}`, `Dynasty General · ${a.mailingAddress}`);
  let text = out.join("\n");
  // Every link into our pages carries src=email_welcome (#365, tagEmailLinks).
  html = tagEmailLinks(html, a.appUrl, "email_welcome", { html: true });
  text = tagEmailLinks(text, a.appUrl, "email_welcome", { html: false });

  const lint = lintWelcomeBrief({ subject, html, text, unsubscribeUrl: a.unsubscribeUrl, mailingAddress: a.mailingAddress, leagues: a.leagues, ownerName: a.ownerName });
  if (a.preview && lint.length > 0) {
    const banner = `<div style="background-color:#FBE8E3;color:#AE3823;font:13px/1.5 sans-serif;padding:12px 16px;">Preview only. The content lint would block this send:<br>${lint.map(esc).join("<br>")}</div>`;
    html = html.replace(/<body([^>]*)>/, `<body$1>${banner}`);
    text = `PREVIEW ONLY. The content lint would block this send:\n${lint.map((l) => `- ${l}`).join("\n")}\n\n${text}`;
  }
  return { subject, html, text, lint, tiles, firstCall };
}

/** Machine-checkable rules; any failure blocks the send (welcome-send.ts). */
export function lintWelcomeBrief(a: {
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  leagues: DeskLeague[];
  /** The account's display name, shown in the hero kicker (user text). */
  ownerName?: string | null;
}): string[] {
  const out: string[] = [];
  const visible = `${a.subject}\n${visibleText(a.html)}\n${a.text}`;
  // The copy rules police OUR words. A league, team, manager or player name
  // is the user's text ("Dynasty \u2014 2024", "Push It!"), the same carve-out the
  // weekly brief lint makes through userSuppliedNames (incident #414).
  out.push(...bannedCopy([visible], userSuppliedNames({ ownerName: a.ownerName ?? "", leagues: a.leagues })));
  if (!a.html.includes(esc(a.unsubscribeUrl)) || !a.text.includes(a.unsubscribeUrl)) out.push("missing unsubscribe link");
  if (!a.mailingAddress.trim() || !a.text.includes(a.mailingAddress)) out.push("missing mailing address");
  // Every league is named somewhere (a row, or the "no read yet" line); nothing silently dropped.
  for (const l of a.leagues) if (!a.text.includes(l.leagueName)) out.push(`league not named: ${l.leagueName}`);
  if (/undefined|NaN|\[object/.test(visible)) out.push("rendered a missing value");
  // Only the generated words: league names and the trade title (player and
  // manager names) are user text, and "Split Happens" must not block a send.
  // A trade subject is all user text after "First move" (league, players, managers, clock).
  let generated = a.subject.replace(/^First move\b.*$/, "First move");
  for (const l of a.leagues) generated = generated.split(l.leagueName).join("");
  for (const st of SUBJECT_BANNED_STANCES) if (new RegExp(`\\b${st}\\b`).test(generated)) out.push(`subject leads with a stance label: ${st}`);
  // A tie told as a lead: "you lead the title race 15% to 15%" (welcome4, 2026-11-29).
  const tie = visible.match(/leads? the title race (\S+%) to (?:your )?(\S+%)/g)?.find((m) => {
    const [, a1, b1] = m.match(/race (\S+%) to (?:your )?(\S+%)/)!;
    return a1 === b1;
  });
  if (tie) out.push(`tie told as a lead: ${tie}`);
  return out;
}
