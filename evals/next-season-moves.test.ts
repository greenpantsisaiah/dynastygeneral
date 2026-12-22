/**
 * A team whose season is decided gets adds and drops for the seasons ahead, never for the next 2 weeks (OR38).
 *
 * Isaiah, 2026-12-22, on the Tuesday brief: Dynasty Disasters (0-15, built for 2027 and 2028) read "Isaiah
 * Williams is not projected to play the next 2 weeks: he will not score for you, so he goes", and Finders
 * Keepers (out, 3 keepers) read the same about Chris Rodriguez Jr. The class: the drop order, the free agents
 * looked at and the sentence all argued from this season's weeks, for every surface.
 *
 * Runs the live builders on the committed captures, from three managers' seats, over the brief, /home, the
 * league page, Game Day's drop order and Coach's payload. Facts (race, age, value) come from the capture.
 *
 *   npx tsx --tsconfig tsconfig.json evals/next-season-moves.test.ts
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { loadOr39Snapshot, loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { compareDrops, dropCandidates } from "../src/lib/roster/roster-room";
import { dropVoices } from "../src/lib/roster/drop-voices";
import { valueAhead } from "../src/lib/roster/roster-horizon";
import { outOfRaceRead, rosterHorizon } from "../src/lib/strategy/posture/season";
import { waiverClaims, type ClaimHold, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
import { withLiveDrop } from "../src/lib/decisions/emailed-claims";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  if (!ok) process.stdout.write(`  ✗ ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}\n`);
}

/** Any argument from this season's coming weeks. */
const THIS_SEASON = /next \d+ weeks|coming week|projected|will not score|role to return to|lost his job|for \d+ starting spots?|lineup fix|points a week/i;
const SEATS: [string, string][] = [["izzydabomb", ""], ["Shhhh777", "1269133136407568384"]];

