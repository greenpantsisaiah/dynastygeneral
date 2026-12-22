/**
 * The weekly team read: the email Isaiah approved as a mockup on 2026-12-18
 * (docs/design/approved/2026-12-19-welcome-characterize.html), laid out block
 * for block. Tables only, no images: a mail app never hides a picture, and no
 * route outside the seal draws any part of it.
 *
 * This is source for the sealed copy (scripts/sealed/build.mjs). Users never
 * get what this file renders until the sealed copy is rebuilt and approved.
 */
import { esc, ordinal } from "@/lib/email/trade-desk/render";
import type { ResearchCard, WelcomeRead } from "@/lib/email/welcome-read";
import { WELCOME_RESEARCH } from "@/lib/email/welcome-read";

export interface TeamReadCard extends Omit<WelcomeRead, "move" | "mapQuery" | "mapAlt" | "weekNote" | "firsts"> {
  /** Every team in the league by core age and star share, for the map. */
  points: Array<{ age: number; stars: number; mine: boolean }>;
  firsts: { season: string; basis: string; cells: NonNullable<WelcomeRead["firsts"]>["cells"]; caption: string } | null;
  move: { when: string | null; text: string } | null;
  week: { label: string; text: string } | null;
  coachUrl: string;
  leagueUrl: string;
}
export interface OneSeasonRow {
  name: string;
  standing: string;
  pill: "Change" | "Check" | null;
  text: string;
}
export interface TeamReadModel {
  cards: TeamReadCard[];
  oneSeason: OneSeasonRow[];
  unread: string[];
  homeUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  tradesReopen: string | null;
}

const INK = "#0F172A", INK2 = "#475569", MUTE = "#64748B", LINE = "#F1F5F9", OFF = "#E2E8F0";
const SANS = "-apple-system,Arial,sans-serif";
const MONO = "Menlo,Consolas,monospace";
const ROOM: Record<string, [string, string]> = { elite: ["#047857", "#FFFFFF"], strong: ["#D1FAE5", "#064E3B"], middle: ["#F5F5F4", "#57534E"], light: ["#FEE2E2", "#991B1B"] };
const T = `role="presentation" cellpadding="0" cellspacing="0"`;
/** Gmail cuts a message off at about 102 KB. */
export const MAX_BYTES = 95_000;
/** The league colour mixed with white, for a pick that belongs to someone else. */
const tint = (hex: string) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.22 + 255 * 0.78).toString(16).padStart(2, "0")).join("")}`;

const chip = (t: string, bg = LINE, fg = INK) => `<span style="display:inline-block;font:600 12px/1.3 ${SANS};padding:3px 8px;border-radius:12px;margin:0 4px 5px 0;background-color:${bg};color:${fg};">${esc(t)}</span>`;
const dot = (c: string, s = 10) => `<span style="display:inline-block;width:${s}px;height:${s}px;border-radius:9px;background-color:${c};vertical-align:middle;"></span>`;
const p = (html: string, size = 14, color = INK, top = 4) => `<div style="margin-top:${top}px;font:${size}px/1.45 ${SANS};color:${color};">${html}</div>`;
const kick = (t: string) => `<span style="font:11px/1.3 ${MONO};letter-spacing:.07em;text-transform:uppercase;color:${MUTE};">${esc(t)}</span>`;
const sec = (t: string) => `<div style="margin:12px 0 6px;font:10px/1.3 ${MONO};letter-spacing:.06em;text-transform:uppercase;color:${MUTE};">${esc(t)}</div>`;
const card = (html: string) => `<table ${T} width="100%" style="margin:0 0 10px;background-color:#FFFFFF;border:1px solid ${OFF};border-radius:10px;"><tr><td style="padding:16px;">${html}</td></tr></table>`;
const button = (t: string, href: string, solid = true) => `<a href="${esc(href)}" style="display:inline-block;margin:10px 6px 0 0;padding:8px 12px;font:600 13px/1.4 ${SANS};border-radius:8px;text-decoration:none;border:1px solid ${solid ? INK : "#CBD5E1"};background-color:${solid ? INK : "#FFFFFF"};color:${solid ? "#FFFFFF" : INK};">${esc(t)}</a>`;

