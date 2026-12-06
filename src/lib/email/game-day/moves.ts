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
import { byLock, type LeagueLineup, type LineupPanel } from "./lineup";
import { andList, slateWhen, collectMoves, ifOutMove, lineupMoves, pendingChecks, playoffGamblerRead, roleHoldLine, tidy, buttonLeagueName, type Move, type PendingCheck } from "./panel";
import { gameLeagues, LEAGUE_COLORS, stakesLine } from "./games";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", gold: "#F2A93B", goldBg: "#FFF3DB", loss: "#AE3823" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";

/** One league's trade window, read with the canonical (tradeWindow) at load time. */
export interface TradeState {
  leagueId: string;
  leagueName: string;
  open: boolean;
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
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const ctTime = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(d);

function colorOf(p: LineupPanel, leagueId: string | undefined): string {
  const i = p.leagues.findIndex((l) => l.leagueId === leagueId);
  return LEAGUE_COLORS[(i < 0 ? 0 : i) % LEAGUE_COLORS.length];
}
const leagueTag = (name: string, color: string) => `<span style="font:700 11px ${SANS};letter-spacing:.04em;text-transform:uppercase;color:${color};">${esc(tidy(name.trim()))}</span>`;
const partHead = (n: number, title: string, summary: string) =>
  `<div style="margin-top:${n === 1 ? 14 : 22}px;padding-top:${n === 1 ? 0 : 14}px;${n === 1 ? "" : `border-top:2px solid ${C.rule};`}"><span style="font:700 17px ${SANS};color:${C.ink};">${n}. ${esc(title)}</span> <span style="font:14px ${SANS};color:${C.ink2};">${esc(summary)}</span></div>`;
const button = (label: string, href: string, dark = true) =>
  `<a href="${esc(href)}" style="display:inline-block;font:700 12px ${SANS};color:${dark ? "#fff" : C.ink};background-color:${dark ? C.ink : "#FFFFFF"};border:1px solid ${C.ink};padding:7px 11px;border-radius:7px;text-decoration:none;">${label}</a>`;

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

export function ifOutRows(checks: PendingCheck[], autoSub: Set<string> = new Set()): Array<{ starter: string; by: string; acts: Array<{ league: string; act: string }> }> {
  const rows: Array<{ starter: string; by: string; acts: Array<{ league: string; act: string }> }> = [];
  for (const c of checks) {
    const act = c.early
      ? `keep him in unless he is out before ${c.by} CT, when ${c.replacement} kicks off`
      : c.replacement
        ? autoSub.has(c.league)
          ? `start ${c.replacement} (auto-subs are on, so Sleeper can swap him in if ${c.starter} is ruled inactive)`
          : `start ${c.replacement}`
        : ifOutMove(c);
    const row = rows.find((r) => r.starter === c.starter && r.by === c.by);
    if (row) row.acts.push({ league: c.league, act });
    else rows.push({ starter: c.starter, by: c.by, acts: [{ league: c.league, act }] });
  }
  return rows;
}

/** Google Calendar link for the inactives check: one 15-minute event at the earliest check, the table in its notes. */
export function calendarHref(checks: PendingCheck[], week: number): string | null {
  if (!checks.length) return null;
  const at = new Date(checks[0].at);
  const end = new Date(at.getTime() + 15 * 60_000);
  const z = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const notes = ifOutRows(checks)
    .map((r) => `If ${r.starter} is ruled out: ${r.acts.map((a) => `${tidy(a.league.trim())}, ${a.act}`).join("; ")}.`)
    .join("\n");
  const q = new URLSearchParams({ action: "TEMPLATE", text: `Week ${week} inactives check (Dynasty General)`, dates: `${z(at)}/${z(end)}`, details: tidy(notes) });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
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
  const done = p.leagues.filter((l) => !moved.has(l.leagueId) && !waiting.has(l.leagueName) && !lineupMoves(l).length);
  const waitOnly = p.leagues.filter((l) => !moved.has(l.leagueId) && waiting.has(l.leagueName));
  const names = (ls: LeagueLineup[]) => andList(ls.map((l) => tidy(l.leagueName.trim())));
  const parts = [
    done.length ? `${names(done)}: already optimal.` : "",
    waitOnly.length ? `${names(waitOnly)}: already optimal unless a player above is ruled out.` : "",
  ].filter(Boolean);
  return tidy(parts.join(" "));
}

function claimRow(c: WaiverClaim): { title: string; why: string } {
  const drops = [c.drop, ...(c.extraDrops ?? [])].filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.name);
  const title = drops.length ? `Add ${c.add.name}, drop ${andList(drops)}` : `Add ${c.add.name}`;
  return { title: tidy(title), why: tidy(c.reason) };
}