async function seat(label: string, snap: RealLeagueSnapshot, uid: string, name: string) {
  const own = { ...snap.user };
  (snap as { user: typeof own }).user = uid ? { user_id: uid, username: name, display_name: name } : own;
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const log = console.log;
  console.log = () => {};
  try {
    const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const inputs = await loadWeekInputs({ username: name, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const composed = composeWeekDecisions({ inputs, ownerName: "", tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
    const brief = composeWeeklyBrief({
      ownerName: "", sleeperUsername: name, tier: "pro", leagues: inputs.leagues, resultsWeek: inputs.resultsWeek, nflWeek: ns.week,
      seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://www.dynastygeneral.app",
      unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", sendDate: now, preview: true,
    });
    let decided = 0;
    for (const l of inputs.leagues) {
      const st = l.playoff?.status.kind;
      const out = (l.kind === "dynasty" || l.kind === "keeper") && (st === "consolation" || st === "eliminated");
      const where = `${label} ${name} ${l.leagueName}`;
      if (!out) {
        check(`${where}: a team still playing for this season keeps this-season claims`, (l.waivers ?? []).every((c) => c.horizon !== "next_season"));
        continue;
      }
      decided++;
      const claims = l.waivers ?? [];
      const holds = l.waiverHolds ?? [];
      check(`${where}: says a move or a hold`, claims.length + holds.length > 0);
      for (const c of claims) {
        const said = [c.reason, c.dropWhy, c.dropVoices?.summary, ...(c.dropVoices?.voices.map((v) => v.line) ?? [])].filter(Boolean).join(" ");
        if (c.reasonKind === "empty_slot") { check(`${where}: an empty spot costs no player`, !c.drop, said); continue; }
        check(`${where}: the claim never argues from this season's weeks`, !THIS_SEASON.test(said), said);
        check(`${where}: the claim names the seasons it is for`, /2027 and 2028/.test(c.reason) && (!c.drop || /2027 and 2028/.test(c.dropWhy ?? "")), said);
        check(`${where}: the add is worth more than the drop`, !c.drop || c.add.value > c.drop.value, c);
        // The words that reach the reader: the email and the page print this league's own reason.
        if (brief.text.includes(`Add ${c.add.name}`)) check(`${where}: the brief prints it`, brief.text.includes(c.reason), c.reason);
        const page = leagueWeekMoves({ items: composed.items, holds: composed.holds, lineups: null, leagueId: l.leagueId });
        check(`${where}: the league page never argues from the next 2 weeks`, !/not projected to play the next/.test(JSON.stringify(page.claims ?? [])));
      }
      // What the reader sees on the league page, not only what the engine holds (design-qa on #1080: Europa's claim was
      // ranked out by the email cap and its page said nothing).
      const seen = leagueWeekMoves({ items: composed.items, holds: composed.holds, lineups: inputs.lineups, leagueId: l.leagueId });
      const words = JSON.stringify([seen.claims, seen.holds]);
      check(`${where}: the league page shows the add or says why there is none`, /2027 and 2028/.test(words) && seen.claims.length + seen.holds.length > 0, words.slice(0, 300));
      // One season, one answer: a full decided roster never cuts a player for this week's points while the bench fits.
      const row = JSON.stringify(seen.lineup ?? {});
      check(`${where}: no "No claim" beside a this-week pickup that cuts a player`, !(seen.holds.some((h) => /^No claim/.test(h.line)) && /free agent [^"]*dropping/.test(row)), row.slice(0, 400));
      // The claim's cut is off the roster everywhere else (design-qa round 2: Europa checked Justice Hill on Sunday under
      // "drop Justice Hill"; 12 Man. cut Josh Cuevas for Kyler Murray and again for Marcus Mariota).
      const cuts = claims.filter((c) => c.horizon === "next_season").flatMap((c) => [c.drop, ...(c.extraDrops ?? [])]).filter((d) => !!d).map((d) => d!.name);
      const desk = JSON.stringify(inputs.lineups?.reads ?? "").split(/(?=\bIn [A-Z0-9][^:]{2,40}: )/).filter((x) => x.startsWith(`In ${l.leagueName.trim()}`)).join(" ") + row;
      check(`${where}: no lineup line names the claim's cut`, cuts.every((n) => !desk.includes(n)), { cuts });
      check(`${where}: no "next season" reason with this week's numbers`, !/worth least for next season/.test(row));
      for (const c of claims) if (c.drop && c.reasonKind !== "empty_slot") check(`${where}: the drop line carries a fact`, /value points? today/.test(c.dropWhy ?? ""), c.dropWhy);
      for (const h of holds) check(`${where}: the hold is about the seasons ahead`, /2027 and 2028/.test(h.line) && !THIS_SEASON.test(h.line), h.line);
    }
    return { inputs, decided, brief };
  } finally {
    console.log = log;
    restore();
    (snap as { user: typeof own }).user = own;
  }
}

type NextSeason = { seasons: string; players: { name: string; value: number; age_outlook: string | null }[] };

/** Today's capture, two managers' seats, and the pages design-qa quoted on #1080. */
async function liveMain() {
  let decided = 0;
  for (const [name, uid] of SEATS) decided += (await seat("live", loadRealLeagueSnapshot("izzydabomb"), uid, name)).decided;
  process.stdout.write(`  live capture: ${decided} decided dynasty and keeper teams\n`);
  // 5b. His live capture, 12 Man.: a sidelined QB is covered by the claim's add, never a second pickup.
  {
    const snap = loadRealLeagueSnapshot("izzydabomb");
    const { inputs } = await seat("covers", snap, "", "izzydabomb");
    const all = JSON.stringify(inputs.lineups);
    for (const l of inputs.leagues) for (const c of l.waivers ?? []) if (c.horizon === "next_season" && c.drop) check(`${l.leagueName}: no line cuts ${c.drop.name} a second time`, !all.includes(`dropping ${c.drop.name}`));
    // The card names the runner-up on market price, not the one only the engine likes (Theo Johnson's stale 2025 route share).
    const ddNow = inputs.leagues.find((l) => l.leagueName === "Dynasty Disasters")!;
    check("Dynasty Disasters today: the close call never leans on Theo Johnson", !/Theo Johnson/.test(JSON.stringify([ddNow.waivers?.map((c) => c.reason), ddNow.waiverHolds?.map((h) => h.line)])), ddNow.waivers?.[0]?.reason);
    // Murray, the claim, is MIN's QB3 with no projection: said as a fact, never "start Kyler Murray", and no one-week pickup.
    check("12 Man.: a claimed QB with no role is not started, and nobody else is picked up", /Kyler Murray, this week's claim, has no role this week/.test(all) && !/start Kyler Murray|Marcus Mariota/.test(all), all.match(/.{200}Jayden Daniels.{300}/)?.[0]);
    // The same spot when the claim's add does play: start him, with no second cut.
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { ifOutLines, pendingChecks } = await import("../src/lib/email/game-day/panel");
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const ns = snap.nfl_state as { season: string; week: number };
    const man = inputs.leagues.find((l) => l.leagueName.startsWith("12 Man"))!;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date(snap.captured_at), schedule, logTag: "covers", onlyLeagueId: man.leagueId, claimAdds: new Map([[man.leagueId, ["2307"]]]) }).finally(restore);
    const said = "error" in res ? res.error : ifOutLines(pendingChecks(res.panel)).join(" ");
    check("12 Man.: a claimed QB with a role covers the spot, no second cut", /start Marcus Mariota \(this week's claim\)/.test(said) && !/dropping/.test(said), said);
  }

  process.stdout.write(`live capture: ${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}

async function main() {
  // 1. The rule: which season a move is for.
  check("eliminated and consolation dynasty and keeper teams: next season", (["dynasty", "keeper"] as const).every((kind) => (["eliminated", "consolation", "champion"] as const).every((bracket) => rosterHorizon({ kind, season: { bracket } }) === "next_season")));
  check("a dynasty team alive or on a bye: this season", (["alive", "bye"] as const).every((bracket) => rosterHorizon({ kind: "dynasty", season: { bracket } }) === "this_season"));
  check("printed playoff odds under 2% before the bracket: next season", rosterHorizon({ kind: "dynasty", season: { title_pct: 0, playoff_pct: 0, teams: 12 } }) === "next_season");
  check("redraft and best ball never look past this season", ["redraft", "best_ball"].every((kind) => rosterHorizon({ kind, season: { bracket: "eliminated" } }) === "this_season"));
  check("an unknown race is never guessed", rosterHorizon({ kind: "dynasty", season: null }) === "this_season" && outOfRaceRead(null) === null);

  // 2. The drop order: an old running back who scores goes before a young one who does not.
  const f: Record<string, { pos: "RB" | "WR"; age: number; v: number; pts: number }> = { old: { pos: "RB", age: 29, v: 10, pts: 8 }, young: { pos: "WR", age: 22, v: 9, pts: 0 } };
  const order = (horizon: "this_season" | "next_season") =>
    dropCandidates({
      myPlayerIds: ["old", "young"], reserveIds: [], taxiIds: [], starterReqs: {}, horizon, addValue: 14,
      facts: (id) => ({ id, name: id, position: f[id].pos, injury: null, yearsExp: 3, age: f[id].age }), valueOf: (id) => f[id].v,
      projectedOf: (id) => ({ of: 2, weeks: f[id].pts > 0 ? 2 : 0, perWeek: f[id].pts }),
    }).candidates;
  check("this season: who will not score goes first", order("this_season")[0].id === "young");
  check("next season: who is fading goes first, whatever he scores this month", order("next_season")[0].id === "old" && order("next_season").every((c) => !c.lost_role && !c.no_return));
  check("the order is one rule", compareDrops(order("next_season")[0], order("next_season")[1]) < 0);
  check("age never marks a young player's value up or down", valueAhead({ position: "RB", value: 10, age: 21 }) === 10);
  const dv = dropVoices(order("next_season").map((c) => ({ ...c, age: f[c.id].age })), 1)!;
  check("no analyst argues from this season's points", dv.voices.every((v) => !THIS_SEASON.test(v.line) && !/points a game/.test(v.line)), dv.voices.map((v) => v.line));

  // 3. Keeper leagues: an add must be good enough to carry over.
  const fa: WaiverPlayerFact = { id: "fa", name: "Free Agent", position: "RB", team: "TEN", injury: null, status: "Active", age: 22 };
  const mine: Record<string, WaiverPlayerFact & { v: number }> = Object.fromEntries([50, 40, 30, 5].map((v, i) => [`p${i}`, { id: `p${i}`, name: `Player ${i}`, position: "RB" as const, team: "SEA", injury: null, age: 24, v }]));
  const keeper = (faValue: number, maxKeepers: number | null) => {
    const holds: ClaimHold[] = [];
    const claims = waiverClaims({
      leagueId: "k", leagueName: "Keeper", settings: {}, myPlayerIds: Object.keys(mine), reserveIds: [], taxiIds: [], starterReqs: { RB: 1 }, startable: { RB: 3 },
      available: [fa], facts: (id) => (id === "fa" ? fa : mine[id]), valueOf: (id) => (id === "fa" ? faValue : mine[id]?.v), rosterSpots: 4, horizon: "next_season", season: "2026", maxKeepers, onHold: (h) => holds.push(h),
    });
    return { claims, holds };
  };
  check("3 keepers, an add outside them: no claim, and the hold says 3 carry over", keeper(14, 3).claims.length === 0 && /only 3 players carry over/.test(keeper(14, 3).holds[0]?.line ?? ""), keeper(14, 3).holds);
  check("3 keepers, an add who beats the third: a claim", keeper(35, 3).claims[0]?.drop?.id === "p3");
  check("a full dynasty league: the same add is a claim", keeper(14, null).claims[0]?.drop?.id === "p3");

  // 4. His exact cards, on a capture that never moves (Sat Dec 19).
  const pin = await seat("Dec 19", loadOr39Snapshot(), "", "izzydabomb");
  const dd = pin.inputs.leagues.find((l) => l.leagueName === "Dynasty Disasters")!;
  const fk = pin.inputs.leagues.find((l) => l.leagueName.startsWith("Finders Keepers"))!;
  check("Dynasty Disasters: the claim or hold is for 2027 and 2028", /2027 and 2028/.test([...(dd.waivers ?? []).map((c) => c.reason), ...(dd.waiverHolds ?? []).map((h) => h.line)].join(" ")));
  check("Finders Keepers: no claim that cannot be one of 3 keepers, and it says so", !(fk.waivers ?? []).length && /only 3 players carry over/.test((fk.waiverHolds ?? [])[0]?.line ?? ""), fk.waiverHolds);

  // Game Day and Coach cut from the same next-season list.
  {
    const snap = loadOr39Snapshot();
    const ns = snap.nfl_state as { season: string; week: number };
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    const quiet = { log: console.log, error: console.error, warn: console.warn };
    const hush = () => { console.log = console.error = console.warn = () => {}; };
    try {
      const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
      const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
      const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
      const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
      hush();
      const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date(snap.captured_at), schedule, logTag: "next-season" }).finally(() => Object.assign(console, quiet));
      if ("error" in res) throw new Error(res.error);
      // A team still playing for this season keeps today's start/sit answer: no later-season facts to argue from.
      const alive = pin.inputs.leagues.find((l) => l.leagueName.trim() === "Smells like Jabroni Spirit") ?? pin.inputs.leagues.find((l) => l.leagueName.startsWith("777"))!;
      hush();
      const contender = await buildCoachPrompt({ leagueId: alive.leagueId, username: "izzydabomb", message: "who should I start at flex?", activePlays: [], companionBeat: null, userId: "anonymous-dev" }).finally(() => Object.assign(console, quiet));
      const aliveMe = contender.ok ? (contender.contextPayload as { me: { next_season?: NextSeason; roster_room: { judged_on: string } } }).me : null;
      check(`${alive.leagueName}: still in it, so Coach gets no later-season block`, !!aliveMe && !("next_season" in aliveMe) && aliveMe.roster_room.judged_on === "this season", aliveMe?.roster_room);
      for (const l of [dd, fk]) {
        hush();
        const built = await buildCoachPrompt({ leagueId: l.leagueId, username: "izzydabomb", message: "who should I drop?", activePlays: [], companionBeat: null, userId: "anonymous-dev" }).finally(() => Object.assign(console, quiet));
        if (!built.ok) { check(`${l.leagueName}: Coach prompt built`, false); continue; }
        const me = (built.contextPayload as { me: { roster_room: { judged_on: string }; drop_candidates: Array<{ name: string; why_no_points: string | null; projected_points_a_week: number | null; recent_games: string | null }>; drop_voices: { voices: { line: string }[] } | null } }).me;
        check(`${l.leagueName}: Coach is told the seasons a cut is for`, /^2027 and 2028: this season is decided/.test(me.roster_room.judged_on), me.roster_room.judged_on);
        check(`${l.leagueName}: Coach's drop list carries no this-season reason`, me.drop_candidates.length > 0 && me.drop_candidates.every((c) => c.why_no_points == null && c.projected_points_a_week == null && c.recent_games == null) && !(me.drop_voices?.voices ?? []).some((v) => THIS_SEASON.test(v.line)), me.drop_candidates.slice(0, 3));
        const ahead = (me as unknown as { next_season?: NextSeason }).next_season;
        check(`${l.leagueName}: Coach has the facts to argue a start/sit from later seasons`, ahead?.seasons === "2027 and 2028" && ahead.players.length > 10 && ahead.players.filter((p) => p.age_outlook && p.value > 0).length > 10, ahead?.players.slice(0, 3));
        check(`${l.leagueName}: the prompt tells Coach to use them`, built.system.includes("`me.next_season`, leave the multi-year plan out") && !built.system.includes("don't bring it up. Posture-aware"));
        const order = res.panel.leagues.find((x) => x.leagueId === l.leagueId)?.dropOrder;
        if (order) check(`${l.leagueName}: Game Day cuts in Coach's order`, JSON.stringify(order.names.slice(0, me.drop_candidates.length)) === JSON.stringify(me.drop_candidates.map((c) => c.name)), order.names.slice(0, 4));
        const claim = (l.waivers ?? []).find((c) => c.drop);
        if (claim) check(`${l.leagueName}: the claim's cut is Coach's first cut`, claim.drop!.name === me.drop_candidates[0]?.name, me.drop_candidates.slice(0, 3).map((c) => c.name));
      }
    } finally {
      Object.assign(console, quiet);
      restore();
    }
  }

  // 5. Today's capture, in its own process: Sleeper and price reads are cached per process, so a second
  // capture read here would be judged on the pin's players and prices.
  const live5 = spawnSync(process.execPath, [...process.execArgv, __filename, "--live"], { encoding: "utf8" });
  process.stdout.write(live5.stdout.split("\n").filter((l) => /✗|live capture/.test(l)).join("\n") + "\n");
  check("today's capture passes (its own process)", live5.status === 0, live5.stderr.slice(-400));

  // Adds the engine cannot separate: the market price decides, and the reason says it was close (Theo Johnson over
  // Deion Burks and Zonovan Knight, Dec 22: 5.9, 4.3 and 4.9 ahead, market 1.2, 3 and 2).
  {
    const names = ["Top Engine", "Top Market", "Far Behind"];
    const v = [5.9, 4.3, 2.5];
    const m = [1, 3, 9];
    const got = waiverClaims({
      leagueId: "t", leagueName: "Tie", settings: {}, myPlayerIds: ["d", "k1", "k2"], reserveIds: [], taxiIds: [], starterReqs: { WR: 1 }, startable: { WR: 2 },
      available: names.map((name, i) => ({ id: `a${i}`, name, position: "WR", team: "IND", injury: null, status: "Active", age: 23 })) as WaiverPlayerFact[],
      facts: (id: string) => ({ id, name: id === "d" ? "Cut Me" : `Keep ${id}`, position: "WR", team: "NYJ", injury: null, status: "Active", age: 25 }) as WaiverPlayerFact,
      valueOf: (id: string) => (id === "d" ? 0.3 : id[0] === "k" ? 40 : v[Number(id[1])]), marketOf: (id: string) => m[Number(id[1])], rosterSpots: 3, lineupIds: [], thisWeekCounts: false,
      horizon: "next_season", season: "2026", maxKeepers: null,
    } as unknown as Parameters<typeof waiverClaims>[0]);
    check("a tie goes to the market price", got[0]?.add.name === "Top Market", got[0]);
    check("the reason says it was close, names the other player and never says best", /close call: the engine rates Top Engine about even/.test(got[0]?.reason ?? "") && !/best|Far Behind/.test(got[0]?.reason ?? ""), got[0]?.reason);
  }
  check("the pin exercised decided teams", pin.decided >= 3, pin.decided);

  // 6. A claim already emailed with the old words prints today's reasons on /home (OR35).
  const live = (dd.waivers ?? [])[0];
  if (live) {
    const old = { ...live, horizon: undefined, reason: "TreVeyon Henderson is on IR.", dropWhy: "He is not projected to play the next 2 weeks." };
    const now = withLiveDrop(old, [live], undefined);
    check("/home replaces the emailed this-season reason", now.reason === live.reason && now.dropWhy === live.dropWhy && now.add.id === old.add.id);
  }
  check("the pin has a Dynasty Disasters claim to re-read", !!live, dd.waiverHolds);

  process.stdout.write(`next-season-moves: ${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
(process.argv.includes("--live") ? liveMain() : main()).catch((e) => { console.error(e); process.exit(1); });
