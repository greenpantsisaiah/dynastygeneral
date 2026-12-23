/**
 * Sunday Game Day lineup panel (BUILD_SPEC PR 3, first slice): schedule
 * parsing, the Moneyballer's shrinkage threshold, lineup holes, locked
 * games, the never-explain-twice rule, the Gambler's swing game, copy lint,
 * and the trade-desk past-deadline drop.
 * Run: npm run test:game-day
 */

import type { SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperPlayer, SleeperRoster } from "../src/lib/sleeper/schemas";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { buildLeagueLineup, ctWhen, normCdf, shrinkPpg, swapEdge, swapZ, PROBIT_SCALE, PROJ_BLEND, SWAP_GAP_PTS, type LeagueLineup } from "../src/lib/email/game-day/lineup";
import { actAndHoldTogether } from "../src/lib/copy/actionable";
import { ifOutClause, faTag, ROW_MAX_CHARS, collectMoves, pendingChecks, rowLine, actionLeagues, actionVerb, agreeLine, moveCountLine, andList, gamblerRead, gameDaySubject, fitsHeadline, headlineMove, ifOutSentence, lineupVerdict, heroSubLine, moneyballRead, orderBox, panelHeadline, reads, strategistRead, voiceOrder, lintLineupStatus, lineupMoves } from "../src/lib/email/game-day/panel";
import { lintLineupLinks } from "../src/lib/email/game-day/links";
import { BANNED } from "../src/lib/email/trade-desk/lint";
import { statusRecital } from "../src/lib/voice/tagline-rules";
import { buildLineupLanding, sleeperLabelFor, SLEEPER_OPEN_LABEL } from "../src/lib/email/game-day/landing";
import { composeGameDayEmail, GAME_DAY_TEMPLATE_VERSION } from "../src/lib/email/game-day/email";
import { untaggedAppLinks } from "../src/lib/email/link-source";
import { checkDesignContract } from "./design-contracts/check";
import { GAME_DAY_OPTION_A } from "./design-contracts/game-day-option-a";
import { rootRows, stakesLine } from "../src/lib/email/game-day/games";
import type { WeekGame } from "../src/lib/email/game-day/lineup";
import { resolveSendMode } from "../src/lib/email/send-guard";
import { weekGuard } from "../src/lib/email/game-day/week-guard";
import { gameDayFrom } from "../src/lib/email/sender";
import { gameDayRows } from "../src/lib/decisions/emailed-calls";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { simulateSeason } from "../src/lib/strategy/verdict/season-sim";
import { buildSimInputFromSleeper } from "../src/lib/strategy/verdict/from-sleeper";
import { ifOutRows, movesSummary, openClaims, openTrades, type TradeState } from "../src/lib/email/game-day/moves";
import { tradeWindow } from "../src/lib/strategy/verdict/trade-window";
import { buildIcs, lintCalendarLinks } from "../src/lib/email/game-day/ics";
import { GET as icsRoute } from "../src/app/api/calendar/ics/route";
import type { WaiverClaim } from "../src/lib/email/trade-desk/waivers";
import type { TradeItem } from "../src/lib/decisions/items";

let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failed++;
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

// ---------- schedule ----------
const CSV = [
  "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team",
  "2026_12_GB_LA,2026,REG,12,2026-11-25,Wednesday,20:00,GB,13,LA",
  "2026_12_CHI_DET,2026,REG,12,2026-11-26,Thursday,13:00,CHI,,DET",
  "2026_12_BAL_HOU,2026,REG,12,2026-11-29,Sunday,13:00,BAL,,HOU",
  "2026_12_NYJ_MIA,2026,REG,12,2026-11-29,Sunday,13:00,NYJ,,MIA",
  "2026_12_SEA_SF,2026,REG,12,2026-11-29,Sunday,16:25,SEA,,SF",
  "2026_12_CAR_TB,2026,REG,12,2026-11-30,Monday,20:15,CAR,,TB",
  "2026_11_KC_DEN,2026,REG,11,2026-11-22,Sunday,13:00,KC,,DEN",
].join("\n");
const sched = parseNflSchedule(CSV, "2026", 12);
console.log("schedule");
check("LA maps to Sleeper's LAR", sched.byTeam.has("LAR") && !sched.byTeam.has("LA"));
check("1:00 PM ET Sunday is 12:00 PM CT", sched.byTeam.get("BAL")?.label === "12:00 PM");
check("Sunday 1 PM ET is 18:00Z (CST)", sched.byTeam.get("BAL")?.at.toISOString() === "2026-11-29T18:00:00.000Z");
check("4:25 PM ET is 3:25 PM CT", sched.byTeam.get("SEA")?.label === "3:25 PM");
check("other weeks ignored", !sched.byTeam.has("KC"));
const sunday10 = new Date("2026-11-29T16:00:00Z");
check("same-day time prints bare", ctWhen(new Date("2026-11-29T21:25:00Z"), sunday10) === "3:25 PM");
check("another day prints the weekday", ctWhen(new Date("2026-11-29T18:00:00Z"), new Date("2026-11-26T20:00:00Z")) === "Sun 12:00 PM");

// ---------- Moneyballer threshold ----------
console.log("moneyballer threshold");
const s1 = shrinkPpg("WR", 10, 9.3)!;
check("a mean-rate WR shrinks to the mean", Math.abs(s1.shrunk - 9.3) < 1e-9);
const small = shrinkPpg("WR", 2, 20)!;
check("2 games of 20 PPG shrink hard toward 9.3", small.shrunk < 13);
check("under MIN_GAMES is never compared", swapZ(shrinkPpg("WR", 9, 5), shrinkPpg("WR", 2, 30)) === null);
const z = swapZ(shrinkPpg("RB", 9, 6.0), shrinkPpg("RB", 9, 14.0))!;
check("a clear 8-point RB gap over 9 games clears 1 SE", z >= 1, String(z));
check("normCdf(1) is about 0.84", Math.abs(normCdf(1) - 0.8413) < 1e-3);
check("normCdf is symmetric", Math.abs(normCdf(-0.5) + normCdf(0.5) - 1) < 1e-6);

// ---------- a league fixture ----------
const P = (id: string, name: string, position: string, team: string, injury: string | null = null) =>
  [id, { player_id: id, full_name: name, position, team, injury_status: injury } as unknown as SleeperPlayer] as const;
const players = new Map<string, SleeperPlayer>([
  P("q1", "Quinn Arm", "QB", "BAL"),
  P("r1", "Ray Out", "RB", "HOU", "Out"),
  P("r2", "Rex Back", "RB", "MIA"),
  P("w1", "Will Slow", "WR", "SF"),
  P("w2", "Walt Fast", "WR", "NYJ"),
  P("w3", "Wes Locked", "WR", "DET"),
  P("t1", "Ty Q", "TE", "SEA", "Questionable"),
  P("t2", "Tad Hurt", "TE", "BAL", "Questionable"),
  P("k1", "Kip Kick", "K", "TB"),
]);
const SLOTS = ["QB", "RB", "WR", "TE", "FLEX", "K", "BN", "BN", "BN", "BN"];
const starters = ["q1", "r1", "w1", "t1", "w3", "0"];
const rosterPlayers = ["q1", "r1", "w1", "t1", "w3", "r2", "w2", "t2", "k1"];
const pts = (week: number): Record<string, number> => ({
  q1: 20, r1: 12, w1: 5 + (week % 2), t1: 8, w3: 9, r2: 11, w2: 15 + (week % 3), t2: 7, k1: 8,
});
const matchupsByWeek: Record<number, SleeperMatchup[]> = {};
for (let w = 1; w <= 14; w++) {
  const played = w < 12;
  matchupsByWeek[w] = [
    { roster_id: 1, matchup_id: 1, points: played ? 100 + w : 0, starters, players: rosterPlayers, players_points: played ? pts(w) : {} },
    { roster_id: 2, matchup_id: 1, points: played ? 95 : 0, starters: [], players: [] },
    { roster_id: 3, matchup_id: 2, points: played ? 110 - w : 0, starters: [], players: [] },
    { roster_id: 4, matchup_id: 2, points: played ? 90 + (w % 4) * 5 : 0, starters: [], players: [] },
  ] as unknown as SleeperMatchup[];
}
const league = { league_id: "L1", name: "Test League ", roster_positions: SLOTS, settings: { best_ball: 0 } } as unknown as SleeperLeague;
const rosters = [1, 2, 3, 4].map((id) => ({ roster_id: id, owner_id: `u${id}`, players: id === 1 ? rosterPlayers : [], starters: id === 1 ? starters : [] })) as unknown as SleeperRoster[];
const users = [1, 2, 3, 4].map((id) => ({ user_id: `u${id}`, display_name: `mgr${id}` })) as unknown as SleeperLeagueUser[];
const base = { input: { league, rosters, users, matchupsByWeek }, sleeperUserId: "u1", week: 12, schedule: sched, players, playoffWeekStart: 15, playoffTeams: 2, medianGame: false, seed: 7 };

console.log("lineup reads");
const at10 = buildLeagueLineup({ ...base, now: sunday10 }) as LeagueLineup;
check("built (not skipped)", !("skip" in at10));
const kinds = at10.fixes.map((f) => `${f.kind}:${f.starter?.id ?? "empty"}`);
check("Out starter is a hole", kinds.includes("cant_play:r1"), kinds.join(","));
check("empty K slot is a hole", kinds.includes("empty:empty"));
check("Questionable starter is a game-time decision", kinds.includes("game_time:t1"));
check("Thursday starter (locked) is never judged", !kinds.some((k) => k.endsWith("w3")) && !at10.swaps.some((s) => s.starter.id === "w3"));
const out = at10.fixes.find((f) => f.starter?.id === "r1")!;
check("Out RB is replaced by the healthy bench RB", out.replacement?.id === "r2");
check("empty K filled by the bench kicker", at10.fixes.find((f) => f.kind === "empty")?.replacement?.id === "k1");
check("never swaps to a Questionable bench player", !at10.fixes.some((f) => f.replacement?.id === "t2") && !at10.swaps.some((s) => s.bench.id === "t2"));
check("Moneyballer swaps Walt Fast in for Will Slow", at10.swaps.some((s) => s.bench.id === "w2" && s.starter.id === "w1"));
const usedBench = [...at10.fixes.map((f) => f.replacement?.id), ...at10.swaps.map((s) => s.bench.id)].filter(Boolean);
check("each bench player used once", new Set(usedBench).size === usedBench.length);
check("a hole's slot is never also a swap", !at10.swaps.some((s) => s.starter.id === "r1"));
check("league locks at the first fix's kickoff", at10.lock?.toISOString() === "2026-11-29T18:00:00.000Z");
check("Gambler swing game read", !!at10.swing && at10.swing.playoff_if_win >= at10.swing.playoff_if_loss);
{
  // Ad funnel audit 2026-12-04: an empty roster (a chopped guillotine team, a
  // league whose draft never ran) was told to "fill the empty QB" 15 times.
  const emptyRow = { roster_id: 1, matchup_id: 1, points: 0, starters: SLOTS.filter((x) => x !== "BN").map(() => "0"), players: [] };
  const emptyInput = { ...base.input, rosters: rosters.map((r) => (r.roster_id === 1 ? { ...r, players: [], starters: emptyRow.starters } : r)) as unknown as SleeperRoster[], matchupsByWeek: { ...matchupsByWeek, 12: [emptyRow, ...matchupsByWeek[12].slice(1)] as unknown as SleeperMatchup[] } };
  const e = buildLeagueLineup({ ...base, now: sunday10, input: emptyInput });
  check("a roster with no players gets no lineup moves", "skip" in e && e.skip === "no players on this roster" && e.settled === true, JSON.stringify(e).slice(0, 120));
}
check("best ball is skipped", "skip" in buildLeagueLineup({ ...base, now: sunday10, input: { ...base.input, league: { ...league, settings: { best_ball: 1 } } as unknown as SleeperLeague } }));
check("after kickoff nothing in that game is judged", (buildLeagueLineup({ ...base, now: new Date("2026-11-30T05:00:00Z") }) as LeagueLineup).swaps.length === 0);

console.log("simulator week-one split");
const sim = buildSimInputFromSleeper({ rosterIds: [1, 2, 3, 4], matchupsByWeek, firstUnplayedWeek: 12, playoffWeekStart: 15, playoffTeams: 2 });
const plain = simulateSeason(sim, { seed: 11 });
const tracked = simulateSeason(sim, { seed: 11, trackWeekOne: 1 });
check("tracking never changes the odds", plain.ok && tracked.ok && JSON.stringify(plain.odds) === JSON.stringify(tracked.odds));
if (tracked.ok && tracked.week_one) {
  const w = tracked.week_one;
  check("opponent is the week-12 matchup", w.opponent_id === 2);
  const mix = w.win_pct * w.playoff_if_win + (1 - w.win_pct) * w.playoff_if_loss;
  check("split averages back to the playoff chance", Math.abs(mix - tracked.odds[1].playoff_pct) < 0.02, `${mix} vs ${tracked.odds[1].playoff_pct}`);
} else check("week_one present", false);

