/**
 * The Sunday Game Day sections after the lineup panel (BUILD_SPEC PR 3,
 * sections 3 and 4): one row per league for this week's game, and who to
 * root for or against across every head-to-head. Facts only: records from
 * Sleeper, odds from the season simulator, starters from this week's
 * Sleeper lineups. No points projections.
 */

import { hasStarted, scoreWords } from "@/lib/decisions/game-clock";
import { BEFORE_GAMES } from "@/lib/strategy/verdict/playoff-path";
import { DEFAULT_SIMS } from "@/lib/strategy/verdict/season-sim";
import { playoffRange } from "@/lib/email/trade-desk/league-week";
import { placementName } from "@/lib/sleeper/playoff-status";
import { esc } from "@/lib/email/trade-desk/render";
import { ctWhen, swingSize, type LeagueLineup, type RootPlayer, type WeekGame } from "./lineup";
import { actionVerb, buttonLeagueName, lineupVerdict, pctOf, swingLeague, tidy } from "./panel";
import { formatOdds, playoffOddsSentence, printedPct } from "@/lib/strategy/verdict/format-odds";
import { countNoun, joinList } from "@/lib/voice/count-noun";
import type { ZeroReason } from "@/lib/strategy/verdict/lineup-game";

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
 * Regular season: biggest playoff swing first, then the higher playoff chance; leagues the sim declined last.
 */
export function gameLeagues(leagues: LeagueLineup[]): WithGame[] {
  const stage = (g: WeekGame) => (!g.playoff ? 1 : g.playoff.kind === "alive" ? (g.playoff.final ? 0 : 0.5) : 2);
  const swing = (g: WeekGame) => (g.playoff_if_win != null && g.playoff_if_loss != null ? g.playoff_if_win - g.playoff_if_loss : -1);
  // Equal swings: the team still in the race first (option A lists "In. Playing for seeding" above "Out of the race").
  const now = (g: WeekGame) => g.playoff_now ?? -1;
  return leagues.filter(hasGame).sort((a, b) => stage(a.game) - stage(b.game) || swing(b.game) - swing(a.game) || now(b.game) - now(a.game) || a.leagueName.localeCompare(b.leagueName));
}

/**
 * What the printed playoff game chance does not count (#861 slice 3). The
 * chance is by season strength (matchup_win_odds@v2), which already takes out
 * a starter ruled Out, on IR, PUP or suspended (computeKnownAbsences). It does
 * not see a 0 for any other reason: a bye, a Questionable or Doubtful tag, a
 * healthy player Sleeper projects for 0, no projection, an empty slot. When
 * the opponent starts one of those, say so by name with the reason, and say
 * which way the two lineups as set lean by Sleeper's projections, so the line
 * never reads as pointing one way while the lineups point the other.
 *
 * Silent when: the league auto-subs (Sleeper swaps those starters itself), the
 * opponent has no such 0, or our own lineup has one (the fixes above change
 * our number first, so a lineup total would mislead). The lineup-based chance
 * (matchup_win_odds@v3) is registered, not printed.
 */
const ZERO_WORDS: Record<ZeroReason, string> = {
  out: "out",
  bye: "on a bye",
  questionable: "Questionable",
  doubtful: "Doubtful",
  projected_zero: "healthy, projected for 0",
  no_projection: "no projection",
};
export function lineupBlindSpot(g: WeekGame): string | null {
  const lu = g.playoff?.lineups;
  if (!lu || g.playoff?.odds?.game_win_pct == null) return null;
  const empty = lu.uncounted_empty;
  if ((!lu.uncounted.length && !empty) || lu.mine_uncounted > 0) return null;
  const named = lu.uncounted.map((z) => `${z.name} (${ZERO_WORDS[z.reason]})`);
  const parts = empty ? [...named, countNoun(empty, "empty slot")] : named;
  const them = lu.theirs.as_set;
  const us = lu.mine.as_set;
  const lean = them > us
    ? `${g.opponent} leads ${them.toFixed(1)} to ${us.toFixed(1)}`
    : us > them
      ? `you lead ${us.toFixed(1)} to ${them.toFixed(1)}`
      : `the two are level at ${us.toFixed(1)}`;
  const whose = them > us ? "" : ` for ${g.opponent}`;
  // The game chance sentence before this one already names its basis (GAME_CHANCE_BASIS), so this line does not repeat it.
  return `By Sleeper's projections for the lineups as set, ${lean}, counting ${joinList(parts, { max: 3 })} at 0${whose}.`;
}

/** Status words for a starter the season model already takes out (COUNTED_OUT). */
const OUT_WORDS: Record<string, string> = { Out: "Out", IR: "IR", PUP: "PUP", Sus: "suspended" };