/** Summaries for each part, shared by the HTML and the text twin. */
export function movesSummary(a: MovesArgs) {
  const p = a.panel;
  const moves = collectMoves(p);
  const checks = pendingChecks(p);
  const holds = byLock(p.leagues).flatMap((l) => (l.roleHolds ?? []).map((h) => roleHoldLine(h, l)));
  const claims = a.claims ?? [];
  const trades = a.trades ?? [];
  const states = a.tradeStates ?? [];
  const closed = states.filter((s) => !s.open);
  const open = states.filter((s) => s.open);
  const firstCheck = checks[0]?.by;
  const lineupSummary = moves.length || checks.length
    ? [moves.length ? `${plural(moves.length, "move")} now` : "", checks.length ? `${plural(ifOutRows(checks).length, "check")} at ${firstCheck} CT` : ""].filter(Boolean).join(", ")
    : "every lineup is set";
  const waiverSummary = claims.length ? `${plural(claims.length, "claim")} from ${a.briefLabel ?? "the last brief"} ${claims.length === 1 ? "is" : "are"} still open` : `nothing${slateWhen(p)}`;
  const tradeSummary = trades.length
    ? `${plural(trades.length, "offer")} worth sending`
    : open.length
      ? `open in ${open.length} of ${states.length} leagues, nothing worth sending`
      : states.length ? "closed in every league" : "nothing worth sending";
  const tradeNote = (() => {
    const lines: string[] = [];
    const openNoOffer = open.filter((s) => !trades.some((t) => t.league_id === s.leagueId));
    if (openNoOffer.length) lines.push(`${andList(openNoOffer.map((s) => tidy(s.leagueName.trim())))} ${openNoOffer.length === 1 ? "is" : "are"} open with no trade worth trying.`);
    if (closed.length) lines.push(closed.length === states.length ? `Every league is past its trade deadline.` : `The other ${closed.length === 1 ? "league is" : `${closed.length} are`} past the deadline.`);
    return lines.join(" ");
  })();
  return { moves, checks, holds, claims, trades, lineupSummary, waiverSummary, tradeSummary, tradeNote, set: setLine(p, moves, checks) };
}

