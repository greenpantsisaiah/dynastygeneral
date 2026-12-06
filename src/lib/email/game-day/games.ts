/**
 * The Sunday Game Day sections after the lineup panel (BUILD_SPEC PR 3,
 * sections 3 and 4): one row per league for this week's game, and who to
 * root for or against across every head-to-head. Facts only: records from
 * Sleeper, odds from the season simulator, starters from this week's
 * Sleeper lineups. No points projections.
 */

import { DEFAULT_SIMS } from "@/lib/strategy/verdict/season-sim";
import { playoffRange } from "@/lib/email/trade-desk/league-week";
import { placementName } from "@/lib/sleeper/playoff-status";
import { esc } from "@/lib/email/trade-desk/render";
import { ctWhen, swingSize, type LeagueLineup, type RootPlayer, type WeekGame } from "./lineup";
import { actionVerb, buttonLeagueName, lineupVerdict, pctOf, tidy } from "./panel";
import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", win: "#1F7A4D", loss: "#AE3823" };
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";

/** One color per league so cards are easy to tell apart (Isaiah, 2026-11-28; OR9). */
export const LEAGUE_COLORS = ["#C2410C", "#1D4ED8", "#047857", "#7C3AED", "#B91C1C", "#0E7490", "#A16207", "#BE185D"];

/** Most names shown on each side of root for / root against. */
export const MAX_ROOT = 5;

type WithGame = LeagueLineup & { game: WeekGame };
const hasGame = (l: LeagueLineup): l is WithGame => !!l.game;

/**
 * Leagues with a game. Playoff weeks: the title game, then elimination
 * games, then placement and consolation games (design-qa, PR #241).
 * Regular season: biggest playoff swing first; leagues the sim declined last.
 */
export function gameLeagues(leagues: LeagueLineup[]): WithGame[] {
  const stage = (g: WeekGame) => (!g.playoff ? 1 : g.playoff.kind === "alive" ? (g.playoff.final ? 0 : 0.5) : 2);
  const swing = (g: WeekGame) => (g.playoff_if_win != null && g.playoff_if_loss != null ? g.playoff_if_win - g.playoff_if_loss : -1);
  return leagues.filter(hasGame).sort((a, b) => stage(a.game) - stage(b.game) || swing(b.game) - swing(a.game) || a.leagueName.localeCompare(b.leagueName));
}