/**
 * "The game chance already has Bucky Irving (Out) off yardmaster9000's lineup."
 * A starter Sleeper lists Out, IR, PUP or suspended is already off his team's
 * mean in the season model (known absences), so the printed chance counts him.
 * Say so by name, on either lineup, so a reader who sees him in the lineup
 * does not take the chance as blind to it (merge-seat review on #915).
 */
export function countedOutLine(g: WeekGame): string | null {
  const lu = g.playoff?.lineups;
  if (!lu || g.playoff?.odds?.game_win_pct == null) return null;
  const words = (zs: typeof lu.mine.zeros) => zs.filter((z) => z.reason === "out").map((z) => `${z.name} (${OUT_WORDS[z.status ?? ""] ?? z.status ?? "out"})`);
  const theirs = words(lu.theirs.zeros);
  const mine = words(lu.mine.zeros);
  if (!theirs.length && !mine.length) return null;
  const parts = [
    ...(theirs.length ? [`${joinList(theirs, { max: 3 })} off ${g.opponent}'s lineup`] : []),
    ...(mine.length ? [`${joinList(mine, { max: 3 })} off yours`] : []),
  ];
  return tidy(`The game chance already has ${parts.join(" and ")}.`);
}

/** "You lead 42.1 to 16.0 so far." for a game with a starter already kicked off, or null before it starts. */
function startedStanding(g: WeekGame): string | null {
  if (!g.clock || !hasStarted(g.clock)) return null;
  const score = scoreWords(g.clock);
  if (!score) return g.clock.state === "final" ? "This game is played." : "This game is in progress.";
  return `${score.charAt(0).toUpperCase()}${score.slice(1)}${g.clock.state === "final" ? "" : " so far"}.`;
}

/**
 * One plain line of stakes for a game, with honest ends (eliminated, clinched, no odds).
 * `live` (a page read during the games): once a starter has kicked off, the score stands in for the pregame chance and
 * the title chance is dated (#979). The emails and the forecast ledger keep the chance as sent.
 */
export function stakesLine(g: WeekGame, opts: { live?: boolean } = {}): string {
  const standing = opts.live ? startedStanding(g) : null;
  const median = g.medianGame ? " You also play the league median this week." : "";
  if (g.playoff) {
    if (g.playoff.kind === "consolation") {
      const name = placementName(g.playoff.placement);
      return name ? `${name.charAt(0).toUpperCase()}${name.slice(1)} game: the title is decided elsewhere; win and you finish ${name === "third-place" ? "third" : name.replace("-place", "")}.` : "Consolation game: the title is decided elsewhere.";
    }
    // The brief's sentence (playoffOddsSentence, #324), between the round and what a win means.
    const title = standing && g.playoff.odds ? playoffOddsSentence({ ...g.playoff.odds, game_win_pct: null })?.replace(/\.$/, ` ${BEFORE_GAMES}.`) : null;
    const odds = standing ? [standing, title].filter(Boolean).join(" ") : playoffOddsSentence(g.playoff.odds);
    const blind = standing ? null : [countedOutLine(g), lineupBlindSpot(g)].filter(Boolean).join(" ") || null;
    const then = (t: string) => (odds ? ` ${odds}${blind ? ` ${blind}` : ""} ${t.charAt(0).toUpperCase()}${t.slice(1)}` : ` ${t}`);
    return g.playoff.final ? `Title game:${then("win and you are the league champion.")}` : `Playoff round ${g.playoff.round}:${then("win and you advance, lose and you are out.")}`;
  }
  if (g.win_pct == null || g.playoff_now == null || g.playoff_if_win == null || g.playoff_if_loss == null) {
    return `Too few games scored to simulate this league yet.${median}`;
  }
  const first = /^0-/.test(g.myRecord) ? " Pull it off and it's your first win." : "";
  const win = standing ?? `${pctOf(g.win_pct)} to win.${first}`;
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
  return { forYou: all.filter((r) => net(r) > 0).sort(order), against: all.filter((r) => net(r) < 0).sort(order) };
}

function rootLine(r: RootRow, mine: boolean, asOf: Date): string {
  const p = r.player;
  const main = mine ? r.forYou : r.against;
  const other = mine ? r.against : r.forYou;
  const n = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.length} leagues`);
  const lead = `${mine ? "starts for you" : "starts against you"} in ${n(main)}`;
  const mixed = (other.length ? ` (${mine ? "against you" : "for you"} in ${n(other)})` : "");
  return tidy(`${p.name} (${p.team}, ${ctWhen(p.kickoff.at, asOf)} CT): ${lead}${mixed}`);
}

// ---------- render ----------

const kicker = (t: string) => `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};">${esc(t)}</div>`;
const card = (inner: string) => `<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.card};border-radius:10px;"><tr><td style="padding:18px 20px;">${inner}</td></tr></table></td></tr>`;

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

