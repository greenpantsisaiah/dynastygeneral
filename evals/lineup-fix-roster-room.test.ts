/**
 * #837: a lineup fix that adds a free agent on a full roster names the drop, or starts the bench fit.
 *
 * Found by the QA sweep (2026-12-18): Game Day, Europa (17 of 17 active spots), Saturday send clock:
 * "Replace Sione Vaki with free agent Samaje Perine (CIN RB, projected 10.6 points this week)." No drop
 * was named, so a manager reads "Replace" as "drop Vaki". The free agent for a lineup hole
 * (holeFill / freeAgentFor) never read roster room. Now the same canonicals as the brief's claim card
 * (rosterRoom, dropCandidates, compareDrops) decide the drop, and the OR16 value gate (the add must
 * outvalue the drop) decides between the free agent and the bench fit. One fix object feeds Game Day,
 * /home, the league page, /lineup and Coach `me.lineup_call`, so every surface is checked here.
 *
 * Part 1: one committed real-league capture per run (default: the pinned week-15 capture where the bug was
 * found; --snap=week14 has a real full-roster add with no bench fit; --snap=current), both send clocks.
 * Part 2: small fixtures for the branches the snapshots do not hit (a drop that clears the gate,
 * an open roster spot, a roster over the limit).
 *
 * Run: npm run test:lineup-roster-room [-- --snap=week14|current]
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot, loadRealLeagueSnapshot, loadRegularSeasonSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperLeague, SleeperLeagueUser, SleeperMatchup, SleeperPlayer, SleeperRoster } from "../src/lib/sleeper/schemas";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://snapshot.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "snapshot";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

async function main() {
  const P = await import("../src/lib/email/game-day/panel");
  const L = await import("../src/lib/email/game-day/lineup");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  const { activeRosterSpots } = await import("../src/lib/roster/roster-room");
  const csv = readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8");

  // ---------- Part 1: real-league snapshots ----------
  // One capture per process: the Sleeper client caches by URL, so two captures in one run would mix (run-evals
  // EXTRA_RUNS runs this file once per capture).
  const which = process.argv.find((a) => a.startsWith("--snap="))?.slice(7) ?? "week15";
  const snaps: Array<{ name: string; snap: RealLeagueSnapshot }> =
    which === "week14" ? [{ name: "week-14 pin (Dec 12)", snap: loadRegularSeasonSnapshot() }]
    : which === "current" ? [{ name: "current capture", snap: loadRealLeagueSnapshot("izzydabomb", { allowStale: true }) }]
    : [{ name: "week-15 pin (Dec 15)", snap: loadPlayoffWeekSnapshot() }];
  let fullRosterAdds = 0;
  for (const { name, snap } of snaps) {
    const ns = snap.nfl_state as { season: string; week: number };
    installSnapshotFetch(snap, { sleeperWeeks: true });
    const schedule = parseNflSchedule(csv, ns.season, ns.week);
    const sat = new Date(snap.captured_at);
    while (sat.getUTCDay() !== 6) sat.setUTCDate(sat.getUTCDate() + 1);
    sat.setUTCHours(16, 0, 0, 0);
    const sun = new Date(sat.getTime() + 24 * 3_600_000);
    const uid = (snap.user as { user_id: string }).user_id;
    for (const clock of [{ c: "Saturday", now: sat }, { c: "Sunday", now: sun }]) {
      console.log(`\n${name}, ${clock.c} send`);
      const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: clock.now, schedule, logTag: "roster-room-test" });
      if ("error" in res) throw new Error(res.error);
      const email = composeGameDayEmail({
        ownerName: "izzy", panel: res.panel, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
        unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: clock.now, preview: true,
      });
      const moves = P.collectMoves(res.panel);
      for (const l of res.panel.leagues) {
        const lg = (snap.leagues as unknown as Array<{ league: SleeperLeague; rosters: SleeperRoster[] }>).find((x) => x.league.league_id === l.leagueId);
        const mine = lg?.rosters.find((r) => r.owner_id === uid || ((r as { co_owners?: string[] }).co_owners ?? []).includes(uid));
        if (!lg || !mine) continue;
        const parked = new Set([...((mine.reserve as string[] | undefined) ?? []), ...((mine.taxi as string[] | undefined) ?? [])]);
        const active = ((mine.players as string[] | undefined) ?? []).filter((id) => !parked.has(id)).length;
        const spots = activeRosterSpots(lg.league.roster_positions as string[]);
        const full = spots != null && active >= spots;
        const starters = new Set(((mine.starters as string[] | undefined) ?? []).filter((id) => id && id !== "0"));
        const coach = coachLineupCall(l, res.panel.week);
        for (const f of l.fixes) {
          const fa = f.freeAgent;
          if (!fa) continue;
          if (!full) continue;
          fullRosterAdds++;
          check(`${l.leagueName}: the add of ${fa.name} on a full roster (${active}/${spots}) names a drop`, !!fa.drop, { slot: f.slot, starter: f.starter?.name });
          if (!fa.drop) continue;
          check(`${l.leagueName}: the drop ${fa.drop.name} is on the roster and not a starter who plays`, (mine.players as string[]).includes(fa.drop.id) && (!starters.has(fa.drop.id) || fa.drop.id === f.starter?.id), fa.drop);
          const said = (t: string) => t.includes(`drop ${fa.drop!.name}`);
          const mv = moves.filter((m) => m.leagueId === l.leagueId && (m.clause.includes(fa.name) || m.short.includes(fa.name)));
          check(`${l.leagueName}: every move that names ${fa.name} names the drop`, mv.length > 0 && mv.every((m) => said(m.clause) && said(m.short) && said(m.row)), mv.map((m) => m.clause));
          check(`${l.leagueName}: the email names the drop`, said(email.text), fa.drop.name);
          check(`${l.leagueName}: Coach lineup_call names the drop`, coach.moves.some(said) || JSON.stringify(coach).includes(`drop ${fa.drop.name}`), coach.moves);
        }
        // A free agent passed over: the bench fit starts and the copy says why, with the drop he would cost.
        for (const f of l.fixes) {
          if (!f.faPassed) continue;
          check(`${l.leagueName}: the bench fit starts when ${f.faPassed.name} has no drop worth less than him`, !!f.replacement && !f.freeAgent, f.replacement?.name);
          check(`${l.leagueName}: the email says why ${f.faPassed.name} was passed over`, email.text.includes(`Free agent ${f.faPassed.name} is projected`), f.faPassed);
        }
      }
      // The exact report: Europa, week-15 pin, Saturday send.
      if (name.startsWith("week-15") && clock.c === "Saturday") {
        const eu = res.panel.leagues.find((l) => l.leagueName === "Europa");
        const fix = eu?.fixes.find((f) => f.starter?.name === "Sione Vaki");
        check("Europa: the Vaki fix exists on the week-15 pin", !!fix, eu?.fixes.map((f) => f.starter?.name));
        check("Europa: no 'Replace Sione Vaki with free agent Samaje Perine' without a drop", !/Replace Sione Vaki with free agent Samaje Perine \(CIN RB, projected [\d.]+ points this week\)/.test(email.text), email.text.split("\n").find((x) => /Vaki/.test(x)));
        check("Europa: Perine is added with a named drop, or Dowdle starts and Perine is passed over", !!fix && (fix.freeAgent?.name === "Samaje Perine" ? !!fix.freeAgent.drop : fix.replacement?.name === "Rico Dowdle" && fix.faPassed?.name === "Samaje Perine"), { rep: fix?.replacement?.name, fa: fix?.freeAgent?.name, drop: fix?.freeAgent?.drop, passed: fix?.faPassed });
        check("Europa: the passed-over line names the cheapest drop, never the bench fit itself", !fix?.faPassed?.cheapestDrop || fix.faPassed.cheapestDrop !== "Rico Dowdle", fix?.faPassed);
      }
    }
  }
  console.log(`\n(${fullRosterAdds} free-agent adds on full rosters in this capture)`);
  // The week-14 pin has a real one (Europa, Judkins Out, no bench fit): the drop path runs on real data.
  if (which === "week14") check("week-14 pin: at least one full-roster add is checked", fullRosterAdds > 0, fullRosterAdds);

  // ---------- Part 2: fixtures for the other branches ----------
  console.log("\nfixtures");
  const CSV = [
    "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team",
    "2026_12_BAL_HOU,2026,REG,12,2026-11-29,Sunday,13:00,BAL,,HOU",
    "2026_12_NYJ_MIA,2026,REG,12,2026-11-29,Sunday,13:00,NYJ,,MIA",
    "2026_12_SEA_SF,2026,REG,12,2026-11-29,Sunday,16:25,SEA,,SF",
    "2026_12_CAR_TB,2026,REG,12,2026-11-30,Monday,20:15,CAR,,TB",
  ].join("\n");
  const sched = parseNflSchedule(CSV, "2026", 12);
  const sunday10 = new Date("2026-11-29T16:00:00Z");
  const Pl = (id: string, full_name: string, position: string, team: string, injury: string | null = null) =>
    [id, { player_id: id, full_name, position, team, injury_status: injury, years_exp: 3 } as unknown as SleeperPlayer] as const;
  const players = new Map<string, SleeperPlayer>([
    Pl("q1", "Quinn Arm", "QB", "BAL"), Pl("r1", "Ray Out", "RB", "HOU", "Out"), Pl("r2", "Rex Back", "RB", "MIA"),
    Pl("w1", "Will Slow", "WR", "SF"), Pl("w2", "Walt Fast", "WR", "NYJ"), Pl("w3", "Wes Third", "WR", "SEA"),
    Pl("t1", "Ty End", "TE", "SEA"), Pl("t2", "Tad Spare", "TE", "BAL"), Pl("k1", "Kip Kick", "K", "TB"),
  ]);
  const roster = ["q1", "r1", "w1", "t1", "w3", "k1", "r2", "w2", "t2"];
  const starters = ["q1", "r1", "w1", "t1", "w3", "k1"];
  const mw: Record<number, SleeperMatchup[]> = {};
  for (let w = 1; w <= 11; w++) {
    mw[w] = [
      { roster_id: 1, matchup_id: 1, points: 100, starters, players: roster, players_points: { q1: 20, r1: 12, w1: 9, t1: 8, w3: 9, k1: 8, r2: 6, w2: 7, t2: 4 } },
      { roster_id: 2, matchup_id: 1, points: 95, starters: [], players: [] },
    ] as unknown as SleeperMatchup[];
  }
  mw[12] = [{ roster_id: 1, matchup_id: 1, points: 0, starters, players: roster }, { roster_id: 2, matchup_id: 1, points: 0, starters: [], players: [] }] as unknown as SleeperMatchup[];
  // A full projections read (MIN_PROJECTED_ENTRIES): the free agent outprojects the bench fit by more than SWAP_GAP_PTS.
  const projections = new Map<string, number>([["fa1", 14], ["r2", 6], ["q1", 20], ["w1", 9], ["w3", 9], ["t1", 8], ["w2", 7], ["t2", 4], ["k1", 8]]);
  for (let i = 0; projections.size < 220; i++) projections.set(`pad${i}`, 1);
  const freeAgents = [{ id: "fa1", name: "Fred Agent", position: "RB" as const, team: "BAL", injury: null, status: "Active", depthOrder: 1 }];
  const users = [1, 2].map((id) => ({ user_id: `u${id}`, display_name: `mgr${id}` })) as unknown as SleeperLeagueUser[];
  const values: Record<string, number> = { q1: 9000, r1: 8000, w1: 6000, t1: 5000, w3: 4500, r2: 3500, w2: 4000, t2: 1000, fa1: 2500 };
  const build = (slots: string[], opts: { faValue?: number; drops?: boolean; extra?: string[] } = {}) => {
    const ids = [...roster, ...(opts.extra ?? [])];
    const league = { league_id: "L1", name: "Fixture League", roster_positions: slots, settings: { best_ball: 0 } } as unknown as SleeperLeague;
    const rosters = [
      { roster_id: 1, owner_id: "u1", players: ids, starters },
      { roster_id: 2, owner_id: "u2", players: [], starters: [] },
    ] as unknown as SleeperRoster[];
    const v: Record<string, number> = { ...values, fa1: opts.faValue ?? values.fa1 };
    return L.buildLeagueLineup({
      input: { league, rosters, users, matchupsByWeek: mw }, sleeperUserId: "u1", week: 12, schedule: sched, players, now: sunday10,
      playoffWeekStart: 15, playoffTeams: 2, medianGame: false, seed: 7, freeAgents, projections,
      drops: opts.drops === false ? undefined : { valueOf: (id) => v[id], starterReqs: { QB: 1, RB: 1, WR: 2, TE: 1 } },
    }) as import("../src/lib/email/game-day/lineup").LeagueLineup;
  };
  const FULL = ["QB", "RB", "WR", "TE", "WR", "K", "BN", "BN", "BN"]; // 9 spots, 9 players
  const OPEN = [...FULL, "BN"];

  const a = build(FULL);
  const fa = a.fixes.find((f) => f.starter?.name === "Ray Out");
  check("full roster, a drop worth less than the add: the free agent is named with that drop", fa?.freeAgent?.name === "Fred Agent" && fa.freeAgent.drop?.name === "Tad Spare", { fa: fa?.freeAgent?.name, drop: fa?.freeAgent?.drop, rep: fa?.replacement?.name });
  check("the drop prints inside the add's tag", !!fa?.freeAgent && P.faTag(fa.freeAgent).includes("; drop Tad Spare)"), fa?.freeAgent && P.faTag(fa.freeAgent));
  const am = P.collectMoves({ week: 12, leagues: [a], skipped: [] }).find((m) => m.clause.includes("Fred Agent"));
  check("the move clause, short and row all name the drop", !!am && [am.clause, am.short, am.row].every((t) => t.includes("drop Tad Spare")), am);
  check("Coach lineup_call names the drop", JSON.stringify(coachLineupCall(a, 12)).includes("drop Tad Spare"), coachLineupCall(a, 12).moves);

  const b = build(FULL, { faValue: 500 });
  const fb = b.fixes.find((f) => f.starter?.name === "Ray Out");
  check("full roster, every drop worth more than the add: the bench fit starts", fb?.replacement?.name === "Rex Back" && !fb.freeAgent, { rep: fb?.replacement?.name, fa: fb?.freeAgent?.name });
  check("and the passed-over free agent is named with the cheapest drop (never the bench fit)", fb?.faPassed?.name === "Fred Agent" && fb.faPassed.cheapestDrop === "Tad Spare", fb?.faPassed);
  const bm = P.collectMoves({ week: 12, leagues: [b], skipped: [] }).find((m) => m.clause.includes("Rex Back"));
  check("the move's why says the roster is full and names the drop", !!bm && /Free agent Fred Agent is projected 14\.0 points, but your roster is full and the cheapest player you could drop, Tad Spare, is worth more than him\./.test(bm.why), bm?.why);

  const c = build(OPEN);
  const fc = c.fixes.find((f) => f.starter?.name === "Ray Out");
  check("an open roster spot: the free agent is named with no drop", fc?.freeAgent?.name === "Fred Agent" && !fc.freeAgent.drop, fc?.freeAgent);
  check("an open roster spot: no drop in the tag", !!fc?.freeAgent && !P.faTag(fc.freeAgent).includes("drop"), fc?.freeAgent && P.faTag(fc.freeAgent));

  const d = build(FULL, { extra: ["x1"] });
  const fd = d.fixes.find((f) => f.starter?.name === "Ray Out");
  check("over the limit: no add (one drop frees no spot), the bench fit starts and says why", fd?.replacement?.name === "Rex Back" && !fd.freeAgent && fd.faPassed?.overLimit === true, fd?.faPassed);

  // No bench fit on a full roster: the empty spot scores 0 (OR13), so the first lineup-safe drop goes, ungated.
  const rosterNoRb = roster.filter((id) => id !== "r2");
  const mwNoRb: Record<number, SleeperMatchup[]> = Object.fromEntries(
    Object.entries(mw).map(([w, rows]) => [w, rows.map((r) => (r.roster_id === 1 ? { ...r, players: rosterNoRb } : r))]),
  );
  {
    const league = { league_id: "L1", name: "Fixture League", roster_positions: ["QB", "RB", "WR", "TE", "WR", "K", "BN", "BN"], settings: { best_ball: 0 } } as unknown as SleeperLeague;
    const rosters = [{ roster_id: 1, owner_id: "u1", players: rosterNoRb, starters }, { roster_id: 2, owner_id: "u2", players: [], starters: [] }] as unknown as SleeperRoster[];
    const e = L.buildLeagueLineup({
      input: { league, rosters, users, matchupsByWeek: mwNoRb }, sleeperUserId: "u1", week: 12, schedule: sched, players, now: sunday10,
      playoffWeekStart: 15, playoffTeams: 2, medianGame: false, seed: 7, freeAgents, projections,
      drops: { valueOf: (id) => ({ ...values, fa1: 500 })[id], starterReqs: { QB: 1, RB: 1, WR: 2, TE: 1 } },
    }) as import("../src/lib/email/game-day/lineup").LeagueLineup;
    const fe = e.fixes.find((f) => f.starter?.name === "Ray Out");
    check("no bench fit on a full roster: the free agent is named with the first lineup-safe drop", fe?.freeAgent?.name === "Fred Agent" && !!fe.freeAgent.drop && !["q1", "w1", "t1", "w3", "k1"].includes(fe.freeAgent.drop.id), { fixes: e.fixes?.map((f) => [f.kind, f.starter?.name, f.freeAgent?.name, f.freeAgent?.drop, f.faNone]), skip: (e as unknown as { skip?: string }).skip });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
