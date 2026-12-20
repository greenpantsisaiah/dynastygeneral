/**
 * Two waiver bugs design-qa found on #739 (Dec 15, Imaginary Football, a 10-team 1QB redraft in a
 * playoff game):
 *
 * 1. The free-agent pool missed starting QBs. Jayden Daniels (WAS QB1) and Matthew Stafford (LAR QB1)
 *    were on no roster, yet "checked the 86 best unrostered players" never looked at them:
 *    getAvailablePlayers kept the draft's pick log as ownership after the draft completed, so every
 *    player drafted and later dropped stayed out of the pool all season (INVARIANTS: the pick log is
 *    ownership only while the draft is live).
 * 2. "Would not start for you" was printed without a projection check, while Sleeper projected free
 *    agent Geno Smith 20.1 against Bryce Young's 19.1. Now the line is built from the comparison, and a
 *    free agent projected SWAP_GAP_PTS over a lineup starter is a claim.
 *
 * On the committed real-league capture (Dec 15, week 15) with Sleeper's projections replayed.
 *
 *   npx tsx --tsconfig tsconfig.json evals/waiver-pool-starts.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot, PLAYOFF_WEEK_PIN } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { traceInputs } from "./expected-trace";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  // The Dec 15 week-15 cases this file names (incident #854: the live refresh moved past them).
  const snap = loadPlayoffWeekSnapshot();
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildLeagueContext } = await import("../src/lib/engine/league-context");
    const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { waiverClaims } = await import("../src/lib/email/trade-desk/waivers");

    const P = snap.players as Record<string, { full_name?: string; position?: string; team?: string | null }>;
    const weeks = JSON.parse(readFileSync(PLAYOFF_WEEK_PIN.weeksFile, "utf8")) as {
      projections: Record<string, Array<{ player_id: string; stats?: Record<string, number> }>>;
    };
    const proj = new Map((weeks.projections[String(ns.week)] ?? []).map((e) => [e.player_id, e.stats?.pts_ppr ?? 0]));

    console.log("\n1. The free-agent pool holds every unrostered player, drafted-then-dropped included");
    for (const lg of snap.leagues) {
      const name = String(lg.league.name);
      const ctx = await buildLeagueContext({
        league: lg.league as never, rosters: lg.rosters as never, users: lg.users as never,
        draftState: await resolveDraftState(lg.league.league_id, snap.user.user_id), mySleeperUserId: snap.user.user_id,
      } as never);
      if (ctx.snapshot.draft.status === "drafting" || ctx.snapshot.draft.status === "paused") continue;
      const pool = new Set(ctx.pricedPool.available.map((p) => p.id));
      const rostered = new Set(ctx.snapshot.rosters.flatMap((r) => r.player_ids));
      check(`${name}: no rostered player is in the pool`, [...pool].every((id) => !rostered.has(id)), [...pool].filter((id) => rostered.has(id)).slice(0, 5));
      // A QB projected for starter points this week and on no roster is always in the pool.
      const missing = [...proj.entries()]
        .filter(([id, pts]) => pts >= 15 && P[id]?.position === "QB" && !!P[id]?.team && !rostered.has(id) && !pool.has(id))
        .map(([id, pts]) => `${P[id]?.full_name} ${pts}`);
      check(`${name}: every unrostered QB projected 15+ is in the pool`, missing.length === 0, missing);
      if (name.startsWith("Imaginary")) {
        check("Imaginary Football: Jayden Daniels is in the free-agent pool", pool.has("11566"));
        check("Imaginary Football: Matthew Stafford is in the free-agent pool", pool.has("421"));
      }
    }

    console.log('\n2. "Would not start" is a projection comparison');
    console.log = () => {};
    const { leagues } = await buildBriefLeagues({
      username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
      now: new Date("2026-12-15T15:00:00Z"), lastCalls: [],
    });
    console.log = log;
    const byName = new Map(Object.entries(P).map(([id, p]) => [p.full_name ?? id, id]));
    for (const l of leagues) {
      for (const h of l.waiverHolds ?? []) {
        const real = (id?: string) => (id ? Math.round((proj.get(id) ?? 0) * 10) / 10 : NaN);
        const listed = (id?: string) => !!id && proj.has(id);
        // Long form (OR39, #860): "X (...) is expected to score A points this week, G over | under your best POS, Y (B)",
        // then the sentence naming the inputs. Every printed number traces: each projection named is Sleeper's,
        // and A and B are what those inputs make (75% projection plus 25% season rate, or the projection alone).
        for (const m of h.line.matchAll(/([A-Z][\w.' -]+?) (?:\([^)]*\),? )?is expected to score ([\d.]+) points this week, (?:([\d.]+) over|under) your (?:\d+\w\w-)?best (QB|RB|WR|TE), (.+?) \(([\d.]+)\)[^.]*\.(?: (.+))?/g)) {
          const [, add, addPts, gap, , who, whoPts, rest] = m;
          const A = add.trim(), W = who.trim();
          const addId = byName.get(A);
          const whoId = byName.get(W);
          const exp = new Map([[A, Number(addPts)], [W, Number(whoPts)]]);
          const inputs = rest ?? "";
          const traced = traceInputs(inputs, exp, (n) => real(byName.get(n)));
          check(`${l.leagueName.trim()}: ${A} ${addPts} and ${W} ${whoPts} trace to the inputs the line names`, traced.ok, [traced.why, inputs]);
          check(`${l.leagueName.trim()}: ${A} and ${W} are real players with Sleeper projections`, listed(addId) && listed(whoId), [A, W]);
          if (gap == null) check(`${l.leagueName.trim()}: "${A} would not start" only when he is expected at or under the bar`, Number(addPts) <= Number(whoPts));
          else check(`${l.leagueName.trim()}: the gap ${gap} is the difference of the two printed numbers`, Math.abs(Number(addPts) - Number(whoPts) - Number(gap)) < 0.001, [addPts, whoPts, gap]);
        }
        // Short form for several adds: "X (POS) A vs your Y B" or "X (POS) no projection vs your Y B".
        for (const m of h.line.matchAll(/([A-Z][\w.' -]+?) \((QB|RB|WR|TE)\) (no projection|[\d.]+) vs your (.+?) ([\d.]+)(?=[;.])/g)) {
          const [, add, , addPts, who, whoPts] = m;
          const addId = byName.get(add.trim());
          const whoId = byName.get(who.trim());
          const addOk = addPts === "no projection" ? !listed(addId) : listed(addId) && real(addId) === Number(addPts);
          check(`${l.leagueName.trim()}: ${add.trim()} ${addPts} vs ${who.trim()} ${whoPts} are Sleeper's numbers`, addOk && real(whoId) === Number(whoPts), [addPts, real(addId), real(whoId)]);
        }
        // "No Sleeper projection" only for a player with no row this week; never "0.0" for a missing row.
        for (const m of h.line.matchAll(/([A-Z][\w.' -]+?) \([^)]*\) has no Sleeper projection this week/g)) {
          check(`${l.leagueName.trim()}: ${m[1].trim()} really has no Sleeper projection this week`, !listed(byName.get(m[1].trim())));
        }
        check(`${l.leagueName.trim()}: never "your starting" (the bar is the projection lineup, not the lineup the user set)`, !/your starting/.test(h.line), h.line);
        check(`${l.leagueName.trim()}: a hold fits a phone (tripwire: at most 70 words)`, h.line.split(/\s+/).length <= 70, `${h.line.split(/\s+/).length} words: ${h.line}`);
        check(`${l.leagueName.trim()}: no "would not start" without the comparison`, !/would not start for you/.test(h.line) || /(under|against) your (\d+\w\w-)?best \w+, /.test(h.line), h.line);
      }
    }
    const imag = leagues.find((l) => l.leagueName.startsWith("Imaginary"))!;
    const line = (imag.waiverHolds ?? [])[0]?.line ?? "";
    check("Imaginary Football: the hold names the closest free agent, Geno Smith, against your best QB by projection, never called your starting QB", /Geno Smith \(QB\), is expected to score 20\.1 points this week, [\d.]+ over your best QB, Bryce Young \([\d.]+\), under the 2-point edge/.test(line), line);
    // The Final Countdown has a first-round bye this week: no this-week comparison for a game it does not play.
    const tfc = leagues.find((l) => l.leagueName.startsWith("The Final Countdown"))!;
    check("The Final Countdown (bye): no hold compares this week's projections", (tfc.waiverHolds ?? []).every((h) => !/this week/.test(h.line)), (tfc.waiverHolds ?? []).map((h) => h.line));
    check("Imaginary Football: it never says no free agent would start", !/would not start for you/.test(line), line);
    // Jayden Daniels projects 19.7 against Bryce Young's 19.1: under the 2-point edge, so no lineup claim (the
    // first replay with Daniels in the pool claimed him and cut Raheim Sanders, who starts at FLEX).
    check("Imaginary Football: no claim for Jayden Daniels (0.6 over the projection lineup, under the 2-point edge)", !(imag.waivers ?? []).some((c) => c.add.name === "Jayden Daniels"), (imag.waivers ?? []).map((c) => c.add.name));

    console.log("\n3. A free agent projected 2+ points over a starter is a claim; under 2 is a hold with both numbers");
    const F = (id: string, name: string, position: "QB" | "RB", team = "AAA") => ({ id, name, position, team, injury: null, status: "Active" });
    const facts = new Map([F("q1", "Starter QB", "QB"), F("q2", "Backup QB", "QB"), F("r1", "Bench RB", "RB"), F("fa", "Hot FA", "QB")].map((f) => [f.id, f]));
    const run = (faPts: number, thisWeekCounts?: boolean) => {
      const holds: string[] = [];
      const pts: Record<string, number> = { q1: 18, q2: 10, r1: 6, fa: faPts };
      const claims = waiverClaims({
        leagueId: "L", leagueName: "Lg", settings: {}, myPlayerIds: ["q1", "q2", "r1"], reserveIds: [], taxiIds: [],
        starterReqs: { QB: 1 }, startable: { QB: 1 }, available: [facts.get("fa")!],
        facts: (id) => facts.get(id), valueOf: (id) => ({ q1: 40, q2: 20, r1: 5, fa: 8 })[id],
        projectedOf: (id) => ({ of: 2, weeks: (pts[id] ?? 0) > 0 ? 2 : 0, perWeek: pts[id] ?? 0, next: pts[id] ?? 0 }),
        onHold: (h) => holds.push(h.line),
        thisWeekCounts,
        lineupIds: ["q1", "r1"],
      });
      return { claims, holds };
    };
    const up = run(21);
    check("projected 3 over the starter: a claim for him", up.claims.length === 1 && up.claims[0].add.name === "Hot FA", JSON.stringify(up.claims.map((c) => c.add.name)));
    check("its reason gives both projections", /is expected to score 21\.0 points this week, 3\.0 over your best QB, Starter QB \(18\.0\), so he starts for you this week\..*both are Sleeper's projections \(Hot FA 21\.0, Starter QB 18\.0\)/.test(up.claims[0]?.reason ?? ""), up.claims[0]?.reason);
    check("the drop is a bench player, never the starter", up.claims[0]?.drop?.name !== "Starter QB", up.claims[0]?.drop?.name);
    // Every claim in the real replay: the drop never starts this week (Sleeper's lineup).
    for (const l of leagues) for (const c of l.waivers ?? []) {
      const starters = new Set(snap.leagues.find((x: { league: { name: string } }) => x.league.name === l.leagueName)?.rosters.flatMap((r) => (r.owner_id === snap.user.user_id ? ((r.starters as string[] | undefined) ?? []) : [])) ?? []);
      for (const d of [c.drop, ...(c.extraDrops ?? [])]) if (d) check(`${l.leagueName.trim()}: the claim never drops ${d.name}, who starts this week`, !starters.has(d.id) || c.reasonKind !== "thin");
    }
    const bye = run(21, false);
    check("a week that does not count (bye, consolation): no this-week claim", bye.claims.length === 0 && bye.holds.every((l) => !/this week/.test(l)), bye.holds);
    const close = run(19);
    check("projected 1 over the starter: no claim", close.claims.length === 0);
    check("the hold says the gap is under 2 points", /1\.0 over your best QB, Starter QB \(18\.0\), under the 2-point edge/.test(close.holds[0] ?? ""), close.holds[0]);
  } finally {
    restore?.();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