function bar(label: string, rank: number, n: number, color: string): string {
  const third = Math.ceil(n / 3);
  const cells = Array.from({ length: n }, (_, i) => `<td bgcolor="${i + 1 === rank ? color : i < third ? OFF : LINE}"></td>`).join("");
  return `<table ${T} width="100%" style="font:12px/1.4 ${SANS};color:${INK2};"><tr><td>${esc(label)}</td><td align="right" style="font-weight:700;color:${INK};">${esc(`${ordinal(rank)} of ${n}`)}</td></tr></table><table role="presentation" cellpadding="0" cellspacing="2" width="100%" style="margin:0 0 6px;table-layout:fixed;font-size:0;"><tr height="10">${cells}</tr></table>`;
}

const COLS = 13, ROWS = 7;
/** Where each team sits on the map's grid. The reader's own cell wins a tie. */
export function mapGrid(points: TeamReadCard["points"]): Array<Array<"none" | "team" | "mine">> {
  const grid = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => "none" as "none" | "team" | "mine"));
  if (!points.length) return grid;
  const at = (v: number, lo: number, hi: number, n: number) => (hi === lo ? Math.floor(n / 2) : Math.round(((v - lo) / (hi - lo)) * (n - 1)));
  const ages = points.map((x) => x.age), stars = points.map((x) => x.stars);
  const [a0, a1, s0, s1] = [Math.min(...ages), Math.max(...ages), Math.min(...stars), Math.max(...stars)];
  for (const x of [...points].sort((a, b) => Number(a.mine) - Number(b.mine))) grid[ROWS - 1 - at(x.stars, s0, s1, ROWS)][at(x.age, a0, a1, COLS)] = x.mine ? "mine" : "team";
  return grid;
}
function map(points: TeamReadCard["points"], color: string): string {
  const rows = mapGrid(points)
    .map((r) => {
      // Empty cells before the last team in a row collapse into one wide cell: same picture, a quarter of the bytes.
      let html = "", gap = 0;
      const flush = () => { if (gap) html += gap > 1 ? `<td colspan="${gap}"></td>` : "<td></td>"; gap = 0; };
      for (const c of r) { if (c === "none") { gap++; continue; } flush(); html += `<td>${dot(c === "mine" ? color : "#CBD5E1", c === "mine" ? 11 : 7)}</td>`; }
      flush();
      return `<tr height="11" align="center">${html}</tr>`;
    })
    .join("");
  return `<table ${T} width="150" bgcolor="#F8FAFC" style="background-color:#F8FAFC;border-radius:6px;"><tr><td style="padding:3px 6px 4px;"><div style="font:8px/1.2 ${SANS};color:${MUTE};text-align:right;">stars &uarr;</div><table ${T} width="138" style="table-layout:fixed;font-size:0;line-height:0;"><tr>${"<td></td>".repeat(COLS)}</tr>${rows}</table><table ${T} width="100%" style="font:8px/1.2 ${SANS};color:${MUTE};"><tr><td>younger</td><td align="right">older</td></tr></table></td></tr></table>`;
}

function rooms(c: TeamReadCard): string {
  if (!c.rooms) return "";
  return `<table ${T} width="100%" style="margin-top:6px;table-layout:fixed;"><tr>${c.rooms
    .map((r) => {
      const [bg, fg] = ROOM[r.level] ?? ROOM.middle;
      return `<td align="center" bgcolor="${bg}" style="border:2px solid #FFFFFF;border-radius:8px;padding:5px 0;font:11px/1.35 ${SANS};color:${fg};"><b>${r.pos}</b><br>${ordinal(r.rank)}</td>`;
    })
    .join("")}</tr></table>`;
}

function mix(c: TeamReadCard, color: (cat: string) => string): string {
  if (!c.mix) return "";
  const n = c.mix.reduce((s, m) => s + m.count, 0);
  return `${sec("The league around you")}<table ${T} width="100%" style="table-layout:fixed;"><tr>${c.mix.map((m) => `<td width="${Math.round((m.count / n) * 100)}%" align="center" bgcolor="${color(m.category)}" style="padding:4px 0;font:700 11px/1.3 ${SANS};color:#FFFFFF;${m.mine ? `border:2px solid ${INK};` : ""}">${m.count}</td>`).join("")}</tr></table>${p(c.mix.map((m) => `<span style="white-space:nowrap;">${dot(color(m.category), 8)} ${esc(m.name)}${m.mine ? " (you)" : ""}</span>`).join(" &nbsp; "), 11, INK2)}`;
}

