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

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

const USERNAME = "izzydabomb";
const GAMES_CSV = join(__dirname, "fixtures", "real-leagues", "nflverse-games-2026.csv");

/**
 * Invariant ids that fail on main today, with the open PR that fixes each.
 * Remove the entry in the PR that fixes it (this suite fails until you do).
 */
const KNOWN_OPEN: Record<string, string> = {
  "questionable_only: headline does not say no decisions next to a pending check": "#233",
  "after_early_games: headline does not say no decisions next to a pending check": "#233",
  '/home copy is free of "this season is the whole story"': "#227",
  "after_early_games: headline does not call every lineup set while a slot is empty": "#239",
  "sunday_night: headline does not call every lineup set while a slot is empty": "#239",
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

interface PlayoffCase {
  kind: "alive" | "bye" | "eliminated" | "consolation";
  opponent: number | null;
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
  const base = loadRealLeagueSnapshot(USERNAME, { allowStale: true });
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
  const { buildLineupDesk, lineupVerdict } = await import("../src/lib/email/game-day/panel");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { leagueIdOfLineupHref, lineupPagePath } = await import("../src/lib/email/game-day/links");
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { buildDecisionItems } = await import("../src/lib/decisions/items");
  const { DecisionHome } = await import("../src/components/home/decision-feed");
  const { teamTile } = await import("../src/lib/decisions/character");
  const { resolvePlayers } = await import("../src/lib/players/cache");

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

  const scenarios: Scenario[] = [
    { name: "saturday", now: SAT, lineups: true },
    { name: "sunday_send", now: SUN_SEND, lineups: true, brief: true },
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
    {
      // The first fantasy playoff Sunday: every regular week final, Sleeper on the playoff week.
      name: "playoffs_week15", now: iso(playoffSunday.getTime() - 2 * HOUR), lineups: true, brief: true,
      mutate: (snap) => {
        for (let w = ns.week; w < playoffWeek; w++) finalizeWeek(snap, w);
        (snap.nfl_state as { week: number }).week = playoffWeek;
        // Sleeper posts the brackets at the end of the regular season. Seed each league
        // so the user is, in turn: playing round 1, on a first-round bye, out, in the consolation bracket.
        const states: Record<string, PlayoffCase> = {};
        snap.leagues.forEach((l, i) => {
          const me = myRoster(snap, i);
          if (!me) return;
          const others = (l.rosters as Roster[]).map((r) => r.roster_id).filter((id) => id !== me.roster_id);
          const kind = (["alive", "bye", "eliminated", "consolation"] as const)[i % 4];
          const seeds = kind === "alive" ? [others[0], others[1], me.roster_id, ...others.slice(2, 5)]
            : kind === "bye" ? [me.roster_id, ...others.slice(0, 5)]
            : others.slice(0, 6);
          l.winners_bracket = [
            { r: 1, m: 1, t1: seeds[2], t2: seeds[5], w: null, l: null },
            { r: 1, m: 2, t1: seeds[3], t2: seeds[4], w: null, l: null },
            { r: 2, m: 3, t1: seeds[0], t2: null, t2_from: { w: 2 }, w: null, l: null },
            { r: 2, m: 4, t1: seeds[1], t2: null, t2_from: { w: 1 }, w: null, l: null },
            { r: 3, m: 5, t1: null, t2: null, p: 1, w: null, l: null },
          ];
          const out = others.slice(6);
          l.losers_bracket = kind === "consolation" && out.length ? [{ r: 1, m: 1, t1: me.roster_id, t2: out[0], w: null, l: null }] : [];
          states[l.league.league_id] = { kind: kind === "consolation" && !out.length ? "eliminated" : kind, opponent: kind === "alive" ? seeds[5] : kind === "consolation" && out.length ? out[0] : null };
        });
        return { playoffs: states };
      },
    },
    {
      // Sleeper fails for one league: it must be named as not read, never silently dropped.
      name: "one_league_fails", now: SUN_SEND, lineups: true, brief: true,
      mutate: () => ({ failLeague: base.leagues[0].league.league_id }),
    },
  ];

  const baselineOdds = new Map<string, number>();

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
            if (pc.kind === "alive" || pc.kind === "consolation") {
              check(`${sc.name}: ${pc.kind} team gets a lineup read (${name})`, !!read);
              const oppRoster = (lg.rosters as Roster[]).find((r) => r.roster_id === pc.opponent);
              const oppUser = (lg.users as Array<Record<string, unknown>>).find((u) => u.user_id === oppRoster?.owner_id);
              check(`${sc.name}: ${pc.kind} opponent comes from the bracket (${name})`, !!read?.game && !!oppUser && read.game.opponent.includes(String(oppUser.display_name)), `${read?.game?.opponent} vs ${String(oppUser?.display_name)}`);
              check(`${sc.name}: no regular-season playoff odds in a playoff game (${name})`, !read?.swing && read?.game?.playoff_now == null);
            } else {
              check(`${sc.name}: ${pc.kind} team gets no lineup call (${name})`, !read && panel.skipped.some((x) => x.leagueName === name));
            }
          }
          check(`${sc.name}: no copy says the regular season is over`, !/regular season is over/i.test(`${email.text} ${desk?.skipped ?? ""}`));
        }
        check(`${sc.name}: game day email passes its own send lint`, email.lint.length === 0, email.lint.join(" | "));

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
            const want = pc.kind === "alive" ? /^Playoffs, round 1 vs / : pc.kind === "bye" ? /^First-round bye/ : pc.kind === "consolation" ? /^Consolation game/ : /^Out of the playoffs/;
            check(`${sc.name}: ${pc.kind} note in ${l?.leagueName}`, !!l?.note && want.test(l.note), l?.note);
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
        check(`${sc.name}: weekly brief passes its own send lint`, brief.lint.length === 0, brief.lint.slice(0, 3).join(" | "));
        const homeIds = new Set(items.map((i) => i.id));
        const linked = [...brief.html.matchAll(/\/home\?item=([^"&]+)/g)].map((m) => decodeURIComponent(m[1]));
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
