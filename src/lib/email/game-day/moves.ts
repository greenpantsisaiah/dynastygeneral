/**
 * "Your moves": the Game Day email's one decision panel (Isaiah approved
 * option A, 2026-12-05). Three parts in a fixed order every week: Lineups,
 * Waivers, Trades. Each move appears once, with its league, its clock and
 * one plain reason. A league with nothing to do is named once on the "Set"
 * line, never restated per league (his round 1 note: "no change" was said
 * 3 to 4 times). The analysts speak only where they split: a held swap
 * (roleHolds) is the one place the raw rate and the role read disagree.
 *
 * Every sentence comes from the shared game-day canonicals (collectMoves,
 * pendingChecks, roleHoldLine), the emailed claims and trades the brief
 * saved (emailed-claims.ts, emailed.ts) and the trade window canonical, so
 * the email, /home and the lineup page never word a move differently.
 */

import { esc } from "@/lib/email/trade-desk/render";
import type { WaiverClaim } from "@/lib/email/trade-desk/waivers";
import type { TradeItem } from "@/lib/decisions/items";
import { claimStillOpen, loadEmailedClaims } from "@/lib/decisions/emailed-claims";
import { loadEmailedTrades } from "@/lib/decisions/emailed";
import { byLock, ctWhen, type CloseCall, type LeagueLineup, type LineupPanel } from "./lineup";
import { andList, claimLineupNote, hasTooLate, namerFor, noFaFact, seasonLeaders, seasonLeaderLine, closeCallTitle, closeCallWhy, closeCallPct, isCoinFlip, slotName, collectMoves, earlyHoldLine, fullHoldLine, isEarlyHold, lineupHeader, lineupMoves, heldSummary, nothingSettable, missedLeagues, missedLine, pendingChecks, playoffGamblerRead, roleHoldLine, tidy, endSentence, buttonLeagueName, type Move, type PendingCheck } from "./panel";
import { gameLeagues, LEAGUE_COLORS, stakesLine } from "./games";
import { countNoun } from "@/lib/voice/count-noun";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", gold: "#F2A93B", goldBg: "#FFF3DB", loss: "#AE3823" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";

/** One league's trade window, read with the canonical (tradeWindow) at load time. */
export interface TradeState {
  leagueId: string;
  leagueName: string;
  open: boolean;
  /** The league's trade deadline week, null when it has none (tradeWindow canonical). */
  deadlineWeek?: number | null;
}