// ---------- copy ----------
console.log("copy");
const panel = { week: 12, leagues: [at10], skipped: [] };
check("andList", andList(["a", "b", "c"]) === "a, b and c" && andList(["a"]) === "a");
const st = strategistRead(panel.leagues);
check("Strategist names the Out starter once", st.lines.filter((l) => l.includes("Ray Out")).length === 1);
check("Strategist gives the inactives time (90 min before 3:25)", st.lines.some((l) => l.includes("1:55 PM CT")));
const mb = moneyballRead(panel.leagues);
check("Moneyballer cites both raw rates", mb.lines.some((l) => l.includes("Walt Fast") && l.includes("Will Slow") && /in 10/.test(l)));
check("Moneyballer never mentions the hole", !mb.lines.some((l) => l.includes("Ray Out")));
check("Gambler reads a game or says none matters", gamblerRead(panel.leagues).lines.length >= 1);
{
  // design-qa 2026-11-29 (week 16): the headline said the Finders Keepers swap first, the order box said the empty K.
  const head = panelHeadline(panel);
  const box = agreeLine(panel.leagues);
  const firstMove = box.match(/^First, (.+?)\.(?: Check the|$)/)?.[1] ?? box.match(/ 1\. (.+?)\.(?: 2\. | Check the|$)/)?.[1] ?? "";
  check("order box's first move is the headline's first move", !!firstMove && head.toLowerCase().includes(firstMove.toLowerCase()), `${head} || ${box}`);
}
check("order box never claims a consensus nobody stated", !/All 3 agree/.test(agreeLine(panel.leagues)));
{
  // Isaiah, 2026-11-29: "spend my time on 12 Man." next to "nothing to fix" gave no action.
  const al = agreeLine(panel.leagues);
  check("order box never says 'spend your time' without an action", !/spend your time/i.test(al), al);
  check("every lineup button is an action: no button for a league that needs nothing", actionLeagues(panel).every((l) => actionVerb(l) !== "Open"));
}
check("verb is Fix with a hole", actionVerb(at10) === "Fix");
check("verb is Check with only inactives to watch", actionVerb({ ...at10, swaps: [], fixes: at10.fixes.filter((f) => f.kind === "game_time") }) === "Check");
{
  // #1044: a swap for a starter who cannot play names why ("for Ray Out (out)"), on every surface that prints the move.
  // A preference swap keeps "over" with no status. The send lint reads the panel, so an unmarked form is caught.
  const surfaces = [panelHeadline(panel), gameDaySubject(panel), rowLine(at10), ...lineupMoves(at10), ...collectMoves(panel).flatMap((m) => [m.row, m.clause, m.short].filter(Boolean) as string[])].join("\n");
  check("#1044: every 'start X for Y' names Y's status when Y cannot play", lintLineupStatus(surfaces, panel.leagues).length === 0, lintLineupStatus(surfaces, panel.leagues).join(" | "));
  check("#1044: the lint catches the unmarked form", lintLineupStatus("start Rex Back for Ray Out in Test League", panel.leagues).length === 1);
  check("#1044: a preference swap reads 'over' with no status", !/ over [^.;,(\n]+ \((out|bye)\)/.test(surfaces), surfaces);
}
check("headline leads with the decision count, then the first named move", panelHeadline(panel).startsWith("3 decisions today. First: start Rex Back for Ray Out (out) in Test League by 12:00 PM CT"), panelHeadline(panel));
{
  // #310 (2026-11-30): a Tuesday read said "13 decisions today" when the first deadline was Thursday.
  const tue = { week: 12, leagues: [{ ...at10, asOf: new Date("2026-11-24T16:00:00Z") } as LeagueLineup], skipped: [] };
  check("#310: headline says 'this week' when the first deadline is another day", /^3 decisions this week\. First: /.test(panelHeadline(tue)) && !/today/.test(panelHeadline(tue)), panelHeadline(tue));
  check("#310: subject says 'this week' when the first deadline is another day", /^3 decisions this week\./.test(gameDaySubject(tue)), gameDaySubject(tue));
  check("#310: same-day deadline still says 'today'", /^3 decisions today\./.test(panelHeadline(panel)), panelHeadline(panel));
  // #310: "0 of 7 lineups need no changes" was a double negative that read as a broken count.
  const set = (i: number) => ({ ...at10, leagueId: `s${i}`, leagueName: `Set ${i}`, fixes: [], swaps: [], matchups: [] }) as LeagueLineup;
  const allChange = moveCountLine({ week: 12, leagues: [at10, { ...at10, leagueId: "b", leagueName: "Two" } as LeagueLineup], skipped: [] });
  check("#310: count line never says '0 of N ... need no changes'", !/\b0 of \d+/.test(allChange) && !/need no changes/.test(allChange), allChange);
  check("#310: count line states how many lineups need a change", /^2 of 2 lineups need a change/.test(allChange), allChange);
  const mixed = moveCountLine({ week: 12, leagues: [at10, set(1), set(2)], skipped: [] });
  check("#310: mixed count line names changes and set lineups", /^1 of 3 lineups needs a change; 2 are set/.test(mixed), mixed);
  const waiting = { ...at10, leagueId: "w", leagueName: "Wait", swaps: [], fixes: at10.fixes.filter((f) => f.kind === "game_time") } as LeagueLineup;
  const withWait = moveCountLine({ week: 12, leagues: [at10, waiting, set(1)], skipped: [] });
  check("#310: a lineup with a change is counted even when another waits on inactives", /^1 of 3 lineups needs a change; 1 waits on inactives; 1 is set\.$/.test(withWait), withWait);
  // design-qa on #1071: "4 are set; 1 has a slot too late to change." opened with a bare count.
  const lateOne = { ...set(9), leagueId: "late", leagueName: "Late", missedSlots: ["K"] } as LeagueLineup;
  const setAndLate = moveCountLine({ week: 12, leagues: [set(1), set(2), lateOne], skipped: [] });
  check("#1071: set plus too late names its subject", setAndLate === "2 of 3 lineups are set; 1 has a slot too late to change.", setAndLate);
  const onlyLate = moveCountLine({ week: 12, leagues: [lateOne], skipped: [] });
  check("#1071: one too-late lineup reads 'Your lineup has a slot too late to change.'", onlyLate === "Your lineup has a slot too late to change.", onlyLate);
  const none = moveCountLine({ week: 12, leagues: [set(1), set(2)], skipped: [] });
  check("#310: all set reads 'All 2 lineups are set'", /^All 2 lineups are set/.test(none), none);
  // #315 review: a one-league account read "All 1 lineup are set."
  const one = moveCountLine({ week: 12, leagues: [set(1)], skipped: [] });
  check("#310: one set lineup reads 'Your lineup is set.'", one === "Your lineup is set.", one);
  check("#310: count line never says 'All 1 lineup'", !/All 1 lineup/.test(one), one);
}
check("headline counts the fixes, not game-time calls", /^3 decisions/.test(panelHeadline(panel)), panelHeadline(panel));
const em = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: sunday10, userNames: ["Test League"] });
check("game day: FantasyCalc credit links fantasycalc.com in html and text (issue #360)", em.html.includes('href="https://fantasycalc.com"') && em.text.includes("FantasyCalc (https://fantasycalc.com)"));
// Subject (Isaiah, 2026-11-29): "{N} decision(s) today. {League} is your big game."
{
  const swing = (win_pct: number, w: number, l: number) => ({ win_pct, playoff_now: (w + l) / 2, playoff_if_win: w, playoff_if_loss: l, opponent: "Opp" });
  const base = panel.leagues[0];
  const calm = { ...base, fixes: [], swaps: [], matchups: [] } as LeagueLineup;
  const one = { week: 12, leagues: [base], skipped: [] };
  check("subject counts decisions, plural", /^3 decisions today\. /.test(gameDaySubject(one)), gameDaySubject(one));
  const big = { ...calm, leagueName: "12 Man.", swing: swing(0.35, 0.95, 0.55) } as LeagueLineup;
  // Headline rules (Isaiah, 2026-11-29: "doesn't tell me the decision", "says I need to make a decision then recommends no changes", "states 12 Man. twice").
  {
    const count = (h: string, n: string) => h.split(n).length - 1;
    const problems = (h: string, ls: LeagueLineup[]) => {
      const out: string[] = [];
      const n = Number(/^(\d+) decisions? today/.exec(h)?.[1] ?? (/^No decisions today/.test(h) ? 0 : NaN));
      if (Number.isNaN(n)) out.push("does not open with the decision count");
      if (n > 0 && !/^\d+ decisions? today(: |\. First: )(start|put) /i.test(h)) out.push("count without the named decision");
      if (n > 0 && /no changes|needs no|lineup is set\b.*decision/i.test(h)) out.push("asks for a decision, then says no changes");
      for (const l of ls) if (count(h, l.leagueName) > 1) out.push(`names ${l.leagueName} twice`);
      return out;
    };
    const sw = at10.swaps[0];
    const dd = { ...calm, leagueId: "dd", leagueName: "Dynasty Disasters", swing: null, swaps: [sw] } as LeagueLineup;
    const bigSet = { ...calm, leagueId: "12", leagueName: "12 Man.", swing: swing(0.35, 0.95, 0.55) } as LeagueLineup;
    const quiet = (i: number) => ({ ...calm, leagueId: `q${i}`, leagueName: `Quiet ${i}`, swing: null }) as LeagueLineup;
    const cases: Array<[string, LeagueLineup[], RegExp]> = [
      ["zero moves, big game", [bigSet, quiet(1)], /^No decisions today: every lineup is set\. 12 Man\. is your big game, playoffs 95% with a win, 55% with a loss\.$/],
      ["zero moves, no big game", [quiet(1), quiet(2)], /^No decisions today: every lineup is already your best\.$/],
      ["the 2026-11-29 email: one move elsewhere, big game set", [bigSet, dd, quiet(1), quiet(2)], new RegExp(`^1 decision today: start ${sw.bench.name} over ${sw.starter.name} in Dynasty Disasters by .+ CT\\.$`)],
      ["one move in the big game", [{ ...dd, leagueName: "12 Man.", swing: swing(0.35, 0.95, 0.55) } as LeagueLineup, quiet(1)], /^1 decision today: start .+ in 12 Man\. by .+ CT, your big game\.$/],
      ["many moves across leagues incl. the big game", [{ ...base, swing: null } as LeagueLineup, { ...dd, leagueName: "12 Man.", swing: swing(0.35, 0.95, 0.55) } as LeagueLineup, quiet(1)], /^4 decisions today\. First: .+ by \d+:\d+ [AP]M CT(, your big game)?\.$/],
    ];
    {
      // 2026-11-29 /home (lincolnenglish): "0 decisions to make today: every lineup is already your best." sat above
      // "1 to check after inactives (Watson's Massage Parlor)", with "if Tee Higgins sits, play Kyle Williams" far below.
      const q = at10.fixes.find((f) => f.kind === "game_time")!;
      const gt = { ...q, startFallback: false, replacement: { ...at10.fixes.find((f) => f.starter?.id === "r1")!.replacement!, name: "Kyle Williams" }, starter: { ...q.starter!, name: "Tee Higgins" } } as typeof q;
      // The inactives time is the real one the lineup builder computed (kickoff minus 90 minutes), never a hand-set label.
      const seaKick = sched.byTeam.get("SEA")!.at.getTime();
      const wantAt = new Date(seaKick - 90 * 60_000);
      check("pending fixture: inactives time is kickoff minus 90 minutes", gt.inactives?.at.getTime() === wantAt.getTime() && gt.inactives?.label === `at ${ctWhen(wantAt, sunday10)}`, `${gt.inactives?.label}`);
      {
        const watson = { ...calm, leagueId: "w", leagueName: "Watson's Massage Parlor", swing: null, fixes: [gt] } as LeagueLineup;
        const shot = { week: 12, leagues: [watson, quiet(1), quiet(2)], skipped: [] };
        const h = panelHeadline(shot);
        const sub = heroSubLine(shot);
        check("pending check: headline never says 0 decisions or every lineup is best", !/0 decisions|every lineup is already your best|every lineup is set/i.test(h), h);
        // Both orderings: the fixture's fallback (Rex Back, MIA) kicks off BEFORE the starter's inactives. That call
        // is made before the news (earlyCall), so it is never an if-out check (design-qa on #468: "keep him in unless
        // he is out before Sun 3:05 PM" under "Ruled out?", with the fallback's kickoff labeled as the starter's game).
        const repKick = gt.replacement!.kickoff!.at;
        check("pending fixture: the fallback kicks off before the inactives (early ordering)", repKick.getTime() < gt.inactives!.at.getTime());
        const strat = (ls: LeagueLineup[]) => strategistRead(ls).lines.join(" ");
        {
          const gtEarly = { ...gt, earlyCall: { starter: 12, starterIfPlays: 8.5, fallback: 7, playRate: 0.707, start: false, basis: "rate" } } as typeof q;
          const we = { ...watson, fixes: [gtEarly] } as LeagueLineup;
          const shotE = { week: 12, leagues: [we, quiet(1), quiet(2)], skipped: [] };
          const texts = [panelHeadline(shotE), heroSubLine(shotE), agreeLine([we]), gameDaySubject(shotE), strat([we]), lineupVerdict(we)];
          check("early hold (fallback first): never a pending if-out check", pendingChecks(shotE).length === 0);
          check("early hold (fallback first): no surface says 'keep him in unless he is out before'", texts.every((t) => !/unless he is (ruled )?out before|keep him in/i.test(t)), texts.join(" | "));
          // design-qa round 3: one sentence; raw averages only when they make the call alone, else the compared numbers labeled "expected".
          check("early hold (fallback first): the Strategist says the keep with both compared numbers in one sentence", /keep Tee Higgins in over Kyle Williams\. Higgins's news comes after Williams kicks off: Higgins 8\.5 points expected counting a 7 in 10 chance he plays, Williams 7\.0 points expected\./.test(strat([we])), strat([we]));
          check("early hold (fallback first): the league is not 'Already optimal'", !/Already optimal/.test(lineupVerdict(we)) && /^No change: Keep Tee Higgins in over Kyle Williams/.test(lineupVerdict(we)), lineupVerdict(we));
        }
        {
          const lateAt = new Date(gt.inactives!.at.getTime() + 30 * 60_000);
          const gtLate = { ...gt, replacement: { ...gt.replacement!, kickoff: { ...gt.replacement!.kickoff!, at: lateAt } } } as typeof q;
          const wl = { ...watson, fixes: [gtLate] } as LeagueLineup;
          const by = gt.inactives!.label.replace(/^at /, "");
          const hl = panelHeadline({ week: 12, leagues: [wl, quiet(1)], skipped: [] });
          check("pending check (inactives first): headline gives the if-then move at the inactives time", hl === `If ${gt.starter!.name} is ruled out at ${by} CT, start ${gt.replacement!.name} in Watson's Massage Parlor.`, hl);
          check("pending check (inactives first): Strategist says the same move and the same inactives time", strat([wl]).includes(`In Watson's Massage Parlor: if ${gt.starter!.name} is ruled out by ${by} CT, start ${gt.replacement!.name}.`), strat([wl]));
          check("pending check (inactives first): callout gives the move at the same time", agreeLine([wl]).includes(`If ${gt.starter!.name} is ruled out by ${by} CT, start ${gt.replacement!.name} in Watson's Massage Parlor.`), agreeLine([wl]));
          check("pending check (inactives first): subject names the same deadline", gameDaySubject({ week: 12, leagues: [wl, quiet(1)], skipped: [] }).startsWith(`Decide on Higgins by ${by} CT.`));
        }
        check("pending check: count line says what waits and what is set", sub.startsWith("1 lineup waits on inactives; 2 are set."), sub);
        const act = actAndHoldTogether([h, sub]);
        check("pending check: headline plus count line never pairs a move with a hold (AI2)", act === null, act?.detail);
        check("pending check: league named once in the top section", (`${h} ${sub}`.match(/Watson's Massage Parlor/g) ?? []).length === 1, `${h} | ${sub}`);
        check("pending check: headline is short enough for 4 lines at 390 px", h.length <= 120, String(h.length));
        check("pending check: subject does not say no decisions", !/^No decisions/.test(gameDaySubject(shot)), gameDaySubject(shot));
        const shotBig = { week: 12, leagues: [bigSet, watson], skipped: [] };
        const hb = panelHeadline(shotBig);
        check("pending check with a big game: headline stays the move; big game moves to the line below", hb === h && /12 Man\. is your big game: playoffs 95% with a win/.test(heroSubLine(shotBig)) && actAndHoldTogether([hb, heroSubLine(shotBig)]) === null, hb);
        check("pending check: email callout names the player and the time, once", /If Tee Higgins is ruled out by .+ CT, start Kyle Williams/.test(agreeLine(shotBig.leagues)), agreeLine(shotBig.leagues));
      }
    }
    for (const [name, ls, re] of cases) {
      const h = panelHeadline({ week: 12, leagues: ls, skipped: [] });
      check(`headline (${name}) matches the rule`, re.test(h), h);
      check(`headline (${name}) passes every headline check`, problems(h, ls).length === 0, `${h} :: ${problems(h, ls).join("; ")}`);
      // Reviewer block on #184 (2026-11-30): the OR5 send lint must never drop a quiet-Sunday user.
      const banned = BANNED.filter(([r]) => r.test(h)).map(([, w]) => w);
      check(`headline (${name}) passes the send lint (BANNED)`, banned.length === 0, `${h} :: ${banned.join("; ")}`);
    }
    {
      // Saturday send (design-qa #440): read the day before Sunday's games, a zero-move line never says "today".
      const sat = (l: LeagueLineup) => ({ ...l, asOf: new Date("2026-11-28T16:00:00Z") }) as LeagueLineup;
      const satBig = panelHeadline({ week: 12, leagues: [sat(bigSet), sat(quiet(1))], skipped: [] });
      check("Saturday: zero moves reads 'this week', never 'today'", /^No decisions this week: every lineup is set\. 12 Man\. is your big game/.test(satBig), satBig);
      const satQuiet = panelHeadline({ week: 12, leagues: [sat(quiet(1)), sat(quiet(2))], skipped: [] });
      check("Saturday: no big game reads 'No decisions this week'", satQuiet === "No decisions this week: every lineup is already your best.", satQuiet);
      const satSub = gameDaySubject({ week: 12, leagues: [sat(bigSet)], skipped: [] });
      check("Saturday: subject reads 'No decisions this week.'", /^No decisions this week\. /.test(satSub), satSub);
      const satEm = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel: { week: 12, leagues: [sat(bigSet), sat(quiet(1))], skipped: [] }, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: new Date("2026-11-28T16:00:00Z"), userNames: ["Test League"] });
      check("Saturday: no 'today' in a zero-move email read the day before the games", !/\btoday\b/i.test(satEm.text), satEm.text.split("\n").find((x) => /\btoday\b/i.test(x)));
      check("Saturday: problems check accepts 'this week'", problems(satBig.replace("this week", "today"), [bigSet]).length === 0);
    }
    {
      // #243 (design-qa on #224, product lead 2026-11-30): the multi-league headline is the count plus the first move,
      // at most 3 phone lines; the big game moves to the line below; one ordering rule for headline and order box.
      const many = { week: 12, leagues: [{ ...base, swing: null } as LeagueLineup, { ...dd, leagueName: "12 Man.", swing: swing(0.35, 0.95, 0.55) } as LeagueLineup, quiet(1)], skipped: [] };
      const h = panelHeadline(many);
      check("#243: headline fits 3 phone lines (HEADLINE_MAX_CHARS)", fitsHeadline(h), `${h.length}: ${h}`);
      check("#243: headline never carries a bare 'Then N in ...'", !/\bThen\b/.test(h), h);
      const hm = headlineMove(many)!;
      const box = agreeLine(many.leagues);
      check("#243: headline's first move is the order box's step 1", (h.includes(hm.clause) || h.includes(hm.short)) && box.toLowerCase().includes(` 1. ${hm.clause}`.toLowerCase()), `${h} || ${box}`);
      // A move in a settled league that locks first is still listed first (lock time leads, stakes only break ties).
      const settledEarly = { ...dd, leagueId: "s", leagueName: "Settled", swing: swing(0.5, 0.01, 0.01), swaps: [{ ...sw, lock: new Date(sw.lock.getTime() - 3 * 3600_000) }] } as LeagueLineup;
      const bigLate = { ...dd, leagueName: "12 Man.", swing: swing(0.35, 0.95, 0.55) } as LeagueLineup;
      const ord = { week: 12, leagues: [bigLate, settledEarly], skipped: [] };
      check("#243: earliest lock first in the headline and the box", panelHeadline(ord).includes("in Settled") && / 1\. [^.]*in Settled/.test(agreeLine(ord.leagues)), `${panelHeadline(ord)} || ${agreeLine(ord.leagues)}`);
      check("#243: big game sits on the line below when the headline does not name it", /12 Man\. is your big game: playoffs 95% with a win/.test(heroSubLine(ord)), heroSubLine(ord));
      // A long move falls back to surnames instead of running a fourth line.
      const longSw = { ...sw, bench: { ...sw.bench, name: "Amon-Ra St. Brown" }, starter: { ...sw.starter, name: "Marvin Harrison Jr." } };
      const longL = { ...dd, leagueName: "Finders Keepers \u{1F3C8}\u{1F510}", swaps: [longSw, sw] } as LeagueLineup;
      const hl = panelHeadline({ week: 12, leagues: [longL], skipped: [] });
      check("#243: a long first move uses surnames to stay within 3 lines", fitsHeadline(hl) && /^2 decisions?(?: today)?\. First: start St\. Brown over Harrison Jr\. in Finders Keepers/.test(hl), `${hl.length}: ${hl}`);
      // #239: an empty slot nobody can fill any more is stated; never "every lineup is set".
      const missedL = { ...calm, leagueId: "m", leagueName: "777.", swing: null, missedSlots: ["K"] } as LeagueLineup;
      const mp = { week: 12, leagues: [missedL, bigSet], skipped: [] };
      check("#239: headline states the too-late hole", panelHeadline(mp) === "No decisions left today. 777. plays without a K: every bench fit has kicked off.", panelHeadline(mp));
      check("#239: Strategist names the too-late hole, never 'every slot is filled'", /777\. plays without a K/.test(strategistRead(mp.leagues).lines.join(" ")) && !/every slot is filled/.test(strategistRead(mp.leagues).lines.join(" ")), strategistRead(mp.leagues).lines.join(" "));
      check("#239: count line does not call the too-late league set", !/2 of 2 lineups need no changes|All 2 lineups are set/.test(heroSubLine(mp)) && /too late to (fill|change)/.test(heroSubLine(mp)), heroSubLine(mp));
    }
    {
      // Reviewer 2026-11-29: under a "1 decision" headline the first analyst must own that decision, not say "no change".
      const shot = { week: 12, leagues: [bigSet, dd, quiet(1)], skipped: [] };
      const order = voiceOrder(shot).map((v) => v.key);
      check("first analyst owns the headline's decision (move elsewhere: Moneyballer leads, Gambler last)", order[0] === "moneyball" && order[order.length - 1] === "gambler", order.join());
      const first = reads(shot)[0].lines.join(" ");
      check("first analyst card never says no change under a decision headline", !/no change|zero changes/i.test(first), first);
      const g = gamblerRead(shot.leagues).lines.join(" ");
      check("Gambler card does not repeat the headline's playoff swing", !/with a win|with a loss/.test(g), g);
      check("Gambler card on a set lineup says something about the game, not 'no change here'", !/no change here|zero changes/i.test(g) && /Root for/.test(g) && !/% to win/.test(g), g);
      check("no decision: Gambler still leads the big game", voiceOrder({ week: 12, leagues: [bigSet, quiet(1)], skipped: [] })[0].key === "gambler");
    }
    check("headline check catches the 2026-11-29 failure", problems("1 decision to make today (Dynasty Disasters). Big game: 12 Man., playoffs 95% with a win, 55% with a loss; 12 Man. needs no changes.", [bigSet, dd]).length >= 2);
  }
  check("subject: zero decisions + big swing game", gameDaySubject({ week: 12, leagues: [big], skipped: [] }) === "No decisions today. 12 Man. is your big game.", gameDaySubject({ week: 12, leagues: [big], skipped: [] }));
  const small = { ...calm, leagueName: "Low Stakes", swing: swing(0.5, 0.51, 0.49) } as LeagueLineup;
  check("subject: no playoff swing falls back to the big game", gameDaySubject({ week: 12, leagues: [small], skipped: [] }) === "No decisions today. Low Stakes is your big game.", gameDaySubject({ week: 12, leagues: [small], skipped: [] }));
  const oneFix = { ...calm, fixes: [base.fixes.find((f) => f.kind !== "game_time")!] } as LeagueLineup;
  check("subject: singular decision", /^1 decision today\./.test(gameDaySubject({ week: 12, leagues: [oneFix], skipped: [] })), gameDaySubject({ week: 12, leagues: [oneFix], skipped: [] }));
  check("game-day From is The Dynasty General on the brief address", gameDayFrom("Dynasty General <brief@dynastygeneral.app>") === "The Dynasty General <brief@dynastygeneral.app>" && gameDayFrom("") === "The Dynasty General <brief@dynastygeneral.app>");
}
check("email lint clean", em.lint.length === 0, em.lint.join(" | "));
check("no em dash", !/—/.test(em.html + em.text));
check("lineup button opens our per-league lineup page", em.html.includes("https://dynastygeneral.app/lineup/L1?u=izzy"));
const bad = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel, unsubscribeUrl: "https://x/u", mailingAddress: "", sendDate: sunday10, preview: true });
check("missing address is a lint failure shown on previews", bad.lint.includes("missing mailing address") && bad.html.includes("Preview only"));