function firsts(c: TeamReadCard): string {
  if (!c.firsts) return "";
  const cells = c.firsts.cells
    .map((x) => {
      const [bg, fg] = x.mine === "yes" ? [c.dot, "#FFFFFF"] : x.mine === "own" ? [tint(c.dot), INK] : [LINE, "#94A3B8"];
      return `<td height="26" align="center" bgcolor="${bg}" style="border-right:2px solid #FFFFFF;font:700 10px ${SANS};color:${fg};">1.${String(x.slot).padStart(2, "0")}</td>`;
    })
    .join("");
  return `${sec(`Your ${c.firsts.season} 1sts, ${c.firsts.basis}`)}<table ${T} width="100%" style="table-layout:fixed;"><tr>${cells}</tr></table>${p(esc(c.firsts.caption), 12, INK2)}`;
}

const A0 = 21, A1 = 34;
const last = (name: string) => name.trim().replace(/\s+(Jr\.?|Sr\.?|II|III|IV)$/i, "").split(/\s+/).slice(1).join(" ") || name;
function ageStrip(rc: Extract<ResearchCard, { id: "rb_age" | "wr_age" }>): string {
  const years = Array.from({ length: A1 - A0 + 1 }, (_, i) => A0 + i);
  const cells = years
    .map((y) => `<td height="16" align="center" bgcolor="${y >= rc.lo && y <= rc.hi ? "#DCFCE7" : LINE}">${rc.players.filter((x) => Math.max(A0, Math.min(A1, Math.round(x.age))) === y).map((x) => dot(x.past ? "#DC2626" : INK, 8)).join("")}</td>`)
    .join("");
  const axis = years.filter((y) => (y - A0) % 3 === 0).map((y) => `<td colspan="${Math.min(3, A1 - y + 1)}">${y}</td>`).join("");
  return `${p(`${rc.pos} peak ${rc.lo} to ${rc.hi}`, 11, "#166534", 0)}<table ${T} width="100%" style="margin-top:3px;table-layout:fixed;font-size:0;line-height:0;"><tr>${cells}</tr></table><table ${T} width="100%" style="table-layout:fixed;font:9px/1.5 ${SANS};color:${MUTE};"><tr>${axis}</tr></table>${p(rc.players.map((x) => `<span style="white-space:nowrap;${x.past ? "color:#B91C1C;" : ""}">${esc(last(x.name))} ${Math.round(x.age)}</span>`).join(" &nbsp; "), 11, INK, 2)}`;
}
function rounds(color: string): string {
  return `<table ${T} width="100%" style="font:12px/1.5 ${SANS};color:${INK};">${WELCOME_RESEARCH.wr_round.rows.map((r, i) => `<tr><td width="96">${esc(i === 0 ? `${r.label} WR` : r.label.replace("NFL round", "Round"))}</td><td><table ${T} width="${Math.round(r.pct * 200)}%"><tr><td height="12" bgcolor="${color}" style="border-radius:3px;font-size:0;line-height:0;">&nbsp;</td></tr></table></td><td width="44" align="right"><b>${(r.pct * 100).toFixed(1)}%</b></td></tr>`).join("")}</table>`;
}
function research(c: TeamReadCard): string {
  if (!c.research.length) return "";
  const picture = c.research.map((rc) => (rc.id === "wr_round" ? rounds(c.dot) : ageStrip(rc))).join(`<div style="height:8px;font-size:0;"></div>`);
  const { text, source } = researchWords(c.research);
  return `${sec("What the research says")}<table ${T} width="100%" bgcolor="#F8FAFC" style="background-color:#F8FAFC;border-radius:8px;"><tr><td style="padding:10px;">${picture}${p(esc(text), 13, INK, 6)}${p(esc(source), 11, MUTE, 3)}</td></tr></table>`;
}

const NUM = ["None", "One", "Two", "Three", "Four"];
function mineLine(rc: ResearchCard): string {
  if (rc.id === "wr_round") return `${rc.mine.split(/[,.]/)[0]}.`;
  const noun = rc.id === "rb_age" ? "running backs" : "receivers";
  const past = rc.players.filter((x) => x.past).length, n = rc.players.length;
  if (!past) return `Your top ${NUM[n].toLowerCase()} ${noun} are ${rc.lo} or younger, with most of their peak ahead.`;
  return `${NUM[past]} of your top ${NUM[n].toLowerCase()} ${noun} ${past === 1 ? "is" : "are"} already past the peak.`;
}
/** One caption and one source line, however many pictures sit above them (the approved card). */
export function researchWords(cards: ResearchCard[]): { text: string; source: string } {
  const ids = new Set(cards.map((c) => c.id));
  const claim = {
    rb_age: "RBs lose about a quarter of their points a game from 28 to 29.",
    wr_age: "Receivers peak at about 27 and begin fading around 30.",
    wr_round: "The bars: share of seasons that end top-12 at WR, by NFL draft round.",
  };
  const text = cards.map((c, i) => `${i === 0 || c.id === "wr_round" ? `${claim[c.id]} ` : ""}${mineLine(c)}`).join(" ");
  const source = [
    ids.has("rb_age") && ids.has("wr_age") ? "Apex Fantasy, RB and WR peak-age studies." : ids.has("rb_age") ? "Apex Fantasy, RB peak-age study." : ids.has("wr_age") ? "Apex Fantasy, WR peak-age study." : "",
    ids.has("rb_age") ? "Northwestern Sports Analytics Group (2020)." : "",
    ids.has("wr_age") ? 'PFF, "The Age of Decline: Wide Receivers".' : "",
    ids.has("wr_round") ? "PFF, historical hit rates by position and round." : "",
  ].filter(Boolean).join(" ");
  return { text, source };
}

