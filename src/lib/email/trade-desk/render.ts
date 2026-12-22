/**
 * Tuesday Trade Desk renderer (approved round 4, BUILD_SPEC PR 1). Lays out
 * a TradeDeskModel as email-safe HTML (tables + inline styles, the
 * mockup's component kit) and a matching plain-text part. No decisions
 * here: the model decides, this file only writes it down once.
 */

import { NOT_DRAFTED, noTeamYet } from "@/lib/sleeper/roster-ownership";
import { FOUNDER_REPLY } from "@/lib/voice/reply-ask";
import { endSentence, beforeMark } from "@/lib/voice/end-sentence";
import { GAME_DAY_WEEKDAY } from "@/lib/email/brief-schedule";
import { titleRankOf } from "@/lib/strategy/verdict/title-race";
import { valuesCreditHtml, VALUES_CREDIT_PLAIN } from "@/lib/attribution/values-credit";
import { placementName } from "@/lib/sleeper/playoff-status";
import { shortNamer } from "@/lib/players/short-name";
import { stakeCardLine } from "@/lib/players/pick-stakes";
import { firstOffseasonMove } from "./eliminated";
import { playoffAlive, type BuyerRead } from "@/lib/strategy/verdict/buyers";
import { decisionItemHref, tradeItemId } from "@/lib/decisions/ids";
import { formatShare, oddsPointsWords, playoffOddsSentence } from "@/lib/strategy/verdict/format-odds";
import { fmtPct, fmtScore, playoffRange, RANGE_LABEL, type LeagueShift, type PlayoffRange, type ShiftRole } from "./league-week";
import {
  playoffDelta,
  weekSwing,
  round5,
  STANCE_LABEL,
  STANCE_STOP,
  VOICE_COLOR,
  VOICE_NAME,
  type DeskLeague,
  type LeagueKind,
  type TradeCard,
  type TradeDeskModel,
  isShortAt,
} from "./model";
import type { CallGrade, CallReceipt, CheckedCall, LineupSwap } from "./look-back";
import { claimActionChip, type ClaimHold, type WaiverClaim } from "./waivers";
import { type PlansEntry, type PlansSection, type SeasonEntry } from "./plans";
import { BUILDS_KICKER } from "./builds";
import { signedMapQuery } from "@/lib/strategy/build/map-image";
import { isFinished } from "@/lib/strategy/posture/season-plan";
import { planName } from "@/lib/strategy/posture/plan";
import { acrossLeagues, countNoun, joinList } from "@/lib/voice/count-noun";
import { LIVE_PLAYOFF_TIER, playoffGameLeads, rankLead, stakesTier } from "@/lib/decisions/lead-stakes";

/** A league page link that identifies the reader's roster even when signed out. */
export function leagueHref(appUrl: string, m: TradeDeskModel, leagueId: string, sub = ""): string {
  const base = `${appUrl.replace(/\/$/, "")}/leagues/${leagueId}${sub}`;
  return m.sleeperUsername ? `${base}?username=${encodeURIComponent(m.sleeperUsername)}` : base;
}

/** The trade card's item on /home, the same id buildDecisionItems gives it. */
export function tradeHref(appUrl: string, m: TradeDeskModel, c: TradeCard, season: string): string {
  return decisionItemHref(appUrl, tradeItemId(season, m.aheadWeek, c.leagueId, c.lead.player.player_id));
}

export interface DeskRenderArgs {
  model: TradeDeskModel;
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  sendDate: Date;
  /** nfl_state.season, for the item ids the buttons deep-link to on /home. */
  season: string;
  /**
   * Size fallback (composeWeeklyBrief): 0 renders in full. 1 prints each
   * dynasty plan as one line with its link instead of a full card and drops
   * the plans map; 2 also lists at most COMPACT_PLAN_ROWS plans in the email
   * and points to the rest on the app. Used only when the full email is over
   * MAX_HTML_BYTES (a 24-league reader hit 132 KB on 2026-12-08).
   * Past the plans: 3 lists quiet leagues (nothing to do, odds moved under
   * BIG_MOVE_PTS) on one line under the week table; 4 leaves out the map
   * picture (the "See the map" link keeps its payload, so a signed-out reader
   * still lands on the map) and the sentence that describes it; 5, the last
   * resort, swaps that payload for a short stored token (incident #529: the same
   * reader was still 98 KB, because the signed map payload prints three times
   * and the week table has a row per league; #534).
   */
  compact?: CompactLevel;
  /**
   * Step 5's short map token (map-image.ts `mapToken`; the cron saves the payload under it before the send).
   * Null or absent at step 5: the link carries no payload and a signed-out reader lands on sign-in.
   */
  mapToken?: string | null;
}

/** Plans listed in the email at compact level 2; the rest are one tap away. */
export const COMPACT_PLAN_ROWS = 8;
/** Size fallback steps, in the order composeWeeklyBrief takes them. */
export type CompactLevel = 0 | 1 | 2 | 3 | 4 | 5;
export const COMPACT_STEPS: ReadonlyArray<{ level: Exclude<CompactLevel, 0>; reason: string }> = [
  { level: 1, reason: "each plan printed as one line" },
  { level: 2, reason: `the first ${COMPACT_PLAN_ROWS} plans printed as one line, the rest named with a link` },
  { level: 3, reason: "quiet leagues listed on one line under the week table" },
  { level: 4, reason: "map picture left out, the map link stays" },
  { level: 5, reason: "map link carries a short token, not the map" },
];
/** Said where the week table lists its quiet leagues on one line. */
export const QUIET_LEAGUES_LABEL = (n: number) => `${n} quiet ${n === 1 ? "league" : "leagues"}, nothing to act on and odds moved under ${BIG_MOVE_PTS} pts:`;

/** The plans section's own step: levels past 2 keep the level-2 plans list. */
const plansLevel = (c: CompactLevel | undefined): 0 | 1 | 2 => (Math.min(c ?? 0, 2) as 0 | 1 | 2);

const C = {
  bg: "#EFEBE3", card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4",
  amber: "#B8730B", amberDeep: "#9A6200", amberBg: "#FFF3DB", green: "#1D7447", greenBg: "#E3F2E8", red: "#AE3823", redBg: "#FBE8E3",
  blue: "#2A5BA3", blueBg: "#E5EDF8", night: "#15181D", gold: "#F2A93B",
};
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";
type Tone = "amber" | "green" | "red" | "blue" | "grey" | "dark";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
/** A value that rounds to 0 reads "under 1 value point": "0 value points" looks like a missing number (lint, 2026-12-02 Send now). */
const valuePts = (n: number) => (Math.round(n) < 1 ? "under 1 value point" : countNoun(Math.round(n), "value point"));
export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}
export const KIND_LABEL: Record<LeagueKind, string> = { dynasty: "Dynasty", keeper: "Keeper", redraft: "Redraft", best_ball: "Best ball" };
const RANGE_TONE: Record<PlayoffRange, Tone> = { favorite: "green", in_the_hunt: "green", bubble: "amber", long_shot: "red", no_chance: "grey" };
const ROLE_TONE: Record<ShiftRole, string> = { seller: C.green, buyer: C.blue, rival: C.amber };
/** A trade card's short name for its player: the surname unless another of the user's sell candidates shares it (#530). */
const cardName = (c: TradeCard) => shortNamer([c.lead.player.name, ...c.verdict.candidates.map((x) => x.player.name)])(c.lead.player.name);
/** The look-back's pair (#530): surnames unless the started and benched player share one. */
const pairNamer = (s: LineupSwap) => shortNamer([s.sat.name, s.started?.name]);

// ---------- kit ----------
const kicker = (t: string, color = C.mute) =>
  `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${color};">${t}</div>`;
function chip(t: string, tone: Tone = "amber"): string {
  const [fg, bg] = ({ amber: [C.amber, C.amberBg], green: [C.green, C.greenBg], red: [C.red, C.redBg], blue: [C.blue, C.blueBg], grey: [C.ink2, "#EEEBE5"], dark: ["#FFFFFF", C.ink] } as const)[tone];
  return `<span style="display:inline-block;font-family:${SANS};font-size:11px;font-weight:600;line-height:1;padding:5px 8px;border-radius:999px;color:${fg};background-color:${bg};white-space:nowrap;">${t}</span>`;
}
const h = (t: string, size = 22, mt = 8) =>
  `<h2 style="margin:${mt}px 0 0;font-family:${SERIF};font-size:${size}px;line-height:1.25;font-weight:700;color:${C.ink};">${t}</h2>`;
const p = (t: string, size = 14, color = C.ink2, mt = 8) =>
  `<p style="margin:${mt}px 0 0;font-family:${SANS};font-size:${size}px;line-height:1.55;color:${color};">${t}</p>`;
const card = (inner: string, border?: string) =>
  `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.card}" style="background-color:${C.card};border-radius:10px;${border ? `border-top:4px solid ${border};` : ""}"><tr><td style="padding:20px 18px;">${inner}</td></tr></table></td></tr>`;
const button = (t: string, href: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.ink}" style="background-color:${C.ink};border:1px solid ${C.ink};border-radius:6px;"><a href="${esc(href)}" style="display:inline-block;padding:11px 16px;font-family:${SANS};font-size:13px;font-weight:600;color:#ffffff;background-color:${C.ink};border-radius:6px;text-decoration:none;">${t}</a></td></tr></table>`;

/** The brief's email kit, shared by the offseason brief so both emails look like one product (issue #264). */
export const emailKit = { C, SANS, SERIF, MONO, kicker, chip, h, p, card, button } as const;

/**
 * Analyst scale v2 (BUILD_SPEC, after Isaiah's phone review 2026-11-26):
 * three rows (dots, track, labels) in a fixed-layout table so every column
 * lines up. Analysts sharing a stance sit side by side on one line (never
 * stacked: a stack reads as a bar chart), 24px dots for one or two, 18px
 * when all three share. Labels never wrap and the occupied stances are bold;
 * empty track segments are thinner and faded.
 */