/** One plain line of stakes for a game, with honest ends (eliminated, clinched, no odds). */
export function stakesLine(g: WeekGame): string {
  const median = g.medianGame ? " You also play the league median this week." : "";
  if (g.playoff) {
    if (g.playoff.kind === "consolation") {
      const name = placementName(g.playoff.placement);
      return name ? `${name.charAt(0).toUpperCase()}${name.slice(1)} game: the title is decided elsewhere; win and you finish ${name === "third-place" ? "third" : name.replace("-place", "")}.` : "Consolation game: the title is decided elsewhere.";
    }
    return g.playoff.final ? "Title game: win and you are the league champion." : `Playoff round ${g.playoff.round}: win and you advance, lose and you are out.`;
  }
  if (g.win_pct == null || g.playoff_now == null || g.playoff_if_win == null || g.playoff_if_loss == null) {
    return `Too few games scored to simulate this league yet.${median}`;
  }
  const first = /^0-/.test(g.myRecord) ? " Pull it off and it's your first win." : "";
  const win = `${pctOf(g.win_pct)} to win.${first}`;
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

/** "Rematch: they beat you 131.2 to 98.4 in week 3." From this season's Sleeper scores. */
export function rematchLine(g: WeekGame): string | null {
  const last = (g.h2h ?? []).at(-1);
  if (!last) return null;
  const won = last.mine > last.theirs;
  const tie = last.mine === last.theirs;
  const score = `${Math.max(last.mine, last.theirs).toFixed(1)} to ${Math.min(last.mine, last.theirs).toFixed(1)}`;
  return tie ? `Rematch: you tied ${last.mine.toFixed(1)} each in week ${last.week}.` : won ? `Rematch: you beat them ${score} in week ${last.week}.` : `Revenge game: they beat you ${score} in week ${last.week}.`;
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
  /** Your own starters who play against this defense: rooting for it costs you there. */
  clash?: string[];
}

/** Every unplayed starter on either side of your games, netted across leagues. */
export function rootRows(leagues: LeagueLineup[]): { forYou: RootRow[]; against: RootRow[] } {
  const rows = new Map<string, RootRow>();
  for (const l of leagues.filter(hasGame)) {
    // A starter the email tells you to bench is not someone to root for; his replacement is.
    // A game-time Questionable starter the email says to keep (no start-fallback) stays.
    const benchFixes = l.fixes.filter((f) => !!f.replacement && (f.kind !== "game_time" || f.startFallback));
    const out = new Set<string>([
      ...benchFixes.map((f) => f.starter?.id).filter((x): x is string => !!x),
      ...l.swaps.map((s) => s.starter.id),
      ...l.matchups.filter((m) => m.alt).map((m) => m.starter.id),
    ]);
    const ins: RootPlayer[] = [
      ...benchFixes.map((f) => f.replacement).filter((r): r is NonNullable<typeof r> => !!r && !!r.kickoff),
      ...l.swaps.map((s) => s.bench).filter((b) => !!b.kickoff),
      ...l.matchups.map((m) => m.alt).filter((b): b is NonNullable<typeof b> => !!b && !!b.kickoff),
    ].map((p) => ({ id: p.id, name: p.name, team: p.team ?? "", kickoff: p.kickoff! }));
    const mine = [...l.game.mine.filter((p) => !out.has(p.id)), ...ins.filter((p) => p.kickoff.at.getTime() > l.asOf.getTime())];
    for (const [side, list] of [["forYou", mine], ["against", l.game.theirs]] as const) {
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
  for (const r of all) {
    if (!/ defense$/i.test(r.player.name)) continue;
    const names = new Set<string>();
    for (const l of leagues.filter(hasGame)) for (const p of l.game.mine) if (p.kickoff.opponent === r.player.team && p.id !== r.player.id) names.add(`${p.name} (${tidy(l.leagueName)})`);
    if (names.size) r.clash = [...names];
  }
  return { forYou: all.filter((r) => net(r) > 0).sort(order), against: all.filter((r) => net(r) < 0).sort(order) };
}

function rootLine(r: RootRow, mine: boolean, asOf: Date): string {
  const p = r.player;
  const main = mine ? r.forYou : r.against;
  const other = mine ? r.against : r.forYou;
  const n = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.length} leagues`);
  const lead = `${mine ? "starts for you" : "starts against you"} in ${n(main)}`;
  const mixed = (other.length ? ` (${mine ? "against you" : "for you"} in ${n(other)})` : "") + (r.clash?.length ? `. Mixed: your ${andNames(r.clash)} ${r.clash.length === 1 ? "plays" : "play"} against them.` : "");
  return tidy(`${p.name} (${p.team}, ${ctWhen(p.kickoff.at, asOf)} CT): ${lead}${mixed}`);
}

// ---------- render ----------

const kicker = (t: string) => `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${esc(t)}</div>`;
const card = (inner: string) => `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.card};border-radius:10px;"><tr><td style="padding:20px 22px;">${inner}</td></tr></table></td></tr>`;

export function renderGamesHtml(a: { leagues: LeagueLineup[]; lineupHref: (leagueId: string) => string }): string {
  const gl = gameLeagues(a.leagues);
  if (!gl.length) return "";
  const rows = gl
    .map((l) => {
      const g = l.game;
      const verdict = lineupVerdict(l, true);
      const label = rangeLabel(g);
      const verb = actionVerb(l);
      const btn = `<a href="${esc(a.lineupHref(l.leagueId))}" style="display:inline-block;font:700 12px ${SANS};color:#fff;background-color:${verb === "Fix" ? C.loss : C.ink};padding:7px 10px;border-radius:7px;text-decoration:none;white-space:nowrap;">${verb === "Fix" ? "Fix" : "Open"} ${esc(buttonLeagueName(l.leagueName))} lineup &rarr;</a>`;
      const lc = LEAGUE_COLORS[a.leagues.indexOf(l) % LEAGUE_COLORS.length];
      return `<tr><td style="padding:12px 0 12px 12px;border-top:1px solid ${C.rule};border-left:4px solid ${lc};">
<div style="font:700 11px ${SANS};letter-spacing:.04em;color:${C.mute};text-transform:uppercase;"><span style="color:${lc};">${esc(tidy(l.leagueName))}</span>${label ? ` · ${esc(label)}` : ""}</div>
<div style="margin-top:3px;font:700 15px/1.35 ${SANS};color:${C.ink};">${esc(g.myTeam)} <span style="font-weight:400;color:${C.mute};">(${esc(g.myRecord)})</span> vs ${esc(g.opponent)} <span style="font-weight:400;color:${C.mute};">(${esc(g.oppRecord)})</span></div>
<div style="margin-top:3px;font:14px/1.5 ${SANS};color:${C.ink2};">${esc(stakesLine(g))}${scoringLine(g) ? ` ${esc(scoringLine(g)!)}` : ""}${rematchLine(g) ? ` <b style="color:${C.ink};">${esc(rematchLine(g)!)}</b>` : ""}</div>
<div style="margin-top:5px;font:14px/1.5 ${SANS};color:${C.ink};"><b>Lineup:</b> ${esc(verdict)}</div>
<div style="margin-top:7px;">${btn}</div></td></tr>`;
    })
    .join("");
  const top = gl[0];
  const head = top.game.playoff ? "Title and elimination games first" : top.game.playoff_if_win != null && swingSize(top.swing) >= 0.05 ? "Biggest playoff swing first" : "Your games";
  return card(`${kicker(`Your ${gl.length} ${gl.length === 1 ? "game" : "games"} this week · ${head}`)}<div style="margin-top:6px;font:13px/1.5 ${SANS};color:${C.ink2};">League by league: ${top.game.playoff ? "what is at stake" : "your odds"}, your last meeting, and whether to change the lineup.</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${rows}</table>`);
}

/** Primary team colors for the root-for chips (public team branding colors). */
const TEAM_COLOR: Record<string, string> = {
  ARI: "#97233F", ATL: "#A71930", BAL: "#241773", BUF: "#00338D", CAR: "#0085CA", CHI: "#0B162A", CIN: "#FB4F14", CLE: "#311D00",
  DAL: "#041E42", DEN: "#FB4F14", DET: "#0076B6", GB: "#203731", HOU: "#03202F", IND: "#002C5F", JAX: "#006778", KC: "#E31837",
  LV: "#000000", LAC: "#0080C6", LAR: "#003594", MIA: "#008E97", MIN: "#4F2683", NE: "#002244", NO: "#9F8958", NYG: "#0B2265",
  NYJ: "#125740", PHI: "#004C54", PIT: "#101820", SF: "#AA0000", SEA: "#002244", TB: "#D50A0A", TEN: "#0C2340", WAS: "#5A1414",
};

function andNames(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function rootRowHtml(r: RootRow, mine: boolean, asOf: Date): string {
  const p = r.player;
  const dot = (c: string) => `<span style="display:inline-block;width:10px;height:10px;border-radius:5px;background-color:${c};margin-left:3px;"></span>`;
  const dots = r.forYou.map(() => dot(C.win)).join("") + r.against.map(() => dot(C.loss)).join("");
  const leagues = (xs: string[]) => (xs.length === 1 ? tidy(xs[0]) : `${xs.length} leagues`);
  const detail = `${mine ? "For you" : "Against you"} in ${leagues(mine ? r.forYou : r.against)}${(mine ? r.against : r.forYou).length ? ` · ${mine ? "against" : "for"} you in ${leagues(mine ? r.against : r.forYou)}` : ""}`;
  const clash = r.clash?.length ? `<div style="font:600 12px/1.4 ${SANS};color:${C.loss};">Mixed: your ${esc(andNames(r.clash))} ${r.clash.length === 1 ? "plays" : "play"} against them.</div>` : "";
  return `<tr><td width="44" valign="middle" style="padding:7px 10px 7px 0;"><div style="width:42px;height:26px;border-radius:6px;background-color:${TEAM_COLOR[p.team] ?? C.ink};color:#fff;font:700 11px/26px ${SANS};text-align:center;">${esc(p.team)}</div></td>
<td valign="middle" style="padding:7px 0;"><div style="font:700 14px/1.3 ${SANS};color:${C.ink};">${esc(p.name)}</div><div style="font:12px/1.4 ${SANS};color:${C.mute};">${esc(ctWhen(p.kickoff.at, asOf))} CT · ${esc(detail)}</div>${clash}</td>
<td valign="middle" align="right" style="padding:7px 0 7px 8px;white-space:nowrap;">${dots}</td></tr>`;
}

export function renderRootHtml(leagues: LeagueLineup[]): string {
  const { forYou, against } = rootRows(leagues);
  if (!forYou.length && !against.length) return "";
  const asOf = leagues[0]?.asOf ?? new Date();
  const block = (title: string, color: string, rs: RootRow[], mine: boolean) =>
    rs.length
      ? `<div style="margin-top:14px;padding:4px 10px;border-left:4px solid ${color};font:700 13px ${SANS};color:${color};">${esc(title)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rs
          .slice(0, MAX_ROOT)
          .map((r) => rootRowHtml(r, mine, asOf))
          .join("")}</table>${rs.length > MAX_ROOT ? `<div style="margin-top:2px;font:12px ${SANS};color:${C.mute};">and ${rs.length - MAX_ROOT} more</div>` : ""}`
      : "";
  const key = `<span style="display:inline-block;width:9px;height:9px;border-radius:5px;background-color:${C.win};"></span> starts for you <span style="display:inline-block;width:9px;height:9px;border-radius:5px;background-color:${C.loss};margin-left:8px;"></span> starts against you, one dot per league`;
  return card(
    `${kicker("Root for, root against")}<div style="margin-top:6px;font:12px/1.5 ${SANS};color:${C.mute};">Games not yet started, across all your lineups. ${key}</div>${block("Root for", C.win, forYou, true)}${block("Root against", C.loss, against, false)}`,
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
      out.push(`    ${stakesLine(g)}${scoringLine(g) ? ` ${scoringLine(g)}` : ""}${rematchLine(g) ? ` ${rematchLine(g)}` : ""}`);
      out.push(`    Lineup: ${lineupVerdict(l, true)}`);
      out.push(`    ${actionVerb(l) === "Fix" ? "Fix" : "Open"} ${buttonLeagueName(l.leagueName)} lineup: ${a.lineupHref(l.leagueId)}`);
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

/** Root for and against as plain text (the text twin of renderRootHtml). */
export function renderRootText(leagues: LeagueLineup[]): string {
  const { forYou, against } = rootRows(leagues);
  if (!forYou.length && !against.length) return "";
  const asOf = leagues[0]?.asOf ?? new Date();
  const more = (rs: RootRow[]) => (rs.length > MAX_ROOT ? [`    and ${rs.length - MAX_ROOT} more`] : []);
  const out = ["ROOT FOR, ROOT AGAINST (games not yet started)"];
  if (forYou.length) out.push("  Root for:", ...forYou.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, true, asOf)}`), ...more(forYou));
  if (against.length) out.push("  Root against:", ...against.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, false, asOf)}`), ...more(against));
  return out.join("\n");
}

// ---------- weekend forecast (Isaiah, 2026-11-28: show the simulated seasons) ----------
const SIMS_LABEL = DEFAULT_SIMS.toLocaleString("en-US");

// One printed number per game (#255): the bar, its label and the game line
// all read the canonical; expected wins sum the raw chances.
function forecastRows(leagues: LeagueLineup[]): Array<{ l: LeagueLineup; g: WeekGame; p: number; pct: number; label: string; color: string }> {
  return gameLeagues(leagues)
    .filter(({ game }) => game.win_pct != null)
    .map((x) => ({
      l: x,
      g: x.game,
      p: x.game.win_pct!,
      pct: Math.round(printedPct(x.game.win_pct!) * 100),
      label: formatOdds(x.game.win_pct!, { style: "symbol" }),
      color: LEAGUE_COLORS[leagues.indexOf(x) % LEAGUE_COLORS.length],
    }))
    .sort((a, b) => b.p - a.p);
}

export function renderForecastHtml(leagues: LeagueLineup[]): string {
  const rows = forecastRows(leagues);
  if (rows.length < 2) return "";
  const expected = rows.reduce((n, r) => n + r.p, 0);
  const body = rows
    .map(({ l, g, pct, label, color }) => `<tr><td style="padding:5px 8px 5px 0;font:600 13px/1.3 ${SANS};color:${color};white-space:nowrap;">${esc(tidy(l.leagueName))}<div style="font:12px/1.3 ${SANS};color:${C.mute};">vs ${esc(g.opponent)}</div></td>
<td width="45%" style="padding:5px 0;"><div style="background-color:#EEE9DF;border-radius:4px;height:12px;width:100%;"><div style="background-color:${pct >= 60 ? C.win : pct <= 40 ? C.loss : "#C08A1E"};border-radius:4px;height:12px;width:${Math.max(4, pct)}%;"></div></div></td>
<td align="right" style="padding:5px 0 5px 8px;font:700 14px ${SANS};color:${C.ink};white-space:nowrap;">${label}</td></tr>`)
    .join("");
  return card(`${kicker("Weekend forecast · chance to win")}<div style="margin-top:6px;font:14px/1.5 ${SANS};color:${C.ink2};">Each bar is the share of ${SIMS_LABEL} simulated seasons in which you win that game. Added up, that is about <b style="color:${C.ink};">${expected.toFixed(1)} expected wins</b> from your ${rows.length} games this weekend.</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${body}</table>`);
}

export function renderForecastText(leagues: LeagueLineup[]): string {
  const rows = forecastRows(leagues);
  if (rows.length < 2) return "";
  const expected = rows.reduce((n, r) => n + r.p, 0);
  return [`WEEKEND FORECAST: about ${expected.toFixed(1)} expected wins from your ${rows.length} games this weekend (each chance is the share of ${SIMS_LABEL} simulated seasons you win that game)`, ...rows.map(({ l, g, label }) => `  ${tidy(l.leagueName)} vs ${g.opponent}: ${label} to win`)].join("\n");
}
