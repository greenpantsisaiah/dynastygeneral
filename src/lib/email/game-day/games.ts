/**
 * The Sunday Game Day sections after the lineup panel (BUILD_SPEC PR 3,
 * sections 3 and 4): one row per league for this week's game, and who to
 * root for or against across every head-to-head. Facts only: records from
 * Sleeper, odds from the season simulator, starters from this week's
 * Sleeper lineups. No points projections.
 */

import { playoffRange } from "@/lib/email/trade-desk/league-week";
import { esc } from "@/lib/email/trade-desk/render";
import { ctWhen, swingSize, type LeagueLineup, type RootPlayer, type WeekGame } from "./lineup";
import { actionVerb, pctOf, tidy } from "./panel";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", win: "#1F7A4D", loss: "#AE3823" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";

/** Most names shown on each side of root for / root against. */
export const MAX_ROOT = 5;

type WithGame = LeagueLineup & { game: WeekGame };
const hasGame = (l: LeagueLineup): l is WithGame => !!l.game;

/** Leagues with a game, biggest playoff swing first; leagues the sim declined last. */
export function gameLeagues(leagues: LeagueLineup[]): WithGame[] {
  const swing = (g: WeekGame) => (g.playoff_if_win != null && g.playoff_if_loss != null ? g.playoff_if_win - g.playoff_if_loss : -1);
  return leagues.filter(hasGame).sort((a, b) => swing(b.game) - swing(a.game) || a.leagueName.localeCompare(b.leagueName));
}

/** One plain line of stakes for a game, with honest ends (eliminated, clinched, no odds). */
export function stakesLine(g: WeekGame): string {
  const median = g.medianGame ? " You also play the league median this week." : "";
  if (g.win_pct == null || g.playoff_now == null || g.playoff_if_win == null || g.playoff_if_loss == null) {
    return `Too few games scored to simulate this league yet.${median}`;
  }
  const first = /^0-/.test(g.myRecord) ? " Pull it off and it's your first win." : "";
  const win = `${Math.round(g.win_pct * 100)}% to win.${first}`;
  if (g.playoff_if_win < 0.02) return `${win} Playoff chance stays under 2% even with a win.${median}`;
  if (g.playoff_if_loss > 0.98) return `${win} Your playoff spot is all but locked; this one is for seeding.${median}`;
  if (g.playoff_if_win > 0.98) return `${win} Win and you're all but in (over 98%); lose and you're at ${pctOf(g.playoff_if_loss)}.${median}`;
  if (pctOf(g.playoff_if_win) === pctOf(g.playoff_if_loss)) return `${win} Playoffs ${pctOf(g.playoff_now)} either way.${median}`;
  return `${win} Playoffs ${pctOf(g.playoff_now)} now: ${pctOf(g.playoff_if_win)} with a win, ${pctOf(g.playoff_if_loss)} with a loss.${median}`;
}

/** "You average 104.2 points a week; they average 118.0." From this season's Sleeper scores. */
export function scoringLine(g: WeekGame): string | null {
  if (g.myPpg == null || g.oppPpg == null) return null;
  return `You average ${g.myPpg.toFixed(1)} points a week; they average ${g.oppPpg.toFixed(1)}.`;
}

/** The team's playoff standing in plain words, so it never reads as today's odds. */
const STANDING: Record<string, string> = {
  favorite: "Playoff favorite", in_the_hunt: "In the playoff hunt", bubble: "Playoff bubble", long_shot: "Playoff long shot", no_chance: "Playoffs under 2%",
};
export function rangeLabel(g: WeekGame): string | null {
  return g.playoff_now == null ? null : STANDING[playoffRange(g.playoff_now)];
}

// ---------- root for / root against ----------

export interface RootRow {
  player: RootPlayer;
  /** Leagues where he starts for you / against you. */
  forYou: string[];
  against: string[];
}

/** Every unplayed starter on either side of your games, netted across leagues. */
export function rootRows(leagues: LeagueLineup[]): { forYou: RootRow[]; against: RootRow[] } {
  const rows = new Map<string, RootRow>();
  for (const l of leagues.filter(hasGame)) {
    for (const [side, list] of [["forYou", l.game.mine], ["against", l.game.theirs]] as const) {
      for (const p of list) {
        const r = rows.get(p.id) ?? { player: p, forYou: [], against: [] };
        r[side].push(l.leagueName);
        rows.set(p.id, r);
      }
    }
  }
  const net = (r: RootRow) => r.forYou.length - r.against.length;
  const order = (a: RootRow, b: RootRow) => Math.abs(net(b)) - Math.abs(net(a)) || a.player.kickoff.at.getTime() - b.player.kickoff.at.getTime() || a.player.name.localeCompare(b.player.name);
  const all = [...rows.values()];
  return { forYou: all.filter((r) => net(r) > 0).sort(order), against: all.filter((r) => net(r) < 0).sort(order) };
}