export interface MovesArgs {
  panel: LineupPanel;
  lineupHref: (leagueId: string) => string;
  /** Claims the last brief emailed that can still be made (claimStillOpen), best first. */
  claims?: WaiverClaim[];
  /** Trades the last brief emailed whose deadline has not passed. */
  trades?: TradeItem[];
  /** Every read league's trade window. */
  tradeStates?: TradeState[];
  /** When the brief that named the claims went out ("Tuesday's brief"). */
  briefLabel?: string;
  /** Coach link for a league with a prefilled question. */
  coachHref?: (leagueId: string, ask: string) => string;
  /** Site origin, for the Apple / Outlook calendar file. */
  appUrl?: string;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const ctTime = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(d);

function colorOf(p: LineupPanel, leagueId: string | undefined): string {
  const i = p.leagues.findIndex((l) => l.leagueId === leagueId);
  return LEAGUE_COLORS[(i < 0 ? 0 : i) % LEAGUE_COLORS.length];
}
// Option A (Isaiah, 2026-12-05): every league name carries its color dot, the same dot as the forecast.
const dot = (c: string) => `<span style="display:inline-block;width:8px;height:8px;border-radius:4px;background-color:${c};margin-right:6px;vertical-align:1px;"></span>`;
const leagueTag = (name: string, color: string) => `<span style="font:700 11px ${SANS};letter-spacing:.04em;text-transform:uppercase;color:${color};">${dot(color)}${esc(tidy(name.trim()))}</span>`;
/** The circled part numbers of the mockup: ① Lineups, ② Waivers, ③ Trades. */
export const PART_MARK = ["", "&#9312;", "&#9313;", "&#9314;"];
const partHead = (n: number, title: string, summary: string) =>
  `<div style="margin:18px 0 8px;padding-top:14px;border-top:1px solid ${C.rule};"><span style="font:700 15px ${SANS};color:${C.ink};">${PART_MARK[n]}&nbsp; ${esc(title)}</span><span style="font:14px ${SANS};color:${C.ink2};"> &middot; ${esc(summary)}</span></div>`;
const button = (label: string, href: string, dark = true) =>
  `<a href="${esc(href)}" style="display:inline-block;font:600 13px ${SANS};color:${dark ? "#FFFFFF" : C.ink};background-color:${dark ? C.ink : "#FFFFFF"};border:1px solid ${dark ? C.ink : C.rule};padding:7px 12px;border-radius:6px;text-decoration:none;white-space:nowrap;">${label}</a>`;
/**
 * A short league name for the inactives table, where every row must fit one
 * phone line: the first word when it is at least 6 letters and no other
 * league starts with it ("Imaginary", "Finders"), else the full name.
 */
export function shortLeague(name: string, all: string[]): string {
  const words = tidy(name.trim()).split(/\s+/);
  const first = words[0] ?? "";
  if (words.length < 2 || first.replace(/[^A-Za-z]/g, "").length < 6) return tidy(name.trim());
  const clash = all.filter((n) => n !== name && tidy(n.trim()).split(/\s+/)[0] === first).length;
  return clash ? tidy(name.trim()) : first;
}

/** "12:00 PM" from a move's lock, for the row's clock. */
function clock(m: Move, p: LineupPanel): string {
  if (!Number.isFinite(m.at)) return "before kickoff";
  const l = p.leagues.find((x) => x.leagueId === m.leagueId);
  const d = new Date(m.at);
  const sameDay = l ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(d) === new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(l.asOf) : true;
  const wd = sameDay ? "" : `${new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(d)} `;
  return `${wd}${ctTime(d)} CT`;
}

/**
 * The if-out table, one row per starter (a player started in two leagues is one row).
 * OR10: in a league that auto-subs, a bench fit is swapped in by Sleeper itself, so
 * the action says so (pass the league names with auto-subs on). A no-fit pickup is
 * unchanged: an auto-sub has nobody to swap in.
 */
export function autoSubLeagues(p: LineupPanel): Set<string> {
  return new Set(p.leagues.filter((l) => l.autoSub).map((l) => l.leagueName));
}

/** No free agent named: the fact, as the table's action ("add no one: no free-agent RB has a role"). */
function noFaAct(c: PendingCheck): string {
  return c.faNone ? `add no one, ${noFaFact(c.faNone)}` : `add the best free-agent ${c.pos ?? "player"}, start him`;
}

export function ifOutRows(checks: PendingCheck[], autoSub: Set<string> = new Set()): Array<{ starter: string; by: string; acts: Array<{ league: string; act: string }> }> {
  const rows: Array<{ starter: string; by: string; acts: Array<{ league: string; act: string }> }> = [];
  for (const c of checks) {
    const act = c.replacement
        ? autoSub.has(c.league)
          ? `start ${c.replacement} (auto-subs are on, so Sleeper can swap him in if ${c.starter} is ruled inactive)`
          : `start ${c.replacement}`
        : // The mockup's table verb: "add free agent DeMario Douglas (NE WR1), start him".
          c.freeAgent ? `add free agent ${c.freeAgent}, start ${c.startWho ?? "him"}` : noFaAct(c);
    const row = rows.find((r) => r.starter === c.starter && r.by === c.by);
    if (row) row.acts.push({ league: c.league, act });
    else rows.push({ starter: c.starter, by: c.by, acts: [{ league: c.league, act }] });
  }
  return rows;
}

/**
 * The checks grouped by their own clock (the starter's inactives time), earliest first. A Monday 5:45 PM
 * check is not part of the Sunday 10:30 AM one: each group has its own count, its own table and its own
 * calendar event (#695).
 */
export function checkGroups(checks: PendingCheck[]): Array<{ by: string; at: number; checks: PendingCheck[]; rows: ReturnType<typeof ifOutRows> }> {
  const groups: Array<{ by: string; at: number; checks: PendingCheck[]; rows: ReturnType<typeof ifOutRows> }> = [];
  for (const c of checks) {
    const g = groups.find((x) => x.by === c.by);
    if (g) {
      g.checks.push(c);
      g.at = Math.min(g.at, c.at);
    } else groups.push({ by: c.by, at: c.at, checks: [c], rows: [] });
  }
  groups.sort((a, b) => a.at - b.at);
  for (const g of groups) g.rows = ifOutRows(g.checks);
  return groups;
}

/** Google Calendar link for one inactives check: one 15-minute event at this clock, the table in its notes. Pass one `checkGroups` group's checks. */
export function calendarHref(checks: PendingCheck[], week: number): string | null {
  if (!checks.length) return null;
  const at = new Date(checks[0].at);
  const end = new Date(at.getTime() + 15 * 60_000);
  const z = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const notes = ifOutRows(checks)
    .map((r) => `If ${r.starter} is ruled out: ${endSentence(r.acts.map((a) => `${tidy(a.league.trim())}, ${a.act}`).join("; "))}`)
    .join("\n");
  const q = new URLSearchParams({ action: "TEMPLATE", text: `Week ${week} inactives check (Dynasty General)`, dates: `${z(at)}/${z(end)}`, details: tidy(notes) });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}


/** Apple and Outlook take an .ics file: same event as the Google link, served by /api/calendar/ics. */
export function icsHref(appUrl: string, checks: PendingCheck[], week: number): string | null {
  const g = calendarHref(checks, week);
  if (!g) return null;
  const q = new URL(g).searchParams;
  const out = new URLSearchParams({ t: q.get("text") ?? "", d: q.get("dates") ?? "", n: q.get("details") ?? "" });
  return `${appUrl.replace(/\/+$/, "")}/api/calendar/ics?${out.toString()}`;
}

/**
 * Playoff weeks: what each game is for, said once at the top of Lineups
 * (a title game, an elimination game, a placement game, or no bracket yet).
 * The stakes line is the games canonical (stakesLine); the summary is the
 * playoff read (playoffGamblerRead), so the copy matches every other surface.
 */
export function playoffStakes(p: LineupPanel): { title: string; line: string; rows: { league: string; leagueId: string; stakes: string }[] } | null {
  if (!p.leagues.some((l) => l.playoffWeek)) return null;
  const read = playoffGamblerRead(p.leagues);
  const rows = gameLeagues(p.leagues)
    .filter((l) => l.game.playoff)
    .map((l) => ({ league: tidy(l.leagueName.trim()), leagueId: l.leagueId, stakes: stakesLine(l.game) }));
  return { title: read.title, line: read.lines.join(" "), rows };
}

function setLine(p: LineupPanel, moves: Move[], checks: PendingCheck[]): string {
  const moved = new Set(moves.map((m) => m.leagueId));
  const waiting = new Set(checks.map((c) => c.league));
  // A league with a call held before the news is not "already optimal": the call is listed under "Decided before the news" (design-qa on #468).
  // A league with a close call is covered by its close-call row, never called "already optimal" right under it (design-qa on #661).
  const close = (l: LeagueLineup) => !!l.closeCalls?.length;
  // A league with a slot too late to change is not "already optimal" either (#293, #474): it is said under the missed lines.
  // A bench player averaging more than a starter is "no clear swap", never "optimal" (#293, OR11). `lineupHeader` holds all of these (#979).
  const done = p.leagues.filter((l) => !moved.has(l.leagueId) && !waiting.has(l.leagueName) && lineupHeader(l).state === "optimal");
  const waitOnly = p.leagues.filter((l) => !moved.has(l.leagueId) && waiting.has(l.leagueName) && !close(l) && !hasTooLate(l));
  const all = p.leagues.map((l) => l.leagueName);
  const names = (ls: LeagueLineup[]) => andList(ls.map((l) => shortLeague(l.leagueName, all)));
  // "Already optimal", not the mockup's bare "Set:" label: owner rule OR5 (Isaiah, 2026-11-28, twice) bans "Set:".
  const parts = [
    done.length ? `${names(done)}.` : "",
    waitOnly.length ? `${names(waitOnly)} ${waitOnly.length === 1 ? "is" : "are"} set unless a player above is ruled out.` : "",
  ].filter(Boolean);
  return tidy(parts.join(" "));
}

/** Leagues with nothing left to compare, or whose kickoffs did not load: said by name, so none drops out of the email (#979). */
function restLines(p: LineupPanel, moves: Move[], checks: PendingCheck[]): string[] {
  const all = p.leagues.map((l) => l.leagueName);
  return p.leagues
    .filter((l) => !moves.some((m) => m.leagueId === l.leagueId) && !checks.some((c) => c.league === l.leagueName) && ["done", "unread"].includes(lineupHeader(l).state))
    .map((l) => tidy(`${lineupHeader(l).label} in ${shortLeague(l.leagueName, all)}.`));
}

/** Leagues left alone with a bench player averaging more than a starter: "no clear swap" and why, never "optimal" (#293, OR11). */
function noSwapLine(p: LineupPanel, moves: Move[], checks: PendingCheck[]): string {
  const moved = new Set(moves.map((m) => m.leagueId));
  const waiting = new Set(checks.map((c) => c.league));
  const ls = p.leagues.filter((l) => !moved.has(l.leagueId) && !waiting.has(l.leagueName) && !lineupMoves(l).length && !l.fixes.some(isEarlyHold) && !l.fullHolds?.length && seasonLeaders(l).length);
  const all = p.leagues.map((l) => l.leagueName);
  return tidy(ls.map((l) => `${shortLeague(l.leagueName, all)}: ${seasonLeaders(l).map((x) => seasonLeaderLine(x, l)).join(". ")}.`).join(" "));
}

function claimRow(c: WaiverClaim, leagues: readonly LeagueLineup[] = []): { title: string; why: string } {
  const drops = [c.drop, ...(c.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.name);
  const title = drops.length ? `Add ${c.add.name}, drop ${andList(drops)}` : `Add ${c.add.name}`;
  // openClaims kept only claims that can still be made, so the row says so first (option A).
  // One hole, one player: when this week's lineup fix passed over this add, the row says who and why (#476).
  const note = claimLineupNote(c, leagues);
  return { title: tidy(title), why: tidy(`Still a free agent. ${c.reason}${note ? ` ${note}` : ""}`) };
}

/** Summaries for each part, shared by the HTML and the text twin. */
/** The email heading over full-roster holds; the Strategist card titles the same hold "No pickup worth a cut". */
export const FULL_HOLD_HEAD = "No pickup worth a cut:";

export function movesSummary(a: MovesArgs) {
  const p = a.panel;
  const moves = collectMoves(p);
  const checks = pendingChecks(p);
  const holds = byLock(p.leagues).flatMap((l) => (l.roleHolds ?? []).map((h) => roleHoldLine(h, l)));
  // A slot nobody can fill any more is a fact the reader needs, never hidden behind "every lineup is set" (#239, #243).
  // The option A layout had dropped it with the Strategist card; the scenario matrix caught it on the Dec 12 snapshot.
  const missed = missedLeagues(p.leagues).map(missedLine);
  // A game-time call made before the news and kept: a decision with both numbers, never an if-out row (design-qa on #468).
  const decided = byLock(p.leagues).flatMap((l) => l.fixes.filter(isEarlyHold).map((f) => earlyHoldLine(f, l)));
  // A full roster's hole with no pickup worth a cut: a hold with its reason, never a numbered move (design-qa round 3 on #939).
  // Its own heading: the Out tag is the news, so "Decided before the news" contradicted it (design-qa round 4 on #939).
  const fullHeld = byLock(p.leagues).flatMap((l) => (l.fullHolds ?? []).map((h) => fullHoldLine(h, l)));
  // Held start/sits with both numbers (closeCallsFor): a close call is never silent (Isaiah, 2026-12-06, 12 Man.).
  const close = closeCallsOf(p);
  const claims = a.claims ?? [];
  const trades = a.trades ?? [];
  const states = a.tradeStates ?? [];
  const closed = states.filter((s) => !s.open);
  const open = states.filter((s) => s.open);
  // The check count is the inactives table's rows (one per starter and deadline), never a literal (#495, AI3).
  const checkCount = ifOutRows(checks).length;
  const checkPart = checkCount === 1 ? `1 check at ${checks[0].by}` : checkCount > 1 ? `${countNoun(checkCount, "check")}, first at ${checks[0].by}` : "";
  const lineupSummary = moves.length || checks.length
    ? [moves.length ? `${countNoun(moves.length, "move")} now` : "", checkPart].filter(Boolean).join(", ")
    // The same "can anything still change" test as the headline (nothingSettable), and a held Out starter is a hold
    // with its reason, never "every lineup is set" (#1038).
    : missed.length ? (nothingSettable(p.leagues) ? "nothing left to change" : "no change to make")
    : heldSummary(p.leagues) || (nothingSettable(p.leagues) ? "nothing left to change" : "every lineup is set");
  const waiverSummary = claims.length ? `${countNoun(claims.length, "claim")} from ${a.briefLabel ?? "the last brief"} ${claims.length === 1 ? "is" : "are"} still open` : "nothing to claim";
  const offers = trades.length ? `${countNoun(trades.length, "offer")} worth sending` : "nothing worth sending";
  const tradeSummary = open.length ? `open in ${open.length} of ${states.length} leagues, ${offers}` : states.length ? "closed in every league" : offers;
  const tradeNote = (() => {
    const lines: string[] = [];
    const openNoOffer = open.filter((s) => !trades.some((t) => t.league_id === s.leagueId));
    const noDeadline = openNoOffer.filter((s) => s.deadlineWeek === null);
    const withDeadline = openNoOffer.filter((s) => s.deadlineWeek !== null);
    if (noDeadline.length) lines.push(`${andList(noDeadline.map((s) => tidy(s.leagueName.trim())))} ${noDeadline.length === 1 ? "has" : "have"} no deadline and no trade worth trying.`);
    if (withDeadline.length) lines.push(`${andList(withDeadline.map((s) => tidy(s.leagueName.trim())))} ${withDeadline.length === 1 ? "is" : "are"} open with no trade worth trying.`);
    if (closed.length) lines.push(closed.length === states.length ? `Every league is past its trade deadline.` : `The other ${closed.length === 1 ? "league is" : `${closed.length} are`} past the deadline.`);
    return lines.join(" ");
  })();
  // The panel's kicker: the analysts are shown only where they split (option A).
  const agree = moves.length ? (holds.length ? `Analysts split on ${countNoun(holds.length, "call")}` : `Analysts agree on ${moves.length === 1 ? "the move" : moves.length === 2 ? "both" : `all ${moves.length}`}`) : "";
  return { moves, checks, holds, decided, fullHeld, close, missed, claims, trades, lineupSummary, waiverSummary, tradeSummary, tradeNote, agree, set: setLine(p, moves, checks), noSwap: noSwapLine(p, moves, checks), rest: restLines(p, moves, checks) };
}

/** Every league's close calls, real leans before coin flips, then earliest lock, each with its league. */
export function closeCallsOf(p: LineupPanel): Array<{ c: CloseCall; l: LeagueLineup }> {
  return p.leagues.flatMap((l) => (l.closeCalls ?? []).map((c) => ({ c, l }))).sort((a, b) => Number(isCoinFlip(a.c)) - Number(isCoinFlip(b.c)) || a.c.lock.getTime() - b.c.lock.getTime() || a.l.leagueName.localeCompare(b.l.leagueName));
}
/** The chance bar under a close call that is not a coin flip: the printed chance, nothing finer. */
function chanceBar(c: CloseCall, who: string): string {
  const pct = Math.round(Math.min(0.95, Math.max(0.05, c.p_higher)) * 20) * 5;
  return `<table role="presentation" width="70%" cellpadding="0" cellspacing="0" style="margin-top:8px;"><tr><td width="${pct}%" height="6" bgcolor="${C.gold}" style="background-color:${C.gold};font-size:0;line-height:0;border-radius:3px 0 0 3px;">&nbsp;</td><td height="6" bgcolor="${C.rule}" style="background-color:${C.rule};font-size:0;line-height:0;border-radius:0 3px 3px 0;">&nbsp;</td></tr></table><div style="margin-top:3px;font:12px ${SANS};color:${C.mute};">${esc(who)} ahead ${esc(closeCallPct(c))} of the time</div>`;
}

/** One numbered card row (a lineup move or a trade), the option A mockup's layout. */
function cardRow(num: string, head: string, title: string, why: string, btn: string): string {
  return `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.rule};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="26" valign="top" style="font:700 14px ${SANS};color:${C.gold};">${num}</td><td valign="top">${head}<div style="margin-top:3px;font:600 15px/1.4 ${SANS};color:${C.ink};">${esc(title)}</div><div style="margin-top:2px;font:13px/1.4 ${SANS};color:${C.ink2};">${esc(why)}</div>${btn ? `<div style="margin-top:8px;">${btn}</div>` : ""}</td></tr></table></td></tr>`;
}
const clockTag = (t: string) => ` <span style="font:11px ${MONO};color:${C.mute};">&middot; ${esc(t.toUpperCase())}</span>`;
const note = (html: string) => `<div style="margin-top:8px;font:13px/1.5 ${SANS};color:${C.ink2};">${html}</div>`;

export function renderMovesHtml(a: MovesArgs): string {
  const p = a.panel;
  const s = movesSummary(a);
  const allNames = p.leagues.map((l) => l.leagueName);
  // One button per league that needs a change, on that league's first move.
  const buttoned = new Set<string>();
  const moveRows = s.moves
    .map((m, i) => {
      const first = m.leagueId && !buttoned.has(m.leagueId);
      if (m.leagueId) buttoned.add(m.leagueId);
      const btn = first && m.leagueId ? button(`Fix ${esc(buttonLeagueName(m.league ?? ""))} &rarr;`, a.lineupHref(m.leagueId)) : "";
      return cardRow(String(i + 1), `${leagueTag(m.league ?? "", colorOf(p, m.leagueId))}${clockTag(`by ${clock(m, p)}`)}`, m.row, m.why, btn);
    })
    .join("");
  const autoSub = autoSubLeagues(p);
  const tag = (league: string) => leagueTag(shortLeague(league, allNames), colorOf(p, p.leagues.find((l) => l.leagueName === league)?.leagueId));
  const ifOut = checkGroups(s.checks)
    .map((g) => {
      const rows = ifOutRows(g.checks, autoSub);
      if (!rows.length) return "";
      const cal = calendarHref(g.checks, p.week);
      const ics = a.appUrl ? icsHref(a.appUrl, g.checks, p.week) : null;
      return `<div style="margin-top:14px;font:700 13px ${SANS};color:${C.ink};">Inactives check, ${esc(g.by)} CT <span style="font-weight:400;color:${C.ink2};">&middot; only act if a player is ruled out</span></div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr><td style="font:10px ${MONO};letter-spacing:.1em;color:${C.mute};padding-bottom:2px;">RULED OUT?</td><td style="font:10px ${MONO};letter-spacing:.1em;color:${C.mute};padding-bottom:2px;">DO THIS</td></tr>${rows
        .map(
          (r) => `<tr><td valign="top" style="padding:8px 8px 8px 0;border-bottom:1px solid ${C.rule};font:600 14px/1.35 ${SANS};color:${C.ink};width:40%;">&#9744; ${esc(r.starter)}</td><td valign="top" style="padding:8px 0;border-bottom:1px solid ${C.rule};">${r.acts.map((x) => `<div style="margin:1px 0;">${tag(x.league)} <span style="font:14px ${SANS};color:${C.ink};">${esc(tidy(x.act))}</span></div>`).join("")}</td></tr>`,
        )
        .join("")}</table>${cal ? `<div style="margin-top:10px;">${button(`&#128197; Add ${esc(g.by)} check to Google Calendar`, cal, false)}${ics ? ` <span style="font:13px ${SANS};color:${C.mute};">&nbsp;or <a href="${esc(ics)}" style="color:${C.mute};">Apple / Outlook</a></span>` : ""}</div>` : ""}`;
    })
    .join("");
  const decided = s.decided.length ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">Decided before the news:</b> ${s.decided.map(esc).join(" ")}</div>` : "";
  const fullHeld = s.fullHeld.length ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">${FULL_HOLD_HEAD}</b> ${s.fullHeld.map(esc).join(" ")}</div>` : "";
  const closeRows = s.close
    .map(({ c, l }) => {
      const head = `${tag(l.leagueName)}${clockTag(`${slotName(c.slot)} \u00b7 locks ${ctWhen(c.lock, l.asOf)}`)}`;
      const bar = !isCoinFlip(c) && c.playRate === 1 && c.benchCounted > c.starterExp ? chanceBar(c, namerFor(l)(c.bench.name)) : "";
      return `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.rule};">${head}<div style="margin-top:3px;font:600 15px/1.4 ${SANS};color:${C.ink};">${esc(closeCallTitle(c, l))}</div><div style="margin-top:2px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(closeCallWhy(c, l, { chance: !bar }))}</div>${bar}</td></tr>`;
    })
    .join("");
  const close = closeRows
    ? `<div style="margin-top:14px;font:700 13px ${SANS};color:${C.ink};">Close calls <span style="font-weight:400;color:${C.ink2};">&middot; your call, not a move</span></div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:2px;">${closeRows}</table>`
    : "";
  const holds = s.holds.length ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">Where the analysts split:</b> ${s.holds.map(esc).join(" ")}</div>` : "";
  const set = s.set ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">Already optimal:</b> ${esc(s.set)}</div>` : "";
  const noSwap = s.noSwap ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">No clear swap:</b> ${esc(s.noSwap)}</div>` : "";
  const tooLate = s.missed.length ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">Too late to change:</b> ${s.missed.map(esc).join(" ")}</div>` : "";
  const rest = s.rest.length ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};">${s.rest.map(esc).join(" ")}</div>` : "";
  const stakes = playoffStakes(p);
  const stakesHtml = stakes
    ? `<div style="margin-top:10px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">${esc(stakes.title)}.</b> ${esc(stakes.line)}</div>${stakes.rows.map((r) => `<div style="margin-top:4px;">${leagueTag(r.league, colorOf(p, r.leagueId))} <span style="font:13px/1.45 ${SANS};color:${C.ink2};">${esc(r.stakes)}</span></div>`).join("")}`
    : "";
  const lineups = `${partHead(1, "Lineups", s.lineupSummary)}${stakesHtml}${moveRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${moveRows}</table>` : ""}${ifOut}${decided}${fullHeld}${holds}${close}${tooLate}${rest}${set}${noSwap}`;

  const claimRows = s.claims
    .map((c) => {
      const r = claimRow(c, p.leagues);
      return `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.rule};">${leagueTag(c.leagueName, colorOf(p, c.leagueId))}<div style="margin-top:3px;font:600 15px/1.4 ${SANS};color:${C.ink};">${esc(r.title)}</div><div style="margin-top:2px;font:13px/1.4 ${SANS};color:${C.ink2};">${esc(r.why)}</div></td></tr>`;
    })
    .join("");
  const waivers = `${partHead(2, "Waivers", s.waiverSummary)}${claimRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${claimRows}</table>${note(esc(WAIVER_NOTE))}` : note(esc(`${NO_CLAIM_NOTE} ${WAIVER_NOTE}`))}`;

  const tradeRows = s.trades
    .map((t) => cardRow("", `${leagueTag(t.league_name ?? "", colorOf(p, t.league_id ?? undefined))}${t.deadline_label ? clockTag(t.deadline_label) : ""}`, tidy(t.title), tidy(t.verdict), a.coachHref && t.league_id ? button("Talk it through with Coach &rarr;", a.coachHref(t.league_id, `Should I still send this: ${tidy(t.title)}?`), false) : ""))
    .join("");
  const trades = `${partHead(3, "Trades", s.tradeSummary)}${tradeRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${tradeRows}</table>` : ""}${s.tradeNote ? note(esc(s.tradeNote)) : ""}`;

  const kick = `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${s.agree ? `<span style="float:right;color:${C.ink2};letter-spacing:.06em;">${esc(s.agree)}</span>` : ""}Your moves</div>`;
  return `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.card}" style="background-color:${C.card};border-radius:10px;"><tr><td style="padding:18px 20px;">${kick}<div style="margin-top:6px;font:14px/1.5 ${SANS};color:${C.ink2};">Lineups, waivers and trades, in that order, every week.</div>${lineups}${waivers}${trades}</td></tr></table></td></tr>`;
}

