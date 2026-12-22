/**
 * One answer per lineup hole (#1036).
 *
 * A starting spot that is empty or held by a player who can't play had two builders: the lineup card
 * (buildLeagueLineup: bench fit, slide, free agent and his drop, or "no pickup worth a cut") and the claim card
 * (waiverClaims: its own add and value-ordered drop). On one page they disagreed:
 *   - 777. (thomas798354), Sun Dec 20: "nobody outside this week's lineup can be cut for free agent Colby
 *     Parkinson" beside "Add Colby Parkinson, drop Bucky Irving".
 *   - 12 Man. (lincolnenglish), Dec 22 production: two different adds and drops for one empty RB spot.
 *
 * The lineup builder's answer is the one answer (claimsBesideLineup): a claim for a hole shows on /home, the league
 * page and the Game Day email only when it names the same add and drop.
 *
 * Real data: the committed Dec 22 capture (week 16). Part 1 sweeps Isaiah's seat in every league plus the two named
 * seats; part 2 takes the real 12 Man. claim and its real hole and changes only the lineup's answer.
 *
 *   npx tsx --tsconfig tsconfig.json evals/one-fill-per-hole.test.ts
 */
import { loadRealLeagueSnapshot, type RealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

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
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { buildLineupDesk } = await import("../src/lib/email/game-day/panel");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { NO_CLAIM_NOTE } = await import("../src/lib/email/game-day/moves");
  const H = await import("../src/lib/decisions/hole-calls");
  type Claim = import("../src/lib/email/trade-desk/waivers").WaiverClaim;

  const base = loadRealLeagueSnapshot("izzydabomb");
  const nfl = base.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const now = new Date(base.captured_at);

  const seat = async (username: string, leagueName?: string) => {
    const entries = leagueName ? base.leagues.filter((l) => String(l.league.name).trim() === leagueName) : base.leagues;
    const u = leagueName ? (entries[0].users as Array<{ user_id: string; display_name: string }>).find((x) => x.display_name === username)! : { user_id: (base.user as { user_id: string }).user_id };
    const snap = { ...base, user: { user_id: u.user_id, username, display_name: username }, leagues: entries } as unknown as RealLeagueSnapshot;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    console.log = () => {};
    try {
      const inputs = await loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "one-fill" });
      const compose = (lineups: typeof inputs.lineups) =>
        composeWeekDecisions({ inputs, ownerName: "T", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups });
      const res = await loadLineupPanel({ username, season: nfl.season, week: nfl.week, now, logTag: "one-fill" });
      if ("error" in res) throw new Error(res.error);
      return { inputs, compose, panel: res.panel, userNames: res.userNames };
    } finally {
      console.log = log;
      restore();
    }
  };

  console.log("\n1. Every claim shown beside a hole names the lineup card's add and drop");
  let holesSeen = 0;
  let holeClaims = 0;
  const seats: Array<[string, string | undefined]> = [["izzydabomb", undefined], ["lincolnenglish", "12 Man."], ["thomas798354", "777."]];
  let twelve: Awaited<ReturnType<typeof seat>> | null = null;
  for (const [username, league] of seats) {
    const s = await seat(username, league);
    if (league === "12 Man.") twelve = s;
    const calls = s.panel.leagues.flatMap(H.holeCalls);
    holesSeen += calls.length;
    check(`${username}: the lineup desk carries every hole`, JSON.stringify(s.inputs.lineups?.holeCalls ?? []) === JSON.stringify(calls), { desk: s.inputs.lineups?.holeCalls?.length, panel: calls.length });
    const items = s.compose(s.inputs.lineups).items.filter((i) => i.kind === "claim");
    for (const i of items) {
      const h = H.holeFor(i.claim, calls);
      if (!h) continue;
      holeClaims++;
      check(`${username} / ${i.claim.leagueName}: the ${i.claim.position} claim is the lineup card's move`, H.claimMatchesHole(i.claim, h), { claim: [i.claim.add.name, i.claim.drop?.name ?? null], lineup: [h.add?.name ?? null, h.drop?.name ?? null] });
    }
  }
  check("the capture has holes to read", holesSeen > 0, holesSeen);
  check("the capture has a claim for a hole (the 12 Man. RB spot)", holeClaims > 0, holeClaims);

  console.log("\n2. 12 Man. (lincolnenglish): the real claim against a changed lineup answer");
  if (twelve) {
    const s = twelve;
    const found = s.compose(s.inputs.lineups).items.find((i) => i.kind === "claim" && (i as { claim: Claim }).claim.reasonKind === "empty_slot");
    const claim = found ? (found as { claim: Claim }).claim : undefined;
    const l = s.panel.leagues[0];
    const fix = l.fixes.find((f) => f.freeAgent && f.freeAgent.id === claim?.add.id);
    check("the case is real: the claim card and the lineup fix both add the same free agent for the RB spot", !!claim && !!fix, { claim: claim?.add.name, fixes: l.fixes.map((f) => f.freeAgent?.name ?? null) });
    if (claim && fix) {
      const variant = (f: typeof fix) => ({ ...s.panel, leagues: [{ ...l, fixes: l.fixes.map((x) => (x === fix ? f : x)) }] });
      const cases: Array<[string, typeof fix]> = [
        ["the lineup fix passes over every free agent (no pickup worth a cut)", { ...fix, freeAgent: null, faPassed: { name: claim.add.name, points: null, addValue: null, cheapest: null, benchName: "x", benchPoints: 0 } }],
        ["the lineup fix names a different drop", { ...fix, freeAgent: { ...fix.freeAgent!, drop: { id: "other", name: "Someone Else", why: "x", value: 1, addValue: 2 } } }],
        ["the lineup fix names a different free agent", { ...fix, freeAgent: { ...fix.freeAgent!, id: "other-fa", name: "Other Free Agent" } }],
        ["a bench player fills the spot", { ...fix, freeAgent: null, replacement: { ...(l.benchAtSend?.[0] as unknown as NonNullable<typeof fix.replacement>), name: "Bench Back" } }],
      ];
      for (const [name, f] of cases) {
        const p = variant(f);
        const desk = buildLineupDesk(p);
        const home = s.compose(desk).items.filter((i) => i.kind === "claim" && i.claim.position === claim.position && i.claim.reasonKind === "empty_slot");
        check(`/home and the league page: ${name}, so the claim card is not shown`, home.length === 0, home.map((i) => (i.kind === "claim" ? i.claim.add.name : "")));
        const email = composeGameDayEmail({ claims: [claim], ownerName: "T", panel: p, appUrl: "https://www.dynastygeneral.app", username: "lincolnenglish", userNames: s.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true });
        check(`Game Day email: ${name}, so the Waivers part lists no claim`, email.text.includes(NO_CLAIM_NOTE), email.subject);
        check(`Game Day email: ${name}, so the subject counts no claim`, !/waiver claim/.test(email.subject), email.subject);
      }
      const same = s.compose(buildLineupDesk(s.panel)).items.filter((i) => i.kind === "claim" && "claim" in i && (i as { claim: Claim }).claim.add.id === claim.add.id);
      check("the agreeing claim stays on /home (same add, same drop)", same.length === 1, same.length);
      const agree = composeGameDayEmail({ claims: [claim], ownerName: "T", panel: s.panel, appUrl: "https://www.dynastygeneral.app", username: "lincolnenglish", userNames: s.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true });
      check("the agreeing claim stays in the Game Day email's Waivers part", !agree.text.includes(NO_CLAIM_NOTE), agree.subject);
      const other = { ...fix, freeAgent: { ...fix.freeAgent!, id: "other-fa", name: "Other Free Agent" }, claimSkip: { name: claim.add.name, why: "has no game this week" } };
      const said = s.compose(buildLineupDesk(variant(other))).items.filter((i) => i.kind === "claim" && (i as { claim: Claim }).claim.add.id === claim.add.id);
      check("a claim the lineup fix explains (#476 note) stays, carrying the note", said.length === 1 && /lineup fix starts free agent Other Free Agent instead/.test((said[0] as { reason?: string }).reason ?? ""), said.map((i) => (i as { reason?: string }).reason));
      const saidMail = composeGameDayEmail({ claims: [claim], ownerName: "T", panel: variant(other), appUrl: "https://www.dynastygeneral.app", username: "lincolnenglish", userNames: s.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true });
      check("the Game Day email keeps the explained claim too", !saidMail.text.includes(NO_CLAIM_NOTE), saidMail.subject);
      const stash: Claim = { ...claim, reasonKind: "stash", startsThisWeek: false, add: { ...claim.add, id: "stash-id", name: "Stash Back", stash: true } };
      const kept = H.claimsBesideLineup([stash], s.panel.leagues.flatMap(H.holeCalls)).kept;
      check("a value stash is not about this week's lineup and stays", kept.length === 1, kept.length);
    }
  }

  console.log("\n3. Wiring");
  const { readFileSync } = await import("node:fs");
  const wd = readFileSync("src/lib/decisions/week-decisions.ts", "utf8");
  const em = readFileSync("src/lib/email/game-day/email.ts", "utf8");
  check("/home and the league page filter claims through claimsBesideLineup", /claimsBesideLineup\(/.test(wd));
  check("the Game Day email filters claims through claimsBesideLineup", /claimsBesideLineup\(/.test(em));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.log(e);
  process.exit(1);
});
