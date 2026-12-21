/**
 * One answer to "who this team sells" (#995). On 2026-12-21 the welcome said
 * "Hold the core" in Dynasty Disasters while the Tuesday brief and the league
 * page said "Then sell Jordan Mason (27) for picks": the welcome and the scout
 * card read the age-curve drops, the plan card read the plan's own list.
 *
 * On the committed real-league snapshot, for every dynasty and keeper league,
 * the welcome move, its hero row, the scout card's move, the league page plan
 * card and the brief's plan section name the same first sale, or all hold.
 *
 *   npx tsx --tsconfig tsconfig.json evals/sell-list-agreement.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

/** The first player a printed sentence sells: "Then sell A (27), B ..." or "Sell A (27) for picks". */
const soldIn = (text: string): string | null => text.match(/\b[Ss]ell ([A-Z][^(]*?) \(\d/)?.[1] ?? null;

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, info: console.info, log: console.log };
  const errors: string[] = [];
  console.warn = () => {};
  console.info = () => {};
  console.log = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(String).join(" ").slice(0, 300));
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWelcomeFromLeagues, sellMismatches } = await import("../src/lib/email/welcome-send");
  const { buildWelcomeReads } = await import("../src/lib/email/welcome-read");
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildPlansSection, planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { planSells } = await import("../src/lib/strategy/posture/plan-read");
  const { isBuildPlan } = await import("../src/lib/strategy/posture/plan");
  type Scout = Extract<Awaited<ReturnType<typeof loadLeagueScout>>, { ok: true }>["scout"];

  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const start = ns.season_start_date ?? null;
  const built = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true });
  const plans = built.leagues.filter((l) => (l.kind === "dynasty" || l.kind === "keeper") && l.plan);
  const scouts = new Map<string, Scout>();
  await Promise.all(
    plans.map(async (l) => {
      const r = await loadLeagueScout({ username: snap.user.username, leagueId: l.leagueId, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: start, now });
      scouts.set(l.leagueId, r.ok ? r.scout : null);
    }),
  );
  const reads = buildWelcomeReads(built.leagues, scouts, "eval-key");
  const section = buildPlansSection({ leagues: built.leagues, cards: [], seasonStartDate: start, aheadWeek: built.resultsWeek + 1, now })!;
  const welcome = composeWelcomeFromLeagues({
    username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://www.dynastygeneral.app",
    unsubscribeUrl: "https://www.dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: built.leagues,
    resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: start, now, scouts, mapKey: "eval-key",
  });
  Object.assign(console, quiet);

  check("the snapshot has plan leagues that sell and plan leagues that hold", plans.some((l) => planSells(l.plan!).length > 0) && plans.some((l) => planSells(l.plan!).length === 0));
  for (const l of plans) {
    const want = planSells(l.plan!)[0]?.name ?? null;
    const r = reads.find((x) => x.leagueId === l.leagueId)!;
    const s = scouts.get(l.leagueId);
    const page = planCardFor(l, l.plan!, start, null, false, { now }).move.text;
    const entry = section.entries.find((e) => e.leagueId === l.leagueId)?.card.move.text ?? section.middles.find((m) => m.leagueName === l.leagueName)?.line ?? "";
    const label = `${l.leagueName} (${l.plan!.name}, ${want ?? "hold"})`;
    check(`${label}: the league page plan card`, soldIn(page) === want, page);
    check(`${label}: the brief's plan section`, entry !== "" && soldIn(entry) === want, entry);
    check(`${label}: the welcome move`, !!r.move && r.move.sell === want && soldIn(r.move.text) === want, r.move?.text);
    check(`${label}: the welcome prints that move`, !!r.move && welcome.text.includes(r.move.text));
    check(`${label}: the scout card's move`, !!s?.offseason?.move && soldIn(s.offseason.move.text) === want, s?.offseason?.move?.text ?? "no move");
    check(`${label}: a selling hero row names him`, !["teardown", "tank"].includes(l.plan!.category) || (want ? r.job.includes(want) : /^Hold/.test(r.job)), r.job);
    if (want) {
      check(`${label}: no hold printed beside the sale`, !/hold the core/i.test(`${r.move!.text} ${s?.offseason?.hold ?? ""}`));
      check(`${label}: the sale says why and when`, /past the (QB|RB|WR|TE) peak/.test(r.move!.text) && /Trades (reopen about|are open)/.test(r.move!.when ?? ""), `${r.move!.when} ${r.move!.text}`);
    }
    // The decay read is a fact, never the verb (CANONICAL_SOURCES, offseason read).
    check(`${label}: age-curve points only under Age watch`, !/gone by August/.test(r.move?.text ?? "") || /Age watch: /.test(r.move!.text), r.move?.text);
    // OR38: out of the race, the reader sees what is still at stake (his pick slots).
    if (l.plan!.outOfRace && l.plan!.nextFirsts.length) check(`${label}: out of the race names the pick at stake`, !!r.firsts || /1st projects/.test(r.move!.text) || /project /.test(r.move!.text), r.move?.text);
  }
  const dd = plans.find((l) => l.leagueName === "Dynasty Disasters");
  check("#995 Dynasty Disasters: the welcome sells Jordan Mason, as the brief does", reads.find((r) => r.leagueId === dd?.leagueId)?.move?.sell === "Jordan Mason");
  check("only build plans sell", plans.every((l) => isBuildPlan(l.plan!.category) || planSells(l.plan!).length === 0));

  check("no [welcome:sell-mismatch] on the real leagues", !errors.some((e) => e.includes("[welcome:sell-mismatch]")), errors.join(" | "));
  {
    // The detector: a scout that drops the plan's sale is reported, so an incident opens.
    const l = plans.find((x) => planSells(x.plan!).length > 0)!;
    const s = scouts.get(l.leagueId)!;
    const broken = new Map(scouts).set(l.leagueId, { ...s, offseason: { ...s.offseason!, move: { sells: [], text: "Hold." } } });
    check("a split between the scout and the plan is detected", sellMismatches(built.leagues, reads, broken).length === 1);
  }
  check("welcome lint clean", welcome.lint.length === 0, welcome.lint.join(" | "));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