/**
 * One line per player, as approved in Game Day option A (Isaiah, 2026-12-05):
 * name, then a gray "DET · 12:00 PM", then one dot per league. Type and
 * spacing are the mockup's (docs/design/approved/2026-12-05-game-day-option-a.html).
 */
function rootRowHtml(r: RootRow, asOf: Date): string {
  const p = r.player;
  const dot = (c: string) => `<span style="display:inline-block;width:9px;height:9px;border-radius:5px;background-color:${c};margin-left:3px;"></span>`;
  const dots = r.forYou.map(() => dot(C.win)).join("") + r.against.map(() => dot(C.loss)).join("");
  return `<tr><td style="padding:6px 0;border-bottom:1px solid ${C.rule};font:600 14px ${SANS};color:${C.ink};">${esc(p.name)} <span style="font:12px ${SANS};color:${C.mute};font-weight:400;">${esc(`${p.team} · ${ctWhen(p.kickoff.at, asOf)}`)}</span></td><td align="right" style="padding:6px 0;border-bottom:1px solid ${C.rule};white-space:nowrap;">${dots}</td></tr>`;
}

/** The footnote under the list: what a dot means and how many more there are. */
export function rootFootnote(forYou: number, against: number): string {
  const extra = [forYou > 0 ? `${forYou} more for you` : "", against > 0 ? `${against} against` : ""].filter(Boolean);
  return `One dot per league.${extra.length ? ` Plus ${extra.join(", ")}.` : ""}`;
}

export function renderRootHtml(leagues: LeagueLineup[]): string {
  const { forYou, against } = rootRows(leagues);
  if (!forYou.length && !against.length) return "";
  const asOf = leagues[0]?.asOf ?? new Date();
  const block = (title: string, color: string, rs: RootRow[], first: boolean) =>
    rs.length
      ? `<div style="margin-top:${first ? 10 : 12}px;font:700 13px ${SANS};color:${color};">${esc(title)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rs
          .slice(0, MAX_ROOT)
          .map((r) => rootRowHtml(r, asOf))
          .join("")}</table>`
      : "";
  const note = rootFootnote(Math.max(0, forYou.length - MAX_ROOT), Math.max(0, against.length - MAX_ROOT));
  return card(
    `${kicker("Root for, root against")}${block("Root for", C.win, forYou, true)}${block("Root against", C.loss, against, !forYou.length)}<div style="margin-top:6px;font:12px ${SANS};color:${C.mute};">${esc(note)}</div>`,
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
    if (forYou.length) out.push("  Root for:", ...forYou.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, true, asOf)}`));
    if (against.length) out.push("  Root against:", ...against.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, false, asOf)}`));
    out.push(`  ${rootFootnote(Math.max(0, forYou.length - MAX_ROOT), Math.max(0, against.length - MAX_ROOT))}`);
  }
  return out.join("\n");
}

/** Root for and against as plain text (the text twin of renderRootHtml). */
export function renderRootText(leagues: LeagueLineup[]): string {
  const { forYou, against } = rootRows(leagues);
  if (!forYou.length && !against.length) return "";
  const asOf = leagues[0]?.asOf ?? new Date();
  const out = ["ROOT FOR, ROOT AGAINST (games not yet started)"];
  if (forYou.length) out.push("  Root for:", ...forYou.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, true, asOf)}`));
  if (against.length) out.push("  Root against:", ...against.slice(0, MAX_ROOT).map((r) => `    ${rootLine(r, false, asOf)}`));
  out.push(`  ${rootFootnote(Math.max(0, forYou.length - MAX_ROOT), Math.max(0, against.length - MAX_ROOT))}`);
  return out.join("\n");
}

// ---------- weekend forecast (Isaiah, 2026-11-28: show the simulated seasons) ----------
const SIMS_LABEL = DEFAULT_SIMS.toLocaleString("en-US");

// One printed number per game (#255): the bar, its label and the game line
// all read the canonical; expected wins sum the raw chances.
// Order is the games canonical (gameLeagues): biggest playoff swing first (option A, Isaiah 2026-12-05).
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
    }));
}

/** "Revenge: lost 75.9-100.4 in wk 2" / "Rematch: won 166.3-119.6 in wk 4", from this season's Sleeper scores. */
export function meetingTag(g: WeekGame): string | null {
  const last = (g.h2h ?? []).at(-1);
  if (!last) return null;
  const score = `${last.mine.toFixed(1)}-${last.theirs.toFixed(1)}`;
  if (last.mine === last.theirs) return `Rematch: tied ${score} in wk ${last.week}`;
  return last.mine > last.theirs ? `Rematch: won ${score} in wk ${last.week}` : `Revenge: lost ${score} in wk ${last.week}`;
}

/**
 * The forecast's short stakes line under each game (option A mockup):
 * what the game does to your playoff chance, in as few words as the facts allow.
 */
export function forecastStakes(g: WeekGame): { line: string; out: boolean } {
  if (g.playoff) return { line: stakesLine(g), out: false };
  if (g.playoff_now == null || g.playoff_if_win == null || g.playoff_if_loss == null) return { line: "Too few games scored to read the playoff race", out: false };
  const median = g.medianGame ? ". Also plays the league median" : "";
  if (g.playoff_if_win < 0.02) return { line: /^0-/.test(g.myRecord) ? `Out. A win is your first${median}` : `Out of the race${median}`, out: true };
  if (g.playoff_if_loss > 0.98) return { line: `In. Playing for seeding${median}`, out: false };
  if (g.playoff_if_win > 0.98) return { line: `Win and you're in. Lose: ${pctOf(g.playoff_if_loss)}${median}`, out: false };
  if (pctOf(g.playoff_if_win) === pctOf(g.playoff_if_loss)) return { line: `Playoffs ${pctOf(g.playoff_now)} either way${median}`, out: false };
  return { line: `Playoffs ${pctOf(g.playoff_if_win)} with a win, ${pctOf(g.playoff_if_loss)} with a loss${median}`, out: false };
}

