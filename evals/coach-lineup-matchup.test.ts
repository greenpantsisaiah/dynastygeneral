/**
 * Coach's lineup call carries the same matchup reads and auto-sub setting the Game Day email and /home print
 * (#219, owner rules OR2 and OR10). Real-league snapshot, every izzydabomb league at Saturday 10 AM CT; then the
 * post-model check flags a reply that calls a bottom-3 matchup soft, or benches a Questionable starter "in case"
 * in an auto-sub league, and passes the email's own sentence.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-lineup-matchup.test.ts
 */
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  if (!ok) console.log(`  ✗ ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { coachLineupCall, findMatchupContradictions } = await import("../src/lib/coach/lineup-call");
  const { rankPhrase } = await import("../src/lib/email/game-day/matchup");
  const { readAutoSubPolicy } = await import("../src/lib/sleeper/auto-sub");
  const { rowLine } = await import("../src/lib/email/game-day/panel");

  const snap = loadOr39Snapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const replay = globalThis.fetch;
  globalThis.fetch = (async (u: RequestInfo | URL, init?: RequestInit) => (String(u instanceof Request ? u.url : u).includes("/rest/v1/profiles") ? new Response("[]", { headers: { "content-type": "application/json" } }) : replay(u, init))) as typeof fetch;
  let seenMatchups = 0;
  let seenAuto = 0;
  let seenBest = 0;
  try {
    console.log = () => {};
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now: new Date("2026-12-19T16:00:00Z"), logTag: "eval" });
    console.log = log;
    if ("error" in res) throw new Error(res.error);
    check("the panel reads leagues", res.panel.leagues.length >= 3, res.panel.leagues.length);
    for (const l of res.panel.leagues) {
      const name = l.leagueName.trim();
      const call = coachLineupCall(l, res.panel.week);
      // 1. Copied, never recomputed: one entry per email matchup, same starter, same rank phrase.
      check(`${name}: Coach carries every matchup the email reads`, call.matchups.length === l.matchups.length, { coach: call.matchups.length, email: l.matchups.length });
      l.matchups.forEach((m, i) => {
        seenMatchups++;
        check(`${name}: matchup ${m.starter.name} is the email's`, call.matchups[i]?.starter === m.starter.name && call.matchups[i].allowed.startsWith(rankPhrase(m.def)) && call.matchups[i].opponent === (m.starter.kickoff?.opponent ?? null), call.matchups[i]);
        check(`${name}: matchup ${m.starter.name} names the position once, no doubled 'allowed'`, call.matchups[i]?.allowed === `${rankPhrase(m.def)} points to ${m.starter.pos}s in this league`, call.matchups[i]?.allowed);
        check(`${name}: the alternative is the email's`, (call.matchups[i]?.alt?.name ?? null) === (m.alt?.name ?? null), call.matchups[i]?.alt);
      });
      check(`${name}: best matchup is the email's`, (call.best_matchup?.starter ?? null) === (l.bestMatchup?.starter.name ?? null), call.best_matchup);
      if (call.best_matchup) seenBest++;
      // 2. Auto-sub is the league's own setting through the canonical.
      const league = snap.leagues.find((e) => e.league.league_id === l.leagueId)!.league as unknown as { settings: Record<string, unknown> };
      check(`${name}: auto_sub is readAutoSubPolicy`, call.auto_sub === readAutoSubPolicy(league.settings as never).auto_sub, { coach: call.auto_sub });
      if (call.auto_sub) seenAuto++;
      // 3. The post-check: the email's own sentence passes; a reply calling a bottom-3 matchup soft is flagged.
      check(`${name}: the email's lineup line passes the matchup check`, findMatchupContradictions(rowLine(l), call).length === 0, findMatchupContradictions(rowLine(l), call));
      for (const m of call.matchups) {
        const bad = findMatchupContradictions(`Start ${m.starter}, he has a great matchup this week.`, call);
        check(`${name}: "great matchup" for ${m.starter} against ${m.allowed} is flagged`, bad.some((x) => x.name === m.starter && x.detail.includes(m.allowed)), bad);
        check(`${name}: "not a great matchup" for ${m.starter} passes`, findMatchupContradictions(`${m.starter} is not a great matchup this week.`, call).length === 0);
        check(`${name}: calling ${m.starter}'s matchup tough passes`, findMatchupContradictions(`${m.starter} has a tough matchup against ${m.opponent}.`, call).length === 0);
      }
      if (call.best_matchup) {
        const bad = findMatchupContradictions(`${call.best_matchup.starter} has a brutal matchup, consider benching him.`, call);
        check(`${name}: "brutal matchup" for the best matchup is flagged`, bad.some((x) => x.name === call.best_matchup!.starter), { best: call.best_matchup, bad });
      }
    }
  } finally {
    console.log = log;
    globalThis.fetch = replay;
    restore();
  }
  check("the snapshot exercises matchups, a best matchup and an auto-sub league", seenMatchups >= 1 && seenBest >= 1 && seenAuto >= 1, { seenMatchups, seenBest, seenAuto });

  // Auto-sub: a "bench him in case he sits" reply for a Questionable starter is flagged only when the league auto-subs.
  const { coachLineupCall: build } = await import("../src/lib/coach/lineup-call");
  void build;
  const base = { week: 16, verb: "Check" as const, verdict: "", moves: [], locks: null, if_out: [], bench: [], ppg_basis: "", close_calls: [], swaps: [], matchups: [], best_matchup: null, starters: [{ slot: "WR", name: "DeMario Douglas", injury_status: "Questionable", cannot_play: null }] };
  const reply = "Bench DeMario Douglas in case he sits; start Adonai Mitchell.";
  check("auto-sub on: an early bench 'in case he sits' is flagged", findMatchupContradictions(reply, { ...base, auto_sub: true }).length === 1);
  check("auto-sub on: a reply that names the auto-sub passes", findMatchupContradictions(`${reply} Auto-subs are on, but Mitchell kicks off first.`, { ...base, auto_sub: true }).length === 0);
  check("auto-sub off: the same reply passes", findMatchupContradictions(reply, { ...base, auto_sub: false }).length === 0);

  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error = (globalThis as { __err?: typeof console.error }).__err ?? console.log;
  console.log(e instanceof Error ? e.stack : e);
  process.exit(1);
});
