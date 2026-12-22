/**
 * Sunday Game Day email, first slice (BUILD_SPEC PR 3): the hero and the
 * three-analyst lineup panel with its action row. The swing game, all
 * games and who to root for come in later slices. Preview-only until
 * Isaiah approves a rendered copy of GAME_DAY_TEMPLATE_VERSION.
 */

import { valuesCreditHtml, VALUES_CREDIT_PLAIN } from "@/lib/attribution/values-credit";
import { claimsBesideLineup, holeCalls } from "@/lib/decisions/hole-calls";
import { bannedCopy, exemptNames, visibleText, withoutNames } from "@/lib/email/trade-desk/lint";
import { esc } from "@/lib/email/trade-desk/render";
import { tagEmailLinks } from "@/lib/email/link-source";
import { nothingToSet, type LineupPanel } from "./lineup";
import { claimLineupNote, collectMoves, gameDaySubject, heroSubLine, panelHeadline, swingLeague, tidy } from "./panel";
import { checkGroups } from "./moves";
import { movesSummary, renderMovesHtml, renderMovesText, type MovesArgs, type TradeState } from "./moves";
import type { WaiverClaim } from "@/lib/email/trade-desk/waivers";
import type { TradeItem } from "@/lib/decisions/items";
import { lineupPageHref, lintLineupLinks } from "./links";
import { lintCalendarLinks } from "./ics";
import { renderForecastHtml, renderForecastText, renderRootHtml, renderRootText } from "./games";
import { countNoun } from "@/lib/voice/count-noun";

export const GAME_DAY_TEMPLATE_VERSION = "2026-12-20.gameday19";