function scale(card: TradeCard): string {
  const stops = ["Sell now", "Lean sell", "Split", "Lean keep", "Keep going"];
  const rail = ["#C9573F", "#E0A08F", "#D9D3C7", "#9CCAAE", "#3F8F63"];
  let dots = "", bars = "", labels = "";
  stops.forEach((s, i) => {
    const here = card.panel.voices.filter((v) => STANCE_STOP[v.stance] === i);
    const on = here.length > 0;
    const d = here.length >= 3 ? 18 : 24;
    const cells = here
      .map((v) => `<td style="padding:0 1px;"><div style="width:${d}px;height:${d}px;border-radius:${d / 2}px;background-color:${VOICE_COLOR[v.voice]};color:#fff;font-family:${SANS};font-size:${d < 24 ? 10 : 11}px;font-weight:700;line-height:${d}px;text-align:center;">${VOICE_NAME[v.voice][0]}</div></td>`)
      .join("");
    const inner = on ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${cells}</tr></table>` : "&nbsp;";
    dots += `<td width="20%" valign="bottom" align="center" style="height:24px;padding:0 0 6px;">${inner}</td>`;
    bars += `<td width="20%" style="padding:0 2px;"><div style="height:${on ? 6 : 4}px;border-radius:3px;background-color:${rail[i]};${on ? "" : "opacity:.55;"}font-size:0;line-height:0;">&nbsp;</div></td>`;
    labels += `<td width="20%" align="center" valign="top" style="padding-top:6px;font-family:${SANS};font-size:10px;line-height:1.2;white-space:nowrap;color:${on ? C.ink : C.mute};font-weight:${on ? 600 : 400};">${s}</td>`;
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;"><tr>${dots}</tr><tr>${bars}</tr><tr>${labels}</tr></table>`;
}

// ---------- shared copy (HTML and text use the same sentences) ----------
function buyerReason(b: BuyerRead, pos: string): string {
  const need = b.startable_at_pos < b.starters_at_pos ? `is short a starting ${pos}` : `has no ${pos} depth behind their starters`;
  // A team out of the playoffs buys for next season; the card says so (#196 round 2: a 0-11 team read as a stretch-run buyer).
  return playoffAlive(b.playoff_pct) ? need : `${need} and is out of the playoffs, so buying for next season`;
}
export function cardTitle(c: TradeCard): string {
  return `Offer ${c.lead.player.name} to ${c.buyer.label}, who ${buyerReason(c.buyer, c.lead.player.position)}.`;
}
export function sellingLabel(c: TradeCard): string {
  return `If you sell ${cardName(c)}`;
}
/** The titled move only: this player's odds change and decay (desk1 review). */
export function sellEffect(c: TradeCard): { big: string; sub: string; tone: string } {
  const d = Math.round(c.lead.title_delta * 100);
  const kept = Math.round(c.lead.decay.value_lost);
  const keptLine = `avoids a ${kept}-point offseason drop`;
  // A seller still in the playoff hunt pays in playoff chance too; the league card says the same (design-qa on #947).
  const pd = c.lead.playoff_delta ?? 0;
  const playoff = Math.abs(pd) >= 0.005 ? `playoff chance ${pd < 0 ? "down" : "up"} ${oddsPointsWords(pd)}, ` : "";
  if (d <= -1) return { big: `&minus;${-d} pts`, sub: `league-win chance to ${fmtPct(c.lead.title_pct_if_sold)}, ${playoff}${keptLine}`, tone: C.red };
  if (d >= 1) return { big: `+${d} pts`, sub: `the replacement scores more; ${playoff}${keptLine}`, tone: C.green };
  return { big: "&lt;1 pt", sub: `barely moves it; ${playoff}${keptLine}`, tone: C.ink };
}
/** Replaces "fair share is 8%" (council: jargon). */
export const avgTeamLine = (v: TradeCard["verdict"]) => `an average team has ${formatShare(v.league.fair_title_share)}`;
type RungLike = { name: string; position: string; plus?: { name: string; position: string } };
/**
 * "Jaylen Wright (RB)". A future pick is "their 2027 2nd" right after the
 * manager is named, else "Revolver420's 2027 2nd" so the sentence stands
 * alone (and two leagues never repeat one sentence).
 */
const piece = (r: { name: string; position: string }, owner: string | null): string =>
  r.position !== "PICK" ? `${r.name} (${r.position})` : `${owner ? `${owner}'s` : "their"} ${r.name}`;
const rung = (r: RungLike, owner: string | null = null): string => {
  if (r.plus && r.position === "PICK" && r.plus.position === "PICK" && r.plus.name === r.name) {
    return `two of ${owner ? `${owner}'s` : "their"} ${r.name}s`;
  }
  return `${piece(r, owner)}${r.plus ? ` plus ${piece(r.plus, null)}` : ""}`;
};
/**
 * What to ask for (Isaiah, 2026-11-26: "a range of acceptable to awesome").
 * Rungs are real players or future picks the buyer owns, priced on our
 * trade values (ask.ts). The model drops a buyer with no ladder, so a card
 * always names a concrete return.
 */
export function askLine(c: TradeCard): string | null {
  const a = c.buyer.ask;
  if (!a || (!a.fair && !a.floor && !a.great)) return null;
  const out: string[] = [];
  const open = a.fair ?? a.great ?? a.floor!;
  const openWhat = open === a.fair ? "about even by the engine's trade values" : open === a.great ? "a little over his value by the engine's trade values, so expect a counter" : "a little under his value by the engine's trade values";
  out.push(`Ask ${c.buyer.label} for ${rung(open)}, ${openWhat}.`);
  if (a.floor && open !== a.floor) out.push(`${rung(a.floor, c.buyer.label)} is the least worth taking.`);
  if (a.great && open !== a.great) out.push(`${rung(a.great, c.buyer.label)} would be a great return.`);
  if (c.buyer.stake) out.push(stakeCardLine(c.buyer.stake, c.buyer.label));
  return out.join(" ");
}
/**
 * The opening offer, ready to send: the assets on each side (to prefill the
 * trade check) and a message to paste to the buyer. Opens at the same rung
 * `askLine` names first, so the card, the message and the checked deal agree.
 * Null when the buyer has no priced return.
 */
export function openingOffer(c: TradeCard): { send: string[]; receive: string[]; message: string } | null {
  const a = c.buyer.ask;
  const open = a ? (a.fair ?? a.great ?? a.floor) : null;
  if (!open) return null;
  const player = c.lead.player.name;
  const receive = [open.name, ...(open.plus ? [open.plus.name] : [])];
  const what = rung(open, null)
    .replace(/ \((QB|RB|WR|TE|K|DST)\)/g, "")
    .replace(/\btheir\b/g, "your");
  const when = playoffAlive(c.buyer.playoff_pct) ? "for the stretch run" : "for next season";
  const message = `Hey ${c.buyer.label}, you look light at ${c.lead.player.position} ${when}. Would you do ${what} for ${player}? Open to talking it through.`;
  return { send: [player], receive, message };
}
const verdictHead = (c: TradeCard) => `${c.sellLeaning} of 3 lean sell, if the price is right.`;
export function verdictLine(c: TradeCard): string {
  const d = c.lead.decay;
  const head = verdictHead(c);
  const ask = askLine(c);
  if (ask) return `${head} ${ask}`;
  const drop = d.value_now > 0 ? Math.round((d.value_lost / d.value_now) * 100) : 0;
  const last = cardName(c);
  return [
    head,
    `Nothing on ${c.buyer.label}'s bench is a fair return for ${last} by the engine's trade values, so ask for their draft picks.`,
    drop >= 1 ? `${last}'s trade value drops about ${drop}% by August.` : null,
    c.buyer.stake ? stakeCardLine(c.buyer.stake, c.buyer.label) : null,
  ].filter(Boolean).join(" ");
}
export function fallbackLine(c: TradeCard): string {
  const pos = c.lead.player.position;
  const last = cardName(c);
  const keeper = c.panel.voices.find((v) => v.stance === "push" || v.stance === "lean_push");
  const keepNote = keeper ? ` The ${VOICE_NAME[keeper.voice]} would keep ${last} anyway.` : "";
  if (c.fallbackBuyers.length > 0) {
    // Each fallback said once, with a named return (the model keeps only
    // buyers with a priced ask; the picks line is a defensive fallback).
    const asks = c.fallbackBuyers.map((b) => {
      const r = b.ask ? (b.ask.fair ?? b.ask.floor ?? b.ask.great) : null;
      return r
        ? `ask ${b.label} for ${rung(r)}`
        : `ask ${b.label} for draft picks (also short at ${pos}, no fair bench return)`;
    });
    return `${asks.join(", or ")}. If nobody pays full value, keeping ${last} is a fine outcome.${keepNote}`.replace(/^a/, "A");
  }
  return `No other manager short at ${pos} has a fair return on the engine's trade values. Keeping ${last} costs about ${valuePts(c.lead.decay.value_lost)} by August, which is a fine outcome.${keepNote}`;
}
export function deadlineChip(c: TradeCard): string {
  if (c.deadlineWeek == null) return "No trade deadline";
  return c.tradeBy ? `Trade before ${c.tradeBy.label}` : `Deadline: Week ${c.deadlineWeek}`;
}
/** The earliest trade-by moment across the cards, named in the hero. */
function firstTradeBy(m: TradeDeskModel): TradeCard["tradeBy"] {
  return m.cards.map((c) => c.tradeBy).filter((t): t is NonNullable<typeof t> => t != null).sort((a, b) => a.day.getTime() - b.day.getTime())[0] ?? null;
}
/** "izzydabomb · Week 11 is in · Week 12 ahead"; the name alone when he has no team for a week to be about. */
export function heroKicker(m: Pick<TradeDeskModel, "ownerName" | "leagues" | "resultsWeek" | "aheadWeek">): string[] {
  return [m.ownerName, ...(noTeamYet(m.leagues) ? [] : [`Week ${m.resultsWeek} is in`, `Week ${m.aheadWeek} ahead`])].filter(Boolean);
}
export function heroHeadline(m: TradeDeskModel): string {
  const none = noTeamYet(m.leagues);
  if (none) return `${none.headline}.`;
  if (m.leagues.length === 0) return "Connect a Sleeper league and this brief fills in.";
  const k = m.cards.length;
  if (k === 0) {
    // Playoff weeks lead with the bracket; trades are off the table (design-qa PR #241).
    const ps = m.leagues.filter((l) => l.playoff);
    if (ps.length) {
      const race = ps.filter(inTitleRace).length;
      const pending = ps.filter((l) => kindOf(l) === "unknown").length;
      const n = m.leagues.length;
      if (race) return race === n ? endSentence(`Title still in reach ${inAllOf(m.leagues, "league")}`) : `Title still in reach in ${race} of your ${plural(n, "league")}.`;
      if (pending) return pending === n ? endSentence(`Playoff brackets not posted yet ${inAllOf(m.leagues, "league")}`) : `Playoff brackets not posted yet in ${pending} of your ${plural(n, "league")}.`;
      const cons = ps.filter((l) => kindOf(l) === "consolation").length;
      return cons ? `No title on the line: ${plural(cons, consolationNoun(m))} in Week ${m.aheadWeek}.` : `Your title runs are over ${inAll(ps.length, "playoff league")}.`;
    }
    const cl = (m.claims ?? []).length;
    // Name the move, as the subject does (design-qa #317).
    if (cl) {
      const adds = (m.claims ?? []).map((c, i) => `${i === 0 ? "add " : ""}${c.add.name} in ${c.leagueName.trim()}`);
      return `${plural(cl, "claim")} worth making: ${adds.length <= 2 ? adds.join(", ") : `${adds.slice(0, -1).join(", ")} and ${adds[adds.length - 1]}`}`.replace(/\.?$/, ".");
    }
    return "No trades worth trying this week.";
  }
  const cl = (m.claims ?? []).length;
  const n = `${k === 1 ? "1 trade" : `${k} trades`}${cl ? ` and ${plural(cl, "claim")}` : ""}`;
  const first = firstTradeBy(m);
  if (!first) {
    const dls = new Set(m.cards.map((c) => c.deadlineWeek));
    const one = dls.size === 1 ? [...dls][0] : undefined;
    return `${n} worth trying${one != null ? ` before the Week ${one} trade deadline` : " this week"}.`;
  }
  const same = m.cards.every((c) => c.tradeBy?.label === first.label);
  return same ? `${n} worth trying before ${first.label}.` : `${n} worth trying. The first must go before ${first.label}.`;
}
const NUDGE = "Add your Sleeper username and every Tuesday you get each league's playoff chance, the trades worth trying, and who in your leagues is buying or selling.";
export function heroSub(m: TradeDeskModel): string {
  const n = m.leagues.length;
  if (n === 0) return NUDGE;
  const none = noTeamYet(m.leagues);
  if (none) return none.sub;
  const k = m.cards.length;
  const sims = m.leagues.some(showsOdds) ? `Every number below comes from ${fmtInt(m.sims)} simulated seasons of each league, rerun with Week ${m.resultsWeek}'s scores.` : "";
  const safe = firstTradeBy(m)
    ? " Trade-by times are the first kickoff of each league's deadline week, the safe time to finish a deal."
    : "";
  if (k > 0) {
    const rest = n - new Set(m.cards.map((c) => c.leagueId)).size;
    return `${rest > 0 ? `Your other ${plural(rest, "league")} need${rest === 1 ? "s" : ""} nothing from you this week. ` : ""}${sims}${safe}`.trim();
  }
  // Waiver claims lead in the hero, so say plainly no trade made it (Isaiah, 2026-12-01).
  const noTrade = (m.claims ?? []).length && !m.leagues.some((l) => l.playoff) ? "No trade worth trying this week. " : "";
  // Only claim "no sale worth trying" where a read exists (desk1 review).
  const po = m.leagues.filter((l) => l.playoff);
  const rest = m.leagues.filter((l) => !l.playoff);
  const closed = rest.filter((l) => l.verdict && !l.verdict.trade_window.open).length;
  const read = rest.filter((l) => l.verdict && l.verdict.trade_window.open).length;
  const undrafted = rest.filter((l) => l.undrafted).length;
  const noRead = rest.filter((l) => !l.verdict && !l.undrafted).length;
  const parts: string[] = [];
  // Every title run over: the subline leads with the answer, the first offseason move with when (design-qa on #586).
  if (po.length === n && po.every((l) => kindOf(l) === "eliminated")) {
    const move = firstOffseasonMove(po.map((l) => ({ leagueName: l.leagueName, drops: l.playoff!.eliminated?.drops ?? [], when: l.playoff!.eliminated?.when ?? null })));
    if (move) parts.push(move);
  }
  if (po.length) {
    const games = m.leagues.filter(hasGameDayRead).length;
    const sunday = games ? `${GAME_DAY_WEEKDAY}'s game-day email sets the lineups. A starter who plays before ${GAME_DAY_WEEKDAY} locks at kickoff, so check those on the home page first.` : `No league has a lineup to set in Week ${m.aheadWeek}, so there is no game-day email this ${GAME_DAY_WEEKDAY}.`;
    parts.push(`${endSentence(`Week ${m.aheadWeek} is a playoff week ${po.length === n ? inAllOf(m.leagues, "league") : `in ${po.length} of your ${plural(n, "league")}`}`)}${po.some((l) => kindOf(l) === "alive" || kindOf(l) === "consolation") ? " The table shows each bracket game." : ""} ${sunday}`);
  }
  if (closed > 0) parts.push(closed === n ? (n === 1 ? endSentence(`${m.leagues[0].leagueName} is past the trade deadline or best ball`) : `All ${n} leagues are past the trade deadline or best ball.`) : `${closed} of your ${plural(n, "league")} ${closed === 1 ? "is" : "are"} past the trade deadline or best ball.`);
  if (read > 0) parts.push(read === n ? (n === 1 ? `In ${m.leagues[0].leagueName} the analysts see no sale worth trying.` : `In all ${plural(n, "league")} the analysts see no sale worth trying.`) : `In the ${read === 1 ? "1 league" : `${read} leagues`} with a read, the analysts see no sale worth trying.`);
  if (noRead > 0) parts.push(noRead === n ? `No league has a read yet this week; the table says why.` : `${plural(noRead, "league")} had no read this week; the table says why.`);
  if (undrafted > 0) parts.push(`${plural(undrafted, "league")} ${undrafted === 1 ? NOT_DRAFTED : "have not drafted"}.`);
  return `${noTrade}${parts.join(" ")}${read + closed > 0 && sims ? ` ${sims}` : ""}`;
}
/** null when no league has a result: never a "0-0 last week" recap. */
export function weekHeadline(m: TradeDeskModel): string | null {
  if (!m.leagues.some((l) => l.week?.result)) return null;
  const r = m.record;
  const rec = `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""} last week.`;
  if (m.leagues.length === 1) {
    const name = m.leagues[0].leagueName;
    const how = m.rose ? "rose" : m.fell ? "fell" : "held";
    return `${rec} ${endSentence(`Your playoff chances ${how} in ${name}`)}`;
  }
  if (m.rose === 0 && m.fell === 0) return `${rec} Your playoff chances held in every league.`;
  const parts = [m.rose ? `rose in ${plural(m.rose, "league")}` : null, m.fell ? `fell in ${plural(m.fell, "league")}` : null].filter(Boolean);
  return `${rec} Your playoff chances ${parts.join(", ")}.`;
}
export function biggestSwing(m: TradeDeskModel): string | null {
  const sw = weekSwing(m);
  if (!sw) return null;
  const r = sw.league.week!.result;
  const how = r?.kind === "h2h" && r.won != null ? ` after a ${fmtScore(r.my)}-${fmtScore(r.opp)} ${r.won ? "win" : "loss"}` : "";
  return `The biggest swing: ${sw.league.leagueName}, where your playoff chance went from ${fmtPct(sw.before)} to ${fmtPct(sw.now)}${how}.`;
}
export const MAX_SHIFT_ROWS = 8;
const ORDER: PlayoffRange[] = ["no_chance", "long_shot", "bubble", "in_the_hunt", "favorite"];
/** A shift row, plus the injured player named on several rows (said once in the headline, #647). */
export type ShiftRow = LeagueShift & { league: string; leagueId: string; repeatedInjury?: { player: string; status: string; count: number } };
export function allShifts(m: TradeDeskModel, limit = MAX_SHIFT_ROWS): ShiftRow[] {
  const carded = new Set(m.cards.map((c) => c.leagueId));
  const size = (s: LeagueShift) => (s.from && s.to ? Math.abs(ORDER.indexOf(s.to) - ORDER.indexOf(s.from)) : 0);
  // Playoff leagues: past the trade deadline, so no buyer or seller rows.
  const all = m.leagues
    .filter((l) => !l.playoff)
    .flatMap((l) => (l.week?.shifts ?? []).map((s) => ({ ...s, league: l.leagueName.trim(), leagueId: l.leagueId, carded: carded.has(l.leagueId) })))
    // A buyer row with no concrete action for you is dropped, not padded
    // with "likely to pay for help" (2026-11-27).
    .filter((s) => s.role !== "buyer" || forYou(s, m) !== null);
  // One injured player who is the key injury on several rows (Jahmyr Gibbs on all eight, Dec 13) is said
  // once, inside the first shown row he explains (OR20: never a roll call in the headline). Later rows drop
  // the repeated clause, and a repeated row with no move of its own is cut.
  const seen = new Map<string, number>();
  for (const s of all) if (s.injury) seen.set(s.injury.player, (seen.get(s.injury.player) ?? 0) + 1);
  const rows = all
    .map((s): ShiftRow & { carded: boolean } => {
      const n = s.injury ? seen.get(s.injury.player) ?? 0 : 0;
      if (!s.injury || n < 2) return s;
      return { ...s, repeatedInjury: { player: s.injury.player, status: s.injury.status, count: n } };
    })
    .filter((s) => !(s.repeatedInjury && !(s.from && s.to) && forYou(s, m) === null))
    // Outlook changes lead (#647); a key injury with no change in outlook sits below them. Inside each, a
    // row that carries a move for you comes before one that does not, so a carded league's no-move rows
    // never push an offer past the cap (#196 design QA: 12 Man. rows cut Texas Mustangs' "Offer Tyler
    // Allgeier for Dak Prescott").
    .map((s) => ({ ...s, move: forYou(s, m) !== null }))
    .sort((a, b) => Number(!!(b.from && b.to)) - Number(!!(a.from && a.to)) || Number(b.move) - Number(a.move) || Number(b.carded) - Number(a.carded) || size(b) - size(a) || Number(!!b.injury) - Number(!!a.injury))
    .slice(0, limit)
    .map(({ move: _move, ...s }) => s);
  // "X is Out" prints on the first shown row it explains and nowhere after it.
  const said = new Set<string>();
  return rows.map((s) => {
    if (!s.repeatedInjury) return s;
    if (!said.has(s.repeatedInjury.player)) { said.add(s.repeatedInjury.player); return s; }
    const clause = `${s.repeatedInjury.player} is ${s.repeatedInjury.status}`;
    return { ...s, why: s.why.split("; ").filter((x) => x !== clause).join("; ") };
  });
}
/**
 * The concrete "for you" line (replaces the Buyer / Seller / Rival chips).
 * A manager named on one of this email's trade cards reads as the buyer of
 * that player, so the shifts table and the cards tell one story.
 */
export function forYou(s: LeagueShift & { leagueId: string }, m: TradeDeskModel): { text: string; role: ShiftRole } | null {
  for (const c of m.cards) {
    if (c.leagueId !== s.leagueId) continue;
    // Name what they could pay (their players or picks), not just that they
    // could buy (Isaiah, 2026-11-27: every item carries a concrete action).
    const read = c.lead.buyers.find((b) => b.roster_id === s.roster_id);
    const offer = read?.ask ? (read.ask.fair ?? read.ask.floor ?? read.ask.great) : null;
    const pays = offer ? `Could pay ${rung(offer)} for your ${c.lead.player.name}` : null;
    const named = [c.buyer, ...c.fallbackBuyers, ...c.lead.buyers.filter(isShortAt)];
    if (named.some((b) => b.roster_id === s.roster_id)) return { text: pays ?? `Could buy your ${c.lead.player.name}`, role: "buyer" };
    // Newly contending in the card's league: a backup buyer for the same
    // player, said only when they hold a fair return.
    if (s.role === "buyer" && !s.injury && pays) return { text: `Now contending: ${pays[0].toLowerCase()}${pays.slice(1)}`, role: "buyer" };
  }
  return s.role && s.action ? { text: s.action, role: s.role } : null;
}
export function shiftsHeadline(rows: Array<LeagueShift & { leagueId: string; repeatedInjury?: ShiftRow["repeatedInjury"] }>, m: TradeDeskModel): string {
  const fy = rows.map((r) => forYou(r, m));
  const sell = fy.filter((x) => x?.role === "seller").length;
  const buy = fy.filter((x) => x?.role === "buyer").length;
  const parts = [
    sell ? `${sell} could sell to you` : null,
    buy ? `${buy} could buy from you` : null,
  ].filter(Boolean);
  const head = `${plural(rows.length, "team")} changed ${rows.length === 1 ? "its" : "their"} season.`;
  // No injury list here (OR20): a player's status prints once, inside the first row it explains.
  return m.tier === "pro" && parts.length ? `${head} ${parts.join(", ")}.` : head;
}
export const RANGES_LEGEND = "Ranges: Favorite 80%+ playoffs, In the hunt 50 to 80, Bubble 25 to 50, Long shot 2 to 25, No chance under 2%.";
/**
 * One method sentence for every printed chance. A playoff week can print both
 * regular-season chances (a league still in its regular season, or a trade
 * card) and bracket chances, so they share one caveat (design-qa on #584).
 */
const METHOD = (m: TradeDeskModel) => {
  const season = m.leagues.some(showsOdds) || m.cards.length > 0;
  const bracket = m.leagues.some((l) => playoffOddsText(l) != null);
  const caveat = "They are model estimates with no graded track record yet.";
  const chances =
    season && bracket
      ? `Chances come from ${fmtInt(m.sims)} simulated seasons of each league from this season's scores, and playoff chances from simulating the rest of each Sleeper bracket the same way; all are rounded to 5 points. ${caveat}`
      : season
        ? `Chances come from ${fmtInt(m.sims)} simulated seasons of each league from this season's scores, rounded to 5 points. ${caveat}`
        : bracket
          ? `Playoff chances simulate the rest of each Sleeper bracket from this season's scores, rounded to 5 points. ${caveat}`
          : "";
  return [
    chances,
    m.leagues.some((l) => l.playoff) ? "Playoff games and results come from each league's Sleeper bracket and scores." : "",
  ].filter(Boolean).join(" ");
};

/** A brief league's stakes tier this week (lead-stakes.ts, #977). */
function deskStakes(m: TradeDeskModel, leagueId: string): number {
  const st = m.leagues.find((l) => l.leagueId === leagueId)?.playoff?.status;
  return stakesTier(st ? { kind: st.kind, final: st.final } : null);
}
/** Leagues playing a winners-bracket game this week, title game first. */
function liveDeskLeagues(m: TradeDeskModel): DeskLeague[] {
  return m.leagues.filter((l) => deskStakes(m, l.leagueId) >= LIVE_PLAYOFF_TIER).sort((a, b) => deskStakes(m, b.leagueId) - deskStakes(m, a.leagueId));
}
/** "Week 15 playoffs: round 1 in Imaginary Football and 777. (and 2 claims worth making)". */
function livePlayoffSubject(m: TradeDeskModel, live: DeskLeague[], claims: number): string {
  const sts = live.map((l) => l.playoff!.status);
  const game = sts.every((s) => s.final) ? (live.length === 1 ? "the title game" : "title games") : sts.every((s) => s.round === sts[0].round && !s.final) ? `round ${sts[0].round}` : "playoff games";
  const names = joinList(live.map((l) => l.leagueName.trim()), { max: 2 });
  return `Week ${m.aheadWeek} playoffs: ${game} in ${names}${claims ? ` (and ${plural(claims, "claim")} worth making)` : ""}`;
}

export function deskSubject(m: TradeDeskModel): string {
  const c = m.cards[0];
  if (m.leagues.length === 0) return "Connect your Sleeper leagues for next Tuesday's brief";
  const none = noTeamYet(m.leagues);
  if (none) return none.subject;
  if (!c) {
    const results = m.leagues.some((l) => l.week?.result || l.playoff?.result);
    const po = m.leagues.filter((l) => l.playoff);
    if (po.length && !results) {
      const alive = po.filter((l) => l.playoff!.status.kind === "alive").length;
      return m.leagues.length === 1 ? `Week ${m.aheadWeek} playoffs ${acrossLeagues([m.leagues[0].leagueName])}` : `Week ${m.aheadWeek} playoffs: alive in ${alive} of your ${plural(m.leagues.length, "league")}`;
    }
    // The lead ranking shared with /home (#977): a claim in a league with less at stake never leads over a live playoff game.
    const claims = rankLead(m.claims ?? [], (x) => ({ tier: deskStakes(m, x.leagueId), form: "move" }));
    const cl = claims[0];
    const live = liveDeskLeagues(m);
    if (live.length && playoffGameLeads(cl ? { tier: deskStakes(m, cl.leagueId), form: "move" } : null, m.leagues.map((l) => deskStakes(m, l.leagueId)))) return livePlayoffSubject(m, live, claims.length);
    // No live game this week: last week's playoff results lead, a consolation game never counted as a playoff game.
    // (With one live and not leading, the top claim is in that league, and its subject is below.)
    const played = live.length ? null : playoffRecordText(m, "your ");
    if (played) return `Week ${m.resultsWeek} is in: ${played}`;
    if (cl) return `${plural((m.claims ?? []).length, "claim")} worth making: add ${cl.add.name} in ${cl.leagueName.trim()}`;
    // Nothing was read (never drafted, or nothing loaded): a 0-0 record is not a result.
    if (!results && !po.length) return `Week ${m.aheadWeek} ahead ${acrossLeagues(m.leagues.map((l) => l.leagueName))}`;
    return `Week ${m.resultsWeek} is in: ${m.record.wins}-${m.record.losses} ${acrossLeagues(m.leagues.map((l) => l.leagueName))}`;
  }
  // Subject rule (Isaiah, 2026-11-26): lead with the decision, never with
  // "Brief". The first card sets the deadline day and the offer.
  const k = m.cards.length;
  const by = c.tradeBy ? ` before ${c.tradeBy.label.split(",")[0]}` : "";
  return `${k} ${k === 1 ? "trade" : "trades"} worth trying${by}: offer ${c.lead.player.name} to ${c.buyer.label}`;
}
const headerRight = (m: TradeDeskModel, d: Date) =>
  `${noTeamYet(m.leagues) ? "" : `WEEK ${m.aheadWeek} AHEAD · `}${new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" }).format(d).toUpperCase().replace(",", "")}`;

// ---------- playoffs (#238, design-qa PR #241) ----------
/** The league shows a simulated number (so the footer may cite the simulator). */
const showsOdds = (l: DeskLeague) => !l.playoff && l.week?.playoff_now != null;
/** "W 141.1-115.9 in round 1, into round 2." */
export function playoffResultText(l: DeskLeague): string | null {
  const r = l.playoff?.result;
  if (!r) return null;
  const tag = r.won == null ? "T" : r.won ? "W" : "L";
  const o = outcomeText(l);
  return `${tag} ${fmtScore(r.my)}-${fmtScore(r.opp)} in ${r.game}${o ? `, ${o}` : ""}`;
}
const PLAYOFF_ORDER: Record<string, number> = { alive: 0, bye: 1, consolation: 2, unknown: 3, champion: 4, eliminated: 5 };
const kindOf = (l: DeskLeague) => l.playoff?.status.kind;
/** Playoff leagues still in the title race: playing for it this week or on a bye. */
const inTitleRace = (l: DeskLeague) => kindOf(l) === "alive" || kindOf(l) === "bye";
/** "third-place game" when every placement game this week is the same one, else "consolation game" (one name in the H1 and the table). */
function consolationNoun(m: TradeDeskModel): string {
  const names = new Set(m.leagues.filter((l) => kindOf(l) === "consolation").map((l) => placementName(l.playoff!.status.placement)));
  const one = names.size === 1 ? [...names][0] : null;
  return one ? `${one} game` : "consolation game";
}
/** Sunday's Game Day email reads a lineup here (it skips best ball, byes and teams that are out). */
export function hasGameDayRead(l: DeskLeague): boolean {
  if (l.kind === "best_ball") return false;
  const k = kindOf(l);
  return k == null || k === "alive" || k === "consolation" || k === "unknown";
}
/** The once-per-email sentence for brackets Sleeper has not posted (the rows stay short). */
function pendingLine(m: TradeDeskModel): string | null {
  const u = m.leagues.filter((l) => kindOf(l) === "unknown").length;
  if (!u) return null;
  const all = u === m.leagues.filter((l) => l.playoff).length;
  return `Sleeper has not posted ${all && u > 1 ? `the bracket in any of these ${u} leagues` : u === 1 ? "1 bracket" : `${u} brackets`} yet; each playoff game shows in the next email once it does.`;
}
/** Row text for a playoff league: short where the headline already says it, never doubled with the result. */
function playoffRowLine(l: DeskLeague): string {
  const st = l.playoff!.status;
  if (st.kind === "unknown") return "Bracket not posted yet.";
  // The result already says "out of the playoffs": the row carries the next-season read (#265).
  if (st.kind === "eliminated" && l.playoff!.result) return l.playoff!.eliminated?.hold ?? l.playoff!.line;
  const odds = playoffOddsText(l);
  return odds ? `${l.playoff!.line} ${odds}` : l.playoff!.line;
}
/** "60% to win this game, 25% to win the title." for a team still in the title race (title_odds@v3, #324). */
export function playoffOddsText(l: DeskLeague): string | null {
  const o = l.playoff?.odds;
  if (!o || !inTitleRace(l)) return null;
  return playoffOddsSentence(o, { style: "symbol" });
}
/** "in all 3 leagues", or "in your league" for one ("in all 1 league" read as a bug). */
const inAll = (n: number, noun: string) => (n === 1 ? `in your ${noun}` : `in all ${plural(n, noun)}`);
/** "in 777." for one league, "in all 3 leagues" for more: a one-league reader is told the league's name (Isaiah, 2026-12-15). */
const inAllOf = (ls: DeskLeague[], noun: string) => (ls.length === 1 ? `in ${ls[0].leagueName.trim()}` : inAll(ls.length, noun));
/** The result outcome without a next-game clause the Week-ahead column already states. */
function outcomeText(l: DeskLeague): string {
  const r = l.playoff?.result;
  if (!r) return "";
  return l.playoff!.status.kind === "consolation" ? r.outcome.replace(/; plays the [a-z-]+ game next$/, "") : r.outcome;
}
function playoffRank(l: DeskLeague): number {
  const st = l.playoff?.status;
  if (!st) return 9;
  return st.kind === "alive" && st.final ? -1 : PLAYOFF_ORDER[st.kind] ?? 9;
}
const recordText = (r: { wins: number; losses: number; ties: number }) => `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;
/**
 * "1-1 in playoff games and 0-4 in consolation games": last week's bracket results,
 * the title path counted apart from placement and consolation games. Null when none was played.
 */
export function playoffRecordText(m: TradeDeskModel, whose = ""): string | null {
  const tally = (race: boolean) => {
    const rs = m.leagues.flatMap((l) => (l.playoff?.result && l.playoff.result.race === race ? [l.playoff.result] : []));
    const n = (won: boolean | null) => rs.filter((r) => r.won === won).length;
    return rs.length ? `${recordText({ wins: n(true), losses: n(false), ties: n(null) })} in ${whose}${race ? "playoff" : "consolation"} ${rs.length === 1 ? "game" : "games"}` : null;
  };
  return [tally(true), tally(false)].filter(Boolean).join(" and ") || null;
}
/** Playoff summary for the week table headline: results, then who is still alive. */
export function playoffHeadline(m: TradeDeskModel): string | null {
  const ps = m.leagues.filter((l) => l.playoff);
  if (!ps.length) return null;
  const played = playoffRecordText(m);
  const rec = played ? `${played} last week. ` : "";
  const count = (k: string) => ps.filter((l) => kindOf(l) === k).length;
  const alive = count("alive");
  const bye = count("bye");
  const cons = count("consolation");
  const pending = count("unknown");
  const consLabel = () => `a ${consolationNoun(m)}`;
  const pl = pendingLine(m);
  // When the H1 already gives the bracket status (no title race left), the table headline keeps only what is new: the record and the one pending sentence.
  if (m.cards.length === 0 && !alive && !bye) {
    // "" (not null) so the regular-season week headline never fills in.
    return [rec.trim(), pl].filter(Boolean).join(" ");
  }
  const parts = [
    alive ? (m.leagues.length === 1 ? `alive in ${m.leagues[0].leagueName.trim()}` : `alive in ${plural(alive, "league")}`) : null,
    bye ? `on a bye in ${bye}` : null,
    cons ? `${consLabel()} in ${cons}` : null,
    pending ? `bracket not posted in ${pending}` : null,
  ].filter(Boolean);
  // "No title games left" only when every bracket is posted and none is in the race.
  const none = !alive && !bye && !pending ? `no title games left for you${cons ? `; ${consLabel()} in ${cons}` : ""}.` : null;
  const head = `${rec}Week ${m.aheadWeek}: ${none ?? endSentence(parts.join(", "))}`;
  if (pl && pending === ps.length) return `${rec}Week ${m.aheadWeek}: ${pl.charAt(0).toLowerCase()}${pl.slice(1)}`.replace(/: sleeper/, ": Sleeper");
  return pl ? `${head} ${pl}` : head;
}

// ---------- HTML ----------
function tradeCardHtml(c: TradeCard, i: number, m: TradeDeskModel, appUrl: string, season: string): string {
  const v = c.verdict;
  const eff = sellEffect(c);
  const tile = (a: string, b: string, d: string, col = C.ink) =>
    `<td width="33%" valign="top">${kicker(a)}<div style="font:700 24px ${SERIF};color:${col};margin-top:4px;">${b}</div><div style="font:12px ${SANS};color:${C.mute};">${esc(d)}</div></td>`;
  const tiles =
    tile("Playoffs", RANGE_LABEL[playoffRange(c.playoffPct)], `${fmtPct(c.playoffPct)} · ${titleRankOf({ rank: v.league.rank_by_title_odds, tied: v.league.tied_by_title_odds ?? 0 }, v.league.teams)} by odds`) +
    tile("Win the league", fmtPct(v.odds.title_pct), avgTeamLine(v)) +
    tile(esc(sellingLabel(c)), eff.big, eff.sub.replace("&minus;", "-"), eff.tone);
  const voices = c.panel.voices
    .map((x) => `<tr><td valign="top" width="26" style="padding:8px 10px 8px 0;"><div style="width:22px;height:22px;border-radius:11px;background-color:${VOICE_COLOR[x.voice]};color:#fff;font:700 10px/22px ${SANS};text-align:center;">${VOICE_NAME[x.voice][0]}</div></td><td style="padding:8px 0;border-top:1px solid ${C.rule};font-family:${SANS};font-size:13px;line-height:1.5;color:${C.ink2};"><b style="color:${C.ink};">${VOICE_NAME[x.voice]} · ${STANCE_LABEL[x.stance]}.</b> ${esc(x.line)}</td></tr>`)
    .join("");
  // The email teases, the app is home: the button opens this trade on /home,
  // which carries the same offer button (Isaiah, 2026-11-25).
  const offerUrl = tradeHref(appUrl, m, c, season);
  const action =
    m.tier === "pro"
      ? `<div style="margin-top:14px;">${button(`Open the offer to ${esc(c.buyer.label)}`, offerUrl)}</div>`
      : locked(appUrl);
  return card(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td>${kicker(`Worth trying · ${i + 1} of ${m.cards.length} · ${esc(c.leagueName)}`, C.amber)}</td><td align="right">${chip(deadlineChip(c), "red")}</td></tr></table>
${h(esc(cardTitle(c)), 21, 10)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr>${tiles}</tr></table>
<div style="margin-top:18px;">${kicker("Where the three analysts land")}</div><div style="margin-top:10px;">${scale(c)}</div>
<div style="margin-top:10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${voices}</table></div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;background-color:${C.amberBg};border-radius:8px;"><tr><td style="padding:12px 14px;font:14px/1.5 ${SANS};color:${C.ink};"><b>${esc(verdictHead(c))}</b> ${askRowsHtml(c) ?? esc(verdictLine(c).slice(verdictHead(c).length + 1))}<div style="margin-top:8px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">If it doesn't land:</b> ${esc(fallbackLine(c))}</div></td></tr></table>
${action}`,
    C.amber,
  );
}
/** What the rungs are made of, said truthfully (design QA 2026-11-27: picks are not bench players). */
function askPoolLine(a: NonNullable<TradeCard["buyer"]["ask"]>): string {
  const pieces = [a.great, a.fair, a.floor].flatMap((r) => (r ? [r, ...(r.plus ? [r.plus] : [])] : []));
  const picks = pieces.some((r) => r.position === "PICK");
  const players = pieces.some((r) => r.position !== "PICK");
  if (picks && players) return "Their bench players no older than him and their own draft picks, all";
  if (picks) return "Their own draft picks, all";
  return "All are bench players no older than him,";
}
/** The ask range as three scannable rows (same rungs as askLine). */
function askRowsHtml(c: TradeCard): string | null {
  const a = c.buyer.ask;
  if (!a || (!a.fair && !a.floor && !a.great)) return null;
  const rows = ([["Great return", a.great], ["Fair, about even", a.fair], ["Least worth taking", a.floor]] as const)
    .filter(([, r]) => r)
    .map(([l, r]) => `<tr><td valign="top" style="padding:6px 10px 0 0;font:600 11px ${SANS};color:${C.amber};white-space:nowrap;text-transform:uppercase;letter-spacing:.06em;">${l}</td><td style="padding:5px 0 0;font:600 14px/1.4 ${SANS};color:${C.ink};">${esc(rung(r!, c.buyer.label))}</td></tr>`)
    .join("");
  return `Ask ${esc(c.buyer.label)} for one of these, best first. ${askPoolLine(a)} within 15% of his value by the engine's trade values:<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:4px;">${rows}</table>`;
}
function locked(appUrl: string): string {
  const rows = [["A message ready to paste", 130], ["Fallback ask if they say no", 90]] as const;
  const r = rows.map(([a, w]) => `<tr><td style="padding:7px 0;border-top:1px solid ${C.rule};font-family:${SANS};font-size:13px;color:${C.ink2};">${a}</td><td align="right" style="padding:7px 0;border-top:1px solid ${C.rule};"><span style="display:inline-block;width:${w}px;height:10px;border-radius:5px;background-color:#E2DCCF;"></span></td></tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;background-color:#F7F4EE;border:1px dashed #CFC6B4;border-radius:8px;"><tr><td style="padding:14px 16px;">${kicker("Pro · The offer", C.amber)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">${r}</table><p style="margin:10px 0 0;font-family:${SANS};font-size:13px;"><a href="${esc(appUrl)}/pricing" style="color:${C.amber};font-weight:600;text-decoration:none;">Get the offer and the message &rarr;</a></p></td></tr></table>`;
}
function resultCell(l: DeskLeague): string {
  const pr = l.playoff?.result;
  if (pr) {
    const tone = pr.won == null ? C.ink2 : pr.won ? C.green : C.red;
    return `<span style="color:${tone};">${pr.won == null ? "T" : pr.won ? "W" : "L"}</span> ${fmtScore(pr.my)}-${fmtScore(pr.opp)}<div style="font:400 11px/1.35 ${SANS};color:${C.mute};white-space:normal;">${esc(pr.game)}${outcomeText(l) ? `, ${esc(outcomeText(l))}` : ""}</div>`;
  }
  const r = l.week?.result;
  if (!r) return `<span style="color:${C.mute};">No result</span>`;
  if (r.kind === "points_rank") return `${ordinal(r.rank)} in pts of ${r.teams}`;
  const strong = (t: string) => `<b style="font-weight:700;color:${C.ink};">${t}</b>`;
  const light = (t: string) => `<span style="font-weight:400;color:${C.mute};">${t}</span>`;
  if (r.won == null) return `T ${fmtScore(r.my)}-${fmtScore(r.opp)}`;
  // Your score first; the winning score bold, the losing score light.
  const tag = `<span style="color:${r.won ? C.green : C.red};">${r.won ? "W" : "L"}</span>`;
  return r.won
    ? `${tag} ${strong(fmtScore(r.my))}${light(`-${fmtScore(r.opp)}`)}`
    : `${tag} ${light(`${fmtScore(r.my)}-`)}${strong(fmtScore(r.opp))}`;
}
/** A playoff move this size or bigger is a headline mover in the week table. */
export const BIG_MOVE_PTS = 10;
function playoffCell(l: DeskLeague): string {
  if (l.playoff) return `<span style="font:600 12px/1.4 ${SANS};color:${C.ink};white-space:normal;">${esc(playoffRowLine(l))}</span>`;
  const w = l.week;
  if (l.undrafted) return `<span style="font:12px ${SANS};color:${C.mute};">No team</span>`;
  if (!w || w.playoff_now == null) return `<span style="font:12px ${SANS};color:${C.mute};">No odds yet</span>`;
  const d = playoffDelta(w) ?? 0;
  const big = Math.abs(d) >= BIG_MOVE_PTS;
  const tone = d > 0 ? C.green : C.red;
  // Big movers pop as a filled pill; small moves stay quiet; no change prints nothing.
  const arrow = d === 0
    ? ""
    : big
      ? ` <span style="display:inline-block;font:700 12px/1 ${SANS};color:#fff;background-color:${tone};padding:4px 7px;border-radius:999px;white-space:nowrap;">${d > 0 ? "+" : "&minus;"}${Math.abs(d)}</span>`
      : ` <span style="font:600 11px ${SANS};color:${tone};white-space:nowrap;">${d > 0 ? "+" : "&minus;"}${Math.abs(d)}</span>`;
  return `<span style="font:700 ${big ? 17 : 15}px ${SANS};color:${C.ink};">${fmtPct(w.playoff_now)}</span>${arrow}`;
}
function recsCell(n: number, href: string): string {
  if (n === 0) return "";
  return `<a href="${esc(href)}" style="display:inline-block;font:700 12px ${SANS};color:#fff;background-color:${C.amberDeep};padding:6px 10px;border-radius:999px;text-decoration:none;white-space:nowrap;">${n} ${n > 1 ? "trades" : "trade"} &rarr;</a>`;
}
/** Leagues that need you first, then the biggest playoff swings, then quiet ones. */
export function weekOrder(m: TradeDeskModel): DeskLeague[] {
  const recs = (l: DeskLeague) => m.recsByLeague[l.leagueId] ?? 0;
  const move = (l: DeskLeague) => Math.abs(playoffDelta(l.week) ?? 0);
  return [...m.leagues].sort((a, b) => recs(b) - recs(a) || playoffRank(a) - playoffRank(b) || move(b) - move(a) || Number(!!b.week) - Number(!!a.week));
}
/** A regular-season league with no trade worth trying and an odds move under BIG_MOVE_PTS: the row a shortened email folds into one line. */
export function isQuietWeekRow(m: TradeDeskModel, l: DeskLeague): boolean {
  return !l.playoff && (m.recsByLeague[l.leagueId] ?? 0) === 0 && Math.abs(playoffDelta(l.week) ?? 0) < BIG_MOVE_PTS;
}
const weekRecord = (l: DeskLeague) => (l.week ? `${l.week.record.wins}-${l.week.record.losses}${l.week.record.ties ? `-${l.week.record.ties}` : ""}` : "");
function weekHtml(m: TradeDeskModel, appUrl: string, fold = false): string {
  const td = (x: string, extra = "") => `<td style="padding:10px 6px 10px 0;border-top:1px solid ${C.rule};${extra}">${x}</td>`;
  // No trade in any league: drop the "Worth trying" column instead of printing it empty.
  const anyRecs = m.leagues.some((l) => (m.recsByLeague[l.leagueId] ?? 0) > 0);
  const quietRows = fold ? weekOrder(m).filter((l) => isQuietWeekRow(m, l)) : [];
  const quietIds = new Set(quietRows.map((l) => l.leagueId));
  const quietLine = quietRows.length
    ? `<tr><td colspan="${anyRecs ? 4 : 3}" style="padding:10px 0;border-top:1px solid ${C.rule};font:13px/1.6 ${SANS};color:${C.ink2};">${esc(QUIET_LEAGUES_LABEL(quietRows.length))} ${quietRows.map((l) => `<a href="${esc(leagueHref(appUrl, m, l.leagueId))}" style="color:${C.ink};">${esc(l.leagueName)}</a>${weekRecord(l) ? ` (${weekRecord(l)})` : ""}`).join(", ")}</td></tr>`
    : "";
  const rows = weekOrder(m)
    .filter((l) => !quietIds.has(l.leagueId))
    .map((l) => {
      const rec = l.week ? `${l.week.record.wins}-${l.week.record.losses}${l.week.record.ties ? `-${l.week.record.ties}` : ""}` : "";
      const quiet = (m.recsByLeague[l.leagueId] ?? 0) === 0 && Math.abs(playoffDelta(l.week) ?? 0) < BIG_MOVE_PTS;
      return `<tr>${td(`<div style="font:${quiet ? 400 : 600} 13px/1.3 ${SANS};color:${quiet ? C.ink2 : C.ink};">${esc(l.leagueName)}</div><div style="font:11px ${SANS};color:${C.mute};">${KIND_LABEL[l.kind]}${rec ? ` · <span style="white-space:nowrap;">${rec}</span>` : ""}</div>`)}${td(resultCell(l), `font:600 13px ${SANS};color:${C.ink2};white-space:nowrap;`)}${td(playoffCell(l))}${anyRecs ? `<td align="right" style="padding:10px 0;border-top:1px solid ${C.rule};">${recsCell(m.recsByLeague[l.leagueId] ?? 0, leagueHref(appUrl, m, l.leagueId))}</td>` : ""}</tr>`;
    })
    .join("");
  // A league with no read says why, with or without a week row (design-qa on #895: a no-roster league has a 0-0 week).
  // "In 12 Man., no read ..." never puts a colon after a league name that ends in "." (#829 lint).
  const notes = m.leagues.filter((l) => !l.verdict && !l.playoff && l.note).map((l) => `In ${esc(l.leagueName.trim())}, ${esc(l.note!.charAt(0).toLowerCase() + l.note!.slice(1))}`);
  const swing = biggestSwing(m);
  return card(`${kicker(`Week ${m.resultsWeek} ${acrossLeagues(m.leagues.map((l) => l.leagueName))}`)}
${(playoffHeadline(m) ?? weekHeadline(m)) ? h(esc((playoffHeadline(m) ?? weekHeadline(m))!), 20, 8) : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;"><tr><td style="padding:0 10px 6px 0;">${kicker("League")}</td><td style="padding:0 6px 6px 0;">${kicker(`Week ${m.resultsWeek}`)}</td><td style="padding:0 6px 6px 0;">${kicker(m.leagues.some((l) => l.playoff) ? `Week ${m.aheadWeek}` : "Playoffs")}</td>${anyRecs ? `<td align="right" style="padding-bottom:6px;">${kicker("Worth trying")}</td>` : ""}</tr>${rows}${quietLine}</table>
${swing ? p(esc(swing), 13, C.mute, 10) : ""}${notes.length ? p(notes.join("<br>"), 12, C.mute, 8) : ""}`);
}
function shiftsHtml(m: TradeDeskModel, appUrl: string): string {
  const rows = allShifts(m);
  if (rows.length === 0) return "";
  // One column (Isaiah, 2026-12-01: "layout looks kind of ugly"): the name,
  // league and range move on one line, the why under it, and the "for you"
  // move full width under that, so nothing sits in a half-empty column.
  const rangeText = (r: PlayoffRange) => `<span style="font:600 12px ${SANS};color:${({ green: C.green, amber: C.amber, red: C.red, blue: C.blue, grey: C.ink2, dark: C.ink } as const)[RANGE_TONE[r]]};">${RANGE_LABEL[r]}</span>`;
  const body = rows
    .map((s, i) => {
      const mv = s.from && s.to
        ? `${rangeText(s.from)}<span style="color:${C.mute};font:12px ${SANS};"> &rarr; </span>${rangeText(s.to)}`
        : `<span style="font:600 12px ${SANS};color:${C.red};">Key injury</span>`;
      const fy = forYou(s, m);
      const role = fy == null ? "" : m.tier === "pro"
        ? `<div style="margin-top:6px;padding:6px 0 6px 10px;border-left:3px solid ${ROLE_TONE[fy.role]};font:600 12px/1.4 ${SANS};color:${C.ink};">${esc(fy.text)}</div>`
        : `<div style="margin-top:6px;width:120px;height:10px;border-radius:5px;background-color:#E2DCCF;"></div>`;
      return `<tr><td style="padding:10px 0;${i ? `border-top:1px solid ${C.rule};` : ""}"><div style="font:600 13px/1.4 ${SANS};color:${C.ink};">${esc(s.manager)} <span style="font:400 12px ${SANS};color:${C.mute};">${esc(s.league)}</span> <span style="color:${C.rule};">|</span> ${mv}</div><div style="margin-top:2px;font:12px/1.45 ${SANS};color:${C.ink2};">${esc(s.why)}</div>${role}</td></tr>`;
    })
    .join("");
  const freeLink = m.tier === "free" ? `<p style="margin:10px 0 0;font:13px ${SANS};"><a href="${esc(appUrl)}/pricing" style="color:${C.amber};font-weight:600;text-decoration:none;">See who could buy or sell to you &rarr;</a></p>` : "";
  return card(`${kicker("League shifts since last week")}
${h(esc(shiftsHeadline(rows, m)), 20, 8)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${body}</table>
${p(RANGES_LEGEND, 11, C.mute, 6)}${freeLink}`);
}

// ---------- look-back (Isaiah, 2026-12-01: "some reflection on the last week") ----------
// Two cards in the layout he approved (look-back/email_680.png): "Week N,
// checked" grades every call the emails made, then "Lineups in hindsight"
// puts each league's best possible lineup next to yours.
const fmtPts = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, "");
export interface LookBackRow { leagueId: string; league: string; lb: NonNullable<NonNullable<DeskLeague["lookBack"]>["lineup"]> }
/** Leagues with a readable lineup, the ones a better lineup would have flipped first, then the most points left. */
export function lookBackRows(m: TradeDeskModel): LookBackRow[] {
  return m.leagues
    .flatMap((l) => (l.lookBack?.lineup ? [{ leagueId: l.leagueId, league: l.leagueName, lb: l.lookBack.lineup }] : []))
    .sort((a, b) => Number(b.lb.flipped) - Number(a.lb.flipped) || b.lb.left - a.lb.left);
}
export function lookBackCalls(m: TradeDeskModel): CallReceipt[] {
  return m.leagues.flatMap((l) => l.lookBack?.calls ?? []);
}
export function checkedCalls(m: TradeDeskModel): CheckedCall[] {
  const order: Record<CallGrade, number> = { wrong: 0, right: 1, stale: 2, jan: 3, gone: 3 };
  return m.leagues.flatMap((l) => l.lookBack?.checked ?? []).sort((a, b) => order[a.grade] - order[b.grade]);
}
const notGradedAll = (m: TradeDeskModel) => m.leagues.flatMap((l) => l.lookBack?.notGraded ?? []);
/** The look-back renders whenever a league has a result to look back on. */
export function hasLookBack(m: TradeDeskModel): boolean {
  return m.leagues.some((l) => l.lookBack);
}
export const GRADE: Record<CallGrade, { label: string; tone: Tone }> = {
  right: { label: "Right", tone: "green" },
  wrong: { label: "Wrong", tone: "red" },
  // A move you had already made when the email went out: neither right nor wrong, so a neutral pill (design-qa #391 round 2).
  stale: { label: "No credit", tone: "grey" },
  jan: { label: "Open", tone: "amber" },
  gone: { label: "Traded", tone: "grey" },
};
export function callsHeadline(m: TradeDeskModel): string {
  const cs = checkedCalls(m);
  // Game day sends on GAME_DAY_CRON's day (Saturday since 2026-12-05); the day before is only the Hold notice (design-qa #317).
  if (cs.length === 0) return `Week ${m.resultsWeek} had no game-day calls to grade. The next ones come with ${GAME_DAY_WEEKDAY}'s game-day email${m.nextGameDay ? ` (${m.nextGameDay})` : ""} and are graded here the Tuesday after.`;
  // A stale call (a move you had already made when the email went out) is Wrong with no credit, but it
  // was never a real call: the headline counts real calls and names the stale ones apart (design-qa #391).
  const stale = cs.filter((c) => c.grade === "stale").length;
  const real = cs.filter((c) => c.grade !== "stale");
  const staleLine = stale ? `${stale === 1 ? "1 call was" : `${stale} calls were`} a move you had already made when the email went out: no credit.` : "";
  if (real.length === 0) return `Last week's emails made ${plural(stale, "call")}, and ${stale === 1 ? "it was" : "each was"} a move you had already made when the email went out: no credit.`;
  const right = real.filter((c) => c.grade === "right").length;
  const wrong = real.filter((c) => c.grade === "wrong").length;
  const later = real.filter((c) => c.grade === "jan" || c.grade === "gone").length;
  const graded = right + wrong;
  const parts = [`Last week's emails made ${plural(real.length, "real call")}.`];
  if (graded) parts.push(wrong === 0 ? `${right === 1 ? "It was" : `All ${right} were`} right.` : right === 0 ? `${wrong === 1 ? "It was" : `${graded === wrong && graded > 1 ? "All " : ""}${wrong} were`} wrong.` : `${right} right, ${wrong} wrong.`);
  if (later) parts.push(later === real.length ? (later === 1 ? "It is a sell call January decides." : "Each is a sell call January decides.") : `${later === 1 ? "The other is a sell call" : `${later} are sell calls`} January decides.`);
  if (staleLine) parts.push(staleLine);
  return parts.join(" ");
}
/** The note under the pill, left out when it would repeat the pill ("No credit" over "no credit"). */
export const subOf = (c: CheckedCall) => (c.sub.toLowerCase() === GRADE[c.grade].label.toLowerCase() ? "" : c.sub);
export const callChips = (cs: CheckedCall[]) => {
  const right = cs.filter((c) => c.grade === "right").length;
  const wrong = cs.filter((c) => c.grade === "wrong").length;
  const stale = cs.filter((c) => c.grade === "stale").length;
  const later = cs.filter((c) => c.grade === "jan" || c.grade === "gone").length;
  // Chips count what the headline counts: stale calls are never right or wrong (design-qa #391 round 2).
  return [right || wrong ? chip(`${right} right`, "green") : "", wrong ? chip(`${wrong} wrong`, "red") : "", stale ? chip(`${stale} no credit`, "grey") : "", later ? chip(`${later} open till Jan`, "amber") : ""].filter(Boolean).join(" ");
};
export function lookBackHeadline(m: TradeDeskModel): string | null {
  const rows = lookBackRows(m);
  if (rows.length === 0) return null;
  const left = rows.filter((r) => r.lb.left >= 0.1);
  if (left.length === 0) return `Every lineup you set in Week ${m.resultsWeek} was the best one you could have started.`;
  const total = left.reduce((s, r) => s + r.lb.left, 0);
  const flipped = left.filter((r) => r.lb.flipped);
  const tail = flipped.length === 0
    ? "Not one swap would have flipped a game."
    : flipped.length === 1
      ? `The best lineup would have won in ${flipped[0].league}.`
      : `The best lineups would have won in ${plural(flipped.length, "league")}.`;
  return `${fmtPts(total)} points sat on your benches. ${tail}`;
}
export function swapLine(s: LineupSwap): string {
  return s.started ? `${s.sat.name} ${fmtPts(s.sat.pts)} for ${s.started.name} ${fmtPts(s.started.pts)}` : `${s.sat.name} ${fmtPts(s.sat.pts)} for an empty slot`;
}
/** "Barkley avg 9.0, Hill 3.8: not visible", the pre-kickoff read on the swap. */
export function swapAvgLine(s: LineupSwap): string | null {
  const lastName = pairNamer(s);
  if (s.started && s.startedTag) {
    const tag = `${lastName(s.started.name)} is listed ${s.startedTag} and scored 0: check tags before kickoff`;
    return s.satAvg != null && s.startedAvg != null ? `${lastName(s.started.name)} avg ${s.startedAvg.toFixed(1)}, ${lastName(s.sat.name)} ${s.satAvg.toFixed(1)}, but ${tag}` : tag;
  }
  if (s.satAvg == null || !s.started || s.startedAvg == null) return null;
  return `${lastName(s.started.name)} avg ${s.startedAvg.toFixed(1)}, ${lastName(s.sat.name)} ${s.satAvg.toFixed(1)}: ${s.visible ? "arguable" : "not visible"}`;
}
export function lookBackResult(lb: LookBackRow["lb"]): string {
  // An empty lineup reads "no points", never "0.0 pts" (the zero-value lint, 2026-12-02 Send now).
  if (lb.opp == null || lb.won == null) return lb.actual < 0.05 ? "no points" : `${fmtScore(lb.actual)} pts`;
  return `${lb.won ? "W" : "L"} ${fmtScore(lb.actual)}-${fmtScore(lb.opp)}`;
}
export function callLine(c: CallReceipt): string {
  return `${c.leagueName}: ${checkedTradeCallText(c)}`;
}
const checkedTradeCallText = (c: CallReceipt) => (c.outcome === "gone" ? `${c.player} is off your roster now.` : `you passed on selling ${c.player}.`);
/** The look-back's action line: always an action or an explicit "No action, because". */
export function lookBackAction(m: TradeDeskModel): { lead: string; rest: string } {
  const rows = lookBackRows(m);
  // A starter listed Out who scored 0 is the plainest miss: lead with it (2026-12-01, Loveland in Europa).
  const tagged = rows.flatMap((r) => r.lb.swaps.filter((s) => s.startedTag && s.started).slice(0, 1).map((s) => ({ r, s })));
  if (tagged.length) {
    const { r, s } = tagged[0];
    return {
      lead: "Check injury tags before kickoff.",
      rest: `In ${r.league}, ${s.started!.name} scored 0 in your lineup and is listed ${s.startedTag}, while ${s.sat.name} scored ${fmtScore(s.sat.pts)} on your bench. Before Sunday, swap any starter tagged Out or Doubtful for a healthy bench player at his position.`,
    };
  }
  const arguable = rows.flatMap((r) => r.lb.swaps.filter((s) => s.visible && s.started).slice(0, 1).map((s) => ({ r, s })));
  if (arguable.length === 0) return { lead: "No lineup habit to change.", rest: "None of the big misses was visible before kickoff: each bench player had averaged less than the starter he sat behind." };
  const { r, s } = arguable[0];
  const lastName = pairNamer(s);
  // A named move with units, not a generic rule (design-qa #317: "start the bench player" on 12.5 vs 9.9 with no units).
  return {
    lead: `Recheck ${lastName(s.sat.name)} vs ${lastName(s.started!.name)} before Sunday.`,
    rest: `In ${r.league}, ${s.sat.name} averaged ${s.satAvg!.toFixed(1)} pts per game to ${s.started!.name}'s ${(s.startedAvg ?? 0).toFixed(1)} going into Week ${m.resultsWeek}, and ${lastName(s.started!.name)} stayed in. If those averages still lead by that much, start ${lastName(s.sat.name)}.`,
  };
}
const CALLS_ACTION = "No action this week. Every call above is settled or locked. This week's calls are earlier in this email.";
const HOW_WE_GRADE = "How calls are graded: a call is Right when following it scored more than the alternative it named, Wrong when the alternative scored more. No credit marks a move you had already made when the email went out. Open marks a sell call you did not take; its value is checked in January. Fixes you would have made anyway are listed, not graded, and a call to keep a clear starter in is left out.";
const actionBox = (lead: string, rest: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr><td style="background-color:${C.amberBg};border-radius:8px;padding:12px 14px;font:14px/1.5 ${SANS};color:${C.ink};"><b>${esc(lead)}</b> ${esc(rest)}</td></tr></table>`;
function callsCardHtml(m: TradeDeskModel): string {
  const cs = checkedCalls(m);
  const ng = notGradedAll(m);
  const rows = cs
    .map((c) => {
      const g = GRADE[c.grade];
      return `<tr><td valign="top" style="padding:12px 10px 12px 0;border-top:1px solid ${C.rule};">${kicker(`${esc(c.leagueName)} · ${esc(c.source)}`)}<div style="margin-top:4px;font:700 14px/1.35 ${SANS};color:${C.ink};">"${esc(c.quote)}"</div><div style="font:13px/1.45 ${SANS};color:${C.ink2};">${esc(c.did)}</div>${c.why ? `<div style="margin-top:6px;font:13px/1.5 ${SANS};color:${C.ink2};">${esc(c.why)}</div>` : ""}</td><td valign="top" align="right" width="92" style="padding:12px 0;border-top:1px solid ${C.rule};">${chip(g.label, g.tone)}${subOf(c) ? `<div style="margin-top:6px;font:11px/1.35 ${SANS};color:${C.mute};">${esc(subOf(c))}</div>` : ""}</td></tr>`;
    })
    .join("");
  return card(`${kicker(`Week ${m.resultsWeek}, checked · the calls that could have changed something`)}
${cs.length ? h(esc(callsHeadline(m)), 20, 8) : p(esc(callsHeadline(m)), 15, C.ink2, 8)}${cs.length ? `<div style="margin-top:10px;line-height:2;">${callChips(cs)}</div>` : ""}
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;">${rows}</table>` : ""}${ng.length ? p(esc(`Not graded: ${ng.join(" and ")}. You'd have done ${ng.length === 1 ? "it" : "them"} anyway, so ${ng.length === 1 ? "it proves" : "they prove"} nothing.`), 12, C.mute, 10) : ""}${cs.length ? actionBox("No action this week.", CALLS_ACTION.replace(/^No action this week\. /, "")) + p(esc(HOW_WE_GRADE), 11, C.mute, 14) : ""}`, C.gold);
}
/** Best ball sets its own lineup, so it has no hindsight row; say so instead of leaving it out silently. */
export function bestBallSkipped(m: TradeDeskModel): string | null {
  const bb = m.leagues.filter((l) => l.kind === "best_ball" && !l.lookBack?.lineup).map((l) => l.leagueName.trim());
  if (!bb.length) return null;
  return `Not here: ${bb.join(" and ")}. Best ball picks your lineup for you, so there is no bench call to check.`;
}
function lookBackHtml(m: TradeDeskModel): string {
  if (!hasLookBack(m)) return "";
  // "Lineups in hindsight" left the email (Isaiah, 2026-12-07); the calls card stays.
  return callsCardHtml(m);
}
function lookBackText(m: TradeDeskModel): string[] {
  if (!hasLookBack(m)) return [];
  const out = ["", `WEEK ${m.resultsWeek}, CHECKED`, callsHeadline(m)];
  for (const c of checkedCalls(m)) {
    out.push(`  - ${c.leagueName} · ${c.source}: "${c.quote}" ${GRADE[c.grade].label}${subOf(c) ? ` (${subOf(c)})` : ""}.`, `    ${c.did}${c.why ? ` ${c.why}` : ""}`);
  }
  const ng = notGradedAll(m);
  if (ng.length) out.push(`Not graded: ${ng.join(" and ")}.`);
  if (checkedCalls(m).length) out.push(CALLS_ACTION, HOW_WE_GRADE);
  return out;
}