// ---------- red team (2026-11-28): players who are not playing ----------
console.log("not playing");
{
  const extra = new Map(players);
  const pl = (id: string, o: Record<string, unknown>) => extra.set(id, { player_id: id, ...o } as unknown as SleeperPlayer);
  pl("w1", { full_name: "Will Slow", position: "WR", team: null, status: "Active" }); // released, still started
  pl("w2", { full_name: "Walt Fast", position: "WR", team: "NYJ", status: "Inactive" }); // practice squad
  const r = buildLeagueLineup({ ...base, players: extra, now: sunday10 }) as LeagueLineup;
  const fx = r.fixes.find((f) => f.starter?.id === "w1");
  check("a starter with no NFL team is a hole", fx?.kind === "cant_play" && fx.starter?.offRoster === "not on an NFL team");
  check("an Inactive bench player is never suggested", !r.fixes.some((f) => f.replacement?.id === "w2") && !r.swaps.some((s) => s.bench.id === "w2"));
  check("the hole line says why", strategistRead([r]).lines.some((l) => l.includes("Will Slow is not on an NFL team")));
}

{
  // Live week 16 (2026-11-29): a no-fit hole read "Then evan McPherson can't play in Imaginary Football, and your bench has no fit".
  // Every move in the headline and the order box opens with a verb, so no name is ever lowercased.
  const extra = new Map(players);
  extra.set("q1", { player_id: "q1", full_name: "Quinn Arm", position: "QB", team: "BAL", injury_status: "Out", status: "Active" } as unknown as SleeperPlayer);
  const r = buildLeagueLineup({ ...base, players: extra, now: sunday10 }) as LeagueLineup;
  const p = { week: 12, leagues: [r], skipped: [] };
  const both = `${panelHeadline(p)} || ${agreeLine([r])}`;
  check("no-fit hole is a verb-first move with a clock: replace him with a free agent by the next kickoff", /replace Quinn Arm in Test League with a free agent by 12:00 PM CT \(he can't play; no bench fit\)/i.test(both), both);
  // 2026-12-04 fresh snapshot: a long league name plus a free-agent tag ran 4 phone lines; the headline drops the tag and reason (the order box keeps both).
  const longNo = { ...r, leagueName: "Dynasty Disasters" } as LeagueLineup;
  const hLong = panelHeadline({ week: 12, leagues: [longNo], skipped: [] });
  check("a long league name still fits 3 phone lines, move and clock kept", fitsHeadline(hLong) && /replace Arm in Dynasty Disasters with a free agent by 12:00 PM CT/.test(hLong) && !/no bench fit/.test(hLong), `${hLong.length}: ${hLong}`);
  check("the order box keeps the full reason", /\(he can't play; no bench fit\)/.test(agreeLine([longNo])), agreeLine([longNo]));
  // design-qa on #383: a row that fits keeps every waiting starter's clock and fallback; "Then N more." never hides a move.
  const rowPend = { ...r, leagueName: "Test League", fixes: [], swaps: [] } as LeagueLineup;
  const pendRow = rowLine(rowPend);
  const nChecks = pendingChecks({ leagues: [rowPend] }).length;
  check("a row that fits keeps every waiting starter (no counted checks)", pendRow.length > ROW_MAX_CHARS || !/more to check/.test(pendRow), pendRow);
  check("a row with every check fitting names each one", pendRow.length > ROW_MAX_CHARS || (pendRow.match(/ CT/g) ?? []).length >= nChecks, pendRow);
  check("no row says 'Then N more' without a named move", !/Then \d+ more\b/.test(`${rowLine(longNo)} ${rowLine(r)} ${pendRow}`), rowLine(r));
  check("a /home row stays one short line (ROW_MAX_CHARS)", rowLine(longNo).length <= ROW_MAX_CHARS, rowLine(longNo));
  check("a list whose items carry commas uses semicolons", andList(["replace A (he is on bye, no bench fit)", "replace B (he can't play, no bench fit)"]) === "replace A (he is on bye, no bench fit); and replace B (he can't play, no bench fit)");
  const card = lineupVerdict(r);
  check("league card names the no-fit move verb-first, with the same clock", /^Make \d+ changes?: [a-z]/.test(card) && /replace Quinn Arm with a free agent by 12:00 PM CT/.test(card), card);
  const strat = strategistRead([r]).lines.join(" ");
  check("one name for the fix: free agent, never waiver pickup", /free agent, picked up and started by 12:00 PM CT/.test(strat) && !/waiver/i.test(`${strat} ${card} ${both}`), strat);
  check("no lowercased player name in the headline or order box", !/(?:First[,:]|Then|today:) [a-z]+ [A-Z][a-z]+ (?:can't|is|has)/.test(both) && !/quinn Arm/.test(both), both);
}

{
  const dp = new Map(players);
  dp.set("t1", { player_id: "t1", full_name: "Ty Q", position: "TE", team: "SEA", injury_status: "Doubtful", status: "Active" } as unknown as SleeperPlayer);
  const r = buildLeagueLineup({ ...base, players: dp, now: sunday10 }) as LeagueLineup;
  const lines = strategistRead([r]).lines.join(" ");
  // 2026-12-02: the status roll call ("Ty Q (Doubtful, Test League) is listed ...") is gone; a Doubtful starter is never called Questionable.
  check("Doubtful is never printed as Questionable", lines.includes("Ty Q") && !/Ty Q[^.]*Questionable/.test(lines), lines);
  check("a Doubtful starter is not in root for", !(r.game?.mine ?? []).some((p) => p.id === "t1"));
}

{
  // Red team round 2: a Questionable starter whose early fallback outscores him.
  const sp = new Map(players);
  sp.set("t1", { player_id: "t1", full_name: "Ty Q", position: "TE", team: "SEA", injury_status: "Questionable", status: "Active" } as unknown as SleeperPlayer);
  sp.set("t2", { player_id: "t2", full_name: "Tad Hurt", position: "TE", team: "BAL", injury_status: null, status: "Active" } as unknown as SleeperPlayer);
  const mw = JSON.parse(JSON.stringify(matchupsByWeek)) as typeof matchupsByWeek;
  for (const [wk, rows] of Object.entries(mw)) if (Number(wk) < 12) Object.assign(rows[0].players_points as Record<string, number>, { t1: 3, t2: 12 });
  const r = buildLeagueLineup({ ...base, players: sp, input: { ...base.input, matchupsByWeek: mw }, now: sunday10 }) as LeagueLineup;
  const f = r.fixes.find((x) => x.starter?.id === "t1");
  check("early fallback that outscores the Questionable starter is the call", f?.startFallback === true && f.replacement?.id === "t2");
  const lines = strategistRead([r]).lines.join(" ");
  check("Strategist says start the fallback, never keep the weaker starter", /start Tad Hurt over Ty Q by 12:00 PM CT/.test(lines) && !/keep Ty Q/i.test(lines), lines);
  check("it is a lineup fix (verb and headline)", actionVerb(r) === "Fix" && panelHeadline({ week: 12, leagues: [r], skipped: [] }).includes("Tad Hurt over Ty Q") || /^\d+ decisions? today/.test(panelHeadline({ week: 12, leagues: [r], skipped: [] })), panelHeadline({ week: 12, leagues: [r], skipped: [] }));
  check("Moneyballer says every OTHER starter when the Strategist owns a slot", moneyballRead([r]).lines.every((l) => !/^Every starter/.test(l)));
}

{
  // Reviewer 2026-11-29: "keep X in ... X outscores him (6.9 points a game to his 26.3)" had the averages reversed.
  const sp = new Map(players);
  sp.set("t1", { player_id: "t1", full_name: "Ty Q", position: "TE", team: "SEA", injury_status: "Questionable", status: "Active" } as unknown as SleeperPlayer);
  sp.set("t2", { player_id: "t2", full_name: "Tad Hurt", position: "TE", team: "BAL", injury_status: null, status: "Active" } as unknown as SleeperPlayer);
  const mw = JSON.parse(JSON.stringify(matchupsByWeek)) as typeof matchupsByWeek;
  for (const [wk, rows] of Object.entries(mw)) if (Number(wk) < 12) Object.assign(rows[0].players_points as Record<string, number>, { t1: 20, t2: 4 });
  const r = buildLeagueLineup({ ...base, players: sp, input: { ...base.input, matchupsByWeek: mw }, now: sunday10 }) as LeagueLineup;
  const lines = strategistRead([r]).lines.join(" ");
  // Since #468 the keep is decided before the news on one measure: the starter's number, then the same at the chance he plays, then the fallback's.
  // Rate only, and the raw averages make the call alone: the mockup's "averages" sentence, kept starter first.
  const m = /keep Ty Q in over Tad Hurt\. Q averages ([\d.]+) points a game; Hurt averages ([\d.]+), and Q's news comes after Hurt kicks off\./.exec(lines);
  check("keep-in line gives the kept starter's average first, and it is the bigger one", !!m && Number(m[1]) > Number(m[2]), lines);

  // OR18 (#316): "Obviously I'll play JSN." A starter who clearly outscores his fallback (20 vs 4 a game)
  // is a stud keep. The email still prints the early hold with both numbers (the 2026-12-06 hold rule, #468);
  // the flag only keeps the look-back from grading it as a call.
  const stud = r;
  const sf = stud.fixes.find((f) => f.starter?.id === "t1");
  check("a 20-a-game starter over a 4-a-game fallback is a stud keep", sf?.studKeep === true && !sf.startFallback, JSON.stringify(sf && { stud: sf.studKeep, sfb: sf.startFallback }));

  // A closer pair (14 vs 9 a game): at a 7 in 10 chance he plays the fallback wins, so it is a start call
  // the look-back grades (it skips only stud keeps that held the starter).
  const mw2 = JSON.parse(JSON.stringify(matchupsByWeek)) as typeof matchupsByWeek;
  for (const [wk, rows] of Object.entries(mw2)) if (Number(wk) < 12) Object.assign(rows[0].players_points as Record<string, number>, { t1: 14, t2: 9 });
  const close = buildLeagueLineup({ ...base, players: sp, input: { ...base.input, matchupsByWeek: mw2 }, now: sunday10 }) as LeagueLineup;
  const cf = close.fixes.find((f) => f.starter?.id === "t1");
  check("a closer pair starts the fallback, so the look-back grades it", cf?.startFallback === true, JSON.stringify(cf && { stud: cf.studKeep, sfb: cf.startFallback, early: cf.earlyCall }));
  const saved = gameDayRows({ userId: "u", panel: { week: 12, leagues: [stud], skipped: [] } as never, season: "2026", templateVersion: "t", sendMode: "preview", sentAt: sunday10 })
    .find((x) => x.kind === "lineup_fallback" && (x.item as { fix?: string }).fix === "game_time");
  check("the saved game-day row carries stud_keep for the look-back", (saved?.item as { stud_keep?: boolean } | undefined)?.stud_keep === true);
}

{
  // Coordinator 2026-11-29 (week 16 live copy): "Woody Marks outscores him this season (7.8 points a game to his 8.2)".
  // Keep is decided on the games-adjusted rate; the copy must state the claim on the same basis as the numbers it prints.
  const sp = new Map(players);
  sp.set("t1", { player_id: "t1", full_name: "Ty Q", position: "TE", team: "SEA", injury_status: "Questionable", status: "Active" } as unknown as SleeperPlayer);
  sp.set("t2", { player_id: "t2", full_name: "Tad Hurt", position: "TE", team: "BAL", injury_status: null, status: "Active" } as unknown as SleeperPlayer);
  const mw = JSON.parse(JSON.stringify(matchupsByWeek)) as typeof matchupsByWeek;
  for (const [wk, rows] of Object.entries(mw)) if (Number(wk) < 12) Object.assign(rows[0].players_points as Record<string, number>, { t1: 12, t2: Number(wk) <= 3 ? 14 : 0 });
  const r = buildLeagueLineup({ ...base, players: sp, input: { ...base.input, matchupsByWeek: mw }, now: sunday10 }) as LeagueLineup;
  const f = r.fixes.find((x) => x.starter?.id === "t1");
  // Since #468: the starter's adjusted rate counts at the chance a Questionable player plays (70.7%), so the fallback starts.
  const ec = f?.earlyCall;
  check("Questionable starter vs a healthy early fallback: decided on one measure, the starter's at the play rate", !!ec && f?.startFallback === ec.start && Math.abs(ec.starterIfPlays - ec.starter * 0.707) < 1e-9 && ec.start === ec.fallback > ec.starterIfPlays, JSON.stringify(ec));
  const lines = strategistRead([r]).lines.join(" ");
  check("the start line gives the reason in one sentence: raw averages, the started player first", /start Tad Hurt over Ty Q by .+ CT\. Hurt averages [\d.]+ points a game; Q averages [\d.]+, and his news comes after Hurt kicks off\./.test(lines), lines);
}

{
  // design-qa on #244: a near-tie (live: 7.8 vs 8.2) is "about the same", never a named edge.
  const sp = new Map(players);
  sp.set("t1", { player_id: "t1", full_name: "Ty Q", position: "TE", team: "SEA", injury_status: "Questionable", status: "Active" } as unknown as SleeperPlayer);
  sp.set("t2", { player_id: "t2", full_name: "Tad Hurt", position: "TE", team: "BAL", injury_status: null, status: "Active" } as unknown as SleeperPlayer);
  const mw = JSON.parse(JSON.stringify(matchupsByWeek)) as typeof matchupsByWeek;
  for (const [wk, rows] of Object.entries(mw)) if (Number(wk) < 12) Object.assign(rows[0].players_points as Record<string, number>, { t1: 12, t2: Number(wk) <= 5 ? 12.5 : 0 });
  const r = buildLeagueLineup({ ...base, players: sp, input: { ...base.input, matchupsByWeek: mw }, now: sunday10 }) as LeagueLineup;
  // Since #468: a near-tie on rate is not a tie once the Questionable starter counts at the chance he plays.
  check("near-tie on rate: the healthy early fallback starts", r.fixes.find((x) => x.starter?.id === "t1")?.startFallback === true);
  const lines = strategistRead([r]).lines.join(" ");
  check("near-tie: no 'about the same' and no games-played claim", !/about the same|games played/.test(lines), lines);
}

console.log("games and root for");
{
  check("week game built with the opponent's label, never a roster number", at10.game?.opponent === "mgr2" && !/Roster/.test(at10.game?.opponent ?? ""));
  check("your own team reads You when no team name is set", at10.game?.myTeam === "You");
  check("record from Sleeper", at10.game?.myRecord === "0-0");
  const g = (o: Partial<WeekGame>): WeekGame => ({ myTeam: "A", myRecord: "1-1", opponent: "B", oppRecord: "1-1", win_pct: 0.5, playoff_now: 0.5, playoff_if_win: 0.7, playoff_if_loss: 0.3, medianGame: false, h2h: [], mine: [], theirs: [], ...o });
  check("eliminated says under 2%, no 0% numbers", stakesLine(g({ playoff_now: 0, playoff_if_win: 0.01, playoff_if_loss: 0 })).includes("under 2% even with a win") && !/ 0%/.test(stakesLine(g({ playoff_now: 0, playoff_if_win: 0.01, playoff_if_loss: 0 }))));
  check("clinched says seeding, no 100%", /seeding/.test(stakesLine(g({ playoff_now: 1, playoff_if_win: 1, playoff_if_loss: 0.99 }))));
  check("sim declined prints no odds", !/%/.test(stakesLine(g({ win_pct: null, playoff_now: null, playoff_if_win: null, playoff_if_loss: null }))));
  check("either way only when win and loss print the same", !/either way/.test(stakesLine(g({ playoff_now: 0.97, playoff_if_win: 0.99, playoff_if_loss: 0.964 }))));
  check("median league says so", /league median/.test(stakesLine(g({ medianGame: true }))));
  const ko = sched.byTeam.get("BAL")!;
  const rp = (id: string) => ({ id, name: id, team: "BAL", kickoff: ko });
  const L = (name: string, mine: string[], theirs: string[]) => ({ ...at10, fixes: [], swaps: [], matchups: [], leagueName: name, game: g({ mine: mine.map(rp), theirs: theirs.map(rp) }) });
  const rr = rootRows([L("A", ["x", "y"], ["z"]), L("B", ["x"], ["y"])]);
  check("root for nets across leagues", rr.forYou.map((r) => r.player.id).join() === "x");
  {
    const benched = { ...L("C", ["x", "y"], []), fixes: [{ kind: "out", slot: "WR", starter: { id: "x" }, replacement: null, startFallback: false, lock: null }] } as unknown as Parameters<typeof rootRows>[0][number];
    const withSwap = { ...L("D", ["x"], []), swaps: [{ starter: { id: "x" }, bench: { id: "y", name: "y", team: "KC", kickoff: rp("y").kickoff } }] } as unknown as Parameters<typeof rootRows>[0][number];
    check("a starter the email benches is not on root for; his replacement is", !rootRows([withSwap]).forYou.some((r) => r.player.id === "x") && rootRows([withSwap]).forYou.some((r) => r.player.id === "y"));
    const keepQ = { ...L("E", ["x"], []), fixes: [{ kind: "game_time", slot: "WR", starter: { id: "x" }, replacement: { id: "y", name: "y", team: "KC", kickoff: rp("y").kickoff }, startFallback: false, lock: null }] } as unknown as Parameters<typeof rootRows>[0][number];
    check("a Questionable starter the email says to keep stays on root for", rootRows([keepQ]).forYou.some((r) => r.player.id === "x") && !rootRows([keepQ]).forYou.some((r) => r.player.id === "y"));
    check("a starter with no replacement still counts", rootRows([benched]).forYou.some((r) => r.player.id === "x"));
  }
  check("a player for and against you nets to zero and drops", !rr.forYou.some((r) => r.player.id === "y") && !rr.against.some((r) => r.player.id === "y"));
  check("root against", rr.against.map((r) => r.player.id).join() === "z");
  const none = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel: { week: 12, leagues: [], skipped: [{ leagueName: "X", reason: "could not load" }] }, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: sunday10 });
  check("zero lineups read blocks the broadcast, never says lineups are set", none.lint.length > 0 && !/lineups are set/.test(none.subject));
}

// ---------- owner rules OR1 to OR3 (issues #204 to #206) ----------
console.log("owner rules");
{
  const txt = em.text;
  // OR1: the big-game section ends in a move or an explicit lineup verdict.
  if (/biggest game/i.test(txt)) check("OR1: biggest game carries a lineup verdict or move", /lineup (is already your best|: (Make \d+ change|No change|Already optimal|Check it))/.test(txt));
  // OR2: every per-league lineup line is a verdict, and the first analyst rules on the key lineup.
  // Option A (Isaiah, 2026-12-05): no per-league cards. Every read league is accounted for once in "Your moves":
  // a move row, an inactives-check row, or the "already optimal" line.
  const movesPart = txt.slice(txt.indexOf("1. LINEUPS"), txt.indexOf("2. WAIVERS"));
  check("OR2: every read league has a lineup call in Your moves", panel.leagues.every((l) => movesPart.includes(l.leagueName.trim())), panel.leagues.map((l) => l.leagueName).filter((n) => !movesPart.includes(n.trim())).join(", "));
  // Owner feedback 2026-11-29: "Lineup: See the Gambler above" is a non-answer. Every league states its own call.
  check("OR2b: no league card defers its lineup call to another section", !/see the (gambler|strategist|moneyballer)/i.test(txt) && !/see the (gambler|strategist|moneyballer)/i.test(em.html));
  // OR6 (Isaiah, twice on 2026-11-28): the hero opens with the decision count. Mirrors heroOpensWithDecisionCount (#184).
  // Option A (Isaiah, 2026-12-05) words the hero count as lineup moves: "2 lineup moves by 12:00 PM CT."
  const heroLine = em.text.split("\n")[3] ?? "";
  check("OR6: hero opens with the number of decisions", /^(\d+|No) (decisions?|lineup moves?)\b/.test(heroLine) && /^(\d+|No) decisions?\b/.test(em.subject), `${heroLine} | ${em.subject}`);
  check("headline names the league that needs no changes", !/no changes needed/.test(em.subject) && (!/needs no changes/.test(em.subject) || /; .+ needs no changes/.test(em.subject)), em.subject);
  // Owner feedback 2026-11-29 (lineup links): every lineup button lands on the league it names, never a raw Sleeper link.
  check("OR7: compose lint passes the lineup-link check", !em.lint.some((l) => /lineup button|names .* but opens/.test(l)), em.lint.join(" | "));
  const hrefs = [...em.html.matchAll(/href="([^"]+)"[^>]*>(?:Fix|Check|Open)[^<]*/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  check("OR7: every lineup button opens /lineup/{that league}?u={user}&src=email_game_day (#365)", hrefs.length > 0 && hrefs.every((h) => h === "https://dynastygeneral.app/lineup/L1?u=izzy&src=email_game_day"), hrefs.join(" "));
  check("OR7: no sleeper.com link anywhere in the email", !/sleeper\.(com|app)/.test(em.html) && !/sleeper\.(com|app)/.test(em.text));
  const L2 = [{ leagueId: "111", leagueName: "12 Man." }, { leagueId: "222", leagueName: "Europa" }];
  check("OR7: lint catches a button that names one league and opens another", lintLineupLinks(`<a href="https://d.app/lineup/222?u=x">Fix 12 Man. &rarr;</a>`, L2).some((l) => /names 12 Man\. but opens league 222/.test(l)));
  check("OR7: lint catches a raw sleeper.com lineup button", lintLineupLinks(`<a href="https://sleeper.com/leagues/111/team">Open lineup &rarr;</a>`, L2).length === 1);
  check("OR7: lint passes a correct button", lintLineupLinks(`<a href="https://d.app/lineup/111?u=x">Open 12 Man. &rarr;</a>`, L2).length === 0);
  check("Send now 12-05: lint passes Isaiah's exact button, a league name with an ampersand", lintLineupLinks(`<a href="https://d.app/lineup/444?u=x">Fix Dynasty Equity &amp; Inclusion lineup &rarr;</a>`, [{ leagueId: "444", leagueName: "Dynasty Equity & Inclusion" }]).length === 0);
  check("Send now 12-05: lint still catches a button that names no league", lintLineupLinks(`<a href="https://d.app/lineup/444?u=x">Fix lineup &rarr;</a>`, [{ leagueId: "444", leagueName: "Dynasty Equity & Inclusion" }]).some((l) => /does not say which league/.test(l)));
  check("Send now 12-05: lint reads hex entities and extra spaces in a league name", lintLineupLinks(`<a href="https://d.app/lineup/444?u=x">Check R&#x26;D  League lineup &rarr;</a>`, [{ leagueId: "444", leagueName: "R&D League" }]).length === 0);
  check("Send now 12-05: an ampersand league that opens another league is still caught", lintLineupLinks(`<a href="https://d.app/lineup/111?u=x">Fix Dynasty Equity &amp; Inclusion lineup &rarr;</a>`, [{ leagueId: "444", leagueName: "Dynasty Equity & Inclusion" }, { leagueId: "111", leagueName: "12 Man." }]).some((l) => /names Dynasty Equity & Inclusion but opens league 111/.test(l)));
  check("OR7: lint passes a button for a league name with an apostrophe (escaped in HTML)", lintLineupLinks(`<a href="https://d.app/lineup/333?u=x">Check Watson&#39;s Massage Parlor &rarr;</a>`, [{ leagueId: "333", leagueName: "Watson's Massage Parlor" }]).length === 0);
  {
    const land = buildLineupLanding({ leagueId: "L1", leagueName: "Test League ", week: 12, lineup: at10 });
    check("OR7: lineup page states this league's own call and names it in the Sleeper handoff", land.call === lineupVerdict(at10, true) && land.handoff.includes("Test League") && land.sleeperHref.endsWith("/leagues/L1/team"), JSON.stringify(land));
    const unread = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: null });
    check("OR7: an unread lineup still names the league and says what to check", /could not be read/.test(unread.call) && unread.call.includes("Test League"));
    const noUser = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: null, miss: "no_username" });
    check("OR7: a link with no username says the username is missing, not that something is down", /missing your Sleeper username/.test(noUser.call) && !/could not be read/.test(noUser.call), noUser.call);
    const skip = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: null, skipped: "best ball sets itself" });
    check("OR7: a skipped league says why", /does not check this lineup \(best ball sets itself\)/.test(skip.call) && !/to set it/.test(skip.call) && skip.verb === "Open");
    const bad = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: null, miss: "unknown_username" });
    check("OR7: an unknown username says so, not that something is down", /didn't return the username/.test(bad.call) && !/could not be read/.test(bad.call), bad.call);
    const notIn = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: null, miss: "not_member" });
    check("OR7: a username outside the league says so", /isn't in Test League/.test(notIn.call), notIn.call);
    const setL = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: { ...at10, fixes: [], swaps: [], matchups: [] } });
    check("a lineup with changes is a Fix, an optimal one is not", land.verb === "Fix" && setL.verb !== "Fix", `${land.verb} ${setL.verb}`);
    check("a could-not-read page names the league page, not 'your' breakdown", [unread, noUser, bad, notIn].every((v) => v.leagueLabel === "See the Test League league page"), unread.leagueLabel);
    // Isaiah, 2026-12-04: "Open 12 Man. in Sleeper" opened a different league. Our own page is the main action; Sleeper never is, and its link names no league.
    for (const v of [land, setL, unread, noUser, skip, bad, notIn, buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: { ...at10, allKickedOff: true } })]) {
      check(`in-app first: the main action is our league page, not Sleeper (${v.call.slice(0, 30)})`, v.leagueHref.startsWith("/leagues/L1") && !/sleeper/i.test(v.leagueHref) && !/sleeper/i.test(v.leagueLabel), JSON.stringify(v));
      check("in-app first: the Sleeper link names no league", !v.sleeperLabel.includes("Test League"), v.sleeperLabel);
      // design-qa on #400: only a call with a change to make says "Make the change"; every other state just opens Sleeper.
      const hasChange = v.verb === "Fix";
      check(`the Sleeper label follows the state (${v.verb}: ${v.call.slice(0, 30)})`, v.sleeperLabel === (hasChange ? sleeperLabelFor("Fix", v.steps.length) : SLEEPER_OPEN_LABEL), `${v.verb} ${v.sleeperLabel}`);
      // Isaiah, 2026-12-05: a "Fix" button lands on the fix step, so a Fix page carries the steps and nothing else does.
      check(`only a change state lists steps (${v.verb})`, hasChange ? v.steps.length > 0 && v.steps.every((x) => /^[A-Z]/.test(x) && x.endsWith(".")) : v.steps.length === 0 && v.watch.length === 0, v.steps.join(" | "));
      check(`no state without a change tells the user to change anything (${v.call.slice(0, 30)})`, hasChange || !/make the change|before you change/i.test(`${v.sleeperLabel} ${v.handoff}`), `${v.sleeperLabel} | ${v.handoff}`);
      check(`every state names the league in the Sleeper handoff (${v.call.slice(0, 30)})`, v.handoff.includes("Test League"), v.handoff);
      check("in-app first: no copy promises to open a league in Sleeper", !/open [^.]{0,40} in Sleeper/i.test(`${v.call} ${v.handoff} ${v.leagueLabel}`), `${v.call} | ${v.handoff}`);
    }
    const withUser = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: at10, username: "izzy", season: "2026" });
    check("in-app first: the league page reads this user's team and Coach opens on this lineup", withUser.leagueHref === "/leagues/L1?username=izzy" && /^\/leagues\/L1\/coach\?username=izzy&season=2026&ask=/.test(withUser.coachHref ?? "") && decodeURIComponent((withUser.coachHref ?? "").split("ask=")[1].replace(/\+/g, " ")).includes("week 12 lineup in Test League"), JSON.stringify(withUser));
    check("in-app first: a bad username link does not carry it to the league page", buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: null, miss: "not_member", username: "x" }).leagueHref === "/leagues/L1");
    const after = buildLineupLanding({ leagueId: "L1", leagueName: "Test League", week: 12, lineup: { ...at10, allKickedOff: true } });
    const lateK = lineupVerdict({ ...at10, fixes: [], swaps: [], matchups: [], missedSlots: ["K"] }, true);
    check("an empty slot whose bench fits have kicked off is never called 'already optimal'", /Too late to fill the empty K/.test(lateK) && !/Already optimal/.test(lateK), lateK);
    check("OR7: after every kickoff the page says the lineup is locked, with no stale 'before kickoff' call", /has kicked off/.test(after.call) && !/ by \d/.test(after.call) && after.verb === "Open" && after.stakes === null, after.call);
  }
  // OR3: root-for is rendered as chips and dots, not prose.
  check("OR3: root-for renders team chips and league dots", /border-radius:5px;background-color:/.test(em.html) && /Root for/.test(em.html));
}