export function renderMovesHtml(a: MovesArgs): string {
  const p = a.panel;
  const s = movesSummary(a);
  // One button per league that needs a change, on that league's first move.
  const buttoned = new Set<string>();
  const moveRows = s.moves
    .map((m, i) => {
      const color = colorOf(p, m.leagueId);
      const first = m.leagueId && !buttoned.has(m.leagueId);
      if (m.leagueId) buttoned.add(m.leagueId);
      const btn = first && m.leagueId ? `<div style="margin-top:8px;">${button(`Fix ${esc(buttonLeagueName(m.league ?? ""))} lineup &rarr;`, a.lineupHref(m.leagueId))}</div>` : "";
      return `<tr><td width="24" valign="top" style="padding:10px 0;border-bottom:1px solid ${C.rule};font:700 14px ${SANS};color:${C.gold};">${i + 1}</td>
<td valign="top" style="padding:10px 0;border-bottom:1px solid ${C.rule};">${leagueTag(m.league ?? "", color)} <span style="font:11px ${MONO};color:${C.mute};">&middot; BY ${esc(clock(m, p).toUpperCase())}</span>
<div style="margin-top:3px;font:600 15px/1.4 ${SANS};color:${C.ink};">${esc(m.row)}</div>
<div style="margin-top:2px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(m.why)}</div>${btn}</td></tr>`;
    })
    .join("");
  const rows = ifOutRows(s.checks, autoSubLeagues(p));
  const firstBy = s.checks[0]?.by;
  const checkLeagues = [...new Set(s.checks.map((c) => c.league))].filter((name) => !buttoned.has(p.leagues.find((l) => l.leagueName === name)?.leagueId ?? ""));
  const ifOut = rows.length
    ? `<div style="margin-top:14px;font:700 13px ${SANS};color:${C.ink};">Inactives check, ${esc(firstBy!)} CT <span style="font-weight:400;color:${C.ink2};">&middot; act only if a player is ruled out</span></div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr><td style="font:10px ${MONO};letter-spacing:.1em;color:${C.mute};padding-bottom:2px;">RULED OUT?</td><td style="font:10px ${MONO};letter-spacing:.1em;color:${C.mute};padding-bottom:2px;">DO THIS</td></tr>${rows
        .map(
          (r) => `<tr><td valign="top" width="40%" style="padding:8px 8px 8px 0;border-bottom:1px solid ${C.rule};font:600 14px/1.35 ${SANS};color:${C.ink};">&#9744; ${esc(r.starter)}${r.by !== firstBy ? `<div style="font:11px ${MONO};color:${C.mute};font-weight:400;">by ${esc(r.by)} CT</div>` : ""}</td>
<td valign="top" style="padding:8px 0;border-bottom:1px solid ${C.rule};">${r.acts.map((x) => `<div style="margin:1px 0;">${leagueTag(x.league, colorOf(p, p.leagues.find((l) => l.leagueName === x.league)?.leagueId))} <span style="font:14px/1.4 ${SANS};color:${C.ink};">${esc(tidy(x.act))}</span></div>`).join("")}</td></tr>`,
        )
        .join("")}</table>
<div style="margin-top:10px;">${(() => {
        const cal = calendarHref(s.checks, p.week);
        return cal ? button(`Add the ${esc(firstBy!)} check to Google Calendar`, cal, false) : "";
      })()}</div>${checkLeagues.length ? `<div style="margin-top:8px;line-height:2.2;">${checkLeagues
        .map((name) => {
          const l = p.leagues.find((x) => x.leagueName === name)!;
          return `${button(`Check ${esc(buttonLeagueName(name))} lineup &rarr;`, a.lineupHref(l.leagueId), false)}&nbsp;`;
        })
        .join("")}</div>` : ""}`
    : "";
  const holds = s.holds.length ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">Where the analysts split:</b> ${s.holds.map(esc).join(" ")}</div>` : "";
  const set = s.set ? `<div style="margin-top:12px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">No changes needed.</b> ${esc(s.set)}</div>` : "";
  const stakes = playoffStakes(p);
  const stakesHtml = stakes
    ? `<div style="margin-top:10px;font:13px/1.5 ${SANS};color:${C.ink2};"><b style="color:${C.ink};">${esc(stakes.title)}.</b> ${esc(stakes.line)}</div>${stakes.rows.map((r) => `<div style="margin-top:4px;">${leagueTag(r.league, colorOf(p, r.leagueId))} <span style="font:13px/1.45 ${SANS};color:${C.ink2};">${esc(r.stakes)}</span></div>`).join("")}`
    : "";
  const lineups = `${partHead(1, "Lineups", s.lineupSummary)}${stakesHtml}${moveRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${moveRows}</table>` : ""}${ifOut}${holds}${set}`;

  const claimRows = s.claims
    .map((c) => {
      const r = claimRow(c);
      const coach = a.coachHref ? `<div style="margin-top:6px;font:600 13px ${SANS};"><a href="${esc(a.coachHref(c.leagueId, `The brief says ${r.title.charAt(0).toLowerCase()}${r.title.slice(1)} in ${tidy(c.leagueName.trim())}. Still right before kickoff?`))}" style="color:${C.ink};">Ask Coach about this claim &rarr;</a></div>` : "";
      return `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.rule};">${leagueTag(c.leagueName, colorOf(p, c.leagueId))}<div style="margin-top:3px;font:600 15px/1.4 ${SANS};color:${C.ink};">${esc(r.title)}</div><div style="margin-top:2px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(r.why)}</div>${coach}</td></tr>`;
    })
    .join("");
  const waivers = `${partHead(2, "Waivers", s.waiverSummary)}${claimRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${claimRows}</table><div style="margin-top:8px;font:13px/1.5 ${SANS};color:${C.ink2};">Free agents lock at each player's kickoff. Injury pickups are in the inactives check above.</div>` : `<div style="margin-top:6px;font:13px/1.5 ${SANS};color:${C.ink2};">No claim changes a lineup${slateWhen(a.panel)}; value stashes wait for the next brief. Injury pickups are in the inactives check above.</div>`}`;

  const tradeRows = s.trades
    .map((t) => `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.rule};">${leagueTag(t.league_name ?? "", colorOf(p, t.league_id ?? undefined))}${t.deadline_label ? ` <span style="font:11px ${MONO};color:${C.mute};">&middot; ${esc(t.deadline_label.toUpperCase())}</span>` : ""}<div style="margin-top:3px;font:600 15px/1.4 ${SANS};color:${C.ink};">${esc(tidy(t.title))}</div><div style="margin-top:2px;font:13px/1.45 ${SANS};color:${C.ink2};">${esc(tidy(t.verdict))}</div>${a.coachHref && t.league_id ? `<div style="margin-top:6px;font:600 13px ${SANS};"><a href="${esc(a.coachHref(t.league_id, `Should I still send this: ${tidy(t.title)}?`))}" style="color:${C.ink};">Talk it through with Coach &rarr;</a></div>` : ""}</td></tr>`)
    .join("");
  const trades = `${partHead(3, "Trades", s.tradeSummary)}${tradeRows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${tradeRows}</table>` : ""}${s.tradeNote ? `<div style="margin-top:8px;font:13px/1.5 ${SANS};color:${C.ink2};">${esc(s.tradeNote)}</div>` : ""}`;

  return `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.card}" style="background-color:${C.card};border-radius:10px;"><tr><td style="padding:20px 22px;"><div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">Your moves</div><div style="margin-top:6px;font:14px/1.5 ${SANS};color:${C.ink2};">Lineups, waivers and trades, in that order, every week.</div>${lineups}${waivers}${trades}</td></tr></table></td></tr>`;
}

export function renderMovesText(a: MovesArgs): string {
  const s = movesSummary(a);
  const out: string[] = ["YOUR MOVES", "", `1. LINEUPS: ${s.lineupSummary}`];
  const stakes = playoffStakes(a.panel);
  if (stakes) {
    out.push(`  ${stakes.title}. ${stakes.line}`);
    for (const r of stakes.rows) out.push(`    ${r.stakes} (${r.league})`);
  }
  s.moves.forEach((m, i) => {
    out.push(`  ${i + 1}) ${tidy((m.league ?? "").trim())}, by ${clock(m, a.panel)}: ${m.row}. ${m.why}`);
    if (m.leagueId) out.push(`     Fix ${buttonLeagueName(m.league ?? "")} lineup: ${a.lineupHref(m.leagueId)}`);
  });
  const rows = ifOutRows(s.checks, autoSubLeagues(a.panel));
  if (rows.length) {
    out.push(`  Inactives check, ${s.checks[0].by} CT (act only if a player is ruled out):`);
    for (const r of rows) out.push(`    If ${r.starter} is ruled out${r.by !== s.checks[0].by ? ` (by ${r.by} CT)` : ""}: ${r.acts.map((x) => `${tidy(x.league.trim())}, ${tidy(x.act)}`).join("; ")}.`);
    const cal = calendarHref(s.checks, a.panel.week);
    if (cal) out.push(`    Add the check to Google Calendar: ${cal}`);
  }
  if (s.holds.length) out.push(`  Where the analysts split: ${s.holds.join(" ")}`);
  if (s.set) out.push(`  No changes needed. ${s.set}`);
  out.push("", `2. WAIVERS: ${s.waiverSummary}`);
  for (const c of s.claims) {
    const r = claimRow(c);
    out.push(`  ${tidy(c.leagueName.trim())}: ${r.title}. ${r.why}`);
  }
  if (!s.claims.length) out.push(`  No claim changes a lineup${slateWhen(a.panel)}; value stashes wait for the next brief.`);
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
  // Only claims that change this week's lineup: a value stash is not a game-day decision, and its drop can be stale
  // (Isaiah, 2026-12-03: the brief cut Jalen McMillan by value; the drop rule now holds such a claim). The brief carries stashes.
  return claims.filter((c) => c.reasonKind !== "stash" && rs.has(c.leagueId) && claimStillOpen(c, rs.get(c.leagueId)));
}

export function openTrades(trades: TradeItem[], states: TradeState[]): TradeItem[] {
  const open = new Set(states.filter((s) => s.open).map((s) => s.leagueId));
  const seen = new Set<string>();
  return trades.filter((t) => !!t.league_id && open.has(t.league_id) && !seen.has(t.id) && !!seen.add(t.id));
}