// ---------- worth claiming (waivers.ts) ----------
/** Every player the add needs cut: one drop, plus more when the roster is over its limit. */
const dropNames = (c: WaiverClaim) => [c.drop, ...(c.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => d != null).map((d) => d.name).join(" and ");
export const claimTitle = (c: WaiverClaim) => (c.drop ? `Add ${c.add.name}, drop ${endSentence(dropNames(c))}` : `Add ${endSentence(c.add.name)}`);
export const claimValue = (c: WaiverClaim) =>
  c.reasonKind === "empty_slot"
    ? `${c.add.name}${c.add.team ? ` (${c.add.team})` : ""} is the best healthy ${c.position} on waivers, ${valuePts(c.add.value)} on the 0-100 value scale.`
    : c.drop ? `${c.add.name} is worth ${valuePts(c.add.value)} on the 0-100 value scale to ${c.drop.name}'s ${c.drop.value < 1 ? "under 1" : c.drop.value}.` : `${c.add.name} is worth ${valuePts(c.add.value)} on the 0-100 value scale.`;
/** Why this drop, and the close second when there is one (Isaiah, 2026-12-01: "which player to drop is agonizing"). */
export const claimDrop = (c: WaiverClaim) =>
  [
    c.dropChangedFrom?.length ? `Updated since the brief, which said drop ${c.dropChangedFrom.join(" and ")}.` : null,
    c.dropWhy,
    // The three analysts on the drop (dropVoices), one line: agreement or the named dissent.
    c.dropVoices?.summary ?? null,
    c.dropAlt && c.dropVoices?.agree !== false ? `Close call: ${c.dropAlt.name} (${c.dropAlt.value}) is the other option.` : null,
  ]
    .filter(Boolean)
    .join(" ");
/**
 * The Coach prefill: the brief's exact call, short enough to read and edit
 * in a phone's input box. Coach's drop list and analysts run the same
 * engine, so it opens from this call (Isaiah, 2026-12-03).
 */
/**
 * `from: "app"`: the prefill opened from /home or a league page. A claim
 * there may never have been emailed (a new signup has no brief yet), so it
 * states the call without "The brief says" (ad funnel audit 2026-12-04:
 * a first-visit Coach box opened "The brief says no claim in 777.").
 */
export type AskFrom = { from?: "brief" | "app" };
export const claimAsk = (c: WaiverClaim, opts: AskFrom = {}) => {
  const lg = c.leagueName.trim();
  const end = lg.endsWith(".") ? "" : ".";
  const says = opts.from === "app" ? "" : "The brief says ";
  const cap = (x: string) => (says ? x : x.charAt(0).toUpperCase() + x.slice(1));
  if (c.drop && c.dropChangedFrom?.length) return `Add ${c.add.name}, drop ${dropNames(c)} in ${lg}${end} Is that the right drop?`;
  return c.drop
    ? `${says}${cap(`add ${c.add.name}, drop ${dropNames(c)} in ${lg}${end}`)} Is that the right drop?`
    : `${says}${cap(`add ${c.add.name} in ${lg}${end}`)} Should I?`;
};
export function claimCoachHref(appUrl: string, m: TradeDeskModel, c: WaiverClaim): string {
  const base = leagueHref(appUrl, m, c.leagueId, "/coach");
  return `${base}${base.includes("?") ? "&" : "?"}ask=${encodeURIComponent(claimAsk(c))}`;
}
export const CLAIM_NOTE = "No bid amount yet: the brief names one once bids can be graded.";
function claimsHtml(m: TradeDeskModel, appUrl: string): string {
  const cs = m.claims ?? [];
  if (!cs.length) return "";
  return cs
    .map((c, i) =>
      card(`${kicker(`Worth claiming${cs.length > 1 ? ` · ${i + 1} of ${cs.length}` : ""} · ${esc(c.leagueName)}`, C.green)}
${h(esc(claimTitle(c)), 22, 8)}
<div style="margin-top:8px;line-height:2;">${c.runsLabel ? chip(esc(c.runsLabel), "green") : ""}${claimActionChip(c) ? ` ${chip(esc(claimActionChip(c)!), "grey")}` : ""}</div>
${p(esc(c.reason), 15, C.ink, 6)}${p(esc(claimValue(c)), 13, C.ink2, 6)}${claimDrop(c) ? p(esc(claimDrop(c)), 13, C.ink2, 6) : ""}
<div style="margin-top:14px;">${button(c.drop ? "Talk the drop through with Coach &rarr;" : "Ask Coach about this claim &rarr;", claimCoachHref(appUrl, m, c))}</div>
${p(`<a href="${esc(leagueHref(appUrl, m, c.leagueId))}" style="color:${C.ink2};">Open ${esc(c.leagueName)}</a>`, 12, C.ink2, 8)}
${i === cs.length - 1 && !cs.every((x) => x.addNow) ? p(CLAIM_NOTE, 11, C.mute, 10) : ""}`, C.green),
    )
    .join("");
}
/** The Coach prefill for a withdrawn stash claim. */
const holdAdds = (h: ClaimHold) => {
  const n = [h.add, ...(h.alsoAdds ?? [])].map((a) => a.name);
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}`;
};
export const holdAsk = (h: ClaimHold, opts: AskFrom = {}) =>
  h.changedFrom
    ? `The brief said ${h.changedFrom} in ${h.leagueName.trim()}; now the engine says no claim. Should I still make that move?`
    : `${opts.from === "app" ? "No claim" : "The brief says no claim"} in ${h.keep ? `${beforeMark(h.leagueName)}, keep ${h.keep.name}` : h.leagueName.trim()}. Is ${holdAdds(h)} worth a spot?`;
export function holdCoachHref(appUrl: string, m: TradeDeskModel, h: ClaimHold): string {
  const base = leagueHref(appUrl, m, h.leagueId, "/coach");
  return `${base}${base.includes("?") ? "&" : "?"}ask=${encodeURIComponent(holdAsk(h))}`;
}
function claimsText(m: TradeDeskModel, appUrl: string): string[] {
  const cs = m.claims ?? [];
  return cs.flatMap((c, i) => [
    `WORTH CLAIMING${cs.length > 1 ? ` ${i + 1} OF ${cs.length}` : ""} · ${c.leagueName}${c.runsLabel ? ` · ${c.runsLabel}` : ""}${claimActionChip(c) ? ` · ${claimActionChip(c)}` : ""}`,
    claimTitle(c),
    c.reason,
    claimValue(c),
    ...(claimDrop(c) ? [claimDrop(c)] : []),
    `Talk it through with Coach: ${claimCoachHref(appUrl, m, c)}`,
    ...(i === cs.length - 1 && !cs.every((x) => x.addNow) ? [CLAIM_NOTE] : []),
    "",
  ]);
}


// ---------- Your dynasty plans ----------
const PLAN_PURPLE = "#6D28D9";
const PLAN_TINT = "#F3EEFF";
const PLAN_CELL = "#F7F5F0";
const dot = (color: string) => `<span style="display:inline-block;width:8px;height:8px;border-radius:4px;background-color:${color};margin-right:6px;vertical-align:1px;"></span>`;
/** The map: 3 columns of roster value, 2 rows of future picks, Middle spanning both. Laid out from planMap (the classifier's rules). */
function plansMapHtml(s: PlansSection): string {
  const cell = (c: PlansSection["map"][number]) => {
    const tint = c.plan === "rebuilder" || c.plan === "tank" ? PLAN_TINT : PLAN_CELL;
    const names = c.leagues.map((l) => `<div style="margin-top:3px;font:600 12px/1.3 ${SANS};color:${C.ink};">${dot(l.dot)}${esc(l.name)}${l.note ? ` <span style="font-weight:400;color:${C.mute};">(${esc(l.note)})</span>` : ""}</div>`).join("");
    return `<td valign="top" rowspan="${c.rows.length}" width="33%" bgcolor="${tint}" style="padding:8px;background-color:${tint};border:2px solid #FFFFFF;"><div style="font:700 12px ${SANS};color:${PLAN_PURPLE};">${esc(planName(c.plan))}</div>${c.rowNote ? `<div style="font:11px/1.3 ${SANS};color:${C.mute};">${c.rowNote}</div>` : ""}${names}</td>`;
  };
  const at = (col: number, row: 0 | 1) => s.map.find((c) => c.col === col && c.rows[0] === row);
  const rowHtml = (row: 0 | 1) => [0, 1, 2].map((col) => { const c = at(col, row); return c ? cell(c) : ""; }).join("");
  const head = ["Roster value: low", "middle", "top 3"].map((t) => `<td align="center" style="font:600 10px ${SANS};color:${C.mute};padding-bottom:3px;">${t}</td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;table-layout:fixed;"><tr>${head}</tr><tr>${rowHtml(0)}</tr><tr>${rowHtml(1)}</tr></table>
<div style="margin-top:4px;font:11px/1.4 ${SANS};color:${C.mute};">Rows: future picks. Left column: bottom half in roster value.</div>`;
}
function plansEntryHtml(e: PlansEntry, m: TradeDeskModel, appUrl: string): string {
  const c = e.card;
  const href = `${leagueHref(appUrl, m, e.leagueId)}#plan`;
  const planChip = `<span style="display:inline-block;padding:2px 8px;border-radius:10px;background-color:${PLAN_PURPLE};font:700 11px ${SANS};color:#fff;">${esc(c.chip).replace(" \u00b7 ", " &middot; ")}</span>`;
  const verdict = c.verdict ? `<div style="margin-top:8px;"><span style="display:inline-block;padding:1px 7px;border-radius:10px;border:1px solid ${C.mute};font:600 11px ${SANS};color:${C.ink2};">${esc(c.verdict.label)}</span></div>` : "";
  return `<div style="padding:14px 0;border-top:1px solid ${C.rule};"><span style="font:700 11px ${SANS};letter-spacing:.04em;text-transform:uppercase;color:${C.ink};">${dot(e.dot)}${esc(e.leagueName)}</span>
<div style="margin-top:6px;">${planChip}</div>
<div style="margin-top:4px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(c.definitionLine)}</div>
${verdict}${c.verdictLine ? `<div style="margin-top:4px;font:700 16px/1.35 ${SERIF};color:${C.ink};">${esc(c.verdictLine)}</div>` : ""}
${c.statLine ? `<div style="margin-top:3px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(c.statLine)}</div>` : ""}
<div style="margin-top:6px;font:14px/1.45 ${SANS};color:${C.ink};">${esc(c.move.text)}${c.pickSlots ? ` ${esc(c.pickSlots)}` : ""}${c.rootLine ? ` ${esc(c.rootLine)}` : ""}</div>
<div style="margin-top:8px;font:600 14px ${SANS};"><a href="${esc(href)}" style="color:${PLAN_PURPLE};">Plan for ${esc(e.leagueName.trim())} &rarr;</a></div></div>`;
}
/** A Middle row: the plan, its ranks and its hold, plus the projected-slot line until the email is shortened to the first few plans. */
function middleLine(x: PlansSection["middles"][number], level: 0 | 1 | 2): string {
  return level < 2 && x.slots ? `${x.line} ${x.slots}` : x.line;
}
function plansCompactRows(s: PlansSection, level: 1 | 2): { rows: PlansEntry[]; more: number } {
  const rows = level === 2 ? s.entries.slice(0, COMPACT_PLAN_ROWS) : s.entries;
  return { rows, more: s.entries.length - rows.length };
}
/** One line per plan: the chip, the verdict word, and the fact that earns it (a leak names the pick and who has it). */
function plansEntryLine(e: PlansEntry): string {
  const c = e.card;
  const head = [c.chip.replace(" \u00b7 ", ", "), c.verdict?.label].filter(Boolean).join(". ");
  return c.verdictLine ? `${head}. ${c.verdictLine.replace(/\.$/, "")}` : head;
}
/** Said above a shortened plans section, so the reader knows the full card is one tap away. */
export const PLANS_SHORTENED_NOTE = "Shortened to fit this email. Tap a league to read its full plan.";
const moreLeaguesLabel = (more: number) => `${more} more ${more === 1 ? "plan" : "plans"}, each on its league page:`;
function plansCompactHtml(s: PlansSection, m: TradeDeskModel, appUrl: string, level: 1 | 2): string {
  const { rows, more } = plansCompactRows(s, level);
  const list = rows
    .map((e) => `<div style="padding:8px 0;border-top:1px solid ${C.rule};font:13px/1.45 ${SANS};color:${C.ink2};">${dot(e.dot)}<a href="${esc(`${leagueHref(appUrl, m, e.leagueId)}#plan`)}" style="font-weight:600;color:${PLAN_PURPLE};">${esc(e.leagueName)}</a>: ${esc(plansEntryLine(e))}</div>`)
    .join("");
  const rest = s.entries.slice(rows.length);
  const moreLine = more > 0
    ? `<div style="padding:8px 0;border-top:1px solid ${C.rule};font:13px/1.6 ${SANS};color:${C.ink2};">${esc(moreLeaguesLabel(more))} ${rest.map((e) => `<a href="${esc(`${leagueHref(appUrl, m, e.leagueId)}#plan`)}" style="font-weight:600;color:${PLAN_PURPLE};">${esc(e.leagueName)}</a>`).join(", ")}</div>`
    : "";
  return `<div style="margin-top:6px;font:12px/1.45 ${SANS};color:${C.mute};">${esc(PLANS_SHORTENED_NOTE)}</div><div style="margin-top:8px;">${list}${moreLine}</div>`;
}
/** One one-season league's plan (season-plan.ts): the chip, the format's rule, where it stands, its rooms and the move. */
/** The standing a season entry prints: when the section headline is this card's lead (one league), only the bracket path, so the title field is said once. */
const seasonStanding = (s: PlansSection, c: SeasonEntry["card"]) => (s.headline === c.lead ? c.path : c.standing);
function seasonEntryHtml(e: SeasonEntry, m: TradeDeskModel, appUrl: string, showMeans = true): string {
  const c = { ...e.card, standing: seasonStanding(m.plans!, e.card) };
  const href = `${leagueHref(appUrl, m, e.leagueId)}#plan`;
  const chipHtml = `<span style="display:inline-block;padding:2px 8px;border-radius:10px;background-color:${PLAN_PURPLE};font:700 11px ${SANS};color:#fff;">${esc(c.name)}</span>`;
  // A finished season has no read to give: one line, the way a Middle row is (design-qa on #739).
  if (isFinished(c.name)) {
    return `<div style="padding:10px 0;border-top:1px solid ${C.rule};font:13px/1.45 ${SANS};color:${C.ink2};"><a href="${esc(href)}" style="font-weight:600;color:${PLAN_PURPLE};">${esc(e.leagueName)}</a> ${chipHtml} ${esc([c.standing, c.move.text.replace(/^Hold: /, "").replace(/^./, (x) => x.toUpperCase())].filter(Boolean).join(" "))}</div>`;
  }
  return `<div style="padding:14px 0;border-top:1px solid ${C.rule};"><span style="font:700 11px ${SANS};letter-spacing:.04em;text-transform:uppercase;color:${C.ink};">${esc(e.leagueName)} <span style="font-weight:400;color:${C.mute};">· ${esc(KIND_LABEL[e.kind])}</span></span>
<div style="margin-top:6px;">${chipHtml}</div>
${c.standing ? `<div style="margin-top:6px;font:700 16px/1.35 ${SERIF};color:${C.ink};">${esc(c.standing)}</div>` : ""}
${showMeans ? `<div style="margin-top:4px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(c.means)}</div>` : ""}
${c.rooms ? `<div style="margin-top:4px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(c.rooms)}</div>` : ""}
<div style="margin-top:8px;font:14px/1.45 ${SANS};color:${C.ink};"><b>${c.move.kind === "move" ? "Move." : "Hold."}</b> ${esc(c.move.text.replace(/^(Move|Hold): /, "").replace(/^./, (x) => x.toUpperCase()))}</div>
<div style="margin-top:8px;font:600 14px ${SANS};"><a href="${esc(href)}" style="color:${PLAN_PURPLE};">Plan for ${esc(e.leagueName.trim())} &rarr;</a></div></div>`;
}
function seasonEntryText(e: SeasonEntry, m: TradeDeskModel, appUrl: string, showMeans = true): string[] {
  const c = { ...e.card, standing: seasonStanding(m.plans!, e.card) };
  // A finished season: no read to give, the same short card as the HTML.
  if (isFinished(c.name)) showMeans = false;
  return [`${e.leagueName} (${KIND_LABEL[e.kind].toLowerCase()}): ${c.name}`, ...(c.standing ? [c.standing] : []), ...(showMeans ? [c.means] : []), ...(c.rooms ? [c.rooms] : []), c.move.text, `Plan for ${e.leagueName.trim()} at ${leagueHref(appUrl, m, e.leagueId)}#plan`, ""];
}
/** A shortened email: one line per one-season plan, the plan name and the move, linked to the league's plan. */
function seasonCompactHtml(s: PlansSection, m: TradeDeskModel, appUrl: string): string {
  return s.seasons
    .map((e) => `<div style="padding:8px 0;border-top:1px solid ${C.rule};font:13px/1.45 ${SANS};color:${C.ink2};"><a href="${esc(`${leagueHref(appUrl, m, e.leagueId)}#plan`)}" style="font-weight:600;color:${PLAN_PURPLE};">${esc(e.leagueName)}</a>: ${esc(e.card.name)}. ${esc(e.card.move.text)}</div>`)
    .join("");
}
/** The format's rule prints once per distinct sentence: two redraft leagues share it, so the second card leaves it out. */
const firstMeans = (s: PlansSection) => s.seasons.map((e, i) => s.seasons.findIndex((x) => x.card.means === e.card.means) === i);
const plansKickerHtml = (s: PlansSection) =>
  `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};"><span style="float:right;color:${C.ink2};letter-spacing:.06em;">Week ${s.week}</span>${esc(s.kicker)}</div>`;
function plansHtml(m: TradeDeskModel, appUrl: string, level: 0 | 1 | 2 = 0): string {
  const s = m.plans;
  if (!s) return "";
  const mids = s.middles.map((x) => `<div style="padding:10px 0 0;font:13px/1.5 ${SANS};color:${C.ink2};border-top:1px solid ${C.rule};margin-top:6px;">${esc(x.leagueName)} (${esc(KIND_LABEL[x.kind].toLowerCase())}) reads ${esc(middleLine(x, level))}</div>`).join("");
  const show = firstMeans(s);
  const seasons = s.seasons.map((e, i) => seasonEntryHtml(e, m, appUrl, show[i])).join("");
  const dynasty = s.entries.length + s.middles.length > 0;
  if (!dynasty) return card(`${plansKickerHtml(s)}
${h(esc(s.headline), 21, 8)}${seasons}`, PLAN_PURPLE);
  if (level > 0) {
    return card(`${plansKickerHtml(s)}
${h(esc(s.headline), 21, 8)}${plansCompactHtml(s, m, appUrl, level as 1 | 2)}${mids}${seasonCompactHtml(s, m, appUrl)}`, PLAN_PURPLE);
  }
  return card(`${plansKickerHtml(s)}
${h(esc(s.headline), 21, 8)}${p(esc(s.sub), 14, C.ink2, 4)}${plansMapHtml(s)}${s.entries.map((e) => plansEntryHtml(e, m, appUrl)).join("")}${mids}${seasons}`, PLAN_PURPLE);
}
function plansText(m: TradeDeskModel, appUrl: string, level: 0 | 1 | 2 = 0): string[] {
  const s = m.plans;
  if (!s) return [];
  const out = [s.kicker.toUpperCase(), s.headline, ""];
  const show = firstMeans(s);
  const seasons = s.seasons.flatMap((e, i) => seasonEntryText(e, m, appUrl, show[i]));
  if (level > 0 && s.entries.length) {
    const { rows, more } = plansCompactRows(s, level as 1 | 2);
    out.push(PLANS_SHORTENED_NOTE, "");
    for (const e of rows) out.push(`${e.leagueName.trim()} plan: ${plansEntryLine(e)}. ${leagueHref(appUrl, m, e.leagueId)}#plan`);
    if (more > 0) {
      out.push(moreLeaguesLabel(more));
      for (const e of s.entries.slice(rows.length)) out.push(`${e.leagueName.trim()} plan: ${leagueHref(appUrl, m, e.leagueId)}#plan`);
    }
    for (const x of s.middles) out.push(`${x.leagueName} (${KIND_LABEL[x.kind].toLowerCase()}) reads ${middleLine(x, level)}`);
    for (const e of s.seasons) out.push(`${e.leagueName} (${KIND_LABEL[e.kind].toLowerCase()}): ${e.card.name}. ${e.card.move.text} ${leagueHref(appUrl, m, e.leagueId)}#plan`);
    out.push("");
    return out;
  }
  for (const e of s.entries) {
    const c = e.card;
    out.push(`${e.leagueName.trim()} plan: ${c.chip}`, c.definitionLine, ...(c.verdict ? [c.verdict.label] : []), ...(c.verdictLine ? [c.verdictLine] : []), ...(c.statLine ? [c.statLine] : []), `${c.move.text}${c.pickSlots ? ` ${c.pickSlots}` : ""}${c.rootLine ? ` ${c.rootLine}` : ""}`, `Plan for ${e.leagueName.trim()} at ${leagueHref(appUrl, m, e.leagueId)}#plan`, "");
  }
  for (const x of s.middles) out.push(`${x.leagueName} (${KIND_LABEL[x.kind].toLowerCase()}) reads ${middleLine(x, 0)}`);
  out.push(...seasons);
  return out;
}

// ---------- How your teams are built ----------
const BUILD_INK = "#0E7490";
/** The per-team room chips live on the map page, not in the email: the plans section above already reads each league (Isaiah, 2026-12-07). */
const BUILDS_CTA = "Open the map and tap a team to see its rooms";
/** With no picture in the email (step 4+) the link says what it is, and nothing describes dots (#534). */
const BUILDS_CTA_NO_MAP = "See the map";
const buildsCta = (level: CompactLevel) => (level >= 4 ? BUILDS_CTA_NO_MAP : BUILDS_CTA);
/**
 * The live map on /home. It carries the same signed payload as the image, so a
 * signed-out reader (most taps from a phone's mail app) lands on a view-only
 * map instead of a login wall (design-qa #441); signed in, /home scrolls to it.
 */
function buildsHref(appUrl: string, q: string | null, token: string | null = null): string {
  const base = `${appUrl.replace(/\/$/, "")}/home?item=builds`;
  // Step 5: the short token names a stored copy of the payload (map-image.ts mapToken); the URL stays small and a signed-out reader still lands on the map.
  return `${base}${q ? `&${q}` : token ? `&m=${token}` : ""}#builds`;
}
/**
 * With the picture left out (step 4+), the sub is left out too: it describes dots that are not there. The
 * section leads with its headline fact and the "See the map" link (#534).
 */
const buildsSub = (sub: string, level: CompactLevel): string => (level >= 4 ? "" : sub);
function buildsHtml(m: TradeDeskModel, appUrl: string, level: CompactLevel = 0, token: string | null = null): string {
  const s = m.builds;
  if (!s) return "";
  const q = signedMapQuery(s.map);
  // Size fallback: the signed payload prints three times (image src, image
  // link, "Open the map" link). Step 4 drops the picture and its link; step 5,
  // the last resort, drops the payload from the remaining link (signed out,
  // that link asks for sign-in first).
  const href = buildsHref(appUrl, level >= 5 ? null : q, level >= 5 ? token : null);
  const img = q && level < 4
    ? `<a href="${esc(href)}" style="display:block;margin-top:12px;"><img src="${esc(`${appUrl}/api/img/build-map?${q}`)}" width="552" alt="${esc(s.alt)}" style="display:block;width:100%;max-width:552px;height:auto;border:1px solid ${C.rule};border-radius:8px;"></a>`
    : "";
  return card(`<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${BUILDS_KICKER}</div>
${h(esc(s.headline), 21, level >= 4 ? 4 : 8)}${level >= 4 ? "" : p(esc(buildsSub(s.sub, level)), 14, C.ink2, 4)}${img}
<div style="margin-top:10px;font:600 14px ${SANS};"><a href="${esc(href)}" style="color:${BUILD_INK};">${buildsCta(level)} &rarr;</a></div>`, BUILD_INK);
}
function buildsText(m: TradeDeskModel, appUrl: string, level: CompactLevel = 0, token: string | null = null): string[] {
  const s = m.builds;
  if (!s) return [];
  const out = [BUILDS_KICKER.toUpperCase(), s.headline, ...(level >= 4 ? [] : [buildsSub(s.sub, level)]), ""];
  out.push(`${buildsCta(level)}: ${buildsHref(appUrl, level >= 5 ? null : signedMapQuery(s.map), level >= 5 ? token : null)}`, "");
  return out;
}

export function renderDeskHtml(a: DeskRenderArgs): string {
  const m = a.model;
  const hero = card(`${kicker(heroKicker(m).map(esc).join(" · "))}
${h(esc(heroHeadline(m)), 27)}
${p(esc(heroSub(m)), 15)}${m.leagues.length === 0 ? `<div style="margin-top:14px;">${button("Connect Sleeper", `${a.appUrl}/connect`)}</div>` : ""}`, C.gold);
  const cards = m.cards.map((c, i) => tradeCardHtml(c, i, m, a.appUrl, a.season)).join("");
  const founder = card(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top" width="46"><div style="width:38px;height:38px;border-radius:19px;background-color:${C.ink};color:${C.gold};font:700 14px/38px ${SERIF};text-align:center;">I</div></td><td valign="top">${p(esc(FOUNDER_REPLY), 14, C.ink2, 0)}${p("Isaiah, founder", 13, C.mute, 8)}</td></tr></table>`);
  // Order (Isaiah, 2026-12-07): what happened last week and who moved come
  // first, the moves next, the long per-league plan read last. "Lineups in
  // hindsight" and "Checked waivers" are out of the email (unclear, no action).
  const body = hero + (m.leagues.length && !noTeamYet(m.leagues) ? weekHtml(m, a.appUrl, (a.compact ?? 0) >= 3) + shiftsHtml(m, a.appUrl) : "") + cards + claimsHtml(m, a.appUrl) + (m.leagues.length ? lookBackHtml(m) : "") + buildsHtml(m, a.appUrl, a.compact ?? 0, a.mapToken ?? null) + plansHtml(m, a.appUrl, plansLevel(a.compact)) + founder;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Dynasty General weekly brief</title></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(deskSubject(m))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg};"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.night};border-radius:10px;"><tr><td style="padding:14px 8px 14px 16px;font-family:${MONO};font-size:11px;letter-spacing:.16em;color:${C.gold};font-weight:700;">DYNASTY GENERAL <span style="color:#7E8794;font-weight:400;">· WEEKLY BRIEF · BETA</span></td><td align="right" style="padding:14px 16px 14px 8px;font-family:${MONO};font-size:11px;color:#AEB6C2;">${headerRight(m, a.sendDate)}</td></tr></table></td></tr>
${body}
<tr><td style="padding:6px 4px 0;font-family:${SANS};font-size:11px;line-height:1.6;color:${C.mute};">${esc(METHOD(m))}<br>${valuesCreditHtml(C.mute)}<br>You get this because you have a Dynasty General account. <a href="${esc(a.unsubscribeUrl)}" style="color:${C.mute};">Unsubscribe</a><br>Dynasty General · ${esc(a.mailingAddress)}</td></tr>
</table></td></tr></table></body></html>`;
}

// ---------- text ----------
function weekText(m: TradeDeskModel, appUrl: string, fold = false): string[] {
  const out: string[] = [];
  out.push(`Week ${m.resultsWeek} ${acrossLeagues(m.leagues.map((l) => l.leagueName))}`.toUpperCase());
  const wh = playoffHeadline(m) ?? weekHeadline(m);
  if (wh) out.push(wh);
  const quietRows = fold ? weekOrder(m).filter((l) => isQuietWeekRow(m, l)) : [];
  const quietIds = new Set(quietRows.map((l) => l.leagueId));
  for (const l of weekOrder(m)) {
    if (quietIds.has(l.leagueId)) continue;
    const w = l.week;
    const r = w?.result;
    const res = !r ? "no result" : r.kind === "points_rank" ? `${ordinal(r.rank)} in pts of ${r.teams}` : `${r.won == null ? "T" : r.won ? "W" : "L"} ${fmtScore(r.my)}-${fmtScore(r.opp)}`;
    const po = w?.playoff_now != null ? `playoffs ${fmtPct(w.playoff_now)}${(playoffDelta(w) ?? 0) !== 0 ? ` (${(playoffDelta(w) ?? 0) > 0 ? "up" : "down"} ${Math.abs(playoffDelta(w) ?? 0)})` : ""}` : l.undrafted ? "no team" : "no odds yet";
    const recs = m.recsByLeague[l.leagueId] ?? 0;
    if (l.playoff) {
      const pres = playoffResultText(l) ?? (w?.result ? res : null);
      // "L ..., out of the playoffs" already says it; the status line would repeat it.
      out.push(`  ${l.leagueName} (${KIND_LABEL[l.kind]}${w ? `, ${w.record.wins}-${w.record.losses}` : ""}): ${pres ? `${pres}. ` : ""}${playoffRowLine(l)}`);
      continue;
    }
    out.push(`  ${l.leagueName} (${KIND_LABEL[l.kind]}${w ? `, ${w.record.wins}-${w.record.losses}` : ""}): ${res}, ${po}${recs ? `, ${plural(recs, "trade")} worth trying` : ""}${!l.verdict && !l.playoff && l.note ? `. ${l.note}` : ""}`);
  }
  if (quietRows.length) {
    out.push(`  ${QUIET_LEAGUES_LABEL(quietRows.length)}`);
    for (const l of quietRows) out.push(`    ${l.leagueName}${weekRecord(l) ? ` (${weekRecord(l)})` : ""}: ${leagueHref(appUrl, m, l.leagueId)}`);
  }
  const swing = biggestSwing(m);
  if (swing) out.push(swing);
  const shifts = allShifts(m);
  if (shifts.length) {
    out.push("", "LEAGUE SHIFTS SINCE LAST WEEK", shiftsHeadline(shifts, m));
    for (const s of shifts) {
      const mv = s.from && s.to ? `${RANGE_LABEL[s.from]} to ${RANGE_LABEL[s.to]}` : "Key injury";
      out.push(`  ${s.manager} (${s.league}): ${mv}. ${s.why}.${m.tier === "pro" && forYou(s, m) ? ` For you: ${forYou(s, m)!.text.replace(/\.$/, "")}.` : ""}`);
    }
    out.push(RANGES_LEGEND, "");
  }
  if (!shifts.length) out.push("");
  return out;
}

export function renderDeskText(a: DeskRenderArgs): string {
  const m = a.model;
  const out: string[] = [];
  out.push(`DYNASTY GENERAL WEEKLY BRIEF (BETA) · ${headerRight(m, a.sendDate)}`, "");
  out.push(heroKicker(m).join(" · "));
  out.push(heroHeadline(m), heroSub(m), "");
  if (m.leagues.length === 0) out.push(`Connect Sleeper: ${a.appUrl}/connect`, "");
  if (m.leagues.length && !noTeamYet(m.leagues)) out.push(...weekText(m, a.appUrl, (a.compact ?? 0) >= 3));
  m.cards.forEach((c, i) => {
    const v = c.verdict;
    const eff = sellEffect(c);
    out.push(`WORTH TRYING ${i + 1} OF ${m.cards.length} · ${c.leagueName} · ${deadlineChip(c)}`);
    out.push(cardTitle(c));
    out.push(`Playoffs: ${RANGE_LABEL[playoffRange(c.playoffPct)]} (${fmtPct(c.playoffPct)}, ${titleRankOf({ rank: v.league.rank_by_title_odds, tied: v.league.tied_by_title_odds ?? 0 }, v.league.teams)} by odds). Win the league ${fmtPct(v.odds.title_pct)} (${avgTeamLine(v)}). ${sellingLabel(c)}: ${eff.big.replace("&minus;", "-").replace("&lt;", "<")}, ${eff.sub}.`);
    for (const x of c.panel.voices) out.push(`  ${VOICE_NAME[x.voice]} · ${STANCE_LABEL[x.stance]}. ${x.line}`);
    out.push(verdictLine(c), `If it doesn't land: ${fallbackLine(c)}`);
    out.push(m.tier === "pro" ? `Open the offer to ${c.buyer.label}: ${tradeHref(a.appUrl, m, c, a.season)}` : `Pro: the ready-to-send offer and message. ${a.appUrl}/pricing`, "");
  });
  out.push(...claimsText(m, a.appUrl));
  if (m.leagues.length) out.push(...lookBackText(m), "");
  out.push(...buildsText(m, a.appUrl, a.compact ?? 0, a.mapToken ?? null));
  out.push(...plansText(m, a.appUrl, plansLevel(a.compact)));
  out.push("", FOUNDER_REPLY, "Isaiah, founder", "");
  out.push(METHOD(m), VALUES_CREDIT_PLAIN, `Unsubscribe: ${a.unsubscribeUrl}`, `Dynasty General · ${a.mailingAddress}`);
  return out.join("\n");
}

export { round5 };
