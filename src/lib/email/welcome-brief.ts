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

import { noTeamYet, notDraftedLine } from "@/lib/sleeper/roster-ownership";
import { valuesCreditHtml, VALUES_CREDIT_PLAIN } from "@/lib/attribution/values-credit";
import type { DeskLeague } from "@/lib/email/trade-desk/model";
import { VOICE_COLOR, VOICE_NAME } from "@/lib/email/trade-desk/model";
import { esc, ordinal } from "@/lib/email/trade-desk/render";
import { MAX_HTML_BYTES, bannedCopy, userSuppliedNames, visibleText } from "@/lib/email/trade-desk/lint";
import { decisionItemHref, type DecisionItem, type LeagueCallItem, type TradeItem } from "@/lib/decisions/items";
import { teamTile, type TeamTile } from "@/lib/decisions/character";
import { founderProCheckoutHref, founderProPitch } from "@/lib/billing/founder-pro-pitch";
import { FOUNDER_REPLY } from "@/lib/voice/reply-ask";
import { countNoun, joinList } from "@/lib/voice/count-noun";
import type { LineupDesk } from "@/lib/email/game-day/panel";
import { lineupPageHref } from "@/lib/email/game-day/links";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { tagEmailLinks } from "@/lib/email/link-source";
import { PLAN_COLOR, WELCOME_RESEARCH, type ResearchCard, type WelcomeRead } from "@/lib/email/welcome-read";
import type { PostureCategory } from "@/lib/strategy/posture/types";
const PLAN_COLOR_OF = (c: PostureCategory) => PLAN_COLOR[c];

/** Bump on ANY change to the rendered email (a new version reaches signups 12h after its Hold preview; src/lib/email/holds.ts). */
// The Founder Pro line is part of the render, so the day the offer opens the
// version changes and the new email gets its own Hold preview first.
export const WELCOME_BRIEF_TEMPLATE_VERSION = `2026-12-21.welcome13${founderProOpen() ? ".fp" : ""}`;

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
  /** Signed reader token (`emailReaderToken`) so links open signed out; omitted on previews. */
  readerToken?: string | null;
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
  /**
   * The characterize-first reads (welcome-read.ts), one per dynasty or keeper
   * league. When any exist the email leads with them (Isaiah 2026-12-19);
   * a reader with only one-season leagues gets the team tiles as before.
   */
  reads?: WelcomeRead[];
  /** Full cards for the first N reads only (size fallback); the rest are rows in the hero list with a link home. */
  readCards?: number;
  /** Season, for the Coach link. */
  season?: string;
}

/** One team's lineup call this week, as /home's lineup card prints it beside the league's button. */
export interface WeekCall {
  verb: "Fix" | "Check" | "Set";
  when: string;
  verdict: string;
  /** `lineupHeader` state of a league with nothing to change. */
  state?: string;
  /** Why each change, one plain fact per move (the Game Day email's reason). Changes only. */
  why?: string[];
}