// ---------- send guard (user send path, 2026-11-28) ----------
console.log("send guard");
{
  const route = readFileSync(join(process.cwd(), "src/app/api/cron/game-day/route.ts"), "utf8");
  check("route gates users on the preview notice and holds via resolveSendMode", /readSendGate\(admin, slot\)[\s\S]*?resolveSendMode\(\{[\s\S]*?GAME_DAY_TEMPLATE_VERSION[\s\S]*?noticeSentAt: gate\.noticeSentAt[\s\S]*?held: gate\.held/.test(route));
  check("route reads no approval env var", !/APPROVED_VERSION/.test(route));
  check("route only adds [Preview] and reaches admins on preview runs", route.includes("preview ? `[Preview] ${marked.subject}` : marked.subject") && route.includes("preview && !preview.has(email)"));
  check("route blocks a broadcast on a BLOCK lint finding", /if \(!preview && verdict\.block\.length\) \{[\s\S]*?result\.lint_blocked\+\+/.test(route));
  const now = new Date("2026-12-13T16:00:00Z");
  const g = (noticeSentAt: Date | null, held = false) => resolveSendMode({ templateVersion: GAME_DAY_TEMPLATE_VERSION, previewTo: undefined, replyTo: "owner@example.com", requestedMode: null, noticeSentAt, held, now });
  check("no Saturday notice previews to the owner only", g(null).mode === "preview");
  check("held sends nothing", g(new Date("2026-12-12T16:00:00Z"), true).mode === "held");
  check("Saturday notice, not held: broadcasts Sunday", g(new Date("2026-12-12T16:00:00Z")).mode === "broadcast");
}

// ---------- one game-day email per person per week (2026-11-29 duplicate preview) ----------
{
  console.log("week guard");
  const pre = "game_day_2026_w12_";
  // 10 AM on gameday6 sends to A, defers B. 11 AM runs on a bumped, approved gameday12.
  const tenAm = [{ user_id: "A", kind: `${pre}2026-11-29.gameday6` }];
  const eleven = weekGuard(tenAm, pre, "broadcast");
  check("11 AM broadcast on a bumped version skips A (sent at 10 AM)", eleven.sentUsers.has("A") && !eleven.stop);
  check("11 AM broadcast still sends to B (deferred at 10 AM)", !eleven.sentUsers.has("B"));
  check("no owner preview once the week has broadcast", weekGuard(tenAm, pre, "preview").stop);
  check("an owner preview alone does not block the broadcast", weekGuard([{ user_id: "I", kind: `${pre}preview_2026-11-29.gameday12` }], pre, "broadcast").sentUsers.size === 0);
  check("a preview run with no broadcast yet still previews", !weekGuard([], pre, "preview").stop);
  check("last week's broadcast does not count", weekGuard([{ user_id: "A", kind: "game_day_2026_w11_2026-11-22.gameday2" }], pre, "broadcast").sentUsers.size === 0);
  check("week 1 is not confused with week 12", weekGuard([{ user_id: "A", kind: `${pre}x` }], "game_day_2026_w1_", "broadcast").sentUsers.size === 0);
  const route = readFileSync(join(process.cwd(), "src/app/api/cron/game-day/route.ts"), "utf8");
  check("cron applies the week guard before sending", route.includes("weekGuard(") && route.indexOf("weekGuard(") < route.indexOf("resend.emails.send") && route.includes("done.add(u)"));
}

// ---------- start/sit with Sleeper's projection (Isaiah, 2026-12-06, 12 Man.) ----------
// "In a flex spot Malachi Fields or Josh Cameron were also options... Sleeper predicts lower points.
// I'm not sure that was even considered." Backtest PR #467: 75% projection + 25% season rate picks the
// higher scorer 61.8% of the time vs 58.4% for the season rate alone (3 seasons, CI above zero).
{
  console.log("projection blend");
  const projMap = (p: Record<string, number>, filler = 250) => {
    const m = new Map<string, number>();
    for (let i = 0; i < filler; i++) m.set(`filler${i}`, 1);
    for (const [k, v] of Object.entries(p)) m.set(k, v);
    return m;
  };
  // Unit: the blend, the calibrated chance, the bar.
  const rb = shrinkPpg("RB", 9, 10)!, wr = shrinkPpg("WR", 9, 10)!;
  const e = swapEdge({ pos: "WR", ppg: wr, proj: 8.4 }, { pos: "RB", ppg: rb, proj: 10.8 })!;
  check("both projected: basis is projection", e.basis === "projection");
  check("expected = 75% projection + 25% shrunk rate", Math.abs(e.bench - (PROJ_BLEND * 10.8 + (1 - PROJ_BLEND) * rb.shrunk)) < 1e-9);
  check("chance = normCdf(gap / FLEX scale)", Math.abs(e.p_higher - normCdf((e.bench - e.starter) / PROBIT_SCALE.FLEX)) < 1e-9);
  check("a gap under SWAP_GAP_PTS does not clear", (e.bench - e.starter < SWAP_GAP_PTS) === !e.clears);
  const noProj = swapEdge({ pos: "WR", ppg: wr, proj: null }, { pos: "RB", ppg: rb, proj: 10.8 })!;
  check("one side unprojected: season-rate z, SWAP_Z bar", noProj.basis === "rate" && noProj.p_higher === normCdf(swapZ(wr, rb)!));
  check("under MIN_GAMES with no projection is never compared", swapEdge({ pos: "WR", ppg: shrinkPpg("WR", 2, 30), proj: null }, { pos: "WR", ppg: wr, proj: 5 }) === null);
  const thin = swapEdge({ pos: "WR", ppg: shrinkPpg("WR", 1, 10.8), proj: 8.4 }, { pos: "RB", ppg: rb, proj: 10.8 })!;
  check("a starter with 1 game is still compared, on his projection alone", thin.basis === "projection" && thin.starter === 8.4);

  // Synthetic league: Walt Fast (w2, ~16 a game) over Will Slow (w1, ~5.5) is a rate swap today.
  const vetoed = buildLeagueLineup({ ...base, now: sunday10, projections: projMap({ w1: 15, w2: 6 }) }) as LeagueLineup;
  check("Sleeper projecting the starter well ahead vetoes a rate-only swap", !vetoed.swaps.some((s) => s.bench.id === "w2" && s.starter.id === "w1"), JSON.stringify(vetoed.swaps.map((s) => s.bench.id)));
  check("the held bench player still carries both projections for the close-call read", (() => { const b = vetoed.benchAtSend?.find((x) => x.id === "w2"); return b?.proj === 6 && b.vs?.starterProj != null && b.vs.clears === false; })());
  const agreed = buildLeagueLineup({ ...base, now: sunday10, projections: projMap({ w1: 5, w2: 14 }) }) as LeagueLineup;
  const sw = agreed.swaps.find((s) => s.bench.id === "w2" && s.starter.id === "w1");
  check("projection and rate agree: swap, basis projection, calibrated chance", !!sw && sw.basis === "projection" && sw.p_higher < 0.95 && sw.p_higher > 0.5, JSON.stringify(sw && { b: sw.basis, p: sw.p_higher }));
  const line = moneyballRead([agreed]).lines.join(" ");
  check("the swap line leads with the engine's expected points and chance, then names both projections and both rates", /The engine expects Walt Fast to score \d+\.\d points and Will Slow \d+\.\d, so Walt Fast outscores him \d+% of the time\. It blends each player's Sleeper projection with his season rate: Walt Fast 14\.0 and \d+\.\d, Will Slow 5\.0 and \d+\.\d\./.test(line), line);
  const row = collectMoves({ week: 12, leagues: [agreed], skipped: [] }).find((m) => m.by === "moneyball");
  check("the moves row why leads with the engine's read and names the projections as its input", !!row && /^The engine expects Fast to score \d+\.\d points and Slow \d+\.\d, so Fast outscores him \d+% of the time\. It blends each player's Sleeper projection with his season rate: Fast 14\.0 and \d+\.\d, Slow 5\.0 and \d+\.\d\./.test(row.why), row?.why);
  check("the no-upgrade line says the engine's expected points were read", /by the engine's expected points this week/.test(moneyballRead([vetoed]).lines.join(" ")));
  {
    const mixed = moneyballRead([vetoed, { ...at10, leagueName: "Rate League" }]).lines.join(" ");
    check("a league whose projections did not load is named, never covered by 'Sleeper's projection'", /\(points per game alone in Rate League, where projections did not load\)/.test(mixed), mixed);
    check("no league projected: no projection claim", !/Sleeper's projection/.test(moneyballRead([at10]).lines.join(" ")));
  }
  const broken = buildLeagueLineup({ ...base, now: sunday10, projections: projMap({ w1: 15, w2: 6 }, 10) }) as LeagueLineup;
  check("a short projections map is a failed read: season rate only", broken.projected === false && broken.swaps.some((s) => s.bench.id === "w2" && s.basis === "rate"));
  check("no projections: today's behavior, unchanged", at10.swaps.every((s) => s.basis === "rate") && !at10.projected);

  // Real league, Isaiah's case: 12 Man., Barkley benched, Fields and Cameron at FLEX, Sleeper's
  // week 14 projections (Barkley 10.8, Cameron 8.4, Fields 7.9). Snapshot captured 2026-12-01.
  const snap = JSON.parse(readFileSync(join(process.cwd(), "evals/fixtures/look-back/izzydabomb-week12-final.json"), "utf8"));
  const lg = snap.leagues.find((l: { league: { name: string } }) => l.league.name === "12 Man.");
  const me = lg.rosters.find((r: { owner_id: string }) => r.owner_id === snap.user.user_id);
  const mbw: Record<number, SleeperMatchup[]> = {};
  for (const [k, v] of Object.entries(lg.matchups)) mbw[Number(k)] = v as SleeperMatchup[];
  const BARKLEY = "4866", CAMERON = "13394", FIELDS = "13285";
  const lineup = ["11566", "12495", "5995", "13279", "8137", "12517", FIELDS, CAMERON, "12545"];
  mbw[13] = mbw[13].map((r) => (r.roster_id === me.roster_id ? { ...r, starters: lineup } : r));
  const pl = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
  // Week 14 as Isaiah had it: no open holes (the snapshot's week-13 tags on Gordon, Loveland and Shough would pull bench players into fixes).
  for (const id of [BARKLEY, "12495", "12517", "12545"]) pl.set(id, { ...(pl.get(id) as object), injury_status: null, status: "Active" } as unknown as SleeperPlayer);
  // Shough's QB3 spot is the same week-13 injury: put back as the starter he was, or he reads as an idle backup (#1110).
  pl.set("12545", { ...(pl.get("12545") as object), depth_chart_order: 1 } as unknown as SleeperPlayer);
  const sched13b = parseNflSchedule(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 13);
  const run12 = (barkleyProj: number) => buildLeagueLineup({
    input: { league: lg.league, rosters: lg.rosters, users: lg.users, matchupsByWeek: mbw }, sleeperUserId: snap.user.user_id, week: 13,
    schedule: sched13b, players: pl, now: new Date("2026-12-02T22:00:00Z"), playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7,
    projections: projMap({ [BARKLEY]: barkleyProj, [CAMERON]: 8.4, [FIELDS]: 7.9, "5995": 6 }),
  }) as LeagueLineup;
  const asSeen = run12(10.8);
  const bk = asSeen.benchAtSend?.find((b) => b.id === BARKLEY);
  check("12 Man.: Barkley is compared with Sleeper's projection on both sides", bk?.proj === 10.8 && bk.vs != null && bk.vs.starterProj != null, JSON.stringify(bk));
  // Before projections Cameron (1 game for this roster) and Fields (0) were never compared with Barkley at all.
  const rateOnly = buildLeagueLineup({
    input: { league: lg.league, rosters: lg.rosters, users: lg.users, matchupsByWeek: mbw }, sleeperUserId: snap.user.user_id, week: 13,
    schedule: sched13b, players: pl, now: new Date("2026-12-02T22:00:00Z"), playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7,
  }) as LeagueLineup;
  check("12 Man. without projections: the old gap (no comparison possible) is still a hold, never a swap", !rateOnly.swaps.some((s) => s.bench.id === BARKLEY));
  check("12 Man. as Sleeper projected it (10.8 vs 8.4 and 7.9): a swap, Barkley over Fields", asSeen.swaps.some((s) => s.bench.id === BARKLEY && s.starter.id === FIELDS && s.basis === "projection"), JSON.stringify(asSeen.swaps.map((s) => [s.bench.name, s.starter.name, s.p_higher])));
  const seenLine = moneyballRead([asSeen]).lines.join(" ");
  check("12 Man.: the move leads with the engine's numbers and names each player's own inputs (Barkley blended, Fields Sleeper's alone; design-qa on #858)", /start Saquon Barkley over Malachi Fields at FLEX .* The engine expects Saquon Barkley to score 10\.3 points and Malachi Fields 7\.9, so Saquon Barkley outscores him 60% of the time\. It blends Sleeper's 10\.8 for Saquon Barkley with his season rate of 8\.8 a game; Malachi Fields has no games for you, so his 7\.9 is Sleeper's alone\./.test(seenLine), seenLine);
}

// ---------- returning starter (Isaiah, 2026-12-02) ----------
// "Start Emmett Johnson over Khalil Shakir in 777." on Johnson's 31.1 a game over 3 games: all 3 came while
// Kenneth Walker III was out, and Walker plays week 13. Real-league snapshot, captured 2026-12-01.
{
  console.log("returning starter");
  const snap = JSON.parse(readFileSync(join(process.cwd(), "evals/fixtures/look-back/izzydabomb-week12-final.json"), "utf8"));
  const e = snap.leagues.find((l: { league: { name: string } }) => l.league.name === "777.");
  const sched13 = parseNflSchedule(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 13);
  const mine = e.rosters.find((r: { owner_id: string }) => r.owner_id === snap.user.user_id);
  const mbw: Record<number, SleeperMatchup[]> = {};
  for (const [k, v] of Object.entries(e.matchups)) mbw[Number(k)] = v as SleeperMatchup[];
  // The lineup Isaiah saw: Shakir starting at FLEX, Johnson on the bench.
  mbw[13] = mbw[13].map((r) => (r.roster_id === mine.roster_id ? { ...r, starters: (r.starters ?? []).map((id) => (id === "13337" ? "8134" : id)) } : r));
  const run = (walkerTag: string | null) => {
    const pl = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
    pl.set("8151", { ...(pl.get("8151") as object), injury_status: walkerTag } as unknown as SleeperPlayer);
    return buildLeagueLineup({
      input: { league: e.league, rosters: e.rosters, users: e.users, matchupsByWeek: mbw }, sleeperUserId: snap.user.user_id, week: 13,
      schedule: sched13, players: pl, now: new Date("2026-12-02T22:00:00Z"), playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7,
    }) as LeagueLineup;
  };
  const back = run(null);
  const isJohnsonSwap = (x: { bench: { id: string } }) => x.bench.id === "13337";
  check("Walker back: no swap of Emmett Johnson in on his fill-in games", !back.swaps.some(isJohnsonSwap), JSON.stringify(back.swaps.map((x) => x.bench.name)));
  check("Walker back: Johnson is never the fill for a hole either", !back.fixes.some((f) => f.replacement?.id === "13337"));
  const hold = (back.roleHolds ?? []).find(isJohnsonSwap);
  check("Walker back: the swap is held, with the returning lead named", !!hold && hold.bench.roleShift?.lead === "Kenneth Walker III" && hold.bench.roleShift.fillInGames === 3);
  const mbLines = moneyballRead([back]).lines.join(" ");
  check(
    "Walker back: Moneyballer says keep Shakir and why",
    mbLines.includes("keep Khalil Shakir in over Emmett Johnson") && mbLines.includes("came in the 3 games Kenneth Walker III missed") && mbLines.includes("Walker is back this week"),
    mbLines,
  );
  check("Walker back: the hold is not counted as a decision", !/start Emmett Johnson/.test(panelHeadline({ week: 13, leagues: [back], skipped: [] })));
  // Walker still Out: the fill-in sample is the right sample, and the engine may use it.
  const out = run("Out");
  check("Walker Out: no role adjustment (Johnson's games are the right sample)", !out.roleHolds?.length && [...out.swaps.map((x) => x.bench), ...out.fixes.map((f) => f.replacement)].some((p) => p?.id === "13337" && !p.roleShift));
  // Status filler never returns (Isaiah, 2026-12-02: "useless fluff that makes this feel too AI").
  for (const [name, l] of [["Walker back", back], ["Walker Out", out], ["synthetic", at10]] as const) {
    const txt = [...strategistRead([l]).lines, ...moneyballRead([l]).lines, ...gamblerRead([l]).lines, lineupVerdict(l)].join(" ");
    const bad = statusRecital(txt);
    check(`${name}: no injury-status roll call in the analyst cards`, !bad, bad ?? "");
    check(`${name}: no "inactives come out" / "lets you swap" filler`, !/inactives come out|lets you swap/i.test(txt), txt);
  }
  // A Questionable lead is not "back": the hold becomes a conditional move with his inactives time (design-qa on #329).
  const q = run("Questionable");
  const qLine = moneyballRead([q]).lines.join(" ");
  check("Walker Questionable: hold names the condition and the time, never 'is back'", /Walker is Questionable: if he is ruled out by Thu 5:45 PM CT, start Emmett Johnson over Khalil Shakir instead\./.test(qLine) && !/Walker is back/.test(qLine), qLine);
  // Whole surfaces, not only the analyst cards: email text, order box, every league verdict.
  for (const [name, l] of [["Walker back", back], ["Questionable", q]] as const) {
    const em13 = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel: { week: 13, leagues: [l], skipped: [] }, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: new Date("2026-12-02T22:00:00Z"), userNames: ["777."] });
    const all = [em13.text, agreeLine([l]), lineupVerdict(l), lineupVerdict(l, true)].join(" ");
    check(`${name}: no status roll call anywhere in the email or order box`, !statusRecital(all), statusRecital(all) ?? "");
  }
  // Every real league, week 13 (captured 2026-12-01): no "check the inactives" lines, and no-fit lines carry a move with each league once.
  {
    const pl = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
    const all13 = snap.leagues.flatMap((x: { league: SleeperLeague; rosters: SleeperRoster[]; users: SleeperLeagueUser[]; matchups: Record<string, SleeperMatchup[]> }) => {
      const m: Record<number, SleeperMatchup[]> = {};
      for (const [k, v] of Object.entries(x.matchups)) m[Number(k)] = v;
      const r = buildLeagueLineup({ input: { league: x.league, rosters: x.rosters, users: x.users, matchupsByWeek: m }, sleeperUserId: snap.user.user_id, week: 13, schedule: sched13, players: pl, now: new Date("2026-12-02T22:00:00Z"), playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7 });
      return "skip" in r ? [] : [r];
    }) as LeagueLineup[];
    const p13 = { week: 13, leagues: all13, skipped: [] };
    const s13checks = pendingChecks(p13).length;
    const txt = [...reads(p13).flatMap((v) => v.lines), agreeLine(all13), ...all13.map((l) => lineupVerdict(l)), ...all13.map((l) => lineupVerdict(l, true))].join(" ");
    check("real week 13: no status roll call on any card", !statusRecital(txt), statusRecital(txt) ?? "");
    check("real week 13: no 'No healthy bench player can replace' line without a move", !/No healthy bench player can replace/.test(txt), txt.match(/No healthy bench[^.]*\./)?.[0] ?? "");
    for (const line of strategistRead(all13).lines.filter((t) => /free-agent/.test(t))) {
      const leagueMentions = all13.map((l) => l.leagueName).filter((n) => line.split(n).length > 2);
      check(`real week 13: free-agent line names each league once (${line.slice(0, 40)}...)`, leagueMentions.length === 0, line);
    }
    // DJ Herman (MIA RB4) keeps his games: Kaytron Allen (RB3) scoring 0 is not a starter returning.
    const dd = all13.find((l) => l.leagueName === "Dynasty Disasters");
    const herman = dd?.fixes.flatMap((f) => [f.replacement]).find((p) => p?.name === "DJ Herman") ?? null;
    check("real week 13: a deep backup scoring 0 is never read as the lead (DJ Herman keeps his rate)", !!dd && dd.fixes.every((f) => !f.replacement?.roleShift || f.replacement.roleShift.lead !== "Kaytron Allen"), JSON.stringify(herman?.roleShift));
    check("real week 13: Mike Washington Jr.'s bye fill is DJ Herman again, not a 1.1-a-game back", !!dd && dd.fixes.some((f) => f.starter?.name === "Mike Washington Jr." && f.replacement?.name === "DJ Herman"), JSON.stringify(dd?.fixes.map((f) => [f.starter?.name, f.replacement?.name])));
    // WR is out of the role check: Sleeper's WR depth order is per slot (Jeudy over Bond).
    check("real week 13: no WR carries a role shift", all13.every((l) => [...l.fixes.map((f) => f.replacement), ...l.swaps.map((x) => x.bench)].every((p) => !p || p.pos !== "WR" || !p.roleShift)));
  }
  // Named free agents (reviewer on #330: "name the best free agent instead of 'a free-agent RB'"), and each
  // if-out move said once per card set: Strategist + league card, a pointer elsewhere (design-qa on #330: 4 copies).
  {
    const pl = new Map<string, SleeperPlayer>(Object.entries(snap.players) as Array<[string, SleeperPlayer]>);
    const now13 = new Date("2026-12-02T22:00:00Z");
    const all13 = snap.leagues.flatMap((x: { league: SleeperLeague; rosters: SleeperRoster[]; users: SleeperLeagueUser[]; matchups: Record<string, SleeperMatchup[]> }) => {
      const m: Record<number, SleeperMatchup[]> = {};
      for (const [k, v] of Object.entries(x.matchups)) m[Number(k)] = v;
      const rostered = new Set(x.rosters.flatMap((r) => (r.players as string[] | undefined) ?? []));
      // Stand-in for the waiver pool: every unrostered snapshot player, plus traps the pick must skip.
      const freeAgents = [
        { id: "fa-hurt", name: "Hurt Guy", position: "RB" as const, team: "PHI", injury: "Questionable", status: "Active" },
        { id: "fa-noteam", name: "No Team", position: "RB" as const, team: null, injury: null, status: "Active" },
        { id: "fa-inactive", name: "Inactive Guy", position: "TE" as const, team: "PHI", injury: null, status: "Inactive" },
        ...[...pl.entries()]
          .filter(([id, p]) => !rostered.has(id) && ["QB", "RB", "WR", "TE"].includes(String(p.position)))
          .map(([id, p]) => ({ id, name: String(p.full_name ?? id), position: String(p.position) as "RB", team: p.team ?? null, injury: p.injury_status ?? null, status: (p as { status?: string | null }).status ?? null, depthOrder: (p as { depth_chart_order?: number | null }).depth_chart_order ?? null })),
      ];
      const r = buildLeagueLineup({ input: { league: x.league, rosters: x.rosters, users: x.users, matchupsByWeek: m }, sleeperUserId: snap.user.user_id, week: 13, schedule: sched13, players: pl, now: now13, playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7, freeAgents });
      return "skip" in r ? [] : [r];
    }) as LeagueLineup[];
    const noFit = all13.flatMap((l) => l.fixes.filter((f) => !f.replacement));
    // Only a free agent with a role is named (design-qa on #332): the ruled-out starter's backup, a depth
    // starter, or a player who scored in 3 of the last 4 weeks. Kendre Miller (no depth slot, 0 points) and
    // Nicholas Singleton (TEN RB2, season high 1.0) were named by dynasty value.
    const named = noFit.flatMap((f) => (f.freeAgent ? [{ f, fa: f.freeAgent }] : []));
    check("free agents: at least one hole names a free agent on real week 13", named.length > 0, JSON.stringify(noFit.map((f) => [f.starter?.name, f.freeAgent?.name])));
    check("free agents: Sam Roush (CHI TE1) is never called Colston Loveland's backup", named.every(({ fa }) => !(fa.name === "Sam Roush" && /Loveland's backup/.test(fa.reason))), named.map(({ fa }) => `${fa.name}: ${fa.reason}`).join("; "));
    check("free agents: Kendre Miller and Nicholas Singleton are never named", named.every(({ fa }) => fa.id !== "9757" && fa.id !== "13288"), named.map(({ fa }) => fa.name).join(", "));
    for (const { f, fa } of named) {
      const p = pl.get(fa.id) as (SleeperPlayer & { depth_chart_order?: number | null }) | undefined;
      const sd = (pl.get(f.starter?.id ?? "") as { depth_chart_order?: number | null } | undefined)?.depth_chart_order ?? null;
      const backup = /backup$/.test(fa.reason);
      // "X's backup" only when he is the next man below X on that depth chart (#332 review: Roush is CHI's TE1, not Loveland's backup).
      if (backup) check(`free agents: ${fa.name} is listed right below ${f.starter?.name} on the depth chart`, !!f.starter && f.starter.team === fa.team && sd != null && p?.depth_chart_order === sd + 1, `${fa.name} ${p?.depth_chart_order} vs ${f.starter?.name} ${sd}`);
      check(`free agents: ${fa.name} has a role and says why (${fa.reason})`, !!fa.reason && (backup || p?.depth_chart_order === 1 || /last week|a game over/.test(fa.reason)), `${f.starter?.name ?? f.slot}: ${fa.name} ${fa.reason}`);
    }
    for (const l of all13) {
      const fas = l.fixes.map((f) => f.freeAgent).filter((f): f is NonNullable<typeof f> => !!f);
      check(`${l.leagueName}: no free agent is named twice`, new Set(fas.map((f) => f.id)).size === fas.length);
      for (const f of l.fixes.filter((x) => x.freeAgent)) {
        const fa = f.freeAgent!;
        const clock = f.kind === "game_time" ? f.inactives!.at : now13;
        check(`${l.leagueName}: ${fa.name} fits ${f.slot}, is healthy and plays after the clock`, !fa.id.startsWith("fa-") && fa.kickoff.getTime() > clock.getTime() && !pl.get(fa.id)?.injury_status, `${fa.name} ${fa.kickoff.toISOString()}`);
      }
    }
    const p13 = { week: 13, leagues: all13, skipped: [] };
    const s13checks = pendingChecks(p13).length;
    const em = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel: p13, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now13, userNames: all13.map((l) => l.leagueName) });
    // #365: every link into our pages carries src=email_game_day, so the landing page can count the click.
    check("real leagues: every app link in the html and text carries src=email_game_day (#365)", untaggedAppLinks(em.html, "https://dynastygeneral.app").length === 0 && untaggedAppLinks(em.text, "https://dynastygeneral.app").length === 0 && em.html.includes("src=email_game_day"), [...untaggedAppLinks(em.html, "https://dynastygeneral.app"), ...untaggedAppLinks(em.text, "https://dynastygeneral.app")].slice(0, 3).join(" "));
    // Isaiah 2026-12-05: the shipped email kept the old root-for list though he approved option A.
    // The contract is read from the mockup, must pass on the mockup itself, then on the real email.
    {
      const mock = readFileSync(join(process.cwd(), GAME_DAY_OPTION_A.mockup), "utf8");
      const onMock = checkDesignContract(mock, GAME_DAY_OPTION_A);
      check("approved design: the option A contract passes on the approved mockup itself", onMock.length === 0, onMock.join(" | "));
      // The real email is checked below on the Saturday send clock, with every input the cron passes.
      if (process.env.DUMP_GD13) writeFileSync(process.env.DUMP_GD13, em.html);
    }
    // The same contract on the email as it will send: Saturday 10 AM CT (#440), with the real skipped list
    // (the best ball league) and each league's trade window, so every section of option A is on the page.
    {
      const sat = new Date("2026-12-05T16:00:00Z");
      const skipped: Array<{ leagueName: string; reason: string }> = [];
      const tradeStates: TradeState[] = [];
      const allSat = snap.leagues.flatMap((x: { league: SleeperLeague; rosters: SleeperRoster[]; users: SleeperLeagueUser[]; matchups: Record<string, SleeperMatchup[]> }) => {
        const m: Record<number, SleeperMatchup[]> = {};
        for (const [k, v] of Object.entries(x.matchups)) m[Number(k)] = v;
        const rostered = new Set(x.rosters.flatMap((r) => (r.players as string[] | undefined) ?? []));
        const freeAgents = [...pl.entries()]
          .filter(([id, p]) => !rostered.has(id) && ["QB", "RB", "WR", "TE"].includes(String(p.position)))
          .map(([id, p]) => ({ id, name: String(p.full_name ?? id), position: String(p.position) as "RB", team: p.team ?? null, injury: p.injury_status ?? null, status: (p as { status?: string | null }).status ?? null, depthOrder: (p as { depth_chart_order?: number | null }).depth_chart_order ?? null }));
        const r = buildLeagueLineup({ input: { league: x.league, rosters: x.rosters, users: x.users, matchupsByWeek: m }, sleeperUserId: snap.user.user_id, week: 13, schedule: sched13, players: pl, now: sat, playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7, freeAgents });
        const st = (x.league.settings ?? {}) as { best_ball?: number; trade_deadline?: number };
        const tw = tradeWindow({ best_ball: st.best_ball === 1, trade_deadline_week: st.trade_deadline ?? null }, 13);
        // As load.ts: every league gets a trade window, a skipped (best ball) league included.
        tradeStates.push({ leagueId: x.league.league_id, leagueName: x.league.name, open: tw.open, deadlineWeek: tw.deadline_week });
        if ("skip" in r) {
          skipped.push({ leagueName: x.league.name, reason: r.skip });
          return [];
        }
        return [r];
      }) as LeagueLineup[];
      const pSat = { week: 13, leagues: allSat, skipped };
      const emSat = composeGameDayEmail({ ownerName: "izzydabomb", appUrl: "https://dynastygeneral.app", username: "izzydabomb", panel: pSat, tradeStates, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: sat, userNames: allSat.map((l) => l.leagueName) });
      const onSat = checkDesignContract(emSat.html, GAME_DAY_OPTION_A);
      check("approved design: the Saturday send of real week 13 matches every option A section", onSat.length === 0, onSat.join(" | "));
      check("approved design: the Saturday send names the skipped best ball league", skipped.length > 0 && skipped.every((x) => emSat.text.includes(x.leagueName)), JSON.stringify(skipped));
      check("approved design: the Saturday send passes its own lint", emSat.lint.length === 0, emSat.lint.join(" | "));
      // Calendar links are checked at send time, so the public route can 400 junk without an incident (coordinator, 2026-12-07).
      const icsLinks = [...emSat.html.matchAll(/href="([^"]*\/api\/calendar\/ics\?[^"]*)"/g)];
      check("calendar: the real Saturday send carries an Apple / Outlook link and every one builds a file", icsLinks.length > 0 && lintCalendarLinks(emSat.html, sat).length === 0, String(icsLinks.length));
      const brokeIcs = emSat.html.replace(/(\/api\/calendar\/ics\?[^"]*?d=)[^&"]*/, "$1garbage");
      check("calendar: a calendar link that would not build a file fails the send lint", brokeIcs !== emSat.html && lintCalendarLinks(brokeIcs, sat).length === 1);
      // The wiring, not only the function (design-qa on #480): compose a send whose inactives clock cannot become a valid .ics stamp
      // (year 10000 prints as "+010000..."), and the composed email's own lint must report it. Removing the lint line in email.ts fails this.
      const farPanel = structuredClone(pSat) as typeof pSat;
      for (const l of farPanel.leagues) for (const f of l.fixes) if (f.inactives) f.inactives.at = new Date("+010000-01-01T00:00:00Z");
      const emFar = composeGameDayEmail({ ownerName: "izzydabomb", appUrl: "https://dynastygeneral.app", username: "izzydabomb", panel: farPanel, tradeStates, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: sat, userNames: allSat.map((l) => l.leagueName) });
      check("calendar: the composed email's own lint holds a send whose calendar link would not build a file", emFar.lint.some((x) => x.includes("calendar link would not build")), emFar.lint.join(" | "));
      // The free-agent tag is the mockup's depth form "(MIA TE2)", never "(NYG RB, Cam Skattebo's backup)" (design-qa round 4).
      const oldTag = emSat.html.replace("Devin Singletary (NYG RB2)", "Devin Singletary (NYG RB, Cam Skattebo's backup)");
      check("approved design: the contract catches the old backup tag", oldTag !== emSat.html && checkDesignContract(oldTag, GAME_DAY_OPTION_A).some((e) => /backup/.test(e)));
      check("approved design: no doubled period after a name like Jr. in the text version", !/[^.\s]\.\.(\s|$)/m.test(emSat.text), (emSat.text.match(/.{0,40}[^.\s]\.\.(\s|$)/m) ?? [""])[0]);
      if (process.env.DUMP_GDSAT) { writeFileSync(process.env.DUMP_GDSAT, emSat.html); writeFileSync(process.env.DUMP_GDSAT + ".txt", emSat.text); }
    }
    // Apple / Outlook: the .ics file carries the Google link's title, time and notes; a bad link gets no file.
    {
      const okIcs = buildIcs({ title: "Week 13 inactives check (Dynasty General)", dates: "20261206T163000Z/20261206T164500Z", notes: "If Cam Skattebo is ruled out: Imaginary, start Devin Singletary.", now: new Date("2026-12-05T16:00:00Z") });
      check("calendar: the .ics file has the check's start, end and notes", !!okIcs && okIcs.includes("DTSTART:20261206T163000Z") && okIcs.includes("DTEND:20261206T164500Z") && okIcs.includes("Cam Skattebo"));
      // RFC 5545 TEXT: ";" and "," are escaped with a backslash ("\;" was a no-op in JS, reviewer routine 2026-12-06).
      const esc = buildIcs({ title: "a;b,c", dates: "20261206T163000Z/20261206T164500Z", notes: "x;y", now: new Date("2026-12-05T16:00:00Z") }) ?? "";
      check("calendar: semicolons and commas are escaped in the file", esc.includes("SUMMARY:a\\;b\\,c") && esc.includes("x\\;y"), esc);
      check("calendar: a malformed or day-long-plus link gets no file", buildIcs({ title: "x", dates: "garbage", notes: "", now: new Date() }) === null && buildIcs({ title: "x", dates: "20261206T163000Z/20261208T164500Z", notes: "", now: new Date() }) === null);
    }
    // Send now 2026-12-05 (Isaiah): one Game Day email was held because the check read the button
    // "Fix Dynasty Equity &amp; Inclusion lineup" with the "&amp;" turned into a space, so it said the
    // button "does not say which league it opens". Rename the real week-13 leagues to names with an
    // ampersand, an apostrophe, a double space, angle brackets and an emoji, and the check must pass.
    {
      const odd = ["Dynasty Equity & Inclusion", "Watson's  Massage Parlor", "<Taco> League \u{1F32E}", "R&D. Dynasty.."];
      const renamed = all13.map((l, i) => ({ ...l, leagueName: odd[i % odd.length] + (i >= odd.length ? ` ${i}` : "") }));
      const emOdd = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel: { week: 13, leagues: renamed, skipped: [] }, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now13, userNames: renamed.map((l) => l.leagueName) });
      const linkLint = emOdd.lint.filter((l) => /lineup button|names .* but opens/.test(l));
      check("Send now 12-05: a league named with & < ' and double spaces passes the lineup-link check on the real week-13 email", linkLint.length === 0, linkLint.join(" | "));
      check("Send now 12-05: the real email does print a lineup button for the & league", emOdd.html.includes("Dynasty Equity &amp; Inclusion"));
    }
    // A hole whose free agent was found says his name; "a free-agent RB" is left only where nobody with a role was.
    check("free agents: every named free agent is in the email by name with his reason", named.every(({ fa }) => em.text.includes(faTag(fa))), named.map(({ fa }) => fa.name).join(", "));
    for (const c of all13.flatMap((l) => l.fixes.filter((f) => f.kind === "game_time" && !f.startFallback && !f.earlyCall && f.starter))) {
      const n = em.text.split(`If ${c.starter!.name} is ruled out`).length - 1;
      check(`if-out move for ${c.starter!.name} is said at most twice in the email (headline + inactives table)`, n >= 1 && n <= 2, String(n));
    }
    // Option A (Isaiah approved 2026-12-05): forecast right after the headline, then ONE "Your moves" panel with
    // Lineups, Waivers, Trades in that order, then root for/against, then the decision ask with a Coach button.
    const h = em.html;
    const at = (t: string) => h.indexOf(t);
    check("option A: forecast sits right after the hero, before Your moves", at("This weekend") > 0 && at("This weekend") < at("Your moves"));
    check("option A: Lineups, Waivers, Trades in that order", at("&#9312;&nbsp; Lineups") > at("Your moves") && at("&#9312;&nbsp; Lineups") < at("&#9313;&nbsp; Waivers") && at("&#9313;&nbsp; Waivers") < at("&#9314;&nbsp; Trades"));
    check("option A: root for comes after Your moves", at("Root for, root against") > at("3. Trades"));
    check("option A: no three-analyst panel and no per-league game cards", !/your (three|two) analysts/i.test(h) && !/Your \d+ games? this week/.test(h));
    check("option A: the ask is about a decision and offers Coach", em.text.includes("What's one decision you're stuck on before kickoff?") && /\/coach\?username=/.test(h));
    const movesTxt = em.text.slice(em.text.indexOf("1. LINEUPS"), em.text.indexOf("2. WAIVERS"));
    for (const m of collectMoves(p13)) check(`option A: move "${m.row}" is listed once`, movesTxt.split(m.row).length - 1 === 1);
    check("option A: 'already optimal' is said at most once in Your moves", (movesTxt.match(/already optimal/g) ?? []).length <= 2 && (movesTxt.match(/No changes needed/g) ?? []).length <= 1);
    check("option A: inactives check carries a calendar link", s13checks === 0 || /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/.test(h));
    // OR10 (design-qa on #431): in an auto-sub league, an if-out action with a bench fit says auto-subs are on;
    // a no-fit pickup does not (an auto-sub has nobody to swap in). Real snapshot: 12 Man. auto-subs.
    const autoChecks = pendingChecks(p13).filter((c) => c.replacement && all13.find((l) => l.leagueName === c.league)?.autoSub);
    for (const c of autoChecks) check(`OR10: ${c.league} if-out for ${c.starter} says auto-subs are on (HTML and text)`, h.includes(`start ${c.replacement} (auto-subs are on`) && em.text.includes(`start ${c.replacement} (auto-subs are on`));
    // Keep the guard live on the snapshot: turn auto-subs on for a league with a bench-fit check.
    const fitLeague = all13.find((l) => pendingChecks({ leagues: [l] }).some((c) => c.replacement));
    check("OR10: the snapshot has a league with a bench-fit if-out check", !!fitLeague);
    if (fitLeague) {
      const pa = { week: 13, leagues: all13.map((l) => (l === fitLeague ? { ...l, autoSub: true } : l)), skipped: [] };
      const ea = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzy", panel: pa, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now13, userNames: all13.map((l) => l.leagueName) });
      for (const c of pendingChecks({ leagues: [fitLeague] }).filter((x) => x.replacement)) {
        check(`OR10: auto-sub ${c.league}, if ${c.starter} is ruled out says auto-subs are on (HTML and text)`, ea.html.includes(`start ${c.replacement} (auto-subs are on`) && ea.text.includes(`start ${c.replacement} (auto-subs are on`), ea.text.split("\n").find((x) => x.includes(c.starter)));
      }
      check("OR10: the auto-sub note passes the send lint", ea.lint.length === 0, ea.lint.join(" | "));
    }
    // #495 (AI3): the Lineups line counts the inactives table's rows, never a literal "1 check".
    {
      const rows13 = ifOutRows(pendingChecks(p13));
      const line = em.text.split("\n").find((x) => x.startsWith("1. LINEUPS:")) ?? "";
      const n = Number((line.match(/(\d+) checks?\b/) ?? [])[1] ?? 0);
      check("#495: Lineups line check count equals the inactives table rows (real snapshot)", n === rows13.length, `${line} | rows ${rows13.length}`);
      // Two game-time calls in different leagues and players (the Dec 7 Judkins / Golden render): the line says 2.
      const gtLeagues = all13.filter((l) => pendingChecks({ leagues: [l] }).length > 0);
      const gt = all13.flatMap((l) => l.fixes.filter((f) => f.kind === "game_time" && !f.startFallback && !f.earlyCall && f.starter && f.inactives).map((f) => ({ l, f })));
      if (gt.length) {
        const a = gt[0];
        const twin = { ...a.f, starter: { ...a.f.starter!, name: `${a.f.starter!.name} Twin`, id: `${a.f.starter!.id}-twin` } };
        const two = { week: 13, leagues: [{ ...a.l, fixes: [a.f, twin] }], skipped: [] };
        const s2 = movesSummary({ panel: two, lineupHref: () => "" });
        check("#495: two inactives rows print '2 checks, first at ...'", ifOutRows(s2.checks).length === 2 && s2.lineupSummary.includes(`2 checks, first at ${s2.checks[0].by}`), s2.lineupSummary);
      }
      check("#495: the real snapshot has at least one game-time call", gtLeagues.length > 0);
    }
    const noFitAuto = pendingChecks(p13).filter((c) => !c.replacement && all13.find((l) => l.leagueName === c.league)?.autoSub);
    for (const c of noFitAuto) check(`OR10: a no-fit pickup in ${c.league} never claims an auto-sub`, !new RegExp(`${c.starter}[^\n]*auto-subs are on`).test(em.text));
    // Waivers show only claims that change a lineup (a stale stash drop never resurfaces on game day).
    const stash = { leagueId: all13[0].leagueId, leagueName: all13[0].leagueName, position: "QB", add: { id: "x1", name: "Stash Guy", team: "NE", value: 10 }, drop: { id: "d1", name: "Jalen McMillan", value: 6 }, reason: "value stash", reasonKind: "stash", gain: 4, runsLabel: null, faab: false } as unknown as WaiverClaim;
    // The approved mockup shows the brief's open stash claims (design-qa on #454); OR16 / OR21 hold a bad drop at brief time.
    check("option A: an open stash claim from the brief is shown on game day", openClaims([stash], new Map([[all13[0].leagueId, { rosteredIds: [], myPlayerIds: ["d1"] }]])).length === 1);
    check("option A: a stash claim whose drop is gone is not shown", openClaims([stash], new Map([[all13[0].leagueId, { rosteredIds: [], myPlayerIds: [] }]])).length === 0);
    check("option A: a closed trade window hides an emailed trade", openTrades([{ id: "t1", league_id: "L", kind: "trade" } as unknown as TradeItem], [{ leagueId: "L", leagueName: "L", open: false }]).length === 0);
    // One starter used in two leagues is named once in the order box (render review: "Derrick Henry, Derrick Henry").
    const dup = all13.flatMap((l) => l.fixes.filter((f) => f.kind === "game_time" && !f.startFallback && !f.earlyCall && f.starter).map((f) => ({ ...l, fixes: [f] })));
    const twice = dup.length ? [dup[0], { ...dup[0], leagueId: "dup-league", leagueName: "Dup League" }] : [];
    const ob = twice.length ? orderBox(twice as LeagueLineup[]).after : "";
    check("order box names a starter once when he is a call in two leagues", !twice.length || (ob.split(dup[0].fixes[0].starter!.name).length - 1 === 1 && /in 2 leagues/.test(ob)), ob);
    const gam = gamblerRead(all13).lines.join(" ");
    check("Gambler card points at the Strategist card instead of restating if-out moves", !/is ruled out by/.test(gam), gam);
  }
  {
    // Clauses that share a league, a deadline and a move merge into one (design-qa on #330).
    const pend = [
      { starter: "A Back", pos: "RB", replacement: null, freeAgent: null, league: "L", inLeague: "L", by: "Sun 1:35 PM", early: false, keep: false, at: 1 },
      { starter: "B Back", pos: "RB", replacement: null, freeAgent: null, league: "L", inLeague: "L", by: "Sun 1:35 PM", early: false, keep: false, at: 1 },
    ];
    check("merged clause: 'if A or B is ruled out ..., ... for each'", ifOutSentence(pend) === "If A Back or B Back is ruled out by Sun 1:35 PM CT, pick up the best free-agent RB for each one and start them. Nobody on that bench fits.", ifOutSentence(pend));
  }
  check("statusRecital catches 'Check the inactives for X and Y'", !!statusRecital("12 Man. lineup: Check the inactives for Ollie Gordon II and Saquon Barkley."));
  check("statusRecital catches the inactives-news count line", !!statusRecital("Check the inactives news for your 5 starters listed Questionable or Doubtful."));
  check("statusRecital catches the 2026-12-02 paragraph", !!statusRecital("Christian Watson (Questionable, 777.), Carnell Tate (Questionable, 12 Man. and Finders Keepers) are listed for the Sun 12:00 PM CT games."));
  check("statusRecital passes the fallback line", !statusRecital("By Sun 10:30 AM CT: if Christian Watson sits, start Caleb Douglas in 777.; if Carnell Tate sits, start Caleb Douglas in 12 Man."));
}

// Partial split on a synthetic league: only the fill-in games drop out of the rate.
{
  console.log("returning starter (partial split)");
  const pl = new Map(players);
  pl.set("rb2", { player_id: "rb2", full_name: "Bo Backup", position: "RB", team: "MIA", injury_status: null, status: "Active", depth_chart_order: 2 } as unknown as SleeperPlayer);
  pl.set("r2", { player_id: "r2", full_name: "Rex Back", position: "RB", team: "MIA", injury_status: "Questionable" } as unknown as SleeperPlayer);
  pl.set("rb1", { player_id: "rb1", full_name: "Lee Lead", position: "RB", team: "MIA", injury_status: null, status: "Active", depth_chart_order: 1 } as unknown as SleeperPlayer);
  const mbw: Record<number, SleeperMatchup[]> = {};
  for (let w = 1; w <= 12; w++) {
    const leadOut = w >= 9; // lead missed weeks 9-11
    const myPts = { ...pts(w), rb2: leadOut ? 30 : 6 };
    mbw[w] = [
      { roster_id: 1, matchup_id: 1, points: 100, starters, players: [...rosterPlayers, "rb2"], players_points: w < 12 ? myPts : {} },
      { roster_id: 2, matchup_id: 1, points: 95, starters: [], players: ["rb1"], players_points: w < 12 ? { rb1: leadOut ? 0 : 18 } : {} },
      ...matchupsByWeek[w].slice(2),
    ] as unknown as SleeperMatchup[];
  }
  const r = buildLeagueLineup({ ...base, players: pl, input: { ...base.input, matchupsByWeek: mbw }, now: sunday10 }) as LeagueLineup;
  const bo = [...r.fixes.map((f) => f.replacement), ...r.swaps.map((x) => x.bench), ...(r.roleHolds ?? []).map((h) => h.bench)].find((p) => p?.id === "rb2")
    ?? r.fixes.find((f) => f.starter?.id === "r1")?.replacement;
  const read = bo?.id === "rb2" ? bo : null;
  check("partial split: 3 fill-in games dropped, 8 kept at 6.0", !!read && read.roleShift?.fillInGames === 3 && read.ppg?.games === 8 && Math.abs(read.ppg.raw - 6) < 1e-9, JSON.stringify(read?.ppg));
}

void (async () => {
  // The route is public: a junk link is a 400 and logs no error (an error log opens an incident per request).
  const errs: unknown[][] = [];
  const orig = console.error;
  console.error = (...a: unknown[]) => { errs.push(a); };
  const bad = await icsRoute(new Request("https://dynastygeneral.app/api/calendar/ics?d=garbage&t=x"));
  const good = await icsRoute(new Request("https://dynastygeneral.app/api/calendar/ics?d=20261206T163000Z%2F20261206T164500Z&t=x&n=y"));
  console.error = orig;
  check("calendar route: a junk link answers 400 and logs no error", bad.status === 400 && errs.length === 0, JSON.stringify(errs));
  check("calendar route: a good link answers the file", good.status === 200 && (await good.text()).includes("DTSTART:20261206T163000Z"));

  if (failed > 0) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log("\nall game-day checks passed");
})();
