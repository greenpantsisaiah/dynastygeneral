/**
 * Plan card trade window in the fantasy playoffs (#587).
 *
 *   npx tsx --tsconfig tsconfig.json evals/plan-trade-window.test.ts
 *
 * The contend-or-sell verdict stands down once the fantasy playoffs start
 * (`nflWeek >= playoffWeekStart`). The plan card used to read the trade window
 * off that verdict, so from week 15 every dynasty and keeper plan printed
 * "Hold: no trade read this week." with no reason. The window now comes from
 * the canonical `tradeWindow` over each league's own rules (build-brief sets
 * `DeskLeague.tradeWindow`), so the hold names the deadline and the reopen date.
 *
 * Runs the live brief builder on the committed real-league snapshot
 * (izzydabomb) twice: as captured (week 13, regular season) and with the clock
 * at the first playoff week, where every plan league must still name its
 * deadline week and reopen date, and no rendered brief says "no trade read".
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { buildPlanCard } = await import("../src/lib/strategy/posture/plan-card");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);

  const quietly = async <T,>(f: () => Promise<T>): Promise<T> => {
    const q = { warn: console.warn, error: console.error, log: console.log };
    console.warn = () => {};
    console.error = () => {};
    console.log = () => {};
    try {
      return await f();
    } finally {
      Object.assign(console, q);
    }
  };
  const brief = (leagues: Awaited<ReturnType<typeof buildBriefLeagues>>["leagues"], resultsWeek: number, nflWeek: number) =>
    composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
      sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
    });

  console.log("1. Regular season (snapshot as captured): the window still matches the verdict's");
  const reg = await quietly(() => buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now }));
  const regPlans = reg.leagues.filter((l) => l.plan);
  check("every plan league carries its own trade window", regPlans.length >= 4 && regPlans.every((l) => !!l.tradeWindow), regPlans.map((l) => `${l.leagueName}:${l.tradeWindow ? "tw" : "none"}`).join(", "));
  for (const l of regPlans.filter((x) => x.verdict)) {
    check(`${l.leagueName.trim()}: league window equals the verdict's (one source, same answer)`, JSON.stringify(l.tradeWindow) === JSON.stringify(l.verdict!.trade_window), `${JSON.stringify(l.tradeWindow)} vs ${JSON.stringify(l.verdict!.trade_window)}`);
  }

  console.log("2. First playoff week: the verdict stands down, the plan still names the window");
  const playoffWeek = Math.min(...regPlans.map((l) => l.playoffRules?.playoffWeekStart ?? 99));
  check("the snapshot's plan leagues start their playoffs after the captured week", playoffWeek > ns.week && playoffWeek <= 18, String(playoffWeek));
  const po = await quietly(() => buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: playoffWeek, seasonType: "regular", logTag: "eval", now }));
  const poPlans = po.leagues.filter((l) => l.plan);
  check("plan leagues still read a plan in the playoffs", poPlans.length === regPlans.length, `${poPlans.length} vs ${regPlans.length}`);
  check("no plan league has a verdict in the playoffs (the bug's precondition)", poPlans.every((l) => !l.verdict), poPlans.filter((l) => l.verdict).map((l) => l.leagueName).join(", "));
  for (const l of poPlans) {
    const card = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, true, { now });
    const tw = l.tradeWindow;
    const name = l.leagueName.trim();
    check(`${name}: trades read closed in week ${playoffWeek}`, !!tw && !tw.open, JSON.stringify(tw));
    check(`${name}: the hold names the deadline week and the reopen date`, card.move.kind === "hold" && /trades closed after week \d+/.test(card.move.text) && /reopen about \w{3} \w{3} \d+/.test(card.move.text), card.move.text);
    check(`${name}: never "no trade read"`, !/no trade read/i.test(card.move.text), card.move.text);
    if (l.playoff?.status.kind === "eliminated" || l.playoff?.status.kind === "consolation") {
      check(`${name}: out of the title race, so no "lineup is the lever" line`, !/lever is the lineup/.test(card.move.text), card.move.text);
    }
    if (l.plan && ["rebuilder", "teardown", "tank"].includes(l.plan.category) && l.plan.nextFirsts.length) {
      check(`${name}: a build's hold names where its 1sts land`, !!card.pickSlots, card.move.text);
    }
  }
  const poBrief = brief(po.leagues, po.resultsWeek, playoffWeek);
  check("the playoff-week brief never says \"no trade read\"", !/no trade read/i.test(poBrief.text + poBrief.html));
  check("the playoff-week brief passes its content lint", poBrief.lint.length === 0, poBrief.lint.join(" | "));

  console.log("3. The remaining holds say why");
  const sample = poPlans[0]!;
  const noRules = planCardFor({ ...sample, tradeWindow: null }, sample.plan!, ns.season_start_date ?? null, null, true, { now });
  check("rules that did not load: the hold says Sleeper settings did not load", /Sleeper settings did not load this week/.test(noRules.move.text) && !/no trade read/i.test(noRules.move.text), noRules.move.text);
  const openNoVerdict = planCardFor({ ...sample, tradeWindow: { open: true, deadline_week: null }, verdict: null }, sample.plan!, ns.season_start_date ?? null, null, true, { now });
  check("trades open with no verdict: never claims no sale clears the bar", /trades are open, but no sale was priced this week/.test(openNoVerdict.move.text) && !/no sale clears the bar/.test(openNoVerdict.move.text), openNoVerdict.move.text);
  const outOfRace = buildPlanCard({ ...sample.plan!, category: "contender" }, { tradesClosed: true, deadlineWeek: 12, reopenLabel: "Mon Jan 4", playoffWeekStart: 15, playoffPct: null, sale: null, inBracket: true, outOfRace: true });
  check("a contender knocked out in the bracket gets its pick-slot line when it holds 1sts", sample.plan!.nextFirsts.length === 0 || outOfRace.pickSlots != null, outOfRace.move.text);

  console.log("4. One source in code");
  const plansSrc = readFileSync("src/lib/email/trade-desk/plans.ts", "utf8");
  check("plans.ts no longer reads verdict?.trade_window", !/verdict\??\.trade_window|\bv\??\.trade_window/.test(plansSrc));

  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
