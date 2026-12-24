/**
 * "Your dynasty plans" (Isaiah, 2026-12-05).
 *
 *   npx tsx --tsconfig tsconfig.json evals/dynasty-plans.test.ts
 *
 * Part 1 pins the plan vocabulary and the rules to detect.ts: the distance to
 * the next plan is brute-forced against the classifier's own decision tree, so
 * a threshold change breaks it. Part 2 runs the live builders on the committed
 * real-league snapshot (izzydabomb): every plan word on the brief, the league
 * card and the banner comes from planName; each league reads the plan Isaiah
 * expects; redraft and best ball leagues get none; Coach's posture carries the
 * plan name.
 */

import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
(globalThis as { React?: unknown }).React = React;
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { postureFromRanks } from "../src/lib/strategy/posture/rules";
import {
  PLAN_NAME, PLAN_ORDER, distanceLine, isBuildPlan, distanceToNextPlan, planDefinition, planJob, planLineupNote, planMap, planMeans, planName, planVerdict, rankBar,
} from "../src/lib/strategy/posture/plan";
import { tradeReopens } from "../src/lib/strategy/verdict/trade-window";
import type { PostureCategory } from "../src/lib/strategy/posture/types";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("1. The vocabulary");
  const expected: Record<PostureCategory, string> = { contender: "Contender", win_now: "Win-now push", balanced: "Middle", rebuilder: "Patient build", teardown: "Teardown", tank: "Tank" };
  check("plan names are the approved six", PLAN_ORDER.every((c) => planName(c) === expected[c]) && PLAN_ORDER.length === 6);
  check("tank is defined by the classifier's rule", planDefinition("tank") === "bottom 3 in roster value with future picks in the bottom half, or the bottom third in both roster value and future picks");
  check("every plan has a definition, a job and a lineup note without em dashes or exclamation points", PLAN_ORDER.every((c) => [planDefinition(c), planJob(c), planLineupNote(c), planMeans(c)].every((t) => t.length > 10 && !/\u2014|!/.test(t))));
  check("the tank line says tank is not losing on purpose", planLineupNote("tank") === "Tank does not mean losing on purpose. Keep playing your best lineup every week.");
  check("no plan name is a raw category id", PLAN_ORDER.every((c) => planName(c) !== c && !/_/.test(planName(c))));

  console.log("2. The definitions match detect.ts (every league size 6 to 16)");
  let tankConverseOk = true;
  let tankOk = true, contenderOk = true, winNowOk = true, rebuilderOk = true, teardownOk = true;
  for (let n = 6; n <= 16; n++) {
    for (let v = 1; v <= n; v++) {
      for (let f = 1; f <= n; f++) {
        const read = (champ = false) => postureFromRanks({ valueRank: v, futureRank: f, totalTeams: n, recentChampion: champ }).category;
        const tankRule = (v > n - 3 && f > Math.ceil(n / 2)) || (v > (2 * n) / 3 && f > (2 * n) / 3);
        if (tankRule && read() !== "tank") tankOk = false;
        // The converse (design-qa #438): every team the classifier calls Tank fits the printed definition.
        if (read() === "tank" && !tankRule) tankConverseOk = false;
        if (v <= 3 && f <= Math.ceil(n / 2) && read() !== "contender") contenderOk = false;
        if (v <= 3 && f > Math.ceil(n / 2) && read() !== "win_now") winNowOk = false;
        if (v > Math.ceil(n / 2) && f <= Math.ceil(n / 2) && v <= n && read(false) !== "rebuilder") rebuilderOk = false;
        if (v > Math.ceil(n / 2) && f <= Math.ceil(n / 2) && read(true) !== "teardown") teardownOk = false;
      }
    }
  }
  check("bottom 3 with bottom-half picks, or bottom third in both, is Tank", tankOk);
  check("every Tank fits the printed definition (converse)", tankConverseOk);
  check("top 3 with top-half picks is Contender", contenderOk);
  check("top 3 with bottom-half picks is Win-now push", winNowOk);
  check("bottom half with top-half picks is Patient build", rebuilderOk);
  check("the same with a title in the last 2 seasons is Teardown", teardownOk);

  console.log("3. Distance to the next plan reads detect.ts");
  let distOk = true, minimalOk = true, nonNull = 0;
  for (let n = 6; n <= 16; n++) {
    for (let v = 1; v <= n; v++) {
      for (let f = 1; f <= n; f++) {
        for (const champ of [false, true]) {
          const d = distanceToNextPlan({ valueRank: v, futureRank: f, totalTeams: n, recentChampion: champ });
          const cur = postureFromRanks({ valueRank: v, futureRank: f, totalTeams: n, recentChampion: champ }).category;
          if (d.current !== cur) distOk = false;
          for (const step of [d.value, d.picks]) {
            if (!step) continue;
            nonNull++;
            const at = (r: number) => (step.axis === "value" ? postureFromRanks({ valueRank: r, futureRank: f, totalTeams: n, recentChampion: champ }) : postureFromRanks({ valueRank: v, futureRank: r, totalTeams: n, recentChampion: champ })).category;
            const from = step.axis === "value" ? v : f;
            if (at(step.toRank) !== step.plan || step.plan === cur || step.spots !== from - step.toRank) distOk = false;
            for (let r = from - 1; r > step.toRank; r--) if (at(r) !== cur) minimalOk = false;
          }
        }
      }
    }
  }
  check("every step lands on the plan the classifier reads at that rank", distOk, `${nonNull} steps`);
  check("no nearer rank already changes the plan", minimalOk);
  const europa = distanceToNextPlan({ valueRank: 8, futureRank: 9, totalTeams: 10 });
  check("8th in value of 10 reads Middle at 6th, 2 spots up", !!europa.value && distanceLine(europa.value) === "6th in roster value reads Middle, 2 spots up", europa.value ? distanceLine(europa.value) : "null");
  check("9th in picks of 10 reads Patient build at 5th, 4 spots up", !!europa.picks && distanceLine(europa.picks) === "5th in picks reads Patient build, 4 spots up", europa.picks ? distanceLine(europa.picks) : "null");
  const bar = rankBar(8, 10, europa.value);
  check("the bar puts 8th of 10 at 22%, the dashed line at 44% and the bottom third at 33%", bar.mePct === 22 && bar.tickPct === 44 && bar.thirdPct === 33, JSON.stringify(bar));
  const top = distanceToNextPlan({ valueRank: 1, futureRank: 1, totalTeams: 12 });
  check("a Contender with the best of both has nowhere higher to climb", top.value === null && top.picks === null);
  // This season's results can override the ranks (detect.ts, ad funnel audit 2026-12-04): a Tank-ranked
  // title contender reads Contender, and no rank climb changes that, so the card shows no distance.
  const seasonLed = distanceToNextPlan({ valueRank: 8, futureRank: 9, totalTeams: 10, category: "contender" });
  check("a season-led plan (ranks say Tank, season says Contender) shows no rank distance", seasonLed.current === "contender" && seasonLed.value === null && seasonLed.picks === null, JSON.stringify(seasonLed));

  console.log("4. The map and the verdict words");
  const cells = planMap(10);
  const mid = cells.filter((c) => c.plan === "balanced");
  check("Middle spans both pick rows of its column", mid.length === 1 && mid[0].rows.length === 2);
  check("the map has Contender and Win-now push over Patient build and Tank", ["contender", "win_now", "rebuilder", "tank"].every((p) => cells.some((c) => c.plan === p)));
  const base = { tradesClosed: false, playoffPct: 0.2, titleRace: "trail" as const, contending: true, leaks: 0 };
  check("Middle has no verdict", planVerdict({ ...base, category: "balanced" }) === null);
  check("a build plan at 50% playoff odds is ahead", planVerdict({ ...base, category: "rebuilder", playoffPct: 0.5 })?.label === "Ahead of plan");
  check("a build plan with one own 1st away is on plan, one leak", planVerdict({ ...base, category: "rebuilder", leaks: 1 })?.label === "On plan, one leak");
  check("a tank with trades closed is waiting on the offseason", planVerdict({ ...base, category: "tank", tradesClosed: true })?.label === "Waiting on the offseason");
  check("a patient build with trades closed is on plan", planVerdict({ ...base, category: "rebuilder", tradesClosed: true })?.label === "On plan");
  check("a contender that leads the title race is ahead", planVerdict({ ...base, category: "contender", titleRace: "lead" })?.label === "Ahead of plan");
  check("a contender under an average team's share is behind", planVerdict({ ...base, category: "contender", contending: false })?.label === "Behind plan");
  check("a contender otherwise is on plan", planVerdict({ ...base, category: "contender" })?.label === "On plan");
  check("a win-now push out of the title race is behind, never on plan (#676)", planVerdict({ ...base, category: "win_now", outOfRace: true })?.kind === "behind");
  check("a build plan out of the title race keeps its build verdict", planVerdict({ ...base, category: "rebuilder", outOfRace: true })?.label === "On plan");

  console.log("5. When trades reopen");
  const r = tradeReopens({ playoffWeekStart: 15, playoffTeams: 6, seasonStartDate: "2026-09-09" });
  check("a 3-round bracket from week 15 ends in week 17, reopening Mon Jan 4", r?.week === 17 && r?.label === "Mon Jan 4", JSON.stringify(r));
  const r2 = tradeReopens({ playoffWeekStart: 15, playoffTeams: 6, playoffRoundType: 1, seasonStartDate: "2026-09-09" });
  check("a two-week final pushes it to week 18 (Sunday)", r2?.week === 18 && r2?.label.startsWith("Sun"), JSON.stringify(r2));
  check("no season start date, no date", tradeReopens({ playoffWeekStart: 15, playoffTeams: 6, seasonStartDate: null }) === null);

  console.log("6. The real-league snapshot (izzydabomb)");
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  const brief = composeWeeklyBrief({
    ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
    sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
    appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
  });
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  const byName = (n: string) => leagues.find((l) => l.leagueName.startsWith(n));
  // Pinned to the committed snapshot (refreshed 2026-12-12: Finders Keepers is 3rd in roster value, and all 12
  // teams there hold the same picks, so it reads Contender on value alone, whatever its 3-10 record: #1131). Dynasty Disasters reads Teardown: Isaiah won it in 2024 (Sleeper's
  // prior-season bracket, served by the replay from draft-order-history since #786) and holds top-half picks, as production
  // reads it; the replay used to return no prior league, so the title was invisible. Read from the regular-season pin (Dec 12 capture), so a weekly refresh never moves them.
  const want: Array<[string, string]> = [["Europa", "Tank"], ["12 Man.", "Patient build"], ["Dynasty Disasters", "Teardown"], ["The Final Countdown", "Contender"], ["Finders Keepers", "Contender"]];
  for (const [name, plan] of want) {
    const l = byName(name);
    check(`${name} reads ${plan}`, !!l?.plan && planName(l.plan.category) === plan, l?.plan ? planName(l.plan.category) : "no plan");
  }
  const oneSeason = leagues.filter((l) => l.kind === "redraft" || l.kind === "best_ball");
  check("redraft and best ball leagues get no plan", oneSeason.length >= 3 && oneSeason.every((l) => !l.plan), oneSeason.map((l) => `${l.leagueName}:${l.plan ? "plan" : "none"}`).join(", "));
  check("each plan's distance reads the classifier it came from", leagues.filter((l) => l.plan).every((l) => l.plan!.distance.current === l.plan!.category));

  // The izzydabomb account has dynasty and one-season leagues, so the section reads "Your plans" (Isaiah, 2026-12-15).
  const after = brief.html.slice(brief.html.indexOf("Your plans"));
  const sec = after.slice(0, after.indexOf(`Week ${resultsWeek} across`) > 0 ? after.indexOf(`Week ${resultsWeek} across`) : undefined);
  check("the brief carries a Your plans section (dynasty and one-season leagues)", brief.html.includes("Your plans") && brief.text.includes("YOUR PLANS"));
  check("no raw category id or old label reaches the brief", !/REBUILDER|\brebuilder\b|win_now|\bbalanced\b|BALANCED/.test(brief.html + brief.text));
  const chips = [...sec.matchAll(/padding:2px 8px;border-radius:10px;background-color:#6D28D9;[^>]*>([^<]+)</g)].map((m) => m[1].replace(/&middot;/g, "·").replace(/&#39;/g, "'"));
  const seasonNames = ["Title run", "Title game", "Champion", "Playoff team", "Bubble", "Long shot", "Out of the race", "Season over"];
  check("every plan chip in the brief starts with a planName or a season plan name", chips.length >= 4 && chips.every((c) => Object.values(PLAN_NAME).some((n) => c.startsWith(n)) || seasonNames.includes(c)), chips.join(" | "));
  check("every one-season league gets a season plan, never 'no plan to track'", !/no plan to track/.test(brief.text) && oneSeason.every((l) => brief.text.includes(`${l.leagueName} (${l.kind === "best_ball" ? "best ball" : "redraft"}): `)));
  check("every plan section link lands on the named league's plan", leagues.filter((l) => l.plan && l.plan.category !== "balanced").every((l) => brief.html.includes(`/leagues/${l.leagueId}?username=izzydabomb&amp;src=email_brief#plan`)));
  check("every map and card cell with a background carries bgcolor", (sec.match(/<td[^>]*background-color/g) ?? []).every((t) => /bgcolor=/.test(t)) || !(sec.match(/<td[^>]*background-color/g) ?? []).length);
  check("the brief template version moved", (await import("../src/lib/email/weekly-brief")).WEEKLY_BRIEF_TEMPLATE_VERSION === "2026-12-24.desk-level-picks");
  check("the brief passes its content lint", brief.lint.length === 0, brief.lint.join(" | "));
  check("no posture percent reaches the brief", !/confidence/i.test(sec));

  // The league card and the banner.
  const { buildPlanCard } = await import("../src/lib/strategy/posture/plan-card");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const { PostureBanner } = await import("../src/components/league/posture-banner");
  const eu = byName("Europa")!;
  const card = planCardFor(eu, eu.plan!, ns.season_start_date ?? null, null, false);
  const html = renderToStaticMarkup(React.createElement(PlanCardView, { card, plan: eu.plan!, leagueId: eu.leagueId, leagueName: eu.leagueName, kind: eu.kind, dot: "#B91C1C", coachHref: "/c", otherPlans: null }));
  check("the league card has id plan and the Tank name", html.includes('id="plan"') && html.includes(">Tank<") && /Walk me through my tank plan/.test(html));
  check("the league card says tank is not losing on purpose", html.includes("Tank does not mean losing on purpose. Keep playing your best lineup every week."));
  // QA 2026-12-15: Europa's sell list leads with an RB (Jaylen Warren), so the WR room line must not say "that is what you sell".
  check("the strongest-room line is trade capital, never 'that is what you sell' beside a cross-room sell list", !/that is what you sell/.test(`${card.statLine} ${card.move.text}`) && (!eu.plan!.strongest || card.statLine.includes("your best trade capital")), card.statLine);
  check("the league card shows the verdict and the hold date", html.includes("Waiting on the offseason") && /Hold\./.test(html) && html.includes("Mon Jan 4"), card.move.text);
  check("the league card has the three folded parts", html.includes("How you&#x27;ll move up") && html.includes("All six plans") && html.includes("Wrong read? Say why"));
  check("the card's distance lines match detect.ts", html.includes("6th in roster value reads Middle, 2 spots up") || !eu.plan!.distance.value || html.includes(distanceLine(eu.plan!.distance.value)));
  check("the page card carries the league's dot", html.includes("background-color:#B91C1C"));
  check("the hold after the bold Hold. starts with a capital letter", /<b>Hold\.<\/b> [A-Z]/.test(html), html.match(/<b>Hold\.<\/b> .{0,30}/)?.[0]);
  const keeperHtml = renderToStaticMarkup(React.createElement(PlanCardView, { card, plan: eu.plan!, leagueId: eu.leagueId, leagueName: eu.leagueName, kind: "keeper", dot: null, coachHref: "/c", otherPlans: null }));
  check("a keeper league's card says keeper, never dynasty", /Your plan · .* · keeper/.test(keeperHtml) && !/· dynasty/.test(keeperHtml));

  console.log("7. Design-qa #438 blockers on the real snapshot");
  // 1. A hold never points at a brief that lands after trades lock.
  const dd = byName("Dynasty Disasters")!;
  const ddTw = dd.verdict?.trade_window;
  const tue = new Date("2026-12-08T13:00:00Z");
  const ddLast = planCardFor(dd, dd.plan!, ns.season_start_date ?? null, null, true, { now: tue });
  if (ddTw?.open && ddTw.deadline_week === 14) {
    check("Dynasty Disasters on the Tue Dec 8 brief: trades close Mon Dec 14, so no 'next brief' check", ddLast.move.text.includes("trades close Mon Dec 14, 12:00 PM CT") && !/next check/.test(ddLast.move.text), ddLast.move.text);
    // Pinned to a send before Tue Dec 8, not the snapshot's capture time (which is past it from Dec 9 on).
    const ddEarly = planCardFor(dd, dd.plan!, ns.season_start_date ?? null, null, true, { now: new Date("2026-12-04T18:00:00Z") });
    check("before that, the hold names the next brief's day", /the next check is the brief on Tue Dec 8\./.test(ddEarly.move.text), ddEarly.move.text);
    // #620: on Sat Dec 12 the card printed "trades close Thu Dec 10" beside an open window, and a trade had gone
    // through Fri Dec 11. Trades stay open through the deadline week: the card names its Monday until then.
    const ddSat = planCardFor(dd, dd.plan!, ns.season_start_date ?? null, null, true, { now: new Date("2026-12-12T13:00:00Z") });
    check("on Sat Dec 12 the hold still names Mon Dec 14 as ahead, never a past Thursday (#620)", ddSat.move.text.includes("trades close Mon Dec 14, 12:00 PM CT") && !/Thu Dec 10/.test(ddSat.move.text), ddSat.move.text);
    const ddAfter = planCardFor(dd, dd.plan!, ns.season_start_date ?? null, null, true, { now: new Date("2026-12-14T19:00:00Z") });
    check("after Mon Dec 14, noon CT the hold says the safe trade time has passed", /the safe time to trade, Mon Dec 14, 12:00 PM CT, has passed/.test(ddAfter.move.text) && !/trades close/.test(ddAfter.move.text), ddAfter.move.text);
    // design-qa on #628: a dynasty card keeps its reopen date through the passed day (no lose-then-regain flicker).
    check("after Mon Dec 14, noon CT the dynasty hold still names when trades reopen", /trades reopen about \w{3} \w{3} \d+/.test(ddAfter.move.text), ddAfter.move.text);
  } else {
    check("Dynasty Disasters' trade window is open through week 14 in the snapshot", false, JSON.stringify(ddTw));
  }
  // 2. A waiting plan names the league's claim instead of "nothing to do".
  const euClaim = planCardFor(eu, eu.plan!, ns.season_start_date ?? null, null, true, { now, claim: "Jacoby Brissett" });
  check("a waiting plan with a claim names the add", euClaim.verdictLine?.includes("add Jacoby Brissett") === true && !/Nothing to do/.test(euClaim.verdictLine ?? ""), euClaim.verdictLine ?? "");
  const euBrief = brief.claims.find((c) => c.leagueId === eu.leagueId);
  check("the brief never says 'Nothing to do' anywhere", !/Nothing to do/.test(brief.text));
  if (euBrief) check("the brief's Europa plan names the Europa claim", brief.text.includes(`add ${euBrief.add.name}`), euBrief.add.name);
  // 3. League shifts never offer a build plan's young core.
  for (const l of leagues.filter((x) => x.plan && ["rebuilder", "teardown", "tank"].includes(x.plan.category))) {
    const keep = l.plan!.keep.map((k) => k.name);
    const offers = (l.week?.shifts ?? []).map((s) => s.action ?? "").filter((a) => /Offer /.test(a));
    check(`${l.leagueName.trim()}: no seller line offers the young core`, offers.every((a) => keep.every((k) => !a.includes(`Offer ${k} (`))), offers.join(" | "));
  }
  // 4. The Middle row ends in a move or a hold.
  let mids = brief.text.split("\n").filter((x) => / reads Middle: /.test(x));
  if (!mids.length) {
    // No league reads Middle on this snapshot: read one through the same section builder by placing
    // Finders Keepers on Middle, so the rule is still checked on real-league facts.
    const { buildPlansSection } = await import("../src/lib/email/trade-desk/plans");
    const fkL = byName("Finders Keepers")!;
    const forced = leagues.map((l) => (l === fkL ? { ...l, plan: { ...l.plan!, category: "balanced" as PostureCategory, name: planName("balanced") } } : l));
    mids = (buildPlansSection({ leagues: forced, cards: [], seasonStartDate: ns.season_start_date, aheadWeek: ns.week, now })?.middles ?? []).map((x) => x.line);
  }
  check("every Middle row ends in a move or a hold", mids.length > 0 && mids.every((x) => /(Hold|Move): /.test(x)), mids.join(" | "));
  // 5. No plan prints its future 1st count twice.
  for (const l of leagues.filter((x) => x.plan && x.plan.category !== "balanced")) {
    const c = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, true, { now });
    const n = (`${c.verdictLine ?? ""} ${c.statLine}`.match(new RegExp(`\\b${l.plan!.firsts} future 1st`, "g")) ?? []).length;
    check(`${l.leagueName.trim()}: the 1st count prints once`, n <= 1, `${c.verdictLine} / ${c.statLine}`);
  }
  // The "ahead" verdict reads the raw chance: 49% is not ahead even though it prints as 50%.
  const near = buildPlanCard({ ...dd.plan!, leaks: [] }, { tradesClosed: true, deadlineWeek: 12, reopenLabel: null, playoffWeekStart: 15, playoffPct: 0.49, sale: null });
  check("a build at a raw 49% playoff chance is not ahead of plan", near.verdict?.kind !== "ahead", near.verdict?.label);

  // #531: rank words follow the printed odds. The Final Countdown on the committed snapshot.
  const { titleStanding } = await import("../src/lib/strategy/verdict/title-race");
  const fcl = byName("The Final Countdown")!;
  const fv = fcl.verdict;
  check("The Final Countdown: plan card and keep-or-sell verdict rank the title odds the same way", !!fcl.plan?.title && !!fv && fcl.plan.title.rank === fv.league.rank_by_title_odds && fcl.plan.title.tied === fv.league.tied_by_title_odds, JSON.stringify({ plan: fcl.plan?.title, v: fv?.league }));
  if (fcl.plan?.title?.rival && fv) {
    // Replay the reported week: this team and the best other team both print 30% (MacCheese13's page, Dec 8).
    const rivalId = Object.values(fv.league_odds).filter((o) => o.roster_id !== fv.roster_id).sort((a, b) => b.title_pct - a.title_pct)[0].roster_id;
    const tiedOdds = Object.values(fv.league_odds).map((o) => (o.roster_id === fv.roster_id ? 0.3049 : o.roster_id === rivalId ? 0.2961 : Math.min(o.title_pct, 0.2)));
    const meTie = 0.2961;
    const st = titleStanding(meTie, tiedOdds.filter((_, i) => Object.values(fv.league_odds)[i].roster_id !== fv.roster_id));
    check("a printed 30% tie at the top ranks both teams 1st", st.rank === 1 && st.tied === 1, JSON.stringify(st));
    const tie = buildPlanCard({ ...fcl.plan, title: { pct: meTie, ...st, rival: { manager: fcl.plan.title.rival.manager, pct: 0.3049 } } }, { tradesClosed: true, deadlineWeek: 12, reopenLabel: null, playoffWeekStart: 15, playoffPct: 0.9, sale: null });
    check("the tied plan card never says 2nd best or not yet the favorite", !/2nd best|not yet the favorite/.test(tie.verdictLine ?? "") && /tied for the best title chance: 30%, level with /.test(tie.verdictLine ?? ""), tie.verdictLine ?? "");
    const { titleRankWords, titleRankOf } = await import("../src/lib/strategy/verdict/title-race");
    check("the keep-or-sell line and the trade card stat say the same tie", titleRankWords(st) === "tied for the best chance" && titleRankOf(st, fv.league.teams) === `tied 1st of ${fv.league.teams}`);
    const trail = buildPlanCard({ ...fcl.plan, title: { pct: 0.2, ...titleStanding(0.2, [0.3049, 0.2]), rival: { manager: fcl.plan.title.rival.manager, pct: 0.3049 } } }, { tradesClosed: true, deadlineWeek: 12, reopenLabel: null, playoffWeekStart: 15, playoffPct: 0.9, sale: null });
    check("a team level with the 2nd-best odds reads tied for 2nd", /not yet the favorite: 20% for the title, tied for 2nd best/.test(trail.verdictLine ?? ""), trail.verdictLine ?? "");
  }

  check("the card shows no confidence percent", !/confidence|%/.test(html.replace(/width:[\d.]+%|left:[\d.]+%/g, "")));
  // The posture banner prints plan names, never the raw labels, and no confidence percent.
  const posture = (category: PostureCategory, lens: string) => ({
    category, confidence: 0.75, contender_window: { earliest_year: 2028, peak_year: 2028, why: "w" },
    future_capital: { by_season: { "2027": { round_1: 1, round_2: 0, round_3: 0, round_4_plus: 0 } }, total_value: 1, league_rank: 9, rank_total: 10, total_first_rounders: 1 },
    signals: ["s"], recommended_lens: lens, headline: "h",
  }) as unknown as import("../src/lib/strategy/posture/types").RosterPosture;
  const lenses: Record<PostureCategory, string> = { contender: "defend_window", win_now: "complete_contender", balanced: "balance_both", rebuilder: "patient_build", teardown: "preserve_capital", tank: "collect_picks" };
  for (const c of PLAN_ORDER) {
    const out = renderToStaticMarkup(React.createElement(PostureBanner, { posture: posture(c, lenses[c]) }));
    check(`the banner prints "${planName(c)}" and its definition`, out.includes(`>${planName(c)}<`) && out.includes(planDefinition(c, { totalTeams: 10 }).replace(/'/g, "&#x27;")), "");
    check(`the ${planName(c)} banner shows no confidence and no raw label`, !/confidence|REBUILDER|WIN-NOW|BALANCED|TEARDOWN|>TANK</.test(out));
  }
  check("the tank lens no longer says evaluate the teardown", !/Evaluate teardown/i.test(renderToStaticMarkup(React.createElement(PostureBanner, { posture: posture("tank", "collect_picks") }))));
  check("the tank lens says collect picks and young players", /Collect picks and young players/.test(renderToStaticMarkup(React.createElement(PostureBanner, { posture: posture("tank", "collect_picks") }))));

  console.log("8. Projected slots for the 1sts a team holds (#258 AC 3)");
  const { projectedDraftSlots, slotLabel } = await import("../src/lib/players/future-picks");
  const { pickSlotsLine } = await import("../src/lib/strategy/posture/plan-card");
  const rr = (roster_id: number, wins: number, losses: number, ties = 0) => ({ roster_id, wins, losses, ties });
  const sl = projectedDraftSlots([rr(1, 0, 12), rr(2, 3, 9), rr(3, 3, 9), rr(4, 10, 2)]);
  check("the worst record projects 1.01", sl?.get(1)?.lo === 1 && sl?.get(1)?.hi === 1 && slotLabel(sl!.get(1)!) === "1.01");
  check("teams level on record share a range, never a guessed order", slotLabel(sl!.get(2)!) === "1.02 or 1.03" && slotLabel(sl!.get(3)!) === "1.02 or 1.03");
  check("three-way ties read as a span", slotLabel({ lo: 4, hi: 6 }) === "1.04 to 1.06");
  check("the best record projects last", slotLabel(sl!.get(4)!) === "1.04");
  check("a tie counts half a win", projectedDraftSlots([rr(1, 5, 6, 1), rr(2, 5, 7)])?.get(2)?.lo === 1);
  check("no games played, no projection", projectedDraftSlots([rr(1, 0, 0), rr(2, 0, 0)]) === null);
  for (const l of leagues.filter((x) => x.plan)) {
    const p = l.plan!;
    check(`${l.leagueName.trim()}: every projected 1st carries a standing (record, or max points where the league drafts by them) and a slot inside the league`, p.nextFirsts.every((x) => (p.slotBasis === "max_points" ? /^[\d,]+\.\d max points$/ : /^\d+-\d+(-\d+)?$/).test(x.standing) && x.slot.lo >= 1 && x.slot.hi <= p.totalTeams && x.slot.lo <= x.slot.hi), JSON.stringify(p.nextFirsts));
  }
  const fk = byName("Finders Keepers")!;
  const fkCard = planCardFor(fk, fk.plan!, ns.season_start_date ?? null, null, false, { now });
  check("Finders Keepers (3-10, trades closed): the hold names its 1st at 1.01, labelled by current standings", fkCard.pickSlots === "By current standings, your 2027 1st projects 1.01 (your own, 3-10)." && fkCard.move.kind === "hold" && fk.plan!.record.wins === 3, fkCard.pickSlots ?? "none");
  // #676: a team out of the title race (eliminated or consolation) never reads a bracket line, on the brief or the page.
  // The committed snapshot is captured before week 15; the Tue Dec 15 send reads the posted bracket (week 14 final).
  const sendDec15 = new Date("2026-12-15T13:00:00Z");
  Object.assign(console, { warn: () => {}, error: () => {}, log: () => {} });
  const wk15 = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: 15, seasonType: ns.season_type, logTag: "eval", now: sendDec15 });
  const brief15 = composeWeeklyBrief({
    ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
    sleeperUsername: snap.user.username, tier: "pro", leagues: wk15.leagues, resultsWeek: wk15.resultsWeek, nflWeek: 15, seasonStartDate: ns.season_start_date, season: ns.season,
    appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: sendDec15, preview: true,
  });
  Object.assign(console, quiet);
  const outLeagues = wk15.leagues.filter((l) => l.plan && (l.playoff?.status.kind === "eliminated" || l.playoff?.status.kind === "consolation"));
  check("week 15: Finders Keepers is a win plan out of the title race", outLeagues.some((l) => l.leagueName.startsWith("Finders Keepers") && l.plan!.category === "contender" && l.playoff!.status.kind === "eliminated"), outLeagues.map((l) => `${l.leagueName}:${l.playoff!.status.kind}`).join(", "));
  for (const l of outLeagues) {
    for (const named of [true, false]) {
      const c = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, named, { now: sendDec15 });
      const words = [c.verdictLine ?? "", c.statLine, c.move.text, c.rootLine ?? "", c.pickSlots ?? ""].join(" ");
      check(`week 15, ${l.leagueName.trim()} (${l.playoff!.status.kind}, ${named ? "brief" : "page"}): no bracket line, and a win plan is not On plan`, !/bracket|this week's test/.test(words) && (isBuildPlan(l.plan!.category) || c.verdict?.kind !== "on_plan"), `${c.verdict?.label}: ${words}`);
    }
  }
  // #258: a team out of the race reads a build or sell job and lineup note, never Middle's "choose a direction" or Win-now's "spend picks".
  for (const l of new Set([...outLeagues, ...wk15.leagues.filter((x) => x.plan?.outOfRace)])) {
    {
      const c = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, true, { now: sendDec15 });
      const text = `${c.job} ${c.lineupNote}`;
      check(`#258 ${l.leagueName.trim()} (${l.plan!.name}, out of the race): job is build or sell, not choose a direction or spend picks`, /^(Sell|Build|Grow|Collect|This season is decided, so the job is to (sell|build))\b/.test(c.job) && !/choose a direction|spend picks|does not ask for a sale/i.test(text), text);
    }
  }
  // The snapshot's 12 Man. is 7-6; replay the live 0-13 Middle read on the same league (Middle out of the race, trades open and closed).
  {
    const twl = wk15.leagues.find((x) => x.leagueName.startsWith("12 Man."))!;
    for (const open of [true, false]) {
      const asMiddle = { ...twl.plan!, category: "balanced" as const, name: "Middle", outOfRace: "title" as const };
      const lg = { ...twl, tradeWindow: twl.tradeWindow ? { ...twl.tradeWindow, open } : twl.tradeWindow } as typeof twl;
      const c = planCardFor(lg, asMiddle, ns.season_start_date ?? null, null, true, { now: sendDec15 });
      check(`#258 Middle out of the race (trades ${open ? "open" : "closed"}): build or sell job, no "choose a direction"`, /^This season is decided, so the job is to (sell|build)/.test(c.job) && !/::/.test(c.jobLine) && (open || /Trades reopen about [A-Z][a-z]{2} [A-Z][a-z]{2} \d+\./.test(c.job) || !lg.tradeWindow) && !/choose a direction|does not ask for a sale|while you choose/i.test(`${c.job} ${c.lineupNote}`) && c.name === "Middle", `${c.job} ${c.lineupNote}`);
    }
    const { planJobFor } = await import("../src/lib/strategy/posture/plan");
    check("#258 Middle still in the race keeps 'Choose a direction'", /Choose a direction/.test(planJobFor("balanced", { outOfRace: false })));
  }
  // #988 on the closed-window clock the council read: the hold's "Then sell ... for picks" never names a player under the cheapest pick.
  {
    const dd15 = wk15.leagues.find((x) => x.leagueName.startsWith("Dynasty Disasters"))!;
    const c = planCardFor(dd15, dd15.plan!, ns.season_start_date ?? null, null, true, { now: sendDec15 });
    const tail = `${c.move.text} ${brief15.text}`.match(/Then sell [^.]* for picks\./g) ?? [];
    check("#988 week 15 Dynasty Disasters: the sell-for-picks line prints and names Jordan Mason, never Kalif Raymond", tail.length > 0 && tail.some((t) => t.includes("Jordan Mason")) && tail.every((t) => !t.includes("Kalif Raymond")), tail.join(" | ") || c.move.text);
  }
  const outMid = outLeagues.filter((l) => l.plan!.category === "balanced" || l.plan!.category === "win_now" || l.plan!.category === "contender");
  check("#258 week 15: at least one out-of-race win or Middle plan is covered (Finders Keepers)", outMid.some((l) => l.leagueName.startsWith("Finders Keepers")), outMid.map((l) => l.leagueName).join(", "));
  check("#258 week 15: out-of-race plan keeps its plan name (vocabulary unchanged)", outMid.every((l) => planCardFor(l, l.plan!, ns.season_start_date ?? null, null, true, { now: sendDec15 }).name === l.plan!.name));
  check("week 15 brief: no plan tells an out-of-race team the bracket is this week's test", !/bracket in (Finders Keepers|Europa|12 Man\.|Dynasty Disasters)/.test(brief15.text), brief15.text.match(/Built to win[^\n]*/g)?.join(" | "));
  check("week 15 brief: Finders Keepers' plan says it is out of the title race, as its week line does", /Built to win, but out of the title race in Finders Keepers/.test(brief15.text) && /Finders Keepers[^\n]*Out of the playoffs/.test(brief15.text));
  const fcIn = wk15.leagues.find((l) => l.leagueName.startsWith("The Final Countdown"))!;
  check("week 15: a contender still in the bracket keeps its bracket line", /bracket in The Final Countdown is this week's test/.test(brief15.text) || fcIn.playoff?.status.kind === "bye", fcIn.playoff?.status.kind);
  // #1132 (12 Man., Dec 24): "root for Mafew666 to lose. You hold their 2027 1st." printed in the playoffs, after the records that
  // set the printed slot were final. A team can still hold another team's 1st; there is no loss left to root for.
  {
    const cards = wk15.leagues.filter((l) => l.plan).map((l) => ({ name: l.leagueName.trim(), held: l.plan!.heldFirsts.filter((h) => h.season === "2027").length, card: planCardFor(l, l.plan!, ns.season_start_date ?? null, null, true, { now: sendDec15 }) }));
    check("#1132 week 15: some team still holds another team's next 1st", cards.some((c) => c.held > 0), cards.map((c) => `${c.name} ${c.held}`).join(", "));
    const wk14Roots = leagues.filter((l) => l.plan).map((l) => planCardFor(l, l.plan!, ns.season_start_date ?? null, null, true, { now }).rootLine).filter(Boolean);
    check("#1132 regular season: the root-against line still prints while games move the records", wk14Roots.some((r) => /to lose\. You hold their 2027 1sts?\./.test(r!)), `${wk14Roots.length}`);
    check("#1132 week 15: no plan roots for a team to lose once records are final", cards.every((c) => c.card.rootLine == null) && !/root for [^.]* to lose/i.test(brief15.text), cards.map((c) => c.card.rootLine).filter(Boolean).join(" | "));
  }
  // #717: a team on a first-round bye (The Final Countdown, seed 2) has no game this week, so its plan never calls the bracket
  // this week's test or the lineup this week's lever; it names the next game, as the week table does. Brief, text twin and page.
  const byeLeagues = wk15.leagues.filter((l) => l.plan && l.playoff?.status.kind === "bye");
  check("#717 week 15: The Final Countdown is on a first-round bye", byeLeagues.some((l) => l.leagueName.startsWith("The Final Countdown")), byeLeagues.map((l) => l.leagueName).join(", "));
  for (const l of byeLeagues) {
    for (const named of [true, false]) {
      const c = planCardFor(l, l.plan!, ns.season_start_date ?? null, null, named, { now: sendDec15 });
      const words = [c.verdictLine ?? "", c.statLine, c.move.text, c.rootLine ?? "", c.pickSlots ?? ""].join(" ");
      const next = l.playoff!.status.next;
      check(`#717 week 15, ${l.leagueName.trim()} (bye, ${named ? "brief" : "page"}): no "this week's test" or lineup lever`, !/this week's test|lever is the lineup/.test(words), words);
      if (!isBuildPlan(l.plan!.category) && c.verdict?.kind === "on_plan") check(`#717 week 15, ${l.leagueName.trim()} (bye, ${named ? "brief" : "page"}): the card says no game this week and names the next one`, !!next && /no game this week[^.]*, so no lineup to set\./.test(c.verdictLine ?? "") && new RegExp(`(round ${next.round}|title game)[^.]*week ${next.week}`).test(words), words);
    }
  }
  for (const l of byeLeagues) check(`#717 week 15 brief, ${l.leagueName.trim()}: no plan line calls a bye week this week's test`, !new RegExp(`bracket in ${l.leagueName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is this week's test`).test(brief15.text) && !new RegExp(`bracket in ${l.leagueName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is this week's test`).test(brief15.html ?? ""));
  check("#717 week 15 brief: the lineup lever never sits in a bye league's plan", byeLeagues.every((l) => !new RegExp(`${l.leagueName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\n]*lever is the lineup`).test(brief15.text)));
  const euCard = planCardFor(eu, eu.plan!, ns.season_start_date ?? null, null, true, { now });
  check("Europa (Tank, trades closed): the hold names the 1st's projected slot", /By current standings in Europa, your 2027 1st projects 1\.\d\d/.test(euCard.pickSlots ?? ""), euCard.pickSlots ?? "none");
  const tw = byName("12 Man.")!;
  const twCard = planCardFor(tw, tw.plan!, ns.season_start_date ?? null, null, false, { now });
  check("12 Man.: a 1st held from another team names that team and its record", tw.plan!.nextFirsts.some((x) => x.from) && tw.plan!.nextFirsts.every((x) => !x.from || (twCard.pickSlots ?? "").includes(`from ${x.from}, ${x.standing}`)), twCard.pickSlots ?? "none");
  const fc = byName("The Final Countdown")!;
  const fcCard = planCardFor(fc, fc.plan!, ns.season_start_date ?? null, null, false, { now });
  check("a contender holding only its own 1st gets no slot line (its late 1st is not the story)", fcCard.pickSlots === null, fcCard.pickSlots ?? "none");
  check("Dynasty Disasters: its own 2027 1st is traded, so it is never listed as 'your own'", !byName("Dynasty Disasters")!.plan!.nextFirsts.some((x) => x.from === null) || !byName("Dynasty Disasters")!.plan!.leaks.some((x) => x.season === "2027"));
  check("the slot line is null when a team holds no next 1st", pickSlotsLine({ ...eu.plan!, nextFirsts: [] }) === null);
  const pageHtml = renderToStaticMarkup(React.createElement(PlanCardView, { card: fkCard, plan: fk.plan!, leagueId: fk.leagueId, leagueName: fk.leagueName, kind: fk.kind, dot: null, coachHref: "/c", otherPlans: null }));
  check("the league page card prints the slot line after the hold", pageHtml.includes("By current standings, your 2027 1st projects 1.01 (your own, 3-10)."));
  check("the brief prints the slot line for a closed-window build", /By current standings in (Europa|12 Man\.|Finders Keepers)/.test(brief.text));

  // #988: a sell-for-picks name is worth at least the league's cheapest tradable pick (cheapestFuturePick).
  {
    const { cheapestFuturePick } = await import("../src/lib/players/value-mode");
    const prices = new Map([["2027:1:early", 40], ["2027:3:late", 11], ["2027:4:late", 9], ["2027:5:late", 4], ["2026:4:late", 1], ["2028:2", 15]]);
    const low = cheapestFuturePick(prices, "2026", 4);
    check("#988 cheapestFuturePick: lowest future pick inside the league's rounds (no past season, no round 5 in a 4-round draft)", low?.value === 9 && low.pick === "2027 4th (late)", JSON.stringify(low));
    check("#988 cheapestFuturePick: null when no pick is priced", cheapestFuturePick(new Map(), "2026", 4) === null);
    check("#988 Dynasty Disasters: Kalif Raymond is not on the sell list (priced under the cheapest pick)", !dd.plan!.sell.some((x) => x.name === "Kalif Raymond"), JSON.stringify(dd.plan!.sell.map((x) => x.name)));
    check("#988 Dynasty Disasters: Jordan Mason, a real sell, stays on the list", dd.plan!.sell.some((x) => x.name === "Jordan Mason"), JSON.stringify(dd.plan!.sell.map((x) => x.name)));
  }
  // Coach reads the same plan name.
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  console.warn = () => {};
  console.error = () => {};
  const coach = await buildCoachPrompt({ leagueId: eu.leagueId, username: "izzydabomb", message: "Walk me through my tank plan", activePlays: [], companionBeat: null, userId: "anonymous-dev" }).finally(() => Object.assign(console, quiet));
  const cp = coach.ok ? (coach.contextPayload as { posture?: { plan?: string; plan_means?: string; confidence?: unknown; next_plan?: string[] } | null }).posture : null;
  check("Coach's posture carries the plan name and definition", coach.ok && cp?.plan === "Tank" && cp?.plan_means === planMeans("tank", { totalTeams: eu.plan!.totalTeams }), JSON.stringify(cp)?.slice(0, 120));
  check("Coach's posture carries no confidence percent", !!cp && cp.confidence === undefined);
  check("Coach's posture carries the distance to the next plan", !!cp && (cp.next_plan?.length ?? 0) > 0 && cp.next_plan!.every((l) => /spots? up$/.test(l)), cp?.next_plan?.join(" | "));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