const C = { bg: "#EFEBE3", card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", night: "#15181D", gold: "#F2A93B" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";


const SIM_METHOD =
  "Win and playoff chances: 5,000 simulated seasons of each league, rounded to 5 points; no graded track record yet. ";
const REST_METHOD = "Points per game are this season's Sleeper scores.";
/** Said only when a move cites a defense's rank (a matchup swap). */
const MATCHUP_METHOD = " Matchup ranks are the points each NFL defense has allowed by position this season, from players rostered in that league.";
/**
 * The footer cites the simulator only when the email shows a simulated
 * number; playoff weeks read the Sleeper bracket instead (design-qa, PR #241).
 */
export function methodLine(p: LineupPanel): string {
  const simmed = p.leagues.some((l) => l.game?.win_pct != null || l.game?.playoff_now != null || l.swing != null);
  const bracket = p.leagues.some((l) => l.playoffWeek) ? "Playoff games come from each league's Sleeper bracket. " : "";
  const matchup = collectMovesHaveMatchup(p) ? MATCHUP_METHOD : "";
  return `${simmed ? SIM_METHOD : ""}${bracket}${REST_METHOD}${matchup}`;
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

function collectMovesHaveMatchup(p: LineupPanel): boolean {
  return collectMoves(p).some((m) => /faces the defense allowing/.test(m.why));
}

/** "Sun Dec 6", Central time. */
function dateLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" }).format(d).replace(",", "");
}

const ctClock = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(d);
const sameCtDay = (a: Date, b: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(a) === new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(b);

/**
 * The hero, as approved in option A (Isaiah, 2026-12-05): "2 lineup moves by
 * 12:00 PM CT. 12 Man. is your playoff game." The moves themselves are listed
 * once, in Your moves; the headline is the count, the first clock and the
 * game that matters. With no move to make, the shared headline (panelHeadline)
 * leads with the pending inactives call or says nothing needs changing.
 */
export function heroHeadline(a: MovesArgs): string {
  const p = a.panel;
  const s = movesSummary(a);
  if (!s.moves.length) return panelHeadline(p);
  const first = s.moves[0];
  const at = Number.isFinite(first.at) ? new Date(first.at) : null;
  const asOf = p.leagues[0]?.asOf ?? null;
  const when = at ? `${asOf && !sameCtDay(at, asOf) ? `${new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(at)} ` : ""}${ctClock(at)} CT` : "kickoff";
  const allSame = s.moves.every((m) => m.at === first.at);
  const count = s.moves.length === 1 ? `1 lineup move by ${when}.` : allSame ? `${countNoun(s.moves.length, "lineup move")} by ${when}.` : `${countNoun(s.moves.length, "lineup move")}, the first by ${when}.`;
  const top = swingLeague(p.leagues);
  return tidy(`${count}${top ? ` ${top.leagueName.trim()} is your playoff game.` : ""}`);
}

/** The line under it: the inactives check, then what else is open this week. */
export function heroSubline(a: MovesArgs): string {
  const s = movesSummary(a);
  // One count per clock: a Monday 5:45 PM check is never counted under the Sunday 10:30 AM one (#695).
  const groups = checkGroups(s.checks).filter((g) => g.rows.length);
  const lead = s.moves.length ? "Then" : "";
  const check = !groups.length
    ? ""
    : groups.length === 1
      ? `${lead ? `${lead} one` : "One"} ${groups[0].by} inactives check for ${countNoun(groups[0].rows.length, "game-time call")}.`
      : `${lead ? `${lead} inactives` : "Inactives"} checks: ${groups.map((g) => `${g.by} for ${countNoun(g.rows.length, "game-time call")}`).join(", ")}.`;
  const open = [s.claims.length ? countNoun(s.claims.length, "waiver claim") : "", s.trades.length ? `${countNoun(s.trades.length, "trade")} worth sending` : ""].filter(Boolean);
  const also = open.length ? `${check ? "Also open" : "Open"}: ${open.join(" and ")}.` : "";
  const line = [check, also].filter(Boolean).join(" ");
  return line || heroSubLine(a.panel);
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
  const coachHref = (leagueId: string, ask: string) =>
    `${args.appUrl.replace(/\/+$/, "")}/leagues/${encodeURIComponent(leagueId)}/coach?username=${encodeURIComponent(args.username)}&ask=${encodeURIComponent(ask)}`;
  // One answer per lineup hole (#1036): the email lists a claim for a hole only when it agrees with the lineup fix.
  // One answer per lineup hole (#1036): a claim for a hole shows only when it is the lineup fix's add and drop,
  // or when the fix already says why it starts someone else (claimLineupNote, #476).
  const claims = args.claims ? (() => {
    const kept = new Set(claimsBesideLineup(args.claims, p.leagues.flatMap(holeCalls)).kept);
    return args.claims.filter((c) => kept.has(c) || claimLineupNote(c, p.leagues) != null);
  })() : args.claims;
  const movesArgs: MovesArgs = { panel: p, lineupHref: href, claims, trades: args.trades, tradeStates: args.tradeStates, briefLabel: "this week's brief", coachHref, appUrl: args.appUrl };
  const headline = p.leagues.length ? heroHeadline(movesArgs) : panelHeadline(p);
  const sub = p.leagues.length ? heroSubline(movesArgs) : heroSub(p);
  const listed = movesSummary(movesArgs);
  const subject = gameDaySubject(p, { claims: listed.claims.length, trades: listed.trades.length });
  const kick = [args.ownerName, `Week ${p.week}`, dateLabel(args.sendDate)].filter(Boolean).map(esc).join(" &middot; ");
  // With no league to read, the body already lists every league and why (design-qa on #244), so the footer does not repeat it.
  const skippedText = p.skipped.length && p.leagues.length ? `Not in this email: ${p.skipped.map((s) => `${s.leagueName} (${s.reason})`).join(", ")}.` : "";
  const hero = `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.card};border-radius:10px;border-top:4px solid ${C.gold};"><tr><td style="padding:20px;"><div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${kick}</div><h1 style="margin:10px 0 0;font:700 24px/1.25 ${SERIF};color:${C.ink};">${esc(headline)}</h1><p style="margin:8px 0 0;font:15px/1.5 ${SANS};color:${C.ink2};">${esc(sub)}</p></td></tr></table></td></tr>`;
  // Isaiah, 2026-12-05 (option A): the forecast right after the headline, then one "Your moves" panel, then root for and against.
  const panel = renderForecastHtml(p.leagues) + renderMovesHtml(movesArgs) + renderRootHtml(p.leagues);
  const askLeague = swingLeague(p.leagues) ?? p.leagues[0];
  const askHref = askLeague ? `${args.appUrl.replace(/\/+$/, "")}/leagues/${encodeURIComponent(askLeague.leagueId)}/coach?username=${encodeURIComponent(args.username)}` : null;
  const askBtn = askHref ? `<div style="margin-top:10px;"><a href="${esc(askHref)}" style="display:inline-block;font:700 13px ${SANS};color:#fff;background-color:${C.ink};padding:9px 14px;border-radius:7px;text-decoration:none;">Ask Coach &rarr;</a></div>` : "";
  const ask = `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.card}" style="background-color:${C.card};border-radius:10px;border-left:4px solid ${C.gold};"><tr><td style="padding:16px 20px;"><div style="font:600 16px/1.4 ${SANS};color:${C.ink};">${esc(ASK)}</div><div style="margin-top:4px;font:14px/1.5 ${SANS};color:${C.ink2};">${esc(ASK_SUB)}</div>${askBtn}<div style="margin-top:8px;font:13px ${SANS};color:${C.mute};">Isaiah, founder</div></td></tr></table></td></tr>`;
  let html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Dynasty General game day</title></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(headline)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg};"><tr><td align="center" style="padding:16px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.night};border-radius:10px;"><tr><td style="padding:13px 18px;font-family:${MONO};font-size:11px;letter-spacing:.16em;color:${C.gold};font-weight:700;">DYNASTY GENERAL <span style="color:#7E8794;font-weight:400;">&middot; GAME DAY</span></td></tr></table></td></tr>
${hero}${panel}${ask}
<tr><td style="padding:6px 4px 0;font:11px/1.6 ${SANS};color:${C.mute};">${skippedText ? `${esc(skippedText)} ` : ""}${esc(methodLine(p))} ${valuesCreditHtml(C.mute)} <a href="${esc(args.unsubscribeUrl)}" style="color:${C.mute};">Unsubscribe</a><br>Dynasty General &middot; ${esc(args.mailingAddress)}</td></tr>
</table></td></tr></table></body></html>`;
  let text = [
    "DYNASTY GENERAL · GAME DAY",
    "",
    [args.ownerName, `Week ${p.week}`, dateLabel(args.sendDate)].filter(Boolean).join(" · "),
    headline,
    sub,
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
  // Every link into our pages carries src=email_game_day (#365, tagEmailLinks).
  html = tagEmailLinks(html, args.appUrl, "email_game_day", { html: true });
  text = tagEmailLinks(text, args.appUrl, "email_game_day", { html: false });

  // The cron skips a nothing-to-set panel before composing (counted, no error tag); this only guards a direct call.
  const lint = p.leagues.length === 0 ? [nothingToSet(p) ? "no league has a lineup to set this week; the send skips this user" : "no lineup was read, so there is nothing true to send"] : [];
  lint.push(...lintLineupLinks(html, p.leagues));
  lint.push(...lintCalendarLinks(html, new Date()));
  lint.push(...lintGameDay({ html, text, subject, unsubscribeUrl: args.unsubscribeUrl, mailingAddress: args.mailingAddress, userNames: [args.ownerName, ...(args.userNames ?? [])] }));
  if (args.preview && lint.length) {
    html = html.replace(/<body([^>]*)>/, `<body$1><div style="background-color:#FBE8E3;color:#AE3823;font:13px/1.5 sans-serif;padding:12px 16px;">Preview only. The content lint would block this broadcast:<br>${lint.map(esc).join("<br>")}</div>`);
    text = `PREVIEW ONLY. The content lint would block this broadcast:\n${lint.map((l) => `- ${l}`).join("\n")}\n\n${text}`;
  }
  return { subject, html, text, lint };
}

export function lintGameDay(a: { html: string; text: string; subject: string; unsubscribeUrl: string; mailingAddress: string; userNames: string[] }): string[] {
  const out: string[] = [];
  const all = `${a.subject}\n${visibleText(a.html)}\n${a.text}`;
  const ours = withoutNames(all, exemptNames(a.userNames));
  out.push(...bannedCopy([all], a.userNames));
  if (/\bundefined\b|\bnull\b|\bNaN\b/.test(ours)) out.push("a value failed to render (undefined, null or NaN)");
  if (/Roster \d+/.test(ours)) out.push("a manager shows as a roster number");
  if (!a.html.includes(esc(a.unsubscribeUrl)) || !a.text.includes(a.unsubscribeUrl)) out.push("missing unsubscribe link");
  if (!a.mailingAddress.trim() || !a.text.includes(a.mailingAddress)) out.push("missing mailing address");
  return out;
}