function cardHtml(c: TeamReadCard, color: (cat: string) => string): string {
  const bars = bar("Roster value", c.valueRank, c.teams, c.dot) + bar("Future picks", c.futureRank, c.teams, c.dot);
  return card(
    `${dot(c.dot, 12)} ${kick(`${c.leagueName} · ${c.kind === "keeper" ? "keeper · " : ""}${c.teams} teams`)}<div style="margin:6px 0;font:700 18px/1.25 ${SANS};color:${INK};">${esc(c.headline)}</div><div>${chip(c.plan.name, c.plan.color, "#FFFFFF")}${c.buildLine ? chip(c.buildLine) : ""}${c.record ? chip(c.record) : ""}</div>` +
      (c.points.length ? `<table ${T} width="100%" style="margin-top:4px;"><tr><td width="150" valign="top" style="padding-right:12px;">${map(c.points, c.dot)}</td><td valign="top">${bars}</td></tr></table>` : bars) +
      rooms(c) + (c.firsts ? firsts(c) : mix(c, color)) + research(c) +
      (c.move ? `<table ${T} width="100%" style="margin-top:12px;"><tr><td width="3" bgcolor="#D97706"></td><td style="padding:2px 0 2px 10px;">${c.move.when ? chip(c.move.when, "#FEF3C7", "#92400E") : ""}${p(esc(c.move.text), 14, INK, 0)}</td></tr></table>` : "") +
      (c.week ? `<div style="margin-top:10px;padding-top:8px;border-top:1px solid ${LINE};font:13px/1.45 ${SANS};color:${INK};"><b>${esc(c.week.label)}:</b> ${esc(c.week.text)}</div>` : "") +
      `<div>${button("Ask Coach about this team", c.coachUrl)}${button("Full league", c.leagueUrl, false)}</div>`,
  );
}

/** Every team broken down, or as many as fit under Gmail's cut-off; the rest keep their row in the top table. */
export function renderTeamRead(m: TeamReadModel, color: (cat: string) => string): { html: string; text: string } {
  for (let full = m.cards.length; ; full--) {
    const out = renderWith(m, full, color);
    if (full <= 1 || Buffer.byteLength(out.html) <= MAX_BYTES) return out;
  }
}

