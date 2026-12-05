/**
 * Sunday Game Day email, first slice (BUILD_SPEC PR 3): the hero and the
 * three-analyst lineup panel with its action row. The swing game, all
 * games and who to root for come in later slices. Preview-only until
 * Isaiah approves a rendered copy of GAME_DAY_TEMPLATE_VERSION.
 */

import { valuesCreditHtml, VALUES_CREDIT_PLAIN } from "@/lib/attribution/values-credit";
import { BANNED, visibleText } from "@/lib/email/trade-desk/lint";
import { esc } from "@/lib/email/trade-desk/render";
import { nothingToSet, type LineupPanel } from "./lineup";
import { gameDaySubject, heroSubLine, panelHeadline, swingLeague, tidy } from "./panel";
import { renderMovesHtml, renderMovesText, type TradeState } from "./moves";
import type { WaiverClaim } from "@/lib/email/trade-desk/waivers";
import type { TradeItem } from "@/lib/decisions/items";
import { lineupPageHref, lintLineupLinks } from "./links";
import { renderForecastHtml, renderForecastText, renderRootHtml, renderRootText } from "./games";

export const GAME_DAY_TEMPLATE_VERSION = "2026-12-05.gameday15";

const C = { bg: "#EFEBE3", card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", night: "#15181D", gold: "#F2A93B" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";


const SIM_METHOD =
  "Win and playoff chances: 5,000 simulated seasons of each league from this season's scores, both rounded to 5 points; no graded track record yet. ";
const REST_METHOD =
  "Points per game are this season's Sleeper scores, not a forecast. Matchup ranks are the points each NFL defense has allowed by position this season, counted from players rostered in that league, each credited to his current team. Injury news as of this send.";
/**
 * The footer cites the simulator only when the email shows a simulated
 * number; playoff weeks read the Sleeper bracket instead (design-qa, PR #241).
 */
export function methodLine(p: LineupPanel): string {
  const simmed = p.leagues.some((l) => l.game?.win_pct != null || l.game?.playoff_now != null || l.swing != null);
  const bracket = p.leagues.some((l) => l.playoffWeek) ? "Playoff games come from each league's Sleeper bracket. " : "";
  return `${simmed ? SIM_METHOD : ""}${bracket}${REST_METHOD}`;
}
/** Isaiah, 2026-12-05: ask about the decision he is stuck on, with Coach one tap away. */
const ASK = "What's one decision you're stuck on before kickoff?";
const ASK_SUB = "Hit reply and I'll read it, or ask Coach now for an answer in a minute.";

export interface GameDayEmail {
  subject: string;
  html: string;
  text: string;
  lint: string[];
}

function dateLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" }).format(d).replace(",", "").toUpperCase();
}

export function heroSub(p: LineupPanel): string {
  return heroSubLine(p);
}

export function composeGameDayEmail(args: {
  ownerName: string;
  panel: LineupPanel;
  unsubscribeUrl: string;
  mailingAddress: string;
  sendDate: Date;
  /** Site origin; lineup buttons go to {appUrl}/lineup/{leagueId}?u={username} (links.ts). */
  appUrl: string;
  /** The recipient's Sleeper username, so the lineup page reads their team. */
  username: string;
  preview?: boolean;
  /** Names users chose (leagues, managers, players), exempt from the copy rules. */
  userNames?: string[];
  /** Claims the last brief emailed that can still be made (claimStillOpen). */
  claims?: WaiverClaim[];
  /** Trades the last brief emailed whose deadline has not passed. */
  trades?: TradeItem[];
  /** Each read league's trade window (tradeWindow canonical). */
  tradeStates?: TradeState[];
}): GameDayEmail {
  const p = args.panel;
  const href = (leagueId: string) => lineupPageHref(args.appUrl, leagueId, args.username);
  const headline = panelHeadline(p);
  const subject = gameDaySubject(p);
  const kick = [args.ownerName, `Week ${p.week} game day`, `${p.leagues.length} ${p.leagues.length === 1 ? "lineup" : "lineups"}`].filter(Boolean).map(esc).join(" · ");
  // With no league to read, the body already lists every league and why (design-qa on #244), so the footer does not repeat it.
  const skippedText = p.skipped.length && p.leagues.length ? `Not in this email: ${p.skipped.map((s) => `${s.leagueName} (${s.reason})`).join(", ")}.` : "";
  const hero = `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.card};border-radius:10px;border-top:4px solid ${C.gold};"><tr><td style="padding:22px;"><div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${kick}</div><h2 style="margin:10px 0 0;font-family:${SERIF};font-size:22px;line-height:1.25;font-weight:700;color:${C.ink};">${esc(headline)}</h2><p style="margin:8px 0 0;font:15px/1.55 ${SANS};color:${C.ink2};">${esc(heroSub(p))}</p></td></tr></table></td></tr>`;
  const coachHref = (leagueId: string, ask: string) =>
    `${args.appUrl.replace(/\/+$/, "")}/leagues/${encodeURIComponent(leagueId)}/coach?username=${encodeURIComponent(args.username)}&ask=${encodeURIComponent(ask)}`;
  const movesArgs = { panel: p, lineupHref: href, claims: args.claims, trades: args.trades, tradeStates: args.tradeStates, briefLabel: "this week's brief", coachHref };
  // Isaiah, 2026-12-05 (option A): the forecast right after the headline, then one "Your moves" panel, then root for and against.
  const panel = renderForecastHtml(p.leagues) + renderMovesHtml(movesArgs) + renderRootHtml(p.leagues);
  const askLeague = swingLeague(p.leagues) ?? p.leagues[0];
  const askHref = askLeague ? `${args.appUrl.replace(/\/+$/, "")}/leagues/${encodeURIComponent(askLeague.leagueId)}/coach?username=${encodeURIComponent(args.username)}` : null;
  const askBtn = askHref ? `<div style="margin-top:10px;"><a href="${esc(askHref)}" style="display:inline-block;font:700 13px ${SANS};color:#fff;background-color:${C.ink};padding:9px 14px;border-radius:7px;text-decoration:none;">Ask Coach about ${esc(tidy(askLeague!.leagueName.trim()))} &rarr;</a></div>` : "";
  const ask = `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.card}" style="background-color:${C.card};border-radius:10px;border-left:4px solid ${C.gold};"><tr><td style="padding:16px 20px;"><div style="font:600 16px/1.4 ${SANS};color:${C.ink};">${esc(ASK)}</div><div style="margin-top:4px;font:14px/1.5 ${SANS};color:${C.ink2};">${esc(ASK_SUB)}</div>${askBtn}<div style="margin-top:8px;font:13px ${SANS};color:${C.mute};">Isaiah, founder</div></td></tr></table></td></tr>`;
  let html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Dynasty General game day</title></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(headline)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg};"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.night};border-radius:10px;"><tr><td style="padding:14px 20px;font-family:${MONO};font-size:11px;letter-spacing:.16em;color:${C.gold};font-weight:700;">DYNASTY GENERAL <span style="color:#7E8794;font-weight:400;">· GAME DAY · BETA</span></td><td align="right" style="padding:14px 20px;font-family:${MONO};font-size:11px;color:#AEB6C2;">WEEK ${p.week} · ${dateLabel(args.sendDate)}</td></tr></table></td></tr>