/** Per league, this week's lineup call: changes and checks first, then "nothing to change" verdicts. */
export function weekCalls(desk: LineupDesk | null | undefined): Map<string, WeekCall> {
  const out = new Map<string, WeekCall>();
  for (const r of desk?.rows ?? []) out.set(r.leagueId, { verb: r.verb, when: r.when, verdict: r.verdict, why: r.verb === "Fix" ? desk?.whys?.[r.leagueId] : undefined });
  for (const r of desk?.settledRows ?? []) if (!out.has(r.leagueId)) out.set(r.leagueId, { verb: r.verb, when: r.when, verdict: r.verdict, state: r.state });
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


// ---------- characterize-first reads (welcome12, Isaiah 2026-12-19) ----------
// Every claim is a picture from the product's own visual system (league dots,
// the builds map, rank bars, room chips, the plan mix, the age-peak strip, the
// pick strip), with one caption line. Tables and an image only: Gmail strips SVG.
const ROOM_BG: Record<string, [string, string]> = { elite: ["#047857", "#FFFFFF"], strong: ["#D1FAE5", "#064E3B"], middle: ["#F1EEE8", "#57534E"], light: ["#FEE2E2", "#991B1B"] };
const dotHtml = (color: string, size = 10) =>
  `<span style="display:inline-block;width:${size}px;height:${size}px;border-radius:${size / 2}px;background-color:${color};vertical-align:middle;"></span>`;
const planChip = (r: WelcomeRead) =>
  `<span style="display:inline-block;font-family:${SANS};font-size:12px;font-weight:700;line-height:1;padding:6px 9px;border-radius:999px;color:#FFFFFF;background-color:${r.plan.color};white-space:nowrap;">${esc(r.plan.name)}</span>`;
const greyChip = (t: string) =>
  `<span style="display:inline-block;font-family:${SANS};font-size:12px;font-weight:600;line-height:1;padding:6px 9px;border-radius:999px;color:${C.ink};background-color:#F1EEE8;white-space:nowrap;margin:0 4px 4px 0;">${esc(t)}</span>`;
const secLabel = (t: string) => `<div style="margin-top:16px;">${kicker(esc(t))}</div>`;

function rankBarHtml(label: string, rank: number, n: number, color: string): string {
  const cells = Array.from({ length: n }, (_, i) => `<td bgcolor="${i + 1 === rank ? color : "#E8E3D9"}" height="10"></td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;font-family:${SANS};"><tr><td style="font-size:12px;color:${C.ink2};">${esc(label)}</td><td align="right" style="font-size:12px;font-weight:700;color:${C.ink};">${esc(`${ordinal(rank)} of ${n}`)}</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="2" style="margin-top:2px;table-layout:fixed;font-size:0;line-height:0;"><tr>${cells}</tr></table>`;
}

function roomsHtml(r: WelcomeRead): string {
  if (!r.rooms) return "";
  const cells = r.rooms
    .map((x) => {
      const [bg, fg] = ROOM_BG[x.level] ?? ROOM_BG.middle;
      return `<td width="25%" align="center" bgcolor="${bg}" style="background-color:${bg};border:3px solid #FFFFFF;border-radius:8px;padding:7px 0;font-family:${SANS};color:${fg};"><div style="font-size:12px;font-weight:700;">${x.pos}</div><div style="font-size:12px;">${esc(ordinal(x.rank))}</div></td>`;
    })
    .join("");
  return `${secLabel(`Your rooms against the league`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;table-layout:fixed;"><tr>${cells}</tr></table>`;
}

function mixHtml(r: WelcomeRead): string {
  if (!r.mix) return "";
  const total = r.mix.reduce((s, m) => s + m.count, 0);
  const cells = r.mix
    .map((m) => {
      const color = PLAN_COLOR_OF(m.category);
      return `<td width="${Math.round((m.count / total) * 100)}%" align="center" bgcolor="${color}" style="background-color:${color};padding:6px 0;font:700 12px ${SANS};color:#FFFFFF;${m.mine ? `border:3px solid ${C.ink};` : ""}">${m.count}</td>`;
    })
    .join("");
  const legend = r.mix
    .map((m) => `<span style="white-space:nowrap;">${dotHtml(PLAN_COLOR_OF(m.category), 8)} ${esc(m.name)}${m.mine ? " (you)" : ""}</span>`)
    .join(" &nbsp; ");
  return `${secLabel(`The league around you: ${r.teams} teams by plan`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;table-layout:fixed;"><tr>${cells}</tr></table><div style="margin-top:5px;font:12px/1.7 ${SANS};color:${C.ink2};">${legend}</div>`;
}

const AGE_LO = 21;
const AGE_HI = 34;
/**
 * One line per study (the mockup's strip): a year axis with the peak window
 * shaded and each player's dot on his age, red when past the peak, then the
 * names. One row of cells per study keeps the email under Gmail's clip.
 */
function ageStripHtml(rc: Extract<ResearchCard, { id: "rb_age" | "wr_age" }>): string {
  const years = Array.from({ length: AGE_HI - AGE_LO + 1 }, (_, i) => AGE_LO + i);
  const at = (y: number) => rc.players.filter((pl) => Math.max(AGE_LO, Math.min(AGE_HI, Math.round(pl.age))) === y);
  const cells = years
    .map((y) => {
      const bg = y >= rc.lo && y <= rc.hi ? "#DCFCE7" : "#F1EEE8";
      const dots = at(y).map((pl) => `<span style="display:inline-block;width:9px;height:9px;border-radius:5px;background-color:${pl.past ? "#DC2626" : C.ink};"></span>`).join("");
      return `<td bgcolor="${bg}" align="center" height="16">${dots}</td>`;
    })
    .join("");
  // One label every 3 years: the cell spans its 3 years, labelled at its first.
  const axis = years.filter((y) => (y - AGE_LO) % 3 === 0).map((y) => `<td colspan="${Math.min(3, AGE_HI - y + 1)}">${y}</td>`).join("");
  const names = rc.players.map((pl) => `<span style="white-space:nowrap;color:${pl.past ? "#991B1B" : C.ink};">${esc(pl.name)} ${Math.round(pl.age)}</span>`).join(" · ");
  return `<div style="font:11px ${SANS};color:#166534;">${rc.pos} peak, ${rc.lo} to ${rc.hi} (green). Red: past it.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="1" style="margin-top:5px;table-layout:fixed;font-size:0;line-height:0;"><tr>${cells}</tr></table><table role="presentation" width="100%" cellpadding="0" cellspacing="1" style="table-layout:fixed;font:9px ${SANS};color:${C.mute};"><tr>${axis}</tr></table><div style="margin-top:4px;font:12px/1.5 ${SANS};">${names}</div>`;
}

function roundsHtml(color: string): string {
  const rows = WELCOME_RESEARCH.wr_round.rows
    .map((x, i) => `<tr><td width="30%" style="padding:3px 6px 3px 0;font:12px ${SANS};color:${C.ink};">${esc(x.label)}</td><td style="padding:3px 0;"><table role="presentation" width="${Math.round(x.pct * 250)}%" cellpadding="0" cellspacing="0"><tr><td height="12" bgcolor="${i === 0 ? color : "#D6CFC2"}" style="height:12px;font-size:0;line-height:0;background-color:${i === 0 ? color : "#D6CFC2"};border-radius:3px;">&nbsp;</td></tr></table></td><td width="44" align="right" style="font:700 12px ${SANS};color:${C.ink};">${(x.pct * 100).toFixed(1)}%</td></tr>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`;
}

function researchHtml(r: WelcomeRead): string {
  if (!r.research.length) return "";
  const blocks = r.research
    .map((rc, i) => {
      const src = WELCOME_RESEARCH[rc.id];
      const pic = rc.id === "wr_round" ? roundsHtml(r.dot) : ageStripHtml(rc);
      return `<div${i ? ` style="margin-top:12px;padding-top:10px;border-top:1px solid ${C.rule};"` : ""}>${pic}${p(esc(`${src.claim} ${rc.mine}`), 13, C.ink, 8)}${p(esc(src.source), 11, C.mute, 4)}</div>`;
    })
    .join("");
  return `${secLabel("What the research says")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;background-color:#F8F6F1;border-radius:8px;"><tr><td style="padding:12px;">${blocks}</td></tr></table>`;
}

function firstsHtml(r: WelcomeRead): string {
  if (!r.firsts) return "";
  const cells = r.firsts.cells
    .map((c) => {
      const bg = c.mine === "yes" ? r.dot : c.mine === "maybe" ? "#E8D9C4" : c.mine === "own" ? "#C9D4DF" : "#F1EEE8";
      const fg = c.mine === "yes" ? "#FFFFFF" : c.mine === "maybe" ? C.ink : C.mute;
      return `<td align="center" style="background-color:${bg};border-right:2px solid #FFFFFF;padding:6px 0;font:700 10px ${SANS};color:${fg};">${c.slot}</td>`;
    })
    .join("");
  return `${secLabel(`Your ${r.firsts.season} 1sts, ${r.firsts.basis ?? "by current standings"}`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;table-layout:fixed;"><tr>${cells}</tr></table>${p(`${dotHtml(r.dot, 8)} a slot you hold &nbsp; ${dotHtml("#E8D9C4", 8)} a slot one of your picks may land on (${r.firsts.basis === "by max points so far" ? "teams level on max points share a range" : "teams level on record share a range"})${r.firsts.cells.some((c) => c.mine === "own") ? ` &nbsp; ${dotHtml("#C9D4DF", 8)} your own 1st, held by another team` : ""}`, 11, C.mute, 5)}${p(esc(r.firsts.caption), 12, C.ink2, 5)}`;
}

function moveHtml(r: WelcomeRead): string {
  if (!r.move) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr><td width="4" bgcolor="${C.amber}" style="background-color:${C.amber};font-size:0;">&nbsp;</td><td style="padding:2px 0 2px 12px;">${kicker(esc(r.move.when ? `The move · ${r.move.when}` : "The move"), C.amber)}${p(esc(r.move.text), 14, C.ink, 5)}</td></tr></table>`;
}

function readButtons(r: WelcomeRead, a: WelcomeBriefArgs): string {
  const app = a.appUrl.replace(/\/$/, "");
  const q = new URLSearchParams({ ...(a.username ? { username: a.username } : {}) });
  const ask = new URLSearchParams({ ...(a.username ? { username: a.username } : {}), ...(a.season ? { season: a.season } : {}), ask: `What kind of team am I building in ${r.leagueName.trim().replace(/\.+$/, "")}, and what should I do next?` });
  const coach = `${app}/leagues/${encodeURIComponent(r.leagueId)}/coach?${ask}`;
  // The league page's plan card (#plan) prints the same move, with its sale or hold (#995).
  const league = `${app}/leagues/${encodeURIComponent(r.leagueId)}${q.toString() ? `?${q}` : ""}#plan`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr><td bgcolor="${C.ink}" style="background-color:${C.ink};border-radius:6px;"><a href="${esc(coach)}" style="display:inline-block;padding:10px 14px;font-family:${SANS};font-size:13px;font-weight:600;color:#FFFFFF;background-color:${C.ink};border-radius:6px;text-decoration:none;">Ask Coach about this team</a></td><td width="8"></td><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border:1px solid #CFC8BA;border-radius:6px;"><a href="${esc(league)}" style="display:inline-block;padding:9px 14px;font-family:${SANS};font-size:13px;font-weight:600;color:${C.ink};background-color:#FFFFFF;border-radius:6px;text-decoration:none;">Full league</a></td></tr></table>`;
}

function weekNoteHtml(note: string | null): string {
  if (!note) return "";
  return `<div style="margin-top:12px;font:14px/1.5 ${SANS};color:${C.ink};"><b>This week:</b> ${esc(note)}</div>`;
}

function readCardHtml(r: WelcomeRead, a: WelcomeBriefArgs, call: WeekCall | undefined): string {
  const app = a.appUrl.replace(/\/$/, "");
  const bars = `${rankBarHtml("Roster value", r.valueRank, r.teams, r.dot)}${rankBarHtml("Future picks", r.futureRank, r.teams, r.dot)}`;
  // The map sits beside the rank bars (the approved mockup), small: the dots are the league, the colored dot is you.
  const vs = r.mapQuery
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;"><tr><td width="150" valign="top" style="padding-right:12px;"><img src="${esc(`${app}/api/img/build-map?${r.mapQuery}&v=thumb`)}" width="150" alt="${esc(r.mapAlt)}" style="display:block;width:150px;height:auto;border:1px solid ${C.rule};border-radius:6px;"></td><td valign="top">${bars}</td></tr></table>`
    : bars;
  const chips = `<div style="margin-top:10px;">${planChip(r)} ${r.buildLine ? greyChip(r.buildLine) : ""}${r.record ? greyChip(r.record) : ""}</div>`;
  return card(
    `<div>${dotHtml(r.dot, 12)} <span style="font-family:${MONO};font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:${C.mute};vertical-align:middle;">${esc(r.leagueName)} · ${r.kind === "keeper" ? "keeper · " : ""}${r.teams} teams</span></div>
${h(esc(r.headline), 20, 8)}${chips}${vs}
${roomsHtml(r)}${mixHtml(r)}${firstsHtml(r)}${researchHtml(r)}${moveHtml(r)}${call ? callLine(call) : weekNoteHtml(r.weekNote)}${readButtons(r, a)}`,
    r.dot,
  );
}

/** A one-season league in one row (the approved mockup): name and standing, then this week's call. */
/** The one-season row's standing: seed and the title chance, else out of the race. */
export function oneSeasonStanding(t: TeamTile, l: DeskLeague | undefined): string {
  const seed = l?.playoff?.seed;
  const kind = l?.playoff?.status.kind;
  if (kind === "eliminated" || kind === "consolation") return "Out of the title race";
  return [seed ? `Seed ${seed}` : null, t.title ? `${t.title.label} to win it` : null].filter(Boolean).join(" · ") || (t.chip ?? "");
}

/** This week's call, short: the first sentence of a change or a check, else that the lineup is set. */
export function shortCall(c: WeekCall | undefined, l?: DeskLeague): string {
  if (!c) {
    const kind = l?.playoff?.status.kind;
    if (kind === "eliminated") return "Season over";
    if (kind === "consolation") return "Consolation game, it does not count";
    return "Nothing to set this week";
  }
  if (c.verb === "Set") return c.state && c.state !== "optimal" ? c.when.replace(/^./, (x) => x.toUpperCase()) : "Lineup already optimal";
  return c.verdict.split(/(?<=\.)\s/)[0];
}

function oneSeasonRow(t: TeamTile, l: DeskLeague | undefined, first: boolean, call: WeekCall | undefined): string {
  const line = `border-top:1px solid ${first ? "transparent" : C.rule};`;
  const pill = call && call.verb !== "Set" ? `<span style="display:inline-block;font-size:11px;font-weight:700;padding:2px 7px;border-radius:9px;color:${call.verb === "Fix" ? "#991B1B" : C.amber};background-color:${call.verb === "Fix" ? "#FEE2E2" : C.amberBg};">${call.verb === "Fix" ? "Change" : "Check"}</span><br>` : "";
  const right = `${pill}${esc(shortCall(call, l))}`;
  const standing = oneSeasonStanding(t, l);
  return `<tr><td valign="top" width="45%" style="padding:8px 8px 8px 0;${line}font-size:14px;color:${C.ink};"><b>${esc(t.leagueName)}</b>${standing ? `<br><span style="font-size:12px;color:${C.ink2};">${esc(standing)}</span>` : ""}</td><td valign="top" align="right" style="padding:8px 0;${line}font-size:13px;line-height:1.45;color:${C.ink};">${right}</td></tr>`;
}

function readsHeroHtml(reads: WelcomeRead[]): string {
  const rows = reads
    .map((r, i) => `<tr><td valign="top" style="padding:9px 0;${i ? `border-top:1px solid ${C.rule};` : ""}">${dotHtml(r.dot)} <b style="font:700 15px ${SANS};color:${C.ink};vertical-align:middle;">${esc(r.leagueName)}</b><div style="margin:3px 0 0 16px;font:13px/1.4 ${SANS};color:${C.ink2};">${esc(r.job)}</div></td><td valign="top" align="right" style="padding:9px 0;${i ? `border-top:1px solid ${C.rule};` : ""}">${planChip(r)}<div style="margin-top:4px;font:11px ${SANS};color:${C.ink2};white-space:nowrap;">value ${r.valueRank} of ${r.teams} · picks ${r.futureRank} of ${r.teams}</div></td></tr>`)
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">${rows}</table>${p("Plan = where your roster value and future picks rank in that league. Each team is broken down below.", 12, C.mute, 8)}`;
}

const COUNT_WORD = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** "a Contender", "two Patient builds", "a Middle team", "two Win-now pushes". */
export function planCount(name: string, n: number): string {
  const noun = name === "Middle" ? (n === 1 ? "Middle team" : "Middle teams") : n === 1 ? name : /(sh|ch|s|x)$/.test(name) ? `${name}es` : `${name}s`;
  return `${COUNT_WORD[n] ?? n} ${noun}`;
}

/** "Your 5 dynasty teams: a Contender, two Patient builds, a Tank and a Middle team". */
export function readsSubject(reads: WelcomeRead[]): string {
  if (reads.length === 1) {
    const r = reads[0];
    return `${r.leagueName.trim()}: ${r.plan.name}, ${ordinal(r.valueRank)} of ${r.teams} in roster value`;
  }
  const counts = new Map<string, number>();
  for (const r of reads) counts.set(r.plan.name, (counts.get(r.plan.name) ?? 0) + 1);
  // Words, not "2 Patient build" (the count-before-plan form the plan footer rule bans): "a Contender, two Patient builds".
  return `Your ${reads.length} dynasty teams: ${joinList([...counts].map(([n, c]) => planCount(n, c)))}`;
}

function readText(r: WelcomeRead, call: WeekCall | undefined): string[] {
  const out = [`${r.leagueName} (${r.plan.name}${r.record ? `, ${r.record}` : ""})`, `  ${r.headline}.`];
  if (r.buildLine) out.push(`  Build: ${r.buildLine}.`);
  out.push(`  Roster value ${ordinal(r.valueRank)} of ${r.teams}. Future picks ${ordinal(r.futureRank)} of ${r.teams}.`);
  if (r.rooms) out.push(`  Rooms: ${r.rooms.map((x) => `${x.pos} ${ordinal(x.rank)}`).join(", ")}.`);
  if (r.mix) out.push(`  The ${r.teams} teams by plan: ${r.mix.map((m) => `${m.name}${m.mine ? " (you)" : ""} ${m.count}`).join(", ")}.`);
  if (r.firsts) out.push(`  ${r.firsts.caption}`);
  for (const rc of r.research) {
    const src = WELCOME_RESEARCH[rc.id];
    out.push(`  Research: ${src.claim} ${rc.mine} (${src.source})`);
    if (rc.id !== "wr_round") out.push(`    ${rc.players.map((x) => `${x.name} ${Math.round(x.age)}${x.past ? " (past peak)" : ""}`).join(", ")}.`);
    else out.push(`    ${WELCOME_RESEARCH.wr_round.rows.map((x) => `${x.label} ${(x.pct * 100).toFixed(1)}%`).join(", ")}.`);
  }
  if (r.move) out.push(`  The move${r.move.when ? ` (${r.move.when})` : ""}: ${r.move.text}`);
  if (call) out.push(`  ${weekCallLabel(call)}: ${call.verdict}${call.why?.length ? ` ${call.why.join(" ")}` : ""}`);
  else if (r.weekNote) out.push(`  This week: ${r.weekNote}`);
  return out;
}

const METHOD =
  "Playoff and league-winning chances come from simulated seasons of each league built from this season's scores. They are model estimates with no graded track record yet. Rooms rank each position's starters plus one backup by player value against every team in the league.";
/** The characterize-first footnote: how to read the map, the rooms and the peak windows (the approved mockup's). */
const READS_METHOD =
  "Map: each dot is a team in that league, placed by the value-weighted age of its top 15 players and the share of its value in its top 3. Rooms rank starters plus one backup by player value. Peak windows are the engine's age curve, fit to the studies named.";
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

/** The leagues with no tile, each with its reason: one that has not drafted is not a read still to come. */
function missingLine(leagues: WelcomeBriefArgs["leagues"]): string {
  const undrafted = leagues.filter((l) => l.undrafted).map((l) => l.leagueName);
  const rest = leagues.filter((l) => !l.undrafted).map((l) => l.leagueName);
  return [rest.length ? `No read yet for ${rest.join(", ")}.` : "", undrafted.length ? notDraftedLine(undrafted) : ""].filter(Boolean).join(" ");
}

export function composeWelcomeBrief(a: WelcomeBriefArgs): ComposedWelcome {
  const tiles = welcomeTiles(a.leagues);
  const firstCall = pickFirstCall(a.items);
  const subject = a.reads?.length ? readsSubject(a.reads) : noTeamYet(a.leagues)?.subject ?? welcomeSubject(tiles, firstCall, a.leagues.length, a.lineups ?? null);
  const home = `${a.appUrl.replace(/\/$/, "")}/home`;
  const calls = weekCalls(a.lineups);
  const shown = shownTiles(tiles, calls);
  const hidden = tiles.filter((t) => !shown.includes(t));
  const more = hidden.length;
  const changes = a.lineups?.count ?? 0;
  const missing = a.leagues.filter((l) => !tiles.some((t) => t.leagueId === l.leagueId));
  const n = a.leagues.length;
  // Every league he has is still to draft: say so, not "your team's record and title chances" (#1059).
  // A league that failed to load is not this: it stays unnamed, and the lint holds the send.
  const none = noTeamYet(a.leagues);

  const headline =
    n === 0
      ? "No Sleeper leagues found yet"
      : none
        ? none.headline
      : changes > 0
        ? `${countNoun(changes, "lineup change")} to make this week`
        : a.lineups
          ? "No lineup changes this week"
          : whereYourTeamsStand(n);
  const sub = n === 0 ? "Join or connect a Sleeper league and the first read lands on your home page." : none ? none.sub : introLine(n, shown, !!firstCall, calls.size > 0);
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
${more > 0 ? p(`<a href="${esc(home)}" style="color:${C.amber};font-weight:600;text-decoration:none;">${esc(`And ${plural(more, "more team")} on your home`)} &rarr;</a> <span style="color:${C.mute};">${esc(hidden.map((t) => t.leagueName).join(", "))}</span>`, 13, C.ink2, 4) : ""}${missing.length ? p(esc(missingLine(missing)), 12, C.mute, 8) : ""}`)
    : "";
  // Characterize-first layout (welcome12): one card per dynasty or keeper league, then one-season leagues.
  const reads = a.reads ?? [];
  const useReads = reads.length > 0;
  const method = useReads ? READS_METHOD : METHOD;
  const readIds = new Set(reads.map((r) => r.leagueId));
  const oneSeason = tiles.filter((t) => !readIds.has(t.leagueId));
  // A league with neither a dynasty read nor a one-season tile is still named, never dropped (incident #841).
  const unread = useReads ? missing.filter((l) => !readIds.has(l.leagueId)) : [];
  const unreadLine = unread.length ? missingLine(unread) : "";
  const readsHero = useReads
    ? card(`${kicker([a.ownerName, "Your first read"].filter(Boolean).map(esc).join(" · "))}
${h(esc(reads.length === 1 ? "Your dynasty team" : `Your ${reads.length} dynasty teams`), 27)}${readsHeroHtml(reads)}`, C.gold)
    : "";
  const carded = reads.slice(0, a.readCards ?? reads.length);
  const uncarded = reads.slice(carded.length);
  const readCards = carded.map((r) => readCardHtml(r, a, calls.get(r.leagueId))).join("") +
    (uncarded.length ? card(p(`<a href="${esc(home)}" style="color:${C.amber};font-weight:600;text-decoration:none;">${esc(uncarded.length === 1 ? "The other dynasty team is broken down on your home" : `The other ${uncarded.length} dynasty teams are broken down on your home`)} &rarr;</a> <span style="color:${C.mute};">${esc(uncarded.map((r) => r.leagueName).join(", "))}</span>`, 13, C.ink2, 0)) : "");
  const oneSeasonCard = useReads && oneSeason.length
    ? card(`${kicker(oneSeason.length === 1 ? "This week in your one-season league" : "This week in your one-season leagues")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;font-family:${SANS};">${oneSeason.map((t, i) => oneSeasonRow(t, a.leagues.find((l) => l.leagueId === t.leagueId), i === 0, calls.get(t.leagueId))).join("")}</table>
${oneSeason.some((t) => { const v = calls.get(t.leagueId)?.verb; return v === "Fix" || v === "Check"; }) ? `<div style="margin-top:12px;">${button("Set this week's lineups", home)}</div>` : ""}`)
    : "";
  const call = firstCall && !useReads ? callHtml(firstCall, a.appUrl) : "";
  const closeLines = [FOUNDER_REPLY, briefLine(shown), calls.size > 0 ? gameDayLine : null].filter((x): x is string => !!x);
  const pitch = founderProPitch(n);
  const checkout = founderProCheckoutHref(a.appUrl, pitch.plan);
  // The approved characterize-first mockup has no Founder Pro block (design-qa on #838); the older layout keeps it.
  const showPro = !!a.founderPro && !useReads;
  const proHtml = showPro
    ? `<div style="margin-top:16px;padding-top:14px;border-top:1px solid ${C.rule};">${kicker("Founder Pro", C.amber)}${p(`<b style="color:${C.ink};">${esc(pitch.head)}</b>`, 15, C.ink2, 6)}${p(esc(pitch.lines.join(" ")), 13, C.ink2, 6)}<div style="margin-top:12px;">${button(pitch.cta, checkout)}</div>${p(esc(pitch.terms), 11, C.mute, 8)}</div>`
    : "";
  const founder = card(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top" width="46"><div style="width:38px;height:38px;border-radius:19px;background-color:${C.ink};color:${C.gold};font:700 14px/38px ${SERIF};text-align:center;">I</div></td><td valign="top">${closeLines.map((l, i) => p(esc(l), i === 0 ? 14 : 13, C.ink2, i === 0 ? 0 : 6)).join("")}${p("Isaiah, founder", 13, C.mute, 8)}</td></tr></table>${proHtml}`);
  let html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Welcome to Dynasty General</title></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg};"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.night};border-radius:10px;"><tr><td style="padding:14px 16px;font-family:${MONO};font-size:11px;letter-spacing:.16em;color:${C.gold};font-weight:700;">DYNASTY GENERAL <span style="color:#7E8794;font-weight:400;">· YOUR FIRST READ · BETA</span></td></tr></table></td></tr>
${useReads ? `${readsHero}${readCards}${oneSeasonCard}${unreadLine ? card(p(esc(unreadLine), 12, C.mute, 0)) : ""}` : `${hero}${teams}`}${call}${founder}
<tr><td style="padding:6px 4px 0;font-family:${SANS};font-size:11px;line-height:1.6;color:${C.mute};">${none ? "" : `${esc(method)}<br>`}${valuesCreditHtml(C.mute)}<br>${esc(WHY)} <a href="${esc(a.unsubscribeUrl)}" style="color:${C.mute};">Unsubscribe</a><br>Dynasty General · ${esc(a.mailingAddress)}</td></tr>
</table></td></tr></table></body></html>`;

  // ---------- text ----------
  const out: string[] = ["DYNASTY GENERAL · YOUR FIRST READ (BETA)", ""];
  if (useReads) {
    out.push([a.ownerName, "Your first read"].filter(Boolean).join(" · "), reads.length === 1 ? "Your dynasty team" : `Your ${reads.length} dynasty teams`, "");
    for (const r of reads) out.push(`${r.leagueName}: ${r.plan.name}. ${r.job}. Value ${r.valueRank} of ${r.teams}, picks ${r.futureRank} of ${r.teams}.`);
    out.push("");
    for (const r of reads) out.push(...readText(r, calls.get(r.leagueId)), "");
    if (oneSeason.length) {
      out.push(oneSeason.length === 1 ? "THIS WEEK IN YOUR ONE-SEASON LEAGUE" : "THIS WEEK IN YOUR ONE-SEASON LEAGUES");
      for (const t of oneSeason) {
        const standing = oneSeasonStanding(t, a.leagues.find((l) => l.leagueId === t.leagueId));
        out.push(`${t.leagueName}${standing ? ` (${standing})` : ""}`);
        const c = calls.get(t.leagueId);
        out.push(c && c.verb !== "Set" ? `  ${weekCallLabel(c)}: ${c.verdict}${c.why?.length ? ` ${c.why.join(" ")}` : ""}` : `  ${shortCall(c, a.leagues.find((l) => l.leagueId === t.leagueId))}`);
      }
      if (oneSeason.some((t) => { const v = calls.get(t.leagueId)?.verb; return v === "Fix" || v === "Check"; })) out.push(`Set this week's lineups: ${home}`);
      out.push("");
    }
    if (unreadLine) out.push(unreadLine, "");
  } else out.push([a.ownerName, "Welcome"].filter(Boolean).join(" · "), headline, sub, `${heroCta}: ${heroHref}`, "");
  if (shown.length && !useReads) {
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
    if (missing.length) out.push(missingLine(missing));
    out.push("");
  }
  if (firstCall && !useReads) {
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
  if (showPro) out.push("FOUNDER PRO", pitch.head, pitch.lines.join(" "), `${pitch.cta}: ${checkout}`, pitch.terms, "");
  out.push(...(none ? [] : [method]), VALUES_CREDIT_PLAIN, WHY, `Unsubscribe: ${a.unsubscribeUrl}`, `Dynasty General · ${a.mailingAddress}`);
  let text = out.join("\n");
  // Every link into our pages carries src=email_welcome (#365, tagEmailLinks).
  html = tagEmailLinks(html, a.appUrl, "email_welcome", { html: true, reader: a.readerToken });
  text = tagEmailLinks(text, a.appUrl, "email_welcome", { html: false, reader: a.readerToken });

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
  // Gmail clips past ~102 KB, hiding the unsubscribe link with everything below the cut (design-qa on #838).
  if (Buffer.byteLength(a.html, "utf8") > MAX_HTML_BYTES) out.push(`html over ${MAX_HTML_BYTES} bytes (Gmail clips)`);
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
