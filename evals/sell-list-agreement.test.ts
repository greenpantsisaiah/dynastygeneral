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
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

(globalThis as { React?: unknown }).React = React;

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
  const snap = loadOr39Snapshot();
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
  const { offseasonRead } = await import("../src/lib/scout/offseason");
  const { OffseasonCard } = await import("../src/components/scout/league-scout-view");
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
  check("only a Middle team never sells", plans.every((l) => (l.plan!.category === "balanced") === (planSells(l.plan!).length === 0) || !l.plan!.sell.length));

  // The approved welcome (2026-12-19): a Contender wins the title first, then sells its aging RBs (design-qa on #1011).
  const fc = plans.find((l) => l.leagueName.trim() === "The Final Countdown")!;
  const fcRead = reads.find((r) => r.leagueId === fc.leagueId)!;
  check("The Final Countdown: win the title first, then sell Jonathan Taylor", fcRead.move!.text.startsWith("Win the title first. Then sell Jonathan Taylor (27) for picks."), fcRead.move!.text);
  check("The Final Countdown: the hero row is the approved one", fcRead.job === "Win now, sell aging RBs after", fcRead.job);
  {
    // Trades open during the season: a Contender holds, and no surface asks it to sell its starters.
    const open = { ...scouts.get(fc.leagueId)!, trade: { open: true as const }, offseason: null };
    const m = buildWelcomeReads([{ ...fc, tradeWindow: fc.tradeWindow ? { ...fc.tradeWindow, open: true } as never : fc.tradeWindow }], new Map([[fc.leagueId, open]]), "eval-key")[0];
    check("a Contender with trades open in season sells nobody", m.move!.sell === null && soldIn(m.move!.text) === null && /until the season is over/.test(m.move!.text) && m.job === "Win now", `${m.job}: ${m.move!.text}`);
    check("that hold is not a mismatch", sellMismatches([fc], [m], new Map([[fc.leagueId, open]])).length === 0);
  }

  // Every team with a sale says so in its hero row, by one rule.
  for (const l of plans) {
    const s = planSells(l.plan!)[0];
    const job = reads.find((r) => r.leagueId === l.leagueId)!.job;
    if (s) check(`${l.leagueName}: the hero row carries the sale`, job.includes(s.name) || job.includes(`sell aging ${s.position}s`), job);
  }

  // A held player gets no buyers and no price check on the scout card.
  for (const l of plans) {
    const o = scouts.get(l.leagueId)?.offseason;
    if (!o || !o.move || o.move.sells.length) continue;
    const html = renderToStaticMarkup(React.createElement(OffseasonCard, { read: o } as never));
    check(`${l.leagueName}: a hold names no buyers`, !/Most short at|Check their prices/.test(html));
  }
  {
    const vet = { name: "Joe Vet", position: "RB", age: 30, value: 20, id: "1" };
    const team = (id: number, plan: "contender" | "tank") => ({ rosterId: id, label: `Team ${id}`, plan, roster: null, build: plans[0].builds!.find((b) => b.isMe)! });
    const read = (planSells: (typeof vet)[], pickFloor: number | null) =>
      offseasonRead({ kind: "dynasty", trade: { open: true }, me: team(1, "tank"), opponents: [team(2, "contender")], drops: [{ name: "Joe Vet", position: "RB", age: 30, value: 20, lost: 5 }], totalTeams: 12, minLost: 4, planSells, pickFloor })!;
    const held = read([], 9);
    check("fixture: the drop prints buyers when the plan sells", !!read([vet], 9).sellGroups[0].short);
    check("a hold with an aging veteran prints no buyers", held.sellGroups.length === 1 && held.sellGroups[0].short === null);
    check("a hold with an aging veteran asks for no price check", !/Most short at|Check their prices/.test(renderToStaticMarkup(React.createElement(OffseasonCard, { read: held } as never))));

    // Claims steward on #1011: unpriced picks, so no surface says the sale brings back a pick.
    const un = read([vet], null).move!.text;
    check("unpriced: the scout card never says for picks", !/for picks/.test(un) && un.includes("Sell Joe Vet (30) while trades are open. Pick prices did not load, so this list is not checked against your cheapest pick."), un);
    const seller = plans.find((l) => l.leagueName === "Dynasty Disasters")!;
    const unpriced = { ...seller, plan: { ...seller.plan!, pickFloor: null } };
    const page = planCardFor(unpriced, unpriced.plan, start, null, false, { now }).move.text;
    check("unpriced: the plan card names him and never says for picks", soldIn(page) === "Jordan Mason" && !/for picks/.test(page), page);
    const w = buildWelcomeReads([unpriced], scouts, "eval-key")[0].move!.text;
    check("unpriced: the welcome names him and never says for picks", soldIn(w) === "Jordan Mason" && !/for picks|bring back a pick/.test(w), w);
  }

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