${hero}${panel}${ask}
<tr><td style="padding:6px 4px 0;font:11px/1.6 ${SANS};color:${C.mute};">${skippedText ? `${esc(skippedText)}<br>` : ""}${esc(methodLine(p))}<br>${valuesCreditHtml(C.mute)}<br>You get this because you have a Dynasty General account. <a href="${esc(args.unsubscribeUrl)}" style="color:${C.mute};">Unsubscribe</a><br>Dynasty General · ${esc(args.mailingAddress)}</td></tr>
</table></td></tr></table></body></html>`;
  let text = [
    `DYNASTY GENERAL GAME DAY (BETA) · WEEK ${p.week} · ${dateLabel(args.sendDate)}`,
    "",
    [args.ownerName, `Week ${p.week} game day`].filter(Boolean).join(" · "),
    headline,
    heroSub(p),
    "",
    ...(renderForecastText(p.leagues) ? [renderForecastText(p.leagues), ""] : []),
    renderMovesText(movesArgs),
    "",
    ...(renderRootText(p.leagues) ? [renderRootText(p.leagues), ""] : []),
    ASK,
    ASK_SUB,
    ...(askHref ? [`Ask Coach: ${askHref}`] : []),
    "Isaiah, founder",
    "",
    ...(skippedText ? [skippedText] : []),
    methodLine(p),
    VALUES_CREDIT_PLAIN,
    `Unsubscribe: ${args.unsubscribeUrl}`,
    `Dynasty General · ${args.mailingAddress}`,
  ].join("\n");

  // The cron skips a nothing-to-set panel before composing (counted, no error tag); this only guards a direct call.
  const lint = p.leagues.length === 0 ? [nothingToSet(p) ? "no league has a lineup to set this week; the send skips this user" : "no lineup was read, so there is nothing true to send"] : [];
  lint.push(...lintLineupLinks(html, p.leagues));
  lint.push(...lintGameDay({ html, text, subject, unsubscribeUrl: args.unsubscribeUrl, mailingAddress: args.mailingAddress, userNames: [args.ownerName, ...(args.userNames ?? [])] }));
  if (args.preview && lint.length) {
    html = html.replace(/<body([^>]*)>/, `<body$1><div style="background-color:#FBE8E3;color:#AE3823;font:13px/1.5 sans-serif;padding:12px 16px;">Preview only. The content lint would block this broadcast:<br>${lint.map(esc).join("<br>")}</div>`);
    text = `PREVIEW ONLY. The content lint would block this broadcast:\n${lint.map((l) => `- ${l}`).join("\n")}\n\n${text}`;
  }
  return { subject, html, text, lint };
}

export function lintGameDay(a: { html: string; text: string; subject: string; unsubscribeUrl: string; mailingAddress: string; userNames: string[] }): string[] {
  const out: string[] = [];
  let ours = `${a.subject}\n${visibleText(a.html)}\n${a.text}`;
  for (const n of [...a.userNames].filter(Boolean).sort((x, y) => y.length - x.length)) ours = ours.split(n).join(" ");
  for (const [re, what] of BANNED) if (re.test(ours)) out.push(`contains ${what}`);
  if (/\bundefined\b|\bnull\b|\bNaN\b/.test(ours)) out.push("a value failed to render (undefined, null or NaN)");
  if (/Roster \d+/.test(ours)) out.push("a manager shows as a roster number");
  if (!a.html.includes(esc(a.unsubscribeUrl)) || !a.text.includes(a.unsubscribeUrl)) out.push("missing unsubscribe link");
  if (!a.mailingAddress.trim() || !a.text.includes(a.mailingAddress)) out.push("missing mailing address");
  return out;
}
