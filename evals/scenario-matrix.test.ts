/**
 * Real-state scenario matrix. Runs the LIVE /home, Game Day and weekly
 * brief pipelines on the committed real-league snapshot under the states
 * real users hit: injured / IR / bye starters, Questionable-only game-time
 * checks, every clock of the football week (Saturday, Sunday send, after
 * the early games, Sunday night, Tuesday results), best ball, eight
 * leagues at once, and an abandoned roster that scored 0.
 *
 *   npm run test:scenario-matrix
 *
 * Why this exists (postmortem docs/team/postmortems/2026-11-29-scenario-misses.md):
 * six user-found misses on 2026-11-29 all passed CI because every test
 * built its own tidy input (one league, healthy starters, a fixed Sunday
 * 10 AM clock). None ran the real pipeline across the states a manager
 * actually lives in. Each scenario here mutates the real snapshot, runs the
 * same builders /home and the emails call, and checks cross-surface
 * invariants: the headline never contradicts the body, nobody unavailable
 * is ever recommended, no deadline is in the past, links open the league
 * they name, and the odds respond to injuries.
 *
 * KNOWN_OPEN lists invariants that fail today because the fix is in an
 * open PR. A listed check that starts passing FAILS this suite ("now
 * passing, remove it"), so the list cannot go stale and a fix cannot
 * regress silently after it merges.
 */

import { planName } from "../src/lib/strategy/posture/plan";
import { printedPct } from "../src/lib/strategy/verdict/format-odds";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRegularSeasonSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { statusRecital } from "../src/lib/voice/tagline-rules";

const USERNAME = "izzydabomb";
const GAMES_CSV = join(__dirname, "fixtures", "real-leagues", "nflverse-games-2026.csv");

/**
 * Invariant ids that fail on main today, with the open PR that fixes each.
 * Remove the entry in the PR that fixes it (this suite fails until you do).
 */
const KNOWN_OPEN: Record<string, string> = {
  // #780: Coach has no bracket field, so it cannot say what the brief, /home and the league page say in a bracket week.
  "playoff weeks: Coach carries the brief's bracket state (status and title odds)": "#324 (Coach slice, not yet built)",
};

let passed = 0;
let failed = 0;
const seenKnown = new Set<string>();
function check(id: string, ok: boolean, detail?: string) {
  const known = KNOWN_OPEN[id];
  if (known) {
    seenKnown.add(id);
    if (ok) {
      failed++;
      console.log(`  ✗ ${id} (now passing: remove it from KNOWN_OPEN, fixed by ${known})`);
    } else {
      console.log(`  ~ ${id} (known open, fix in ${known})`);
    }
    return;
  }
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${id}${!ok && detail ? ` (${detail})` : ""}`);
}

const CANT_PLAY = new Set(["Out", "IR", "PUP", "Sus", "NA", "Doubtful"]);
/** Copy that Isaiah has rejected as fact-free (VOICE RULE 2026-11-28). */
const BANNED_COPY = [/this season is the whole story/i, /your \d+ teams, read/i, /\bbest room\b/i];

type Snap = RealLeagueSnapshot;
type Roster = { roster_id: number; owner_id?: string | null; co_owners?: string[] | null; starters?: string[]; players?: string[] };

/** SCENARIO_OUT=<dir> writes every rendered email, for screenshots and design-qa. */
function dumpRender(name: string, html: string, text: string) {
  const dir = process.env.SCENARIO_OUT;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.html`), html);
  writeFileSync(join(dir, `${name}.txt`), text);
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function myRoster(snap: Snap, leagueIdx: number): Roster | null {
  const l = snap.leagues[leagueIdx];
  const uid = snap.user.user_id;
  return ((l.rosters as Roster[]).find((r) => r.owner_id === uid || (r.co_owners ?? []).includes(uid)) ?? null);
}

interface Schedule {
  byTeam: Map<string, { at: Date; opponent: string }>;
}
function cloneSchedule<T extends Schedule>(s: T): T {
  return { ...s, byTeam: new Map(s.byTeam) };
}

/**
 * The user's best healthy skill starter in a non-best-ball league whose game
 * kicks off at or after `after` (so a fix is still possible at the send).
 * "Best" = most points this season in started weeks.
 */
function pickStarter(snap: Snap, schedule: Schedule, after: Date): { leagueIdx: number; playerId: string } | null {
  let best: { leagueIdx: number; playerId: string; pts: number } | null = null;
  snap.leagues.forEach((l, i) => {
    if ((l.league.settings as Record<string, unknown> | undefined)?.best_ball === 1) return;
    const r = myRoster(snap, i);
    if (!r) return;
    const pts = new Map<string, number>();
    for (const [, rows] of Object.entries(l.matchups)) {
      const row = (rows as Array<Record<string, unknown>>).find((m) => m.roster_id === r.roster_id);
      const pp = (row?.players_points ?? {}) as Record<string, number>;
      for (const id of (row?.starters as string[] | undefined) ?? []) pts.set(id, (pts.get(id) ?? 0) + (pp[id] ?? 0));
    }
    // A league with an empty starter slot already has a move; keep the target league clean.
    if ((r.starters ?? []).includes("0")) return;
    for (const id of r.starters ?? []) {
      const p = snap.players[id] as Record<string, unknown> | undefined;
      if (!p || !["RB", "WR", "TE"].includes(String(p.position))) continue;
      if (p.injury_status) continue;
      const k = schedule.byTeam.get(String(p.team));
      if (!k || k.at.getTime() < after.getTime()) continue;
      const v = pts.get(id) ?? 0;
      if (!best || v > best.pts) best = { leagueIdx: i, playerId: id, pts: v };
    }
  });
  return best ? { leagueIdx: (best as { leagueIdx: number }).leagueIdx, playerId: (best as { playerId: string }).playerId } : null;
}

/** Fill week `wk` with final scores (each roster's season mean, so results look ordinary). */
function finalizeWeek(snap: Snap, wk: number, zeroRoster?: (leagueIdx: number) => number | null) {
  snap.leagues.forEach((l, i) => {
    const rows = l.matchups[String(wk)] as Array<Record<string, unknown>> | undefined;
    if (!rows) return;
    const zero = zeroRoster?.(i) ?? null;
    for (const row of rows) {
      const past: number[] = [];
      for (let w = 1; w < wk; w++) {
        const r = (l.matchups[String(w)] as Array<Record<string, unknown>> | undefined)?.find((m) => m.roster_id === row.roster_id);
        if (r && typeof r.points === "number" && r.points > 0) past.push(r.points);
      }
      const mean = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 100;
      row.points = row.roster_id === zero ? 0 : Math.round(mean * 10 + Number(row.roster_id)) / 10;
    }
  });
}

/** An eliminated team gets next season's read, never "nothing to set until next season" (#265). */
const ELIMINATED_LINE = /^Out of the playoffs\. (Next season starts now|Season over)/;

type PlayoffRole = "alive" | "bye" | "eliminated" | "consolation" | "pending" | "final" | "third" | "won_r1" | "lost_r1";
interface PlayoffCase {
  role: PlayoffRole;
  /** The user has a game this week (gets a lineup read with a bracket opponent). */
  plays: boolean;
  opponent: number | null;
  /** The bracket line the brief must show for the week ahead. */
  line: RegExp;
  /** The played playoff game's result line, when the results week was a playoff week. */
  result?: RegExp;
}

interface Scenario {
  name: string;
  /** Clock, ISO. */
  now: string;
  /** Mutates a clone of the snapshot (and returns what it did, for checks). */
  mutate?: (snap: Snap, schedule: Schedule) => Record<string, unknown> | void;
  /** Edits this scenario's copy of the NFL week schedule (byes). */
  schedule?: (s: Schedule) => void;
  /** Which pipelines to run. */
  lineups?: boolean;
  brief?: boolean;
}