function renderWith(m: TeamReadModel, full: number, color: (cat: string) => string): { html: string; text: string } {
  const plan = `Plan = where your roster value and future picks rank in that league. ${full < m.cards.length ? `The first ${full} are broken down below; the rest are on your home page.` : m.cards.length === 1 ? "The breakdown is below." : "Each team is broken down below."}`;
  const n = m.cards.length;
  const title = n === 0 ? "Your leagues this week" : n === 1 ? "Your dynasty team" : `Your ${n} dynasty teams`;
  const hero = !n ? "" : card(
    `${kick("Dynasty General · Your weekly read")}<div style="margin:8px 0 10px;font:700 23px/1.2 ${SANS};color:${INK};">${title}</div><table ${T} width="100%">${m.cards
      .map((c) => `<tr><td valign="top" style="padding:7px 0;border-top:1px solid ${LINE};font:700 14px/1.3 ${SANS};color:${INK};">${dot(c.dot)}&nbsp; ${esc(c.leagueName)}<div style="margin:2px 0 0 16px;font:12px/1.35 ${SANS};color:${INK2};">${esc(c.job)}</div></td><td valign="top" align="right" style="padding:7px 0;border-top:1px solid ${LINE};white-space:nowrap;"><span style="display:inline-block;font:600 12px/1.3 ${SANS};padding:3px 8px;border-radius:12px;background-color:${c.plan.color};color:#FFFFFF;">${esc(c.plan.name)}</span><div style="margin-top:3px;font:11px/1.3 ${SANS};color:${INK2};">value ${c.valueRank} of ${c.teams} · picks ${c.futureRank} of ${c.teams}</div></td></tr>`)
      .join("")}</table>${p(esc(plan), 12, INK2, 6)}`,
  );
  const one = m.oneSeason.length
    ? card(
        `${kick(m.oneSeason.length === 1 ? "This week in your one-season league" : "This week in your one-season leagues")}<table ${T} width="100%" style="margin-top:6px;">${m.oneSeason
          .map((r, i) => {
            const b = i ? `border-top:1px solid ${LINE};` : "";
            return `<tr><td valign="top" width="48%" style="padding:6px 8px 6px 0;${b}font:13px/1.4 ${SANS};color:${INK};"><b>${esc(r.name)}</b>${r.standing ? `<br><span style="color:${INK2};">${esc(r.standing)}</span>` : ""}</td><td valign="top" align="right" style="padding:6px 0;${b}font:13px/1.4 ${SANS};color:${INK};">${r.pill ? `${chip(r.pill, r.pill === "Change" ? "#FEE2E2" : "#FEF3C7", r.pill === "Change" ? "#991B1B" : "#92400E")}<br>` : ""}${esc(r.text)}</td></tr>`;
          })
          .join("")}</table>${m.oneSeason.some((r) => r.pill) ? button("Set this week's lineups", m.homeUrl) : ""}`,
      )
    : "";
  const next = m.tradesReopen ? `About ${m.tradesReopen}: trades reopen and the sell windows above open.` : "";
  const reply = "Questions, or a number that looks wrong? Reply. It comes straight to me. Isaiah, founder";
  const method = "Map: each dot is a team in that league, by value-weighted age of its top 15 and value share of its top 3. Rooms rank starters plus one backup by value. Peak windows are the engine's age curve, fit to the studies named. Values from FantasyCalc.";
  const why = "You get this because you signed up at dynastygeneral.app.";
  const unread = m.unread.length ? `No read yet for ${m.unread.join(", ")}.` : "";
  const close = card(
    `${unread ? p(esc(unread), 13) : ""}${next ? p(esc(next), 13) : ""}${p(esc(reply), 13)}${p(esc(method), 11, MUTE, 6)}${p(`${esc(why)} <a href="${esc(m.unsubscribeUrl)}" style="color:${MUTE};">Unsubscribe</a><br>Dynasty General · ${esc(m.mailingAddress)}`, 11, MUTE, 6)}`,
  );
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="margin:0;padding:0;background-color:#EEF1F4;"><table ${T} width="100%" bgcolor="#EEF1F4"><tr><td align="center" style="padding:14px 10px 30px;"><table ${T} width="100%" style="max-width:600px;"><tr><td>${hero}${m.cards.slice(0, full).map((c) => cardHtml(c, color)).join("")}${one}${close}</td></tr></table></td></tr></table></body></html>`;
  const text = [
    title, "",
    ...m.cards.flatMap((c) => [
      `${c.leagueName}: ${c.plan.name}${c.record ? `, ${c.record}` : ""}`, `  ${c.headline}.`,
      `  Roster value ${ordinal(c.valueRank)} of ${c.teams}. Future picks ${ordinal(c.futureRank)} of ${c.teams}.`,
      ...(c.rooms ? [`  Rooms: ${c.rooms.map((r) => `${r.pos} ${ordinal(r.rank)}`).join(", ")}.`] : []),
      ...(c.firsts ? [`  Your ${c.firsts.season} 1sts, ${c.firsts.basis}: ${c.firsts.caption}`] : []),
      ...(c.research.length ? [`  ${researchWords(c.research).text} (${researchWords(c.research).source})`] : []),
      ...(c.move ? [`  ${c.move.when ? `${c.move.when}. ` : ""}${c.move.text}`] : []),
      ...(c.week ? [`  ${c.week.label}: ${c.week.text}`] : []), "",
    ]),
    ...m.oneSeason.map((r) => `${r.name}${r.standing ? ` (${r.standing})` : ""}: ${r.pill ? `${r.pill}. ` : ""}${r.text}`),
    "", unread, next, reply, method, why, `Unsubscribe: ${m.unsubscribeUrl}`, `Dynasty General · ${m.mailingAddress}`,
  ].filter((x, i, a) => x || a[i - 1]).join("\n");
  return { html, text };
}
