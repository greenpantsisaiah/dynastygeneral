/**
 * A tie in future picks never decides a team's plan (#1131, customer seats, 2026-12-24, Finders Keepers).
 * Nobody there had traded a future pick, so all 12 teams held the same picks, yet the page read "1st in
 * picks" for one and "12th in picks" for another: the order Sleeper lists rosters. That order made one
 * team a Tank and another a Patient build.
 *
 * Every team in every dynasty and keeper league of the committed capture, with the roster list as
 * Sleeper sent it and reversed: same rank, same plan, same words.
 */
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

async function main() {
  const { postureFromRanks, sharedRank } = await import("../src/lib/strategy/posture/rules");
  const { distanceLine, distanceToNextPlan, pickRankWords } = await import("../src/lib/strategy/posture/plan");

  console.log("1. The rule");
  check("equal totals share a rank", JSON.stringify([9, 5, 5, 1].map((v) => sharedRank([9, 5, 5, 1], v))) === '[{"first":1,"last":1},{"first":2,"last":3},{"first":2,"last":3},{"first":4,"last":4}]');
  check("a sum that differs only by float noise is level", sharedRank([0.1 + 0.2, 0.3], 0.3).last === 2);
  check("ranks in words", [pickRankWords(8, 8, 12), pickRankWords(3, 8, 12, { of: true }), pickRankWords(1, 12, 12, { of: true })].join("|") === "8th|tied 3rd to 8th of 12|level with all 12");
  const all = (valueRank: number) => postureFromRanks({ valueRank, futureRank: 1, futureRankLast: 12, totalTeams: 12 });
  check("everyone level: top 3 in value is Contender, never told to spend picks", [1, 2, 3].every((v) => all(v).category === "contender"));
  check("everyone level: every other team is Middle, never Tank or Patient build", [4, 5, 6, 7, 8, 9, 10, 11, 12].every((v) => all(v).category === "balanced"));
  let kept = true;
  for (let n = 6; n <= 16; n++) for (let v = 1; v <= n; v++) for (let a = 1; a <= n; a++) for (let b = a; b <= n; b++) for (const recentChampion of [false, true]) {
    const each = new Set(Array.from({ length: b - a + 1 }, (_, i) => postureFromRanks({ valueRank: v, futureRank: a + i, totalTeams: n, recentChampion }).category));
    const got = postureFromRanks({ valueRank: v, futureRank: a, futureRankLast: b, totalTeams: n, recentChampion });
    if (each.size === 1 ? !each.has(got.category) || got.picksLevel : got.category !== (v <= 3 ? "contender" : "balanced") || !got.picksLevel) kept = false;
  }
  check("a tie changes a plan only when the ranks inside it disagree (n = 6 to 16)", kept);
  const step = distanceToNextPlan({ valueRank: 12, futureRank: 1, futureRankLast: 12, totalTeams: 12 }).picks;
  check("the next plan out of a tie is holding its top rank alone", !!step && distanceLine(step) === "1st in picks outright reads Patient build", step);

  console.log("2. Every team in the real leagues, roster order as sent and reversed");
  const snap = loadRegularSeasonSnapshot();
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { getLeaguesForUser, getRosters, getLeagueUsers } = await import("../src/lib/sleeper");
    const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
    const { buildLeagueContext } = await import("../src/lib/engine/league-context");
    const { classifyRosterPosture, rosterValueRank } = await import("../src/lib/strategy/posture/detect");
    const { buildPlanRead } = await import("../src/lib/strategy/posture/plan-read");
    const { buildPlanCard } = await import("../src/lib/strategy/posture/plan-card");
    const { leagueKind } = await import("../src/lib/email/build-brief");
    const uid = snap.user.user_id;
    let teams = 0;
    for (const lg of await getLeaguesForUser(uid, (snap.nfl_state as { season: string }).season)) {
      const kind = leagueKind(lg);
      if (kind !== "dynasty" && kind !== "keeper") continue;
      const [rosters, users, draftState] = await Promise.all([getRosters(lg.league_id), getLeagueUsers(lg.league_id), resolveDraftState(lg.league_id, uid)]);
      const ctx = await buildLeagueContext({ league: lg, rosters, users, draftState, mySleeperUserId: uid });
      const vals = ctx.pricedPool.playerValuesById;
      const read = (s0: LeagueSnapshot, id: number) => {
        const s = { ...s0, rosters: s0.rosters.map((r) => ({ ...r, is_me: r.roster_id === id })) } as LeagueSnapshot;
        const valueRank = rosterValueRank({ snap: ctx.snapshot, rosterId: id, valueOf: (p) => vals[p] });
        const posture = classifyRosterPosture({ snap: s, myRosterId: id, myCurrentValueRank: valueRank, totalTeams: s.total_teams });
        const plan = buildPlanRead({ snap: s, posture, valueRank, playerOf: () => null, valueOf: (p) => vals[p] })!;
        const card = buildPlanCard(plan, { tradesClosed: true, deadlineWeek: 12, reopenLabel: null, playoffWeekStart: 15, playoffPct: null, sale: null });
        return { posture, plan, card, words: [posture.headline, ...posture.signals, card.definitionLine, card.verdictLine, card.statLine].join(" ") };
      };
      const flipped = { ...ctx.snapshot, rosters: [...ctx.snapshot.rosters].reverse() } as LeagueSnapshot;
      const moved: string[] = [];
      const falseClaims: string[] = [];
      for (const r of ctx.snapshot.rosters) {
        teams++;
        const a = read(ctx.snapshot, r.roster_id);
        const b = read(flipped, r.roster_id);
        if (a.words !== b.words || a.plan.category !== b.plan.category) moved.push(`${r.roster_id}: ${a.plan.name} / ${b.plan.name}`);
        if (/picks are in place/.test(a.words) && a.plan.heldFirsts.length === 0) falseClaims.push(a.words);
        if (process.env.PLANS) console.log(`      ${lg.name} | ${r.roster_id} | ${a.plan.name} | ${a.words}`);
        if (lg.name.startsWith("Finders Keepers") && r === ctx.snapshot.rosters[0]) {
          check("Finders Keepers: the card says every team is level", /level with all 12 in picks/.test(a.card.ranks) && /level with all 12 in future picks/.test(a.posture.headline), a.words);
        }
      }
      check(`${lg.name.trim()}: no plan or rank depends on roster order`, moved.length === 0, moved);
      check(`${lg.name.trim()}: "the picks are in place" only with another team's 1st`, falseClaims.length === 0, falseClaims);
    }
    check("the capture covers all 58 teams", teams === 58, teams);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