async function main() {
  // Stale is allowed: every clock below is derived from the snapshot's own week,
  // so the scenarios stay meaningful until the next weekly capture.
  const base = loadRegularSeasonSnapshot();
  const quiet = { log: console.log, warn: console.warn, error: console.error };
  const mute = () => {
    console.warn = () => {};
    console.error = () => {};
  };
  const unmute = () => {
    console.warn = quiet.warn;
    console.error = quiet.error;
  };

  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { agreeLine, buildLineupDesk, fitsHeadline, headlineMove, lineupVerdict, panelHeadline, pendingChecks } = await import("../src/lib/email/game-day/panel");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { nothingToSet } = await import("../src/lib/email/game-day/lineup");
  const { hasGameDayRead, heroSub } = await import("../src/lib/email/trade-desk/render");
  const { leagueIdOfLineupHref, lineupPagePath } = await import("../src/lib/email/game-day/links");
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { buildDecisionItems } = await import("../src/lib/decisions/items");
  const { DecisionHome, LineupDeskCard } = await import("../src/components/home/decision-feed");
  const { teamTile } = await import("../src/lib/decisions/character");
  const { titleRivalIds, isContending } = await import("../src/lib/strategy/verdict/title-race");
  const { seasonContending, postureSeason } = await import("../src/lib/strategy/posture/season");
  const teamsIn = (leagueId: string) => Number((base.leagues.find((e) => (e.league as { league_id: string }).league_id === leagueId)?.league as { total_rosters?: number } | undefined)?.total_rosters ?? 0);
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const { SeasonStrip } = await import("../src/components/league/season-strip");
  const { SeasonPlanCardView } = await import("../src/components/league/season-plan-card");
  const React = await import("react");
  const { planCardFor, leagueOutOfRace } = await import("../src/lib/email/trade-desk/plans");
  const { goalControlShown } = await import("../src/lib/goals/league-goal");
  const { buildSeasonPlan, isOneSeasonKind, seasonPlanHold } = await import("../src/lib/strategy/posture/season-plan");
  const { playoffPath, outOfTitleRace } = await import("../src/lib/strategy/verdict/playoff-path");
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");

  const ns = base.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const gamesCsv = readFileSync(GAMES_CSV, "utf8");
  const schedule = parseNflSchedule(gamesCsv, ns.season, ns.week);
  if (!schedule) throw new Error("schedule fixture did not parse");
  // Clocks for the snapshot's week, from the real kickoffs (CT labels in copy come from the same schedule).
  const sundayEarly = (sch: Schedule) =>
    new Date(Math.min(...[...sch.byTeam.values()].filter((k) => (k as { day?: string }).day === "Sun").map((k) => k.at.getTime())));
  const HOUR = 3_600_000;
  const noonSunday = sundayEarly(schedule);
  const iso = (ms: number) => new Date(ms).toISOString();
  const SUN_SEND = iso(noonSunday.getTime() - 2 * HOUR); // Game Day send, 10 AM CT
  const SAT = iso(noonSunday.getTime() - 26 * HOUR);
  const SUN_AFTER_EARLY = iso(noonSunday.getTime() + 1.5 * HOUR);
  const SUN_NIGHT = iso(noonSunday.getTime() + 9 * HOUR); // SNF on
  const TUE = iso(noonSunday.getTime() + 48 * HOUR); // Tue noon CT
  // Thursday before the week's first game (Thursday lock, 2026-12-02: Isaiah read a Thursday-lock call on Wednesday).
  const firstKick = Math.min(...[...schedule.byTeam.values()].map((k) => k.at.getTime()));
  const THU_LOCK = iso(firstKick - 3 * HOUR);
  const playoffWeek = Math.min(...base.leagues.map((l) => Number((l.league.settings as Record<string, unknown> | undefined)?.playoff_week_start ?? 15)));
  const playoffSunday = sundayEarly(parseNflSchedule(gamesCsv, ns.season, playoffWeek));

  /** Patch both the snapshot and the in-process player cache (the cache keeps parsed objects). */
  const playerPatches: Array<{ id: string; field: string; before: unknown }> = [];
  async function patchPlayer(snap: Snap, id: string, patch: Record<string, unknown>) {
    const cached = (await resolvePlayers([id])).get(id) as unknown as Record<string, unknown> | undefined;
    for (const [k, v] of Object.entries(patch)) {
      (snap.players[id] as Record<string, unknown>)[k] = v;
      if (cached) {
        playerPatches.push({ id, field: k, before: cached[k] });
        cached[k] = v;
      }
    }
  }
  async function restorePlayers() {
    const cache = await resolvePlayers(playerPatches.map((p) => p.id));
    for (const p of playerPatches.reverse()) {
      const c = cache.get(p.id) as unknown as Record<string, unknown> | undefined;
      if (c) c[p.field] = p.before;
    }
    playerPatches.length = 0;
  }

  // Warm the player cache from the pristine snapshot so patches land on it.
  {
    const restore = installSnapshotFetch(base);
    await resolvePlayers(["0"]);
    restore();
  }

  const target = pickStarter(base, schedule, noonSunday);
  if (!target) throw new Error("no healthy Sunday starter found in the snapshot");
  const targetLeague = base.leagues[target.leagueIdx].league;
  const targetName = String((base.players[target.playerId] as Record<string, unknown>).full_name);
  const targetTeam = String((base.players[target.playerId] as Record<string, unknown>).team);
  console.log(`Target starter: ${targetName} (${targetTeam}) in ${targetLeague.name} (${targetLeague.league_id})`);

  const sunOf = (wk: number) => sundayEarly(parseNflSchedule(gamesCsv, ns.season, wk)!);
  /**
   * A playoff-week scenario. Every regular week is final, Sleeper is on
   * `flipWeek`, and each league's bracket is seeded so the user plays
   * roles[i % roles.length]. Bracket games already played get fixed scores
   * (winner 130.0, loser 100.0) so result lines are exact.
   */
  function playoffScenario(name: string, week: number, roles: PlayoffRole[], now: string, flipWeek: number, lineups: boolean, brief: boolean): Scenario {
    return {
      name, now, lineups, brief,
      mutate: (snap) => {
        for (let w = ns.week; w < week; w++) finalizeWeek(snap, w);
        (snap.nfl_state as { week: number }).week = flipWeek;
        const states: Record<string, PlayoffCase> = {};
        snap.leagues.forEach((l, i) => {
          const me = myRoster(snap, i);
          if (!me) return;
          const o = (l.rosters as Roster[]).map((r) => r.roster_id).filter((id) => id !== me.roster_id);
          const score = (wk: number, win: number, lose: number) => {
            for (const r of (l.matchups[String(wk)] as Array<Record<string, unknown>>) ?? []) {
              if (r.roster_id === win) r.points = 130;
              if (r.roster_id === lose) r.points = 100;
            }
          };
          const W = playoffWeek;
          const role = roles[i % roles.length];
          const e = (r: number, m: number, t1: number | null, t2: number | null, extra: Record<string, unknown> = {}) => ({ r, m, t1, t2, w: null, l: null, ...extra });
          let winners: Array<Record<string, unknown>> = [];
          let losers: Array<Record<string, unknown>> = [];
          let c: PlayoffCase;
          switch (role) {
            case "alive":
              winners = [e(1, 1, me.roster_id, o[4]), e(1, 2, o[2], o[3]), e(2, 3, o[0], null), e(2, 4, o[1], null), e(3, 5, null, null, { p: 1 })];
              c = { role, plays: true, opponent: o[4], line: /^Playoffs, round 1 vs .+: win and you advance\.$/ };
              break;
            case "bye":
              winners = [e(1, 1, o[1], o[4]), e(1, 2, o[2], o[3]), e(2, 3, me.roster_id, null), e(2, 4, o[0], null), e(3, 5, null, null, { p: 1 })];
              c = { role, plays: false, opponent: null, line: new RegExp(`^First-round bye: no game this week; your round 2 game is week ${W + 1}\\.$`) };
              break;
            case "eliminated":
              winners = [e(1, 1, o[1], o[4]), e(1, 2, o[2], o[3]), e(2, 3, o[0], null), e(2, 4, o[5], null), e(3, 5, null, null, { p: 1 })];
              if (week > W) {
                // Lost in round 1 two weeks ago: out, no game.
                winners[0] = e(1, 1, me.roster_id, o[4], { w: o[4], l: me.roster_id });
                score(W, o[4], me.roster_id);
              }
              c = { role, plays: false, opponent: null, line: ELIMINATED_LINE };
              break;
            case "consolation":
              winners = [e(1, 1, o[1], o[4]), e(1, 2, o[2], o[3]), e(2, 3, o[0], null), e(2, 4, o[5], null), e(3, 5, null, null, { p: 1 })];
              losers = [e(1, 1, me.roster_id, o[6])];
              c = { role, plays: true, opponent: o[6], line: /^Consolation game this week vs / };
              break;
            case "pending":
              c = { role, plays: false, opponent: null, line: /^Sleeper has not posted this bracket yet; your playoff game shows in the next email once it does\.$/ };
              break;
            case "final":
              winners = [e(1, 1, me.roster_id, o[4], { w: me.roster_id, l: o[4] }), e(1, 2, o[2], o[3], { w: o[2], l: o[3] }), e(2, 3, o[0], o[2], { w: o[0], l: o[2] }), e(2, 4, o[1], me.roster_id, { w: me.roster_id, l: o[1] }), e(3, 5, o[0], me.roster_id, { p: 1 }), e(3, 6, o[2], o[1], { p: 3 })];
              score(W, me.roster_id, o[4]);
              score(W + 1, me.roster_id, o[1]);
              c = { role, plays: true, opponent: o[0], line: /^Title game this week vs .+\.$/, result: /^W 130\.0-100\.0 in round 2, into the title game$/ };
              break;
            case "third":
              winners = [e(1, 1, me.roster_id, o[4], { w: me.roster_id, l: o[4] }), e(1, 2, o[2], o[3], { w: o[2], l: o[3] }), e(2, 3, o[0], o[2], { w: o[0], l: o[2] }), e(2, 4, o[1], me.roster_id, { w: o[1], l: me.roster_id }), e(3, 5, o[0], o[1], { p: 1 }), e(3, 6, me.roster_id, o[2], { p: 3 })];
              score(W, me.roster_id, o[4]);
              score(W + 1, o[1], me.roster_id);
              c = { role, plays: true, opponent: o[2], line: /^Third-place game this week vs / , result: /^L 100\.0-130\.0 in round 2, out of the title race; plays the third-place game next$/ };
              break;
            case "won_r1":
              winners = [e(1, 1, me.roster_id, o[4], { w: me.roster_id, l: o[4] }), e(1, 2, o[2], o[3], { w: o[2], l: o[3] }), e(2, 3, o[0], o[2]), e(2, 4, o[1], me.roster_id), e(3, 5, null, null, { p: 1 })];
              score(W, me.roster_id, o[4]);
              c = { role, plays: true, opponent: o[1], line: /^Playoffs, round 2 vs .+: win and you advance\.$/, result: /^W 130\.0-100\.0 in round 1, into round 2$/ };
              break;
            case "lost_r1":
              winners = [e(1, 1, me.roster_id, o[4], { w: o[4], l: me.roster_id }), e(1, 2, o[2], o[3], { w: o[2], l: o[3] }), e(2, 3, o[0], o[2]), e(2, 4, o[1], o[4]), e(3, 5, null, null, { p: 1 })];
              score(W, o[4], me.roster_id);
              c = { role, plays: false, opponent: null, line: ELIMINATED_LINE, result: /^L 100\.0-130\.0 in round 1, out of the playoffs$/ };
              break;
          }
          l.winners_bracket = winners;
          l.losers_bracket = losers;
          states[l.league.league_id] = c!;
        });
        return { playoffs: states };
      },
    };
  }

  const scenarios: Scenario[] = [
    { name: "saturday", now: SAT, lineups: true },
    {
      name: "sunday_send", now: SUN_SEND, lineups: true, brief: true,
      // The rival rule below needs a contending dynasty team that can still sell. On the 2026-12-04 snapshot every
      // contending dynasty league's deadline (week 12) has passed, so no sell candidate exists to test. Open the
      // deadline on dynasty leagues here; the check still demands a contending seller with candidates.
      mutate: (snap) => {
        for (const l of snap.leagues) {
          const st = l.league.settings as Record<string, unknown> | undefined;
          if (st && st.type === 2 && st.best_ball !== 1) st.trade_deadline = 14;
        }
      },
    },
    { name: "after_early_games", now: SUN_AFTER_EARLY, lineups: true },
    { name: "sunday_night", now: SUN_NIGHT, lineups: true },
    {
      name: "out_top_starter", now: SUN_SEND, lineups: true, brief: true,
      mutate: () => ({ injure: { id: target.playerId, status: "Out" } }),
    },
    {
      name: "ir_top_starter", now: SUN_SEND, lineups: true, brief: true,
      mutate: () => ({ injure: { id: target.playerId, status: "IR" } }),
    },
    {
      name: "questionable_only", now: SUN_SEND, lineups: true,
      mutate: (snap) => {
        // Only one league, with one Questionable starter and nothing else to fix.
        snap.leagues = [snap.leagues[target.leagueIdx]];
        return { injure: { id: target.playerId, status: "Questionable" }, onlyLeague: true };
      },
    },
    {
      // Week 12 has no byes, so take the target's game off the schedule: his team is on bye.
      name: "bye_starter", now: SUN_SEND, lineups: true,
      schedule: (s) => {
        const opp = s.byTeam.get(targetTeam)?.opponent;
        s.byTeam.delete(targetTeam);
        if (opp) s.byTeam.delete(opp);
      },
      mutate: () => ({ bye: { id: target.playerId } }),
    },
    // Before the week's first kickoff: every Thursday move must still be open (no past locks), and no copy says "today" wrongly.
    { name: "thursday_lock", now: THU_LOCK, lineups: true },
    {
      // A starter is back from injury (Isaiah, 2026-12-02): Kenneth Walker III returns, so Emmett Johnson's games
      // while Walker was out no longer count. Every RB / TE / QB lead in the snapshot who is Out comes back.
      name: "returning_starter", now: SUN_SEND, lineups: true,
      mutate: () => ({ returning: true }),
    },
    {
      name: "tuesday_results", now: TUE, brief: true,
      mutate: (snap) => {
        finalizeWeek(snap, ns.week);
        return { expectResultsWeek: ns.week };
      },
    },
    {
      name: "tuesday_abandoned_roster", now: TUE, brief: true,
      mutate: (snap) => {
        // One roster in each league scored 0 in each of the last two weeks
        // (abandoned / empty lineup, "W 174.3-0.0"): that manager is inactive (#240).
        const gone = (i: number) => {
          const me = myRoster(snap, i);
          return (snap.leagues[i].rosters as Roster[]).find((r) => r.roster_id !== me?.roster_id)?.roster_id ?? null;
        };
        finalizeWeek(snap, ns.week, gone);
        snap.leagues.forEach((l, i) => {
          const id = gone(i);
          for (const r of (l.matchups[String(ns.week - 1)] as Array<Record<string, unknown>>) ?? []) if (r.roster_id === id) r.points = 0;
        });
        return { expectResultsWeek: ns.week };
      },
    },
    // Fantasy playoffs (#238; design-qa PR #241): first Sunday (alive, bye, out,
    // consolation), placement games only, bracket not posted, the title week
    // (final, third place, out) and the Tuesday after round 1 (won, lost).
    playoffScenario("playoffs_week15", playoffWeek, ["alive", "bye", "eliminated", "consolation"], iso(sunOf(playoffWeek).getTime() - 2 * HOUR), playoffWeek, true, true),
    playoffScenario("playoffs_consolation_only", playoffWeek, ["consolation"], iso(sunOf(playoffWeek).getTime() - 2 * HOUR), playoffWeek, true, false),
    playoffScenario("playoffs_bracket_pending", playoffWeek, ["pending"], iso(sunOf(playoffWeek).getTime() - 2 * HOUR), playoffWeek, true, true),
    playoffScenario("playoffs_title_week", playoffWeek + 2, ["final", "third", "eliminated"], iso(sunOf(playoffWeek + 2).getTime() - 2 * HOUR), playoffWeek + 2, true, true),
    playoffScenario("playoffs_third_only", playoffWeek + 2, ["third"], iso(sunOf(playoffWeek + 2).getTime() - 2 * HOUR), playoffWeek + 2, true, true),
    playoffScenario("playoffs_bye_out_only", playoffWeek, ["bye", "eliminated"], iso(sunOf(playoffWeek).getTime() - 2 * HOUR), playoffWeek, true, true),
    // Every league out (#265): redraft, keeper, dynasty and best ball each get their eliminated read.
    playoffScenario("playoffs_all_out", playoffWeek + 1, ["lost_r1"], iso(sunOf(playoffWeek + 1).getTime() - 2 * HOUR), playoffWeek + 1, true, true),
    playoffScenario("playoffs_week16_brief", playoffWeek + 1, ["won_r1", "lost_r1"], iso(sunOf(playoffWeek).getTime() + 48 * HOUR), playoffWeek + 1, false, true),
    {
      // Sleeper fails for one league: it must be named as not read, never silently dropped.
      name: "one_league_fails", now: SUN_SEND, lineups: true, brief: true,
      mutate: () => ({ failLeague: base.leagues[0].league.league_id }),
    },
  ];

  const baselineOdds = new Map<string, number>();
  // Playoff-phase parity (#780): one check per rule across every bracket scenario and league.
  const parityRuns = new Map<string, { n: number; bad: string[] }>();
  const parityRan = new Set<string>();
  const parity = (id: string, ok: boolean, detail: string) => {
    const r = parityRuns.get(id) ?? { n: 0, bad: [] };
    r.n++;
    if (!ok) r.bad.push(detail);
    parityRuns.set(id, r);
  };
  /** Coach builds are the slow part: the first bracket Sunday (alive, bye, out, consolation) and the title week. */
  const coachScenarios = new Set(["playoffs_week15", "playoffs_title_week"]);

  for (const sc of scenarios) {
    console.log(`\n${sc.name} (${sc.now})`);
    const snap = clone(base);
    const effect = (sc.mutate?.(snap, schedule) ?? {}) as {
      injure?: { id: string; status: string };
      bye?: { id: string };
      expectResultsWeek?: number;
      onlyLeague?: boolean;
      failLeague?: string;
      playoffs?: Record<string, PlayoffCase>;
      returning?: boolean;
    };
    const restoreReplay = installSnapshotFetch(snap);
    let restore = restoreReplay;
    if (effect.failLeague) {
      const replay = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.includes(`/league/${effect.failLeague}/rosters`)) return new Response("upstream error", { status: 503 });
        return replay(input, init);
      }) as typeof fetch;
      restore = () => {
        globalThis.fetch = replay;
        restoreReplay();
      };
    }
    if (effect.injure) await patchPlayer(snap, effect.injure.id, { injury_status: effect.injure.status });
    if (effect.returning) {
      for (const [id, p] of Object.entries(snap.players)) {
        const r = p as Record<string, unknown>;
        if ((r.injury_status === "Out" || r.injury_status === "IR") && r.depth_chart_order === 1 && ["QB", "RB", "TE"].includes(String(r.position))) {
          await patchPlayer(snap, id, { injury_status: null, status: "Active" });
        }
      }
    }
    const wk = Number((snap.nfl_state as { week: number }).week);
    const weekSchedule = cloneSchedule(wk === ns.week ? schedule : parseNflSchedule(gamesCsv, ns.season, wk));
    sc.schedule?.(weekSchedule);
    const now = new Date(sc.now);
    const status = (id: string) => (snap.players[id] as Record<string, unknown> | undefined)?.injury_status as string | null | undefined;

    try {
      if (sc.lineups) {
        mute();
        const res = await loadLineupPanel({ username: USERNAME, season: ns.season, week: wk, now, schedule: weekSchedule, logTag: "scenario" });
        unmute();
        if ("error" in res) {
          check(`${sc.name}: lineup panel loads`, false, res.error);
          continue;
        }
        const panel = res.panel;
        const desk = buildLineupDesk(panel);
        const email = composeGameDayEmail({
          ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
          panel, appUrl: "https://dynastygeneral.app", username: USERNAME, userNames: res.userNames,
          unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
        });
        // /home lineup list (Isaiah 2026-12-01: a wall of text, every button orange): one short line per league,
        // matchup notes left to the analysts' read, and the count headline matches the moves.
        if (desk) {
          dumpRender(`${sc.name}-homecard`, renderToStaticMarkup(LineupDeskCard({ desk, lineupHref: (id) => lineupPagePath(id, USERNAME) })), desk.rows.map((r) => `${r.leagueName}: ${r.verdict}`).join("\n"));
          check(`${sc.name}: /home lineup rows are one short line each`, desk.rows.every((r) => !/Best matchup|Tough matchup/.test(r.verdict) && r.verdict.length <= 260), desk.rows.map((r) => r.verdict.length).join(","));
          // design-qa on #383: "Then N more." never hides a move, and a row that fits keeps every waiting starter.
          check(`${sc.name}: no /home row says "Then N more" without a named move`, desk.rows.every((r) => !/Then \d+ more\b/.test(r.verdict)), desk.rows.map((r) => r.verdict).join(" | "));
          check(`${sc.name}: a /home row that names its checks keeps every waiting starter's clock`, desk.rows.every((r) => { const l = panel.leagues.find((x) => x.leagueId === r.leagueId); const n = l ? pendingChecks({ leagues: [l] }).length : 0; return /more to check/.test(r.verdict) || (r.verdict.match(/\b\d{1,2}:\d{2} (?:AM|PM) CT/g) ?? []).length >= n; }), desk.rows.map((r) => r.verdict).join(" | "));
          check(`${sc.name}: /home lineup rows cover every action league`, desk.rows.length === desk.actions.length);
          check(`${sc.name}: a lineup move count comes with its first move`, desk.count === 0 || !!desk.first);
          // design-qa on #319 (AI7): a waiting row keeps its clock; every read league is accounted for.
          check(`${sc.name}: a row that says to check news names a time`, desk.rows.every((r) => !/check the news|ruled out|unless he is out/.test(r.verdict) || / CT\b/.test(r.verdict)), desk.rows.map((r) => r.verdict).join(" | "));
          check(`${sc.name}: every read league has a row or sits in the no-changes line`, panel.leagues.every((l) => desk.rows.some((r) => r.leagueId === l.leagueId) || (desk.settled ?? "").includes(l.leagueName.trim())));
          // OR10: a league that auto-subs says so beside a waiting starter.
          check(`${sc.name}: auto-sub leagues say so on a waiting row`, desk.rows.every((r) => { const l = panel.leagues.find((x) => x.leagueId === r.leagueId); return !l?.autoSub || !/ruled out[^.]*, start (?!him|free agent|a free-agent)|unless he is out/.test(r.verdict) || /Auto-subs are on/.test(r.verdict); }));
          // With no bench fit an auto-sub has nobody to swap in, so the row never promises one (QA on #395, 12 Man.).
          check(`${sc.name}: no auto-sub promise when no bench player fits`, desk.rows.every((r) => !/Auto-subs are on/.test(r.verdict) || /ruled out[^.]*, start (?!him|free agent|a free-agent)|unless he is out/.test(r.verdict)));
        }
        if (effect.failLeague) {
          const name = snap.leagues.find((l) => l.league.league_id === effect.failLeague)!.league.name.trim();
          check(`${sc.name}: the failed league is named as not read`, panel.skipped.some((x) => x.leagueName === name) && /Not read/.test(desk?.skipped ?? ""), desk?.skipped ?? "no skipped line");
          check(`${sc.name}: the other leagues still get their read`, panel.leagues.length >= snap.leagues.length - 2);
        }
        if (effect.playoffs) {
          for (const [lid, pc] of Object.entries(effect.playoffs)) {
            const lg = snap.leagues.find((l) => l.league.league_id === lid)!;
            const name = lg.league.name.trim();
            if ((lg.league.settings as Record<string, unknown> | undefined)?.best_ball === 1) continue;
            const read = panel.leagues.find((l) => l.leagueId === lid);
            if (pc.plays) {
              check(`${sc.name}: ${pc.role} team gets a lineup read (${name})`, !!read);
              const oppRoster = (lg.rosters as Roster[]).find((r) => r.roster_id === pc.opponent);
              const oppUser = (lg.users as Array<Record<string, unknown>>).find((u) => u.user_id === oppRoster?.owner_id);
              check(`${sc.name}: ${pc.role} opponent comes from the bracket (${name})`, !!read?.game && !!oppUser && read.game.opponent.includes(String(oppUser.display_name)), `${read?.game?.opponent} vs ${String(oppUser?.display_name)}`);
              check(`${sc.name}: no regular-season playoff odds in a playoff game (${name})`, !read?.swing && read?.game?.playoff_now == null);
            } else if (pc.role === "pending") {
              check(`${sc.name}: bracket not posted still gets a lineup read with no invented opponent (${name})`, !!read && !read.game);
            } else {
              check(`${sc.name}: ${pc.role} team gets no lineup call (${name})`, !read && panel.skipped.some((x) => x.leagueName === name));
            }
          }
          const all = `${email.text} ${desk?.skipped ?? ""}`;
          check(`${sc.name}: no copy says the regular season is over`, !/regular season is over/i.test(all));
          check(`${sc.name}: Gambler never reads a regular-season swing in a playoff week`, !/moves your playoff chance|No single game swings it/.test(all), email.text.split("\n").find((x) => /playoff chance by/.test(x)));
          check(`${sc.name}: footer cites the simulator only when a simulated number shows`, !/simulated seasons/.test(email.text));
          check(`${sc.name}: no single list of more than 3 league names in the Gambler card`, !/(?:[^,:]+, ){3,}[^,:]+ and [^,:]+: win/.test(email.text));
          // Title game, then elimination games, then placement games (design-qa, PR #241).
          const games = email.text.split("\n").filter((x) => /^ {4}(Title game|Playoff round|Third-place game|Fifth-place game|Consolation game)/.test(x));
          const rank = (x: string) => (/^ {4}Title game/.test(x) ? 0 : /^ {4}Playoff round/.test(x) ? 1 : 2);
          check(`${sc.name}: title and elimination games list before placement games`, games.every((x, i) => i === 0 || rank(games[i - 1]) <= rank(x)), games.map((x) => x.trim().slice(0, 18)).join(" / "));
          const roles = new Set(Object.values(effect.playoffs).map((c) => c.role));
          if (roles.has("third")) check(`${sc.name}: third-place game says so`, /Third-place game: the title is decided elsewhere/.test(email.text));
          if ([...roles].every((r) => r === "consolation")) check(`${sc.name}: placement-only week has no title on the line`, /No title on the line/.test(email.text));
          if ([...roles].every((r) => r === "pending")) check(`${sc.name}: bracket not posted is said plainly`, /Bracket not posted/.test(email.text));
          // Every league on a bye, out or best ball: the send is a counted skip, never a lint error (design-qa, PR #241).
          const settledOnly = [...roles].every((r) => r === "bye" || r === "eliminated" || r === "lost_r1");
          check(`${sc.name}: Game Day skips cleanly exactly when no league has a lineup to set`, nothingToSet(panel) === settledOnly, `${panel.leagues.length} read, ${panel.skipped.length} skipped`);
          if (settledOnly) {
            check(`${sc.name}: nothing-to-set preview never blames Sleeper`, !/did not return/.test(`${email.subject} ${email.text}`), email.subject);
            if (roles.has("bye")) check(`${sc.name}: nothing-to-set preview names the next game week of each bye`, /your round 2 game is week \d+/.test(email.text));
          }
        }
        if (!panel.leagues.length) check(`${sc.name}: footer does not repeat the body's league list`, !/Not in this email/.test(email.text));
        dumpRender(`${sc.name}-gameday`, email.html, `${email.subject}\n\n${email.text}`);
        if (!nothingToSet(panel)) check(`${sc.name}: game day email passes its own send lint`, email.lint.length === 0, email.lint.join(" | "));

        // Best ball never gets a lineup call.
        const bestBall = snap.leagues.filter((l) => (l.league.settings as Record<string, unknown> | undefined)?.best_ball === 1).map((l) => l.league.league_id);
        check(`${sc.name}: best ball leagues get no lineup read`, !panel.leagues.some((l) => bestBall.includes(l.leagueId)));

        // Nobody unavailable is ever recommended.
        const recommended = panel.leagues.flatMap((l) => [
          ...l.fixes.map((f) => f.replacement),
          ...l.swaps.map((s) => s.bench),
          ...l.matchups.map((m) => m.alt),
        ]).filter((p): p is NonNullable<typeof p> => !!p);
        const bad = recommended.filter((p) => (p.injury && CANT_PLAY.has(p.injury)) || p.bye || p.locked || p.offRoster || !p.kickoff);
        check(`${sc.name}: never recommends a player who is out, on bye, or already locked`, bad.length === 0, bad.map((p) => `${p.name} ${p.injury ?? ""}${p.bye ? " bye" : ""}${p.locked ? " locked" : ""}`).join(", "));

        // A rate built from a backup's fill-in games never drives a call once the starter is back (OR19).
        const thin = panel.leagues.flatMap((l) => l.swaps.map((x) => x.bench)).filter((p) => p.roleShift && (!p.ppg || p.ppg.games < 3));
        check(`${sc.name}: no swap rests on fill-in games for a returning starter`, thin.length === 0, thin.map((p) => `${p.name} (${p.roleShift!.lead})`).join(", "));
        if (effect.returning) {
          // Emmett Johnson's early games came while Kenneth Walker III was out. By the Dec 12 snapshot he has
          // played 9 games beside Walker (3 of 12 were fill-in games), so he may be recommended, but only on the
          // games Walker played: his rate drops the fill-in games and still has at least 3 games (OR19).
          // A held early call ("keep Dowdle in over Johnson") names the fallback without recommending him.
          const recs = panel.leagues.flatMap((l) => [...l.fixes.filter((f) => !(f.earlyCall && !f.earlyCall.start)).map((f) => f.replacement), ...l.swaps.map((x) => x.bench), ...l.matchups.map((m) => m.alt)]);
          const ej = recs.filter((p) => p?.name === "Emmett Johnson");
          check(`${sc.name}: Emmett Johnson is never recommended on fill-in games once Walker is back`, ej.every((p) => !!p?.roleShift && !!p.ppg && p.ppg.games === p.roleShift.gamesAll - p.roleShift.fillInGames && p.ppg.games >= 3), ej.map((p) => `${p!.ppg?.games ?? 0} games, roleShift ${p!.roleShift ? `${p!.roleShift.gamesAll}/${p!.roleShift.fillInGames}` : "none"}`).join("; "));
          check(`${sc.name}: no recommended player's rate counts a returning starter's missed games`, recs.every((p) => !p?.roleShift || (p.ppg?.games ?? 0) === p.roleShift.gamesAll - p.roleShift.fillInGames));
        }
        // No status roll call on any lineup surface (OR20).
        const recital = statusRecital(`${email.text} ${desk?.headline ?? ""} ${desk?.sub ?? ""}`);
        check(`${sc.name}: no injury-status roll call in the game day email or /home desk`, !recital, recital ?? "");

        // A starter who cannot play, before his kickoff, always gets a fix.
        if ((effect.injure && CANT_PLAY.has(effect.injure.status)) || effect.bye) {
          const id = (effect.injure ?? effect.bye)!.id;
          const l = panel.leagues.find((x) => x.leagueId === targetLeague.league_id);
          const fix = l?.fixes.find((f) => f.starter?.id === id && (f.kind === "cant_play" || f.kind === "bye"));
          check(`${sc.name}: ${targetName} (${effect.injure?.status ?? "bye"}) gets a fix in ${targetLeague.name}`, !!fix);
          check(`${sc.name}: ${targetLeague.name} lineup is not called already optimal`, !!l && !/^Already optimal/.test(lineupVerdict(l)), l ? lineupVerdict(l) : "no league");
          check(`${sc.name}: headline counts the fix`, !!desk && !/^No decisions/.test(desk.headline), desk?.headline);
        }

        // Lock times never in the past.
        const pastLocks = panel.leagues.flatMap((l) => [...l.fixes.map((f) => f.lock), ...l.swaps.map((s) => s.lock)]).filter((d): d is Date => !!d && d.getTime() <= now.getTime());
        check(`${sc.name}: no move locks before now`, pastLocks.length === 0, pastLocks.map((d) => d.toISOString()).join(", "));

        if (desk) {
          // Headline vs body: never "no decisions" next to a pending check, never a count that disagrees with the leagues.
          const leagueChanges = panel.leagues.reduce((n, l) => {
            const m = lineupVerdict(l).match(/^Make (\d+) changes?/);
            return n + (m ? Number(m[1]) : 0);
          }, 0);
          const headCount = /^No decisions/.test(desk.headline) ? 0 : Number(desk.headline.match(/^(\d+) decisions? today/)?.[1] ?? NaN);
          const pendingCheck = /\b\d+ to check\b/.test(desk.sub) || panel.leagues.some((l) => /^No change yet/.test(lineupVerdict(l)));
          const headId = `${sc.name}: headline does not say no decisions next to a pending check`;
          if (sc.name === "questionable_only" || pendingCheck) check(headId, !(headCount === 0 && pendingCheck), `${desk.headline} / ${desk.sub}`);
          check(`${sc.name}: headline decision count matches the leagues' changes`, Number.isNaN(headCount) || headCount >= leagueChanges, `headline ${headCount}, leagues ${leagueChanges}: ${desk.headline}`);
          check(`${sc.name}: headline does not say "no changes" while a league has a change`, !(leagueChanges > 0 && /\bno changes\b/i.test(desk.headline)), desk.headline);
          const missed = panel.leagues.filter((l) => (l.missedSlots ?? []).length > 0).map((l) => l.leagueName);
          if (missed.length) check(`${sc.name}: headline does not call every lineup set while a slot is empty`, !(missed.length && /every lineup is (set|already your best)/.test(desk.headline)), `${desk.headline} / empty: ${missed.join(", ")}`);
          // Once every starter everywhere has kicked off, nothing is left to do.
          const allLocked = panel.leagues.every((l) => l.allKickedOff);
          if (allLocked) {
            check(`${sc.name}: once every lineup is locked, no action button asks to fix or check`, !desk.actions.some((a) => a.verb !== "Open"), desk.actions.map((a) => `${a.verb} ${a.leagueName}`).join(", "));
            check(`${sc.name}: once every lineup is locked, the headline does not ask for inactives checks`, !/inactives/i.test(desk.headline), desk.headline);
          }
          // The action box's first move is the headline's first move (live week 16, 2026-11-29: headline said
          // the Finders Keepers swap first, the box said "First, fix the empty K in 777.").
          const box = agreeLine(panel.leagues);
          // #243: one ordering rule. The headline names the same first move (full names, or surnames when it would run
          // past 3 phone lines) and the box lists it first.
          const hm = headlineMove(panel);
          if (hm) {
            check(`${sc.name}: action box starts with the headline's move`, (panelHeadline(panel).includes(hm.clause) || panelHeadline(panel).includes(hm.short)) && (box.startsWith(`First, ${hm.clause}`) || box.toLowerCase().includes(` 1. ${hm.clause}`.toLowerCase())), `${panelHeadline(panel)} || ${box}`);
          }
          // #243: the headline is the count plus the first move, at most 3 lines at 390 px; no bare "Then 1 in 777.".
          check(`${sc.name}: headline fits 3 phone lines`, fitsHeadline(desk.headline), `${[...desk.headline].length}: ${desk.headline}`);
          check(`${sc.name}: headline never lists other leagues without their moves`, !/\bThen \d+ (?:in|more)\b/.test(desk.headline), desk.headline);
          // #243: every Strategist fallback names the starter it replaces.
          const stratText = email.text.split("\n").join(" ");
          check(`${sc.name}: every Strategist fallback names the starter it replaces`, !/If (?:one|he) sits, the move is/.test(stratText), stratText.match(/If (?:one|he) sits[^.]*\./)?.[0]);
          // #239 / #243: a slot too late to fill is stated in the headline or on the Strategist card, never hidden.
          if (missed.length) check(`${sc.name}: a too-late empty slot is named`, missed.every((n) => `${desk.headline} ${stratText}`.includes(`${n} plays without`)), missed.join(", "));
          // design-qa on #244: a list always names every move, and "by lock time" means lock times never go backwards.
          check(`${sc.name}: order box never points at a list it does not show`, !/in the order above/.test(box), box);
          if (/^In this order, by lock time[.;]/.test(box)) {
            // A clock with no weekday is on the send day (the email prints the weekday only for another day),
            // so a Thursday send's "by 7:15 PM CT" is Thursday, not Sunday (#485 item 3).
            const sendDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(now);
            const mins = [...box.matchAll(/ \d+\. [^]*?by (?:(Sun|Mon|Thu|Fri|Sat) )?(\d+):(\d+) (AM|PM) CT/g)].map((m) => ({ Thu: 0, Fri: 1, Sat: 2, Sun: 3, Mon: 4 } as Record<string, number>)[m[1] ?? sendDay] * 1440 + ((Number(m[2]) % 12) + (m[4] === "PM" ? 12 : 0)) * 60 + Number(m[3]));
            check(`${sc.name}: "by lock time" list is in lock-time order`, mins.every((x, i) => i === 0 || mins[i - 1] <= x), box);
          }
          // design-qa on #244 round 2: every league card's moves open with a verb (no "evan McPherson"), every
          // numbered move has a clock, one name for a no-fit fix, and the stakes line names its league.
          const cards = email.text.split("\n").filter((x) => /^\s*Lineup: /.test(x));
          // Every move on the card, not just the first: "Make N changes: a. Then b, c and d." (design-qa on #244 round 3).
          const VERB = /^(?:put|start|replace|fill) /;
          const cardMoves = cards.flatMap((x) => {
            const m = x.match(/Make \d+ changes?: (.*)$/);
            if (!m) return [];
            const [first, then] = m[1].split(/\. Then /);
            const firstMove = first.split(/\. (?=[A-Z])/)[0];
            const rest = then ? then.split(/\. (?=[A-Z])/)[0].replace(/\.$/, "").split(/, | and (?=[a-z]+ )/) : [];
            return [firstMove, ...rest].map((t) => t.trim());
          });
          const badCard = cardMoves.filter((t) => !VERB.test(t));
          check(`${sc.name}: every move on every Lineup: line opens with a verb`, badCard.length === 0, badCard.join(" | "));
          const lowered = [panelHeadline(panel), box, ...cards].filter((x) => /(?:First[,:]|Then|today:|changes?:|,| and) [a-z]+ [A-Z][a-z]+ (?:can't|is|has)\b/.test(x));
          check(`${sc.name}: no lowercased player name in the headline, box or any Lineup: line`, lowered.length === 0, lowered.join(" | "));
          // Moneyballer swap lines lead with the move and its clock, like the matchup lines.
          const mb = email.text.split("\n").filter((x) => /rate is the higher one/.test(x));
          check(`${sc.name}: Moneyballer swap lines lead with a verb and a clock`, mb.every((x) => /^\s*In .+?, start .+? by (?:(?:Sun|Mon|Thu|Sat) )?\d+:\d+ (?:AM|PM) CT\./.test(x)), mb.join(" | "));
          const steps = box.split(/ \d+\. (?=[A-Z])/).slice(1).map((t) => t.replace(/ Check the inactives[^]*$/, ""));
          const unclocked = steps.filter((t) => !/ by (?:(?:Sun|Mon|Thu|Sat) )?\d+:\d+ (?:AM|PM) CT/.test(t));
          check(`${sc.name}: every numbered move has a clock`, unclocked.length === 0, unclocked.join(" | "));
          // Ties in lock time break by stakes: no placement-game move ahead of a title or elimination move at the same time.
          const rankOf = (name: string) => { const g = panel.leagues.find((l) => l.leagueName === name)?.game?.playoff; return g ? (g.kind === "alive" ? (g.final ? 3 : 2) : 1) : 0; };
          const stepLeague = (t: string) => panel.leagues.map((l) => l.leagueName).filter((n) => t.includes(` in ${n}`)).sort((a, b) => b.length - a.length)[0] ?? "";
          const stepTime = (t: string) => t.match(/ by ((?:(?:Sun|Mon|Thu|Sat) )?\d+:\d+ (?:AM|PM)) CT/)?.[1] ?? "";
          const tieBad = steps.filter((t, i) => i > 0 && !!stepTime(t) && stepTime(t) === stepTime(steps[i - 1]) && rankOf(stepLeague(t)) > rankOf(stepLeague(steps[i - 1])));
          check(`${sc.name}: same-time moves list the higher-stakes playoff game first`, tieBad.length === 0, `${tieBad.join(" | ")} || ${box}`);
          // The lineup part names a no-fit fix as a free agent; "Waivers" is its own part (option A, 2026-12-05).
          check(`${sc.name}: a no-fit fix is a free agent everywhere, never a waiver pickup`, !/waiver/i.test(email.text.split(/\n2\. WAIVERS/)[0]));
          check(`${sc.name}: "That is your big game" never follows a list of other leagues`, !/Then [^.]*\. That is your big game/.test(panelHeadline(panel)), panelHeadline(panel));
          // A keep-in claim never says "outscores" with numbers that show the opposite (live week 16:
          // "Woody Marks outscores him this season (7.8 points a game to his 8.2)").
          const outs = [...email.text.matchAll(/outscores him this season \(([\d.]+) points a game to his ([\d.]+)\)/g)].filter((m) => Number(m[1]) < Number(m[2]));
          check(`${sc.name}: no lowercased player name in the headline or order box`, !/(?:First[,:]|Then|today:) [a-z]+ [A-Z][a-z]+ (?:can't|is|has)\b/.test(`${panelHeadline(panel)} ${box}`), `${panelHeadline(panel)} || ${box}`);
          check(`${sc.name}: "outscores" never prints a smaller average first`, outs.length === 0, outs.map((m) => m[0]).join(" | "));
          // Lineup buttons open the league they name.
          const wrong = desk.actions.filter((a) => leagueIdOfLineupHref(lineupPagePath(a.leagueId, USERNAME)) !== a.leagueId || !panel.leagues.some((l) => l.leagueId === a.leagueId && l.leagueName === a.leagueName));
          check(`${sc.name}: every lineup button opens the league it names`, wrong.length === 0, wrong.map((a) => a.leagueName).join(", "));
          // Names in the headline's move must be available.
          const named = [...desk.headline.matchAll(/\b(?:put|start) ([A-Z][\w.'-]+(?: [A-Z][\w.'-]+)+)/g)].map((m) => m[1]);
          const hurtNamed = named.filter((n) => {
            const id = Object.keys(snap.players).find((k) => (snap.players[k] as Record<string, unknown>).full_name === n);
            const s = id ? status(id) : null;
            return !!s && CANT_PLAY.has(s);
          });
          check(`${sc.name}: headline never tells you to start someone who cannot play`, hurtNamed.length === 0, hurtNamed.join(", "));
          for (const re of BANNED_COPY) check(`${sc.name}: lineup copy is free of "${re.source}"`, !re.test(`${desk.headline} ${desk.sub} ${email.text}`));
        }
      }

      if (sc.brief) {
        mute();
        quiet.log.call(console, "  (building brief leagues)");
        console.log = () => {};
        const { leagues, resultsWeek } = await buildBriefLeagues({
          username: USERNAME, season: ns.season, nflWeek: wk, seasonType: ns.season_type, logTag: "scenario", now, withCharacter: true,
        });
        console.log = quiet.log;
        unmute();
        // Out-of-race stakes (OR38, #833 slice 3, flag league_goal_control on): the three draft-rule states for a team out of
        // the race, read from the same brief build. Rule results are SYNTHETIC (no draft-order history on main yet).
        if (sc.name === "playoffs_all_out" || sc.name === "tuesday_results") {
          const stakeRules = {
            out_of_race_reverse_record: { rule: "reverse_record", basis: "detected", season: String(Number(ns.season) - 1) },
            out_of_race_max_points: { rule: "max_points", basis: "detected", season: String(Number(ns.season) - 1) },
            out_of_race_toilet_bowl_winner: { rule: "toilet_bowl", basis: "detected", season: String(Number(ns.season) - 1), toilet_bowl_order: "winner_first" },
          } as const;
          for (const [row, rule] of Object.entries(stakeRules)) {
            mute();
            console.log = () => {};
            const on = await buildBriefLeagues({ username: USERNAME, season: ns.season, nflWeek: wk, seasonType: ns.season_type, logTag: "scenario", now, withCharacter: true, stakes: { enabled: true, ruleOf: async () => rule } });
            console.log = quiet.log;
            unmute();
            for (const l of on.leagues) {
              const st = l.stakes;
              if (!st) continue;
              const carries = l.kind === "dynasty" || l.kind === "keeper";
              if (st.inRace) {
                check(`${sc.name} ${row}: ${l.leagueName} in the race has title stakes and no line`, st.stakes === "title" && st.line === null && st.cutBasis === "this_week");
                continue;
              }
              check(`${sc.name} ${row}: ${l.leagueName} (${l.kind}) out of the race has a stakes line, never "counts for nothing"`, !!st.line && !/counts for nothing/.test(st.line), st.line ?? "none");
              if (!carries) check(`${sc.name} ${row}: ${l.leagueName} (${l.kind}) says nothing about a pick`, !/1st|rookie/.test(st.line ?? ""), st.line ?? "");
              else if (st.pickDirection === "loss_helps") check(`${sc.name} ${row}: ${l.leagueName} a loss helps: sit_for_pick, the drop is judged on next season`, st.lineup === "sit_for_pick" && st.cutBasis === "next_season");
              else if (row === "out_of_race_max_points" && st.ruleBasis) check(`${sc.name} ${row}: ${l.leagueName} max points: the lineup moves nothing`, st.lineup === "no_change_needed" && st.pickDirection === "neutral");
              else if (row === "out_of_race_toilet_bowl_winner" && st.pickDirection === "win_helps") check(`${sc.name} ${row}: ${l.leagueName} winner picks first: a win helps, best lineup`, st.lineup === "best" && st.cutBasis === "this_week");
            }
          }
        }
        if (effect.failLeague) {
          const name = snap.leagues.find((l) => l.league.league_id === effect.failLeague)!.league.name.trim();
          const l = leagues.find((x) => x.leagueId === effect.failLeague);
          check(`${sc.name}: brief keeps the failed league with a reason, never drops it`, !!l && !!l.note, l ? String(l.note) : `${name} missing`);
        }
        if (effect.playoffs) {
          const notes = leagues.map((l) => l.note ?? "").join(" | ");
          check(`${sc.name}: brief says where each team stands in the bracket, not an engine note`, !/No read this week|not simulated/i.test(notes), notes.slice(0, 200));
          for (const [lid, pc] of Object.entries(effect.playoffs)) {
            const l = leagues.find((x) => x.leagueId === lid);
            check(`${sc.name}: ${pc.role} bracket line in ${l?.leagueName}`, !!l?.playoff && pc.line.test(l.playoff.line), l?.playoff?.line ?? "no playoff line");
            // #644: a team in the title race gets its path (seed, bye or opponent, game and title chances) from the one DeskPlayoff, on the plan card hold too.
            if (pc.role === "alive" || pc.role === "bye") {
              const { playoffPath } = await import("../src/lib/strategy/verdict/playoff-path");
              const { fmtPct } = await import("../src/lib/email/trade-desk/league-week");
              const path = playoffPath(l?.playoff);
              const o = l?.playoff?.odds;
              check(`${sc.name}: ${pc.role} has a seed in ${l?.leagueName}`, typeof l?.playoff?.seed === "number", String(l?.playoff?.seed));
              check(`${sc.name}: ${pc.role} path line in ${l?.leagueName}`, !!path && /^Seed \d+, /.test(path.line), path?.line ?? "no path");
              if (o?.alive) check(`${sc.name}: ${pc.role} path prints the loader's title chance in ${l?.leagueName}`, !!path?.line.includes(`${fmtPct(o.title_pct)} to win the title`), path?.line ?? "");
              if (pc.role === "alive") check(`${sc.name}: alive path names the opponent in ${l?.leagueName}`, !!l?.playoff?.opponent && !!path?.line.includes(l.playoff.opponent), path?.line ?? "");
              if (pc.role === "bye") check(`${sc.name}: bye path says bye and has no game chance in ${l?.leagueName}`, !!path && path.bye && path.gamePct == null && /bye/i.test(path.line), path?.line ?? "");
            }
            if (pc.result) {
              const r = l?.playoff?.result;
              const t = r ? `${r.won == null ? "T" : r.won ? "W" : "L"} ${r.my.toFixed(1)}-${r.opp.toFixed(1)} in ${r.game}${r.outcome ? `, ${r.outcome}` : ""}` : "no result";
              check(`${sc.name}: ${pc.role} result in ${l?.leagueName}`, pc.result.test(t), t);
            }
          }
        }
        // Playoff-phase parity (#780): the league page (season strip, plan card or season plan)
        // and Coach read the same bracket state the brief prints, with no regular-season wording.
        // #719, #770 and #773 escaped on exactly these two surfaces. Same builders the page and
        // the Coach route call; results collect across scenarios into the checks after the loop.
        if (effect.playoffs) {
          for (const [lid, pc] of Object.entries(effect.playoffs)) {
            const l = leagues.find((x) => x.leagueId === lid);
            if (!l) continue;
            const name = l.leagueName;
            const where = `${sc.name} / ${name} (${pc.role})`;
            const strip = renderToStaticMarkup(SeasonStrip({ week: wk, standing: null, totalTeams: teamsIn(lid), verdict: l.verdict ?? null, playoff: l.playoff ?? null, planHref: "#plan" }) ?? React.createElement("i")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
            const oneSeason = isOneSeasonKind(l.kind);
            const planText = oneSeason
              ? JSON.stringify(buildSeasonPlan(l, { claim: null, hold: seasonPlanHold(l), rankedOut: null }))
              : l.plan
                ? JSON.stringify(planCardFor(l, l.plan, ns.season_start_date ?? null, null, false, { now }))
                : "";
            const pageText = `${strip} ${planText}`;
            if (oneSeason && process.env.SCENARIO_OUT) {
              const card = buildSeasonPlan(l, { claim: null, hold: seasonPlanHold(l), rankedOut: null });
              dumpRender(`${sc.name}-seasonplan-${lid}`, renderToStaticMarkup(SeasonPlanCardView({ card, leagueName: name, kind: l.kind === "best_ball" ? "best_ball" : "redraft" })), `${card.means}`);
            }
            const kind = l.playoff?.status.kind ?? null;
            const path = playoffPath(l.playoff);
            const out = outOfTitleRace(l.playoff);
            parityRan.add(sc.name);
            // The strip names the same bracket class the brief does.
            if (pc.role === "alive") parity("league page strip names the bracket opponent for a team with a title game", !!l.playoff?.opponent && strip.includes(l.playoff.opponent) && /This round/.test(strip), `${where}: ${strip.slice(0, 160)}`);
            if (pc.role === "bye") parity("league page strip says bye for a team on a bye", !!path?.bye && /Bracket/.test(strip) && /bye/i.test(strip), `${where}: ${strip.slice(0, 160)}`);
            if (kind === "eliminated" || kind === "consolation") parity("league page strip reads the brief's line for a team out of the title race", !!out && strip.includes("Title race") && strip.includes(out.value), `${where}: ${strip.slice(0, 160)}`);
            parity("league page strip prints no regular-season playoff odds in a bracket week", !/\bPlayoffs\b/.test(strip), `${where}: ${strip.slice(0, 160)}`);
            // No regular-season wording on a bracket week.
            // A bye or an eliminated team has no game this week (a bracket not posted yet is unknown, so not checked).
            const noGame = !!path?.bye || kind === "eliminated" || kind === "champion";
            const seasonWords = /playoff chances? (fell|rose|moved)|moves your playoff chance/i;
            const gameWords = /this week's lever|the bracket is this week's test|email sets your lineup/i;
            parity("league page carries no regular-season odds wording in a bracket week", !seasonWords.test(pageText), `${where}: ${pageText.match(seasonWords)?.[0]}`);
            if (noGame) parity("a team with no game this week is never told this week's lineup or bracket game is the lever", !gameWords.test(pageText), `${where}: ${pageText.match(gameWords)?.[0]}`);
            parity('no plan sentence reads "you have the tied for"', !/you have the tied for/i.test(planText), where);
            // Coach: same bracket fact, no season odds, no career aging card in a one-season league.
            if (coachScenarios.has(sc.name)) {
              mute();
              const built = await buildCoachPrompt({ leagueId: lid, username: USERNAME, message: "What should I do this week?", activePlays: [], companionBeat: null, userId: "anonymous-dev" }).catch((e: Error) => ({ ok: false as const, status: 500, error: e.message }));
              unmute();
              if (!built.ok) {
                parity("Coach prompt builds in every bracket week", false, `${where}: ${built.error}`);
                continue;
              }
              const payload = built.contextPayload as Record<string, unknown> & { inflections?: Array<{ resolutions: Array<{ window: string }> }> };
              const ctx = JSON.stringify(payload);
              const stateWeek = Number(ctx.match(/"league_state":\{[^}]*?"week":(\d+)/)?.[1] ?? NaN);
              parity("Coach league_state is the bracket week", stateWeek === wk, `${where}: ${stateWeek} vs ${wk}`);
              parity("Coach carries no regular-season playoff odds in a bracket week", !/"playoff_pct"/.test(ctx), where);
              parity("Coach carries no regular-season odds wording in a bracket week", !seasonWords.test(ctx), `${where}: ${ctx.match(seasonWords)?.[0]}`);
              // #324 Coach slice: Coach has no bracket field today, so it cannot say what the brief says.
              parity("Coach carries the brief's bracket state (status and title odds)", /"bracket"\s*:\s*\{/.test(ctx) && (kind == null || ctx.includes(`"${kind}"`)), where);
              if (oneSeason) {
                const aging = (payload.inflections ?? []).flatMap((c) => c.resolutions.map((r) => r.window)).filter((w) => w.startsWith("aging_cliff_"));
                parity("a one-season league gets no career aging card in Coach (page shares the builder)", aging.length === 0, `${where}: ${aging.length} aging cards`);
              }
            }
          }
        }
        if (effect.expectResultsWeek != null) {
          if (sc.name === "tuesday_abandoned_roster") {
            const zero = new Set<string>();
            for (const l of snap.leagues) {
              const prev = new Set(((l.matchups[String(effect.expectResultsWeek - 1)] as Array<Record<string, unknown>>) ?? []).filter((r) => r.points === 0).map((r) => r.roster_id));
              for (const r of (l.matchups[String(effect.expectResultsWeek)] as Array<Record<string, unknown>>) ?? []) if (r.points === 0 && prev.has(r.roster_id)) zero.add(`${l.league.league_id}:${r.roster_id}`);
            }
            check(`${sc.name}: the fixture has inactive managers to test`, zero.size > 0, `${zero.size}`);
            const named = leagues.flatMap((l) => (l.week?.shifts ?? []).filter((x) => x.action && zero.has(`${l.leagueId}:${x.roster_id}`)).map((x) => `${x.manager}: ${x.action}`));
            check(`${sc.name}: a manager who set no lineup is never named as a trade partner`, named.length === 0, named.slice(0, 2).join(" | "));
            const buyers = leagues.flatMap((l) => (l.verdict?.candidates ?? []).flatMap((c) => c.buyers.filter((b) => zero.has(`${l.leagueId}:${b.roster_id}`)).map((b) => b.label)));
            check(`${sc.name}: a manager who set no lineup is never a buyer`, buyers.length === 0, buyers.join(", "));
          }
          check(`${sc.name}: week ${effect.expectResultsWeek} counts as final on Tuesday`, resultsWeek === effect.expectResultsWeek, `resultsWeek ${resultsWeek}`);
        }
        // A contending seller is never told to sell a starter to a team it is
        // racing for the title (#274: The Final Countdown, 13.6% and 4th, was
        // pointed at the 38.6%, 21.9% and 17.9% teams ahead of it).
        let contendingSellers = 0;
        const armedRivals: string[] = [];
        for (const l of leagues) {
          const v = l.verdict;
          if (!v || v.candidates.length === 0) continue;
          const odds = Object.values(v.league_odds);
          if (!isContending(v.odds.title_pct, odds.length)) continue;
          contendingSellers++;
          const rivals = titleRivalIds({ sellerRosterId: v.roster_id, sellerTitlePct: v.odds.title_pct, teams: odds.length, others: odds });
          for (const c of v.candidates) for (const b of c.buyers) if (rivals.has(b.roster_id)) armedRivals.push(`${l.leagueName}: ${c.player.name} to ${b.label}`);
        }
        if (sc.name === "sunday_send") check(`${sc.name}: the fixture has a contending seller with sell candidates`, contendingSellers > 0, `${contendingSellers}`);
        check(`${sc.name}: a contending seller is never told to sell to its title rival`, armedRivals.length === 0, armedRivals.slice(0, 3).join(" | "));
        // A team still in this season's title race (odds at or above an average
        // team's share, or alive / on a bye / champion in the bracket) never wears
        // a tank, rebuilder or teardown label (design-qa on #412: the label went
        // back to "Tank" for a 9-3 team once the bracket started).
        const NOT_CONTENDING_LABELS = new Set(["tank", "rebuilder", "teardown"]);
        const mislabeled: string[] = [];
        let racingLabeled = 0;
        for (const l of leagues) {
          const cat = l.character?.posture?.category;
          if (!cat) continue;
          const v = l.verdict;
          // One rule for both halves of the season (#615): in the bracket an
          // alive team races only when its bracket title odds clear the same line.
          const racing = v
            ? isContending(v.odds.title_pct, Object.values(v.league_odds).length)
            : !!l.playoff && seasonContending(postureSeason({ verdict: null, teams: teamsIn(l.leagueId), bracket: l.playoff.status, bracketTitlePct: l.playoff.odds?.title_pct ?? null }));
          if (!racing) continue;
          racingLabeled++;
          if (NOT_CONTENDING_LABELS.has(cat)) mislabeled.push(`${l.leagueName}: ${cat}`);
        }
        if (sc.name === "playoffs_week15") check(`${sc.name}: the fixture has a labeled team still in the bracket`, racingLabeled > 0, `${racingLabeled}`);
        check(`${sc.name}: a team in the title race is never labeled tank / rebuilder / teardown`, mislabeled.length === 0, mislabeled.join(" | "));
        // The other direction (#258): a team out of the race (printed playoff
        // odds under 2%, or out of the title bracket) is never read as
        // mid-pack or better now. Vic, 12 Man. (0-12): "mid-pack now and later".
        const outReads: string[] = [];
        const outMisread: string[] = [];
        for (const l of leagues) {
          const p = l.character?.posture;
          if (!p) continue;
          const v = l.verdict;
          const out = v ? printedPct(v.odds.playoff_pct) < 0.02 : !!l.playoff && ["eliminated", "consolation"].includes(l.playoff.status.kind);
          if (!out) continue;
          outReads.push(`${l.leagueName}: ${p.headline}`);
          if (/(mid-pack|near the top) now|contender that keeps its picks|the title push is/.test(p.headline)) outMisread.push(`${l.leagueName}: ${p.headline}`);
        }
        if (process.env.SCENARIO_VERBOSE) console.log(`    out of the race (${sc.name}): ${outReads.join(" | ") || "none"}`);
        check(`${sc.name}: a team out of the race is never read as mid-pack or better now`, outMisread.length === 0, outMisread.join(" | "));
        const model = buildTradeDeskModel({ ownerName: "izzy", tier: "pro", resultsWeek, leagues, seasonStartDate: ns.season_start_date, now });
        const { items, digest } = buildDecisionItems({ model, season: ns.season });
        const tiles = leagues.flatMap((l) => {
          const t = l.character ? teamTile(l.leagueId, l.leagueName, l.character) : null;
          return t ? [t] : [];
        });
        const html = renderToStaticMarkup(
          DecisionHome({
            digest, items, focusId: null, lineups: null, teams: tiles,
            hrefs: {
              offer: (t) => `/leagues/${t.league_id}/trade`, coach: (t) => `/leagues/${t.league_id}/coach`,
              lineup: (id) => lineupPagePath(id, USERNAME), league: (id) => `/leagues/${id}`,
              item: (i) => `/home?item=${encodeURIComponent(i.id)}`, allLeagues: "/leagues",
            },
          }),
        );
        const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
        for (const re of BANNED_COPY) check(`/home copy is free of "${re.source}"`, !re.test(text));

        // Weekly brief at the same clock: passes its own lint, and every item link lands on an item /home shows.
        const brief = composeWeeklyBrief({
          ownerName: "izzy", sleeperUsername: USERNAME, tier: "pro", leagues, resultsWeek, nflWeek: wk,
          seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
          unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
        });
        dumpRender(`${sc.name}-brief`, brief.html, `${brief.subject}\n\n${brief.text}`);
        check(`${sc.name}: weekly brief passes its own send lint`, brief.lint.length === 0, brief.lint.slice(0, 3).join(" | "));
        // design-qa #317 round 2, in every scenario (playoff weeks included): Sunday not Saturday, a 3-column
        // hindsight table on phones, the lineup button named for where it goes, and no model 'we' in the look-back.
        check(`${sc.name}: look-back never points at the Friday notice or the old Sunday send`, !/Friday's game-day|Sunday's game-day/.test(brief.text));
        if (brief.html.includes("Lineups in hindsight")) {
          const hh = brief.html.slice(brief.html.indexOf("Lineups in hindsight"));
          const hr = hh.slice(hh.indexOf("<table"), hh.indexOf("</tr>"));
          check(`${sc.name}: hindsight table is 2 short columns, swap full width`, (hr.match(/<td/g) ?? []).length === 2 && /colspan="2"/.test(hh));
          check(`${sc.name}: lineup button says where it goes`, brief.html.includes("Set this week's lineups"));
        }
        const lbText = brief.text.includes("CHECKED") ? brief.text.slice(brief.text.indexOf("CHECKED"), brief.text.includes("WORTH CLAIMING") ? brief.text.indexOf("WORTH CLAIMING") : undefined) : "";
        check(`${sc.name}: look-back copy never says 'we' for the model`, !/\b(we|We|us|our|ours)\b/.test(lbText), (lbText.match(/[^.]*\b(we|We|us|our|ours)\b[^.]*/) ?? [""])[0]);
        if (effect.playoffs) {
          // The RENDERED brief, not just the data (design-qa, PR #241).
          const enc = (t: string) => t.replace(/&/g, "&amp;").replace(/'/g, "&#39;");
          const rowLine = (l: (typeof leagues)[number]) => {
            const k = l.playoff!.status.kind;
            return k === "unknown" ? "Bracket not posted yet." : k === "eliminated" && l.playoff!.result ? l.playoff!.eliminated?.hold ?? null : l.playoff!.line;
          };
          for (const l0 of leagues) {
            if (!l0.playoff) continue;
            // The model adds the reopen date to an eliminated team's read (withReopenDate).
            const l = model.leagues.find((x) => x.leagueId === l0.leagueId) ?? l0;
            const want = rowLine(l);
            const row = brief.text.split("\n").find((x) => x.startsWith(`  ${l.leagueName} (`)) ?? "";
            check(`${sc.name}: rendered brief shows the bracket line for ${l.leagueName}`, want ? row.includes(want) && brief.html.includes(enc(want)) : /out of the playoffs\.$/.test(row), `${row} | want ${want}`);
          }
          // Eliminated (#265): dynasty and keeper name next season's sells or hold with the
          // date trades reopen; redraft says the season is over; nobody reads "nothing to set".
          // League goal control (#833): shown for a team out of the bracket, never for one in it, never signed out or on another roster.
          for (const l of model.leagues) {
            const k = l.playoff?.status.kind;
            const out = leagueOutOfRace(l);
            const outByBracket = k === "eliminated" || k === "consolation";
            check(`${sc.name}: ${l.leagueName} (${k ?? "no bracket"}) goal control ${outByBracket ? "shows" : "is judged on the plan, not the bracket"}`, !outByBracket || goalControlShown({ signedIn: true, viewingOwnRoster: true, outOfRace: out }));
            if (k === "alive" || k === "bye" || k === "champion") check(`${sc.name}: ${l.leagueName} (${k}) in the title race gets no goal control`, !goalControlShown({ signedIn: true, viewingOwnRoster: true, outOfRace: out }));
            check(`${sc.name}: ${l.leagueName} goal control hidden signed out and on another roster`, !goalControlShown({ signedIn: false, viewingOwnRoster: true, outOfRace: out }) && !goalControlShown({ signedIn: true, viewingOwnRoster: false, outOfRace: out }));
          }
          for (const l of model.leagues) {
            if (l.playoff?.status.kind !== "eliminated") continue;
            const line = l.playoff.line;
            check(`${sc.name}: eliminated ${l.leagueName} never reads "nothing to set"`, !/nothing to set/i.test(`${line} ${l.note ?? ""}`), line);
            if (l.kind === "dynasty" || l.kind === "keeper") {
              const e = l.playoff.eliminated;
              check(`${sc.name}: eliminated ${l.leagueName} (${l.kind}) says when trades reopen`, !!e && (e.tradesOpen || /when trades reopen \(about [A-Z][a-z]{2} [A-Z][a-z]{2} \d+\)/.test(line)), line);
              // A value loss carries its base (design-qa on #586): "about 4 of his 30 value points".
              if (e?.drops.length) check(`${sc.name}: eliminated ${l.leagueName} (${l.kind}) gives each loss its base`, (line.match(/\d+ of (his |[^ ]+(?: [^ ]+)?'s )\d+/g) ?? []).length === e.drops.length && /value points\./.test(line), line);
              check(`${sc.name}: eliminated ${l.leagueName} (${l.kind}) says the reopen date once`, (line.match(/when trades reopen/g) ?? []).length <= 1 && !/after the league's last game, about/.test(line), line);
              check(`${sc.name}: eliminated ${l.leagueName} (${l.kind}) names its sells or says why it holds`, /shop .+ (when|before|while)|hold the core/.test(line), line);
              for (const d of e?.drops ?? []) check(`${sc.name}: ${l.leagueName} sell ${d.name} is on the user's roster`, (l.myPlayerIds ?? []).includes(d.id), d.name);
            } else {
              check(`${sc.name}: eliminated ${l.leagueName} (${l.kind}) is season over, no move`, /Season over.*no move left/.test(line) && !/\bsell\b/i.test(line), line);
            }
            check(`${sc.name}: eliminated ${l.leagueName} brief row has no em dash`, !line.includes("\u2014"));
          }
          // Every team out (#265, design-qa on #586): the hero subline leads with the first offseason move when one exists.
          if (model.leagues.every((l) => !l.playoff || l.playoff.status.kind === "eliminated")) {
            const drops = model.leagues.flatMap((l) => l.playoff?.eliminated?.drops ?? []);
            const top = [...drops].sort((a, b) => b.lost - a.lost)[0];
            const head = heroSub(model);
            check(`${sc.name}: all-out hero names the first offseason move`, top ? head.startsWith(`First offseason move: shop ${top.name} in `) : !/First offseason move/.test(head), head);
          }
          // Each sentence once: the pending-bracket line and placement wording never repeat.
          const pendingHits = brief.text.split("Sleeper has not posted").length - 1;
          check(`${sc.name}: the bracket-not-posted sentence appears at most once`, pendingHits <= 1, `${pendingHits} times`);
          check(`${sc.name}: no row says the placement game twice`, !brief.text.split("\n").some((x) => /game next/.test(x) && /-place game this week/.test(x)), brief.text.split("\n").find((x) => /game next/.test(x)));
          // The headline matches the rows: never "no title games left" next to a bye, a live game or a bracket not posted.
          const kinds = new Set(leagues.map((l) => l.playoff?.status.kind));
          const inPlay = kinds.has("alive") || kinds.has("bye") || kinds.has("unknown");
          check(`${sc.name}: week headline never says no title games left while one may be`, !(inPlay && /no title games left/.test(brief.text)), brief.text.split("\n").find((x) => /no title games left/.test(x)));
          // Table order: in the race (alive, bye), then consolation, then pending, then out.
          const order: Record<string, number> = { alive: 0, bye: 1, consolation: 2, unknown: 3, champion: 4, eliminated: 5 };
          const rowsInOrder = brief.text.split("\n").map((x) => leagues.find((l) => x.startsWith(`  ${l.leagueName} (`))).filter((l): l is (typeof leagues)[number] => !!l?.playoff);
          const ranks = rowsInOrder.map((l) => (l.playoff!.status.final && l.playoff!.status.kind === "alive" ? -1 : order[l.playoff!.status.kind]));
          check(`${sc.name}: brief table lists the title race before consolation and out`, ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), rowsInOrder.map((l) => l.playoff!.status.kind).join(", "));
          // Playoff weeks lead with the bracket, and an empty trade column is dropped.
          const noTrades = !/WORTH TRYING \d/.test(brief.text);
          if (noTrades) {
            check(`${sc.name}: playoff brief headline leads with the bracket, not trades`, !/No trades worth trying/.test(brief.text), brief.text.split("\n")[3]);
            check(`${sc.name}: no empty Worth trying column`, !/>Worth trying</.test(brief.html));
          }
          // Follow-ups from design-qa 19/20: no claim of bracket games when none are listed, one name for placement games.
          const hasGame = leagues.some((l) => l.playoff?.status.kind === "alive" || l.playoff?.status.kind === "consolation");
          check(`${sc.name}: brief says "each bracket game" only when the table lists one`, /The table shows each bracket game/.test(brief.text) === hasGame);
          const third = leagues.filter((l) => l.playoff?.status.kind === "consolation").every((l) => l.playoff!.status.placement === 3) && kinds.has("consolation");
          if (third) check(`${sc.name}: third-place games are never called consolation games`, !/consolation game/i.test(brief.text), brief.text.split("\n").find((x) => /consolation game/i.test(x)));
          // The brief promises a Sunday email only when Sunday has a lineup to read.
          const sunday = leagues.some(hasGameDayRead);
          check(`${sc.name}: brief promises a game-day email only when one will come`, /Saturday's game-day email sets the lineups/.test(brief.text) === sunday, `game day reads: ${sunday}`);
          check(`${sc.name}: rendered brief shows no season odds in a playoff week`, !/playoffs [<>]?\d+%/i.test(brief.text), brief.text.match(/.{40}playoffs [<>]?\d+%.{10}/i)?.[0]);
          check(`${sc.name}: rendered brief names no trade partners in a playoff week`, !/Could (sell|buy|pay)/.test(brief.text));
          check(`${sc.name}: brief subject is not a 0-0 record`, !/: 0-0\b/.test(brief.subject), brief.subject);
          check(`${sc.name}: no "no result, no odds yet" after a played playoff round`, !/no result, no odds yet/.test(brief.text));
          // Your dynasty plans: present exactly when a dynasty or keeper team has a plan, every plan word is the canonical name, in every clock (trades closed, bracket weeks).
          const planned = leagues.filter((l) => (l.kind === "dynasty" || l.kind === "keeper") && l.plan);
          check(`${sc.name}: the dynasty plans appear only when a dynasty or keeper team has a plan`, /YOUR (DYNASTY )?PLANS/.test(brief.text) === (planned.length > 0) || (planned.length === 0 && /YOUR SEASON PLANS?/.test(brief.text)), `${planned.length} plans`);
          check(`${sc.name}: every plan in the brief is named by planName`, planned.every((l) => brief.text.includes(planName(l.plan!.category))), planned.map((l) => `${l.leagueName}:${l.plan!.category}`).join(", "));
          check(`${sc.name}: no plan section line carries a simulated number in a bracket week`, !planned.some((l) => l.playoff) || !/YOUR (?:DYNASTY )?PLANS[\s\S]*?%/.test(brief.text.split(/\n\n(?=[A-Z ]{12,}\n)/).find((b) => /^YOUR (DYNASTY )?PLANS/.test(b)) ?? ""));
          // A build line's top-3 share is a definition, not a simulated chance (team-build, 2026-12-05).
          check(`${sc.name}: brief footer cites the simulator only when a simulated number shows`, /simulated seasons|simulate the rest of each Sleeper bracket/.test(brief.text) === /\d+%/.test(brief.text.replace(/simulated seasons[^\n]*/g, "").replace(/simulate the rest of each Sleeper bracket[^\n]*/g, "").replace(/https?:\/\/\S+/g, "").replace(/[^\n]*of the top 15's value[^\n]*/g, "")), brief.text.split("\n").find((x) => /simulated seasons/.test(x)));
          for (const [lid, pc] of Object.entries(effect.playoffs)) {
            if (!pc.result) continue;
            const name = leagues.find((x) => x.leagueId === lid)?.leagueName ?? lid;
            const line = brief.text.split("\n").find((x) => x.startsWith(`  ${name} (`)) ?? "";
            check(`${sc.name}: rendered brief shows the playoff result for ${name}`, /\b[WL] 1[03]0\.0-1[03]0\.0 in /.test(line), line);
          }
        }
        // The builds map is not a decision item: /home renders it (#builds) whenever the model has builds.
        const homeIds = new Set([...items.map((i) => i.id), ...(model.builds ? ["builds"] : [])]);
        const linked = [...brief.html.matchAll(/\/home\?item=([^"&#]+)/g)].map((m) => decodeURIComponent(m[1]));
        const dead = linked.filter((id) => !homeIds.has(id));
        check(`${sc.name}: every brief item link opens an item /home shows`, dead.length === 0, `${dead.length} of ${linked.length}: ${dead.slice(0, 2).join(", ")}`);
        for (const re of BANNED_COPY) check(`weekly brief copy is free of "${re.source}"`, !re.test(brief.text));
        check(`${sc.name}: /home digest never says 0 decisions next to something to check`, !(/\b(0|No) decisions?\b/i.test(`${digest.headline} ${digest.subline}`) && /\bto check\b/i.test(`${digest.headline} ${digest.subline}`)), `${digest.headline} / ${digest.subline}`);

        // Trades: nothing past its trade-by time; never ask for a hurt player.
        const trades = items.filter((i) => i.kind === "trade") as Array<{ deadline: string | null; title: string; offer?: { receive: string[]; send: string[] } | null; league_name: string }>;
        const stale = trades.filter((t) => t.deadline && Date.parse(t.deadline) <= now.getTime());
        check(`${sc.name}: no trade card past its trade-by time`, stale.length === 0, stale.map((t) => t.title).join(" | "));
        const nameToId = new Map(Object.entries(snap.players).map(([id, p]) => [String((p as Record<string, unknown>).full_name), id]));
        const hurtAsk = trades.flatMap((t) => (t.offer?.receive ?? []).filter((n) => {
          const id = nameToId.get(n);
          const s = id ? status(id) : null;
          return !!s && CANT_PLAY.has(s);
        }));
        check(`${sc.name}: trade cards never ask for a player who cannot play`, hurtAsk.length === 0, hurtAsk.join(", "));

        // Injuries move the odds (the simulator credits only healthy starters).
        const odds = (lid: string) => {
          const l = leagues.find((x) => x.leagueId === lid);
          // Expected wins, not playoff odds: a 2-9 team sits at 0% either way, but its mean wins still move.
          return l?.verdict?.odds?.mean_wins ?? null;
        };
        if (sc.name === "sunday_send") for (const l of leagues) if (odds(l.leagueId) != null) baselineOdds.set(l.leagueId, odds(l.leagueId)!);
        if (effect.injure && CANT_PLAY.has(effect.injure.status)) {
          const before = baselineOdds.get(targetLeague.league_id);
          const after = odds(targetLeague.league_id);
          if (before != null && after != null) {
            check(`${sc.name}: expected wins drop when the best starter ${effect.injure.status === "IR" ? "goes on IR" : "is Out"}`, after < before, `${before} -> ${after}`);
          }
        }
      }
    } finally {
      unmute();
      console.log = quiet.log;
      await restorePlayers();
      restore();
    }
  }

  console.log(`\nplayoff-phase parity: league page and Coach (${[...parityRan].join(", ")})`);
  check("playoff-phase parity ran on the bracket scenarios", parityRan.size >= 4 && parityRuns.size > 0, `${parityRan.size} scenarios`);
  for (const [id, r] of parityRuns) check(`playoff weeks: ${id}`, r.bad.length === 0, `${r.bad.length} of ${r.n}: ${r.bad.slice(0, 3).join(" | ")}`);

  // A known-open check can stop running when a fresh capture no longer has the state
  // (no empty slot this week). That is a warning, not a pass: the fix PR still removes it.
  for (const id of Object.keys(KNOWN_OPEN)) {
    if (!seenKnown.has(id)) console.log(`  ! KNOWN_OPEN entry did not run this capture: ${id}`);
  }
  console.log(`\n${passed} passed, ${failed} failed, ${seenKnown.size} known open`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
