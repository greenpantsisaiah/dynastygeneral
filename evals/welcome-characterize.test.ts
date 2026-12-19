/**
 * The welcome leads with a characterize-first read of every dynasty and
 * keeper team (Isaiah 2026-12-18 first principles; mockup v2 approved
 * 2026-12-19: "This is perfection"). Checked on the committed real-league
 * snapshot, all leagues together and each league alone:
 *   1. Characterize: each plan league gets one card with its plan, roster
 *      value and future-pick ranks, rooms, and the league's plans (or the
 *      reader's 1sts), all from the shared canonicals.
 *   2. Research: every finding printed is a WELCOME_RESEARCH line with its
 *      source, true of the roster it sits on (a "past the peak" player is past
 *      his position's peak window); a projected pick range never prints as
 *      its best end.
 *   3. Visual, email-safe: no SVG (Gmail strips it), no `background:`
 *      shorthand, every button cell carries bgcolor (OR12).
 *   4. Into the product: each card has a Coach link that carries the league
 *      and a question, and a league link.
 *
 *   npx tsx --tsconfig tsconfig.json evals/welcome-characterize.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  if (!ok) console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, info: console.info, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.info = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWelcomeFromLeagues } = await import("../src/lib/email/welcome-send");
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildWelcomeReads, WELCOME_RESEARCH } = await import("../src/lib/email/welcome-read");
  const { peakPosition } = await import("../src/lib/players/age-curve");
  const { planName } = await import("../src/lib/strategy/posture/plan");
  const { slotLabel } = await import("../src/lib/players/future-picks");
  type LeagueScout = Awaited<ReturnType<typeof loadLeagueScout>> extends infer R ? (R extends { ok: true; scout: infer S } ? S : never) : never;

  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const built = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true });
  const scouts = new Map<string, LeagueScout | null>();
  for (const l of built.leagues) {
    if ((l.kind !== "dynasty" && l.kind !== "keeper") || !l.plan) continue;
    const r = await loadLeagueScout({ username: snap.user.username, leagueId: l.leagueId, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now });
    scouts.set(l.leagueId, r.ok ? r.scout : null);
  }
  Object.assign(console, quiet);
  const KEY = "eval-key";
  const compose = (leagues: typeof built.leagues) =>
    composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
      unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now, scouts, mapKey: KEY,
    });

  const planLeagues = built.leagues.filter((l) => (l.kind === "dynasty" || l.kind === "keeper") && l.plan);
  check("the snapshot has plan leagues", planLeagues.length >= 2, String(planLeagues.length));
  const reads = buildWelcomeReads(built.leagues, scouts, KEY);
  const w = compose(built.leagues);
  check("all leagues: lint clean", w.lint.length === 0, w.lint.join(" | "));
  check("subject characterizes the teams", w.subject.startsWith(`Your ${reads.length} dynasty teams: `), w.subject);

  // 1. Characterize.
  check("one card per plan league", reads.length === planLeagues.filter((l) => l.plan!.valueRank != null).length, `${reads.length}`);
  for (const r of reads) {
    const l = built.leagues.find((x) => x.leagueId === r.leagueId)!;
    check(`${r.leagueName}: plan is the brief's plan`, r.plan.name === planName(l.plan!.category));
    check(`${r.leagueName}: ranks are the plan's`, r.valueRank === l.plan!.valueRank && r.futureRank === l.plan!.futureRank);
    check(`${r.leagueName}: card prints both ranks`, w.html.includes(`${ordinalOf(r.valueRank)} of ${r.teams}`) && w.html.includes(`${ordinalOf(r.futureRank)} of ${r.teams}`));
    check(`${r.leagueName}: rooms from the build`, !!r.rooms && r.rooms.length === 4);
    check(`${r.leagueName}: the league's plans or the reader's 1sts`, !!r.mix || !!r.firsts);
    if (r.mix) check(`${r.leagueName}: mix counts every team`, r.mix.reduce((s, m) => s + m.count, 0) === r.teams, String(r.mix.reduce((s, m) => s + m.count, 0)));
    check(`${r.leagueName}: map image is signed`, !!r.mapQuery && w.html.includes("/api/img/build-map?"));

    // 2. Research.
    if (r.research) {
      const src = WELCOME_RESEARCH[r.research.id];
      if (!r.researchRepeat) check(`${r.leagueName}: claim and source printed`, w.text.includes(src.claim) && w.text.includes(src.source));
      const rc = r.research;
      if (rc.id !== "wr_round") {
        for (const p of rc.players) check(`${r.leagueName}: ${p.name} past-peak mark matches the age curve`, p.past === (peakPosition(rc.pos, p.age) === "past"));
        const n = rc.players.filter((p) => p.past).length;
        if (n) check(`${r.leagueName}: the count is the strip's`, rc.mine.startsWith(`${n} of your top ${rc.players.length}`), rc.mine);
      } else {
        const best = [...l.plan!.nextFirsts].sort((a, b) => a.slot.lo - b.slot.lo)[0];
        check(`${r.leagueName}: best 1st printed as its range`, rc.mine.includes(slotLabel(best.slot)), rc.mine);
      }
    }
  }
  const seen = new Set<string>();
  for (const r of reads) {
    if (!r.research) continue;
    check(`${r.leagueName}: repeat flag is honest`, r.researchRepeat === seen.has(r.research.id));
    seen.add(r.research.id);
  }

  // 3. Email-safe.
  check("no inline SVG", !/<svg/i.test(w.html));
  check("no background shorthand", !/[";]\s*background:/.test(w.html));
  const buttonCells = [...w.html.matchAll(/<td([^>]*)><a href=/g)].map((m) => m[1]);
  check("every button cell has bgcolor", buttonCells.length > 0 && buttonCells.every((a) => /bgcolor=/.test(a)), String(buttonCells.length));
  check("no em dash", !w.html.includes("\u2014") && !w.text.includes("\u2014"));

  // 4. Into the product.
  for (const r of reads) {
    const coach = `/leagues/${encodeURIComponent(r.leagueId)}/coach?`;
    check(`${r.leagueName}: Coach link`, w.html.includes(coach) && /ask=What\+kind\+of\+team/.test(w.html));
  }

  // Each league alone.
  for (const l of built.leagues) {
    const one = compose([l]);
    check(`${l.leagueName} alone: lint clean`, one.lint.length === 0, one.lint.join(" | "));
    const isPlan = reads.some((r) => r.leagueId === l.leagueId);
    if (isPlan) check(`${l.leagueName} alone: one-team subject`, one.subject.startsWith(`${l.leagueName.trim()}: `), one.subject);
  }

  console.log(`welcome-characterize: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

function ordinalOf(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