/** Shared by the HTML and the text twin. */
// No "today": the Saturday send reads Sunday's games (#440).
export const WAIVER_NOTE = "Free agents lock at each player's kickoff. Injury pickups are in the inactives check.";
export const NO_CLAIM_NOTE = "No claim from this week's brief is still open.";

export function renderMovesText(a: MovesArgs): string {
  const s = movesSummary(a);
  const out: string[] = [`YOUR MOVES${s.agree ? ` (${s.agree})` : ""}`, "", `1. LINEUPS: ${s.lineupSummary}`];
  const stakes = playoffStakes(a.panel);
  if (stakes) {
    out.push(`  ${stakes.title}. ${stakes.line}`);
    for (const r of stakes.rows) out.push(`    ${r.stakes} (${r.league})`);
  }
  s.moves.forEach((m, i) => {
    out.push(tidy(`  ${i + 1}) ${(m.league ?? "").trim()}, by ${clock(m, a.panel)}: ${m.row}. ${m.why}`));
    if (m.leagueId) out.push(`     Fix ${buttonLeagueName(m.league ?? "")}: ${a.lineupHref(m.leagueId)}`);
  });
  const autoSub = autoSubLeagues(a.panel);
  for (const g of checkGroups(s.checks)) {
    const rows = ifOutRows(g.checks, autoSub);
    if (!rows.length) continue;
    out.push(`  Inactives check, ${g.by} CT (only act if a player is ruled out):`);
    for (const r of rows) out.push(`    If ${r.starter} is ruled out: ${endSentence(r.acts.map((x) => `${tidy(x.league.trim())}, ${tidy(x.act)}`).join("; "))}`);
    const cal = calendarHref(g.checks, a.panel.week);
    if (cal) out.push(`    Add the ${g.by} check to Google Calendar: ${cal}`);
    const ics = a.appUrl ? icsHref(a.appUrl, g.checks, a.panel.week) : null;
    if (ics) out.push(`    Apple / Outlook: ${ics}`);
  }
  if (s.decided.length) out.push(`  Decided before the news: ${s.decided.join(" ")}`);
  if (s.fullHeld.length) out.push(`  ${FULL_HOLD_HEAD} ${s.fullHeld.join(" ")}`);
  if (s.holds.length) out.push(`  Where the analysts split: ${s.holds.join(" ")}`);
  if (s.close.length) {
    out.push("  Close calls (your call, not a move):");
    for (const { c, l } of s.close) out.push(tidy(`    ${l.leagueName.trim()}, ${slotName(c.slot)}, locks ${ctWhen(c.lock, l.asOf)}: ${closeCallTitle(c, l)}. ${closeCallWhy(c, l)}`));
  }
  if (s.missed.length) out.push(`  Too late to change: ${s.missed.join(" ")}`);
  if (s.rest.length) out.push(`  ${s.rest.join(" ")}`);
  if (s.set) out.push(`  Already optimal: ${s.set}`);
  if (s.noSwap) out.push(`  No clear swap: ${s.noSwap}`);
  out.push("", `2. WAIVERS: ${s.waiverSummary}`);
  for (const c of s.claims) {
    const r = claimRow(c, a.panel.leagues);
    out.push(`  ${tidy(c.leagueName.trim())}: ${endSentence(r.title)} ${r.why}`);
  }
  out.push(`  ${s.claims.length ? WAIVER_NOTE : `${NO_CLAIM_NOTE} ${WAIVER_NOTE}`}`);
  out.push("", `3. TRADES: ${s.tradeSummary}`);
  for (const t of s.trades) out.push(`  ${tidy((t.league_name ?? "").trim())}${t.deadline_label ? ` (${t.deadline_label})` : ""}: ${tidy(t.title)}. ${tidy(t.verdict)}`);
  if (s.tradeNote) out.push(`  ${s.tradeNote}`);
  return out.join("\n");
}