const FORECAST = { top: "#F2A93B", topBg: "#FBF3E2", live: "#3E6B57", out: "#B9B2A5", track: "#EEE9DF" };
const leagueDot = (c: string) => `<span style="display:inline-block;width:8px;height:8px;border-radius:4px;background-color:${c};margin-right:6px;vertical-align:1px;"></span>`;
export const FORECAST_NOTE = `Win chance per game, from ${SIMS_LABEL} simulated seasons of each league. Biggest playoff swing first.`;

export function renderForecastHtml(leagues: LeagueLineup[]): string {
  const rows = forecastRows(leagues);
  if (rows.length < 2) return "";
  const expected = rows.reduce((n, r) => n + r.p, 0);
  const top = swingLeague(leagues);
  const body = rows
    .map(({ l, g, pct, label, color }) => {
      const big = top?.leagueId === l.leagueId;
      const st = forecastStakes(g);
      const meet = meetingTag(g);
      const bar = big ? FORECAST.top : st.out ? FORECAST.out : FORECAST.live;
      const w = Math.min(100, Math.max(1, pct));
      const track = w < 100 ? `<td width="${100 - w}%" style="background-color:${FORECAST.track};height:8px;border-radius:0 4px 4px 0;font-size:0;line-height:0;">&nbsp;</td>` : "";
      return `<tr><td style="padding:9px 10px;border-bottom:1px solid ${C.rule};${big ? `background-color:${FORECAST.topBg};` : ""}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font:600 14px ${SANS};color:${C.ink};">${leagueDot(color)}${esc(tidy(l.leagueName.trim()))} <span style="font-weight:400;color:${C.ink2};">vs ${esc(g.opponent)}</span></td><td align="right" valign="top" style="padding-left:10px;font:700 16px ${SANS};color:${C.ink};white-space:nowrap;">${label}</td></tr><tr><td colspan="2" style="padding:5px 0 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="${w}%" style="background-color:${bar};height:8px;border-radius:${w < 100 ? "4px 0 0 4px" : "4px"};font-size:0;line-height:0;">&nbsp;</td>${track}</tr></table></td></tr><tr><td colspan="2" style="font:13px/1.4 ${SANS};color:${C.ink2};">${big ? `<b>${esc(st.line)}</b>` : esc(st.line)}${meet ? ` <span style="color:${C.mute};">&middot; ${esc(meet)}</span>` : ""}</td></tr></table></td></tr>`;
    })
    .join("");
  const head = `<div style="font-family:${MONO};font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${C.mute};"><span style="float:right;color:${C.ink2};letter-spacing:.06em;">About ${expected.toFixed(1)} wins from ${rows.length} games</span>This weekend</div>`;
  return card(`${head}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;">${body}</table><div style="margin-top:8px;font:12px/1.5 ${SANS};color:${C.mute};">${esc(FORECAST_NOTE)}</div>`);
}

export function renderForecastText(leagues: LeagueLineup[]): string {
  const rows = forecastRows(leagues);
  if (rows.length < 2) return "";
  const expected = rows.reduce((n, r) => n + r.p, 0);
  return [
    `THIS WEEKEND: about ${expected.toFixed(1)} wins from ${rows.length} games`,
    ...rows.map(({ l, g, label }) => {
      const meet = meetingTag(g);
      return `  ${tidy(l.leagueName.trim())} vs ${g.opponent}: ${label} to win. ${forecastStakes(g).line}${meet ? ` (${meet})` : ""}.`;
    }),
    `  ${FORECAST_NOTE}`,
  ].join("\n");
}