function rootLine(r: RootRow, mine: boolean, asOf: Date): string {
  const p = r.player;
  const main = mine ? r.forYou : r.against;
  const other = mine ? r.against : r.forYou;
  const n = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.length} leagues`);
  const lead = `${mine ? "starts for you" : "starts against you"} in ${n(main)}`;
  const mixed = other.length ? ` (${mine ? "against you" : "for you"} in ${n(other)})` : "";
  return tidy(`${p.name} (${p.team}, ${ctWhen(p.kickoff.at, asOf)} CT): ${lead}${mixed}`);
}

// ---------- render ----------

const kicker = (t: string) => `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${esc(t)}</div>`;
const card = (inner: string) => `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border-radius:10px;"><tr><td style="padding:20px 22px;">${inner}</td></tr></table></td></tr>`;

export function renderGamesHtml(a: { leagues: LeagueLineup[]; lineupHref: (leagueId: string) => string }): string {
  const gl = gameLeagues(a.leagues);
  if (!gl.length) return "";
  const rows = gl
    .map((l) => {
      const g = l.game;
      const label = rangeLabel(g);
      const verb = actionVerb(l);
      const btn = `<a href="${esc(a.lineupHref(l.leagueId))}" style="display:inline-block;font:700 12px ${SANS};color:#fff;background:${verb === "Fix" ? C.loss : C.ink};padding:7px 10px;border-radius:7px;text-decoration:none;white-space:nowrap;">${verb === "Fix" ? "Fix lineup" : "Open lineup"} &rarr;</a>`;
      return `<tr><td style="padding:12px 0;border-top:1px solid ${C.rule};">
<div style="font:700 11px ${SANS};letter-spacing:.04em;color:${C.mute};text-transform:uppercase;">${esc(tidy(l.leagueName))}${label ? ` · ${esc(label)}` : ""}</div>
<div style="margin-top:3px;font:700 15px/1.35 ${SANS};color:${C.ink};">${esc(g.myTeam)} <span style="font-weight:400;color:${C.mute};">(${esc(g.myRecord)})</span> vs ${esc(g.opponent)} <span style="font-weight:400;color:${C.mute};">(${esc(g.oppRecord)})</span></div>
<div style="margin-top:3px;font:14px/1.5 ${SANS};color:${C.ink2};">${esc(stakesLine(g))}${scoringLine(g) ? ` ${esc(scoringLine(g)!)}` : ""}</div>
<div style="margin-top:7px;">${btn}</div></td></tr>`;
    })
    .join("");
  const top = gl[0];
  const head = top.game.playoff_if_win != null && swingSize(top.swing) >= 0.05 ? "Biggest playoff swing first" : "Your games";
  return card(`${kicker(`Your ${gl.length} ${gl.length === 1 ? "game" : "games"} this week · ${head}`)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${rows}</table>`);
}

export function renderRootHtml(leagues: LeagueLineup[]): string {
  const { forYou, against } = rootRows(leagues);
  if (!forYou.length && !against.length) return "";
  const asOf = leagues[0]?.asOf ?? new Date();
  const col = (title: string, color: string, rs: RootRow[], mine: boolean) =>
    rs.length
      ? `<div style="margin-top:12px;font:700 13px ${SANS};color:${color};">${esc(title)}</div>${rs
          .slice(0, MAX_ROOT)
          .map((r) => `<div style="margin-top:4px;font:14px/1.45 ${SANS};color:${C.ink2};">${esc(rootLine(r, mine, asOf))}</div>`)
          .join("")}${rs.length > MAX_ROOT ? `<div style="margin-top:4px;font:12px ${SANS};color:${C.mute};">and ${rs.length - MAX_ROOT} more</div>` : ""}`
      : "";
  return card(
    `${kicker("Root for, root against")}<div style="margin-top:6px;font:13px/1.5 ${SANS};color:${C.mute};">Players in games that have not started, counted across all your lineups this week.</div>${col("Root for", C.win, forYou, true)}${col("Root against", C.loss, against, false)}`,
  );
}

export function renderGamesText(a: { leagues: LeagueLineup[]; lineupHref: (leagueId: string) => string }): string {
  const gl = gameLeagues(a.leagues);
  const out: string[] = [];
  if (gl.length) {
    out.push(`YOUR ${gl.length} ${gl.length === 1 ? "GAME" : "GAMES"} THIS WEEK`);
    for (const l of gl) {
      const g = l.game;
      const label = rangeLabel(g);
      out.push(`  ${tidy(l.leagueName)}${label ? ` (${label})` : ""}: ${g.myTeam} (${g.myRecord}) vs ${g.opponent} (${g.oppRecord})`);
      out.push(`    ${stakesLine(g)}${scoringLine(g) ? ` ${scoringLine(g)}` : ""}`);
      out.push(`    ${actionVerb(l) === "Fix" ? "Fix lineup" : "Open lineup"}: ${a.lineupHref(l.leagueId)}`);
    }
  }
  const { forYou, against } = rootRows(a.leagues);
  const asOf = a.leagues[0]?.asOf ?? new Date();
  if (forYou.length || against.length) {
    out.push("", "ROOT FOR, ROOT AGAINST (games not yet started)");
    const more = (rs: RootRow[]) => (rs.length > MAX_ROOT ? [`    and ${rs.length - MAX_ROOT} more`] : []);
    if (forYou.length) out.push("  Root for:", ...forYou.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, true, asOf)}`), ...more(forYou));
    if (against.length) out.push("  Root against:", ...against.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, false, asOf)}`), ...more(against));
  }
  return out.join("\n");
}
