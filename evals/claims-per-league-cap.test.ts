/**
 * #989 (Mon Dec 21 2026): the Finders Keepers page said "No claim in Finders
 * Keepers this week: Nicholas Singleton would gain 3 value points ... less
 * than the 12-point gain from claiming Kyler Murray in 12 Man." Waivers in one
 * league never compete with waivers in another. The email names 2 claims at
 * most, and that layout cap was printed as the engine deciding against the
 * claim. The cap now decides only which claims get a card in the email.
 *
 * Every real league, on three captures, with and without Sleeper's projections:
 * the engine's claim is a claim on /home, its league page and its plan.
 *
 *   npx tsx --tsconfig tsconfig.json evals/claims-per-league-cap.test.ts
 */
import { loadOr39Snapshot, loadPlayoffWeekSnapshot, loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok   ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 900)}` : ""}`); }
}

/** A gain in one league given as the reason to skip another league's move. */
const CROSS_LEAGUE = /less than the [^.]*gain from|more than the [^.]*gain from|claim of the same size first|brief (?:caps|holds back)/i;

async function run(name: string, snap: RealLeagueSnapshot, projections: boolean): Promise<number> {
  console.log(`\n${name}, ${projections ? "with" : "without"} projections`);
  const restore = installSnapshotFetch(snap, { sleeperWeeks: projections });
  const [oe, ow] = [console.error, console.warn];
  console.error = () => {};
  console.warn = () => {};
  try {
    const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const { buildSeasonPlan, isOneSeasonKind, seasonPlanHold } = await import("../src/lib/strategy/posture/season-plan");
    const { MAX_EMAIL_CLAIMS } = await import("../src/lib/email/trade-desk/waivers");
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    const username = snap.user.username;
    const inputs = await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const brief = composeWeeklyBrief({ ownerName: username, sleeperUsername: username, tier: "pro", leagues: inputs.leagues, resultsWeek: inputs.resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date ?? null, season: ns.season, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://example.test/u", mailingAddress: "1 Sample Street", sendDate: now });
    check("the email lints clean", brief.lint.length === 0, brief.lint);
    const compose = (emailed: boolean) =>
      composeWeekDecisions({ inputs, ownerName: username, tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedTrades: [], lineups: inputs.lineups, emailedClaims: emailed ? { sentAt: now.toISOString(), claims: brief.claims } as never : null });
    const withClaim = inputs.leagues.filter((l) => l.waivers?.length);
    // The leagues whose claim is still open at this clock: his game has not kicked off.
    const { claimTiming, openClaims } = await import("../src/lib/email/trade-desk/waivers");
    const open = withClaim.filter((l) => openClaims(l.waivers!.map((c) => claimTiming(c, now))).length);
    for (const emailed of [false, true]) {
      const home = compose(emailed);
      const when = emailed ? "after the brief sent" : "before a brief";
      for (const l of open) {
        const page = leagueWeekMoves({ items: home.items, holds: home.holds, tradeNotes: home.tradeNotes, lineups: inputs.lineups, leagueId: l.leagueId });
        check(`${when}: ${l.leagueName.trim()} shows its claim (${l.waivers![0].add.name}) on its page and /home`, page.claims.some((c) => c.claim.add.id === l.waivers![0].add.id) && home.items.some((i) => i.kind === "claim" && i.league_id === l.leagueId), page.claims.map((c) => c.title));
        check(`${when}: ${l.leagueName.trim()} has no "No claim" line beside it`, !page.holds.some((h) => h.add.id === l.waivers![0].add.id), page.holds.map((h) => h.line));
        const claim = page.claims[0]?.claim ?? null;
        if (isOneSeasonKind(l.kind)) check(`${when}: ${l.leagueName.trim()}'s plan moves on it`, buildSeasonPlan(l, { claim, hold: seasonPlanHold(l) }).move.kind === "move");
      }
      const said = JSON.stringify([home.items, home.holds, home.digest]);
      check(`${when}: nothing in the app compares one league's claim with another's`, !CROSS_LEAGUE.test(said), said.match(CROSS_LEAGUE)?.[0]);
      const emailedIds = new Set(brief.claims.map((c) => c.leagueId + c.add.id));
      check(`${when}: only the claims the email named are marked emailed`, home.items.every((i) => i.kind !== "claim" || i.delivery.emailed === emailedIds.has(i.league_id + i.claim.add.id)));
    }
    check("nor in the email", !CROSS_LEAGUE.test(brief.text + brief.html), brief.text.match(CROSS_LEAGUE)?.[0]);
    const cut = open.filter((l) => !brief.claims.some((c) => c.leagueId === l.leagueId));
    check("the email still caps its claim cards", brief.claims.filter((c) => c.reasonKind !== "empty_slot").length <= MAX_EMAIL_CLAIMS);
    check(`the email says how many more claims are in the app (${cut.length})`, cut.length ? new RegExp(`^${cut.length} more claims? worth making`, "m").test(brief.text) && cut.every((l) => brief.text.includes(`: https://www.dynastygeneral.app/leagues/${l.leagueId}`)) : !/more claims? worth making/.test(brief.text), brief.text.split("\n").filter((x) => /more claim/.test(x)));
    return cut.length;
  } finally {
    [console.error, console.warn] = [oe, ow];
    restore();
  }
}

(async () => {
  let cut = 0;
  for (const p of [true, false]) {
    cut += await run("Dec 19 capture", loadOr39Snapshot(), p);
    cut += await run("Dec 15 capture", loadPlayoffWeekSnapshot(), p);
    cut += await run("Latest capture", loadRealLeagueSnapshot("izzydabomb", { allowStale: true }), p);
  }
  console.log("");
  const { seasonCount } = await import("../src/lib/email/trade-desk/plans");
  check("the season plans headline counts read as English", seasonCount("Title run", 2) === "2 title runs" && seasonCount("Title run", 1) === "1 title run" && seasonCount("Bubble", 2) === "2 on the bubble" && seasonCount("Season over", 2) === "2 seasons over" && seasonCount("Out of the race", 1) === "1 out of the race");
  check("the captures hold claims the cap cut, so this test tests something", cut >= 2, cut);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