/** The headline's first move, capitalized, for tests and /home parity checks. */
export const firstMoveRow = (p: LineupPanel) => {
  const m = collectMoves(p)[0];
  return m ? cap(m.row) : null;
};

/**
 * The waivers and trades parts read what the last brief emailed, never a
 * second live recommender (one claim set per week, emailed-claims.ts): a
 * claim shows while it can still be made, a trade while its deadline has not
 * passed and its league's window is open. A failed read shows "no open
 * claims" for that part; the lineup part never waits on it.
 */
export async function loadGameDayDecisions(args: {
  db: unknown;
  userId: string;
  now: Date;
  tradeStates: TradeState[];
  rosterStates: Array<{ leagueId: string; rosteredIds: string[]; myPlayerIds: string[] }>;
}): Promise<{ claims: WaiverClaim[]; trades: TradeItem[] }> {
  const [emailed, trades] = await Promise.all([loadEmailedClaims(args.db, args.userId, args.now), loadEmailedTrades(args.db, args.userId, args.now)]);
  const rs = new Map(args.rosterStates.map((r) => [r.leagueId, r]));
  return { claims: openClaims(emailed?.claims ?? [], rs), trades: openTrades(trades, args.tradeStates) };
}

export function openClaims(claims: WaiverClaim[], rs: Map<string, { rosteredIds: string[]; myPlayerIds: string[] }>): WaiverClaim[] {
  // A claim in a league this email did not read stays off: nothing confirms it is still open.
  // Stash claims show as in the approved option A mockup. A stash whose drop is projected to score is
  // held when the brief is built (OR16 / OR21, the McMillan rule), so it never reaches this list.
  return claims.filter((c) => rs.has(c.leagueId) && claimStillOpen(c, rs.get(c.leagueId)));
}

export function openTrades(trades: TradeItem[], states: TradeState[]): TradeItem[] {
  const open = new Set(states.filter((s) => s.open).map((s) => s.leagueId));
  const seen = new Set<string>();
  return trades.filter((t) => !!t.league_id && open.has(t.league_id) && !seen.has(t.id) && !!seen.add(t.id));
}
