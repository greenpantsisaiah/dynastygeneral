/**
 * OR39 slice 1 (#861; Isaiah, Sat Dec 19 2026, Imaginary Football): Game Day said start Malik Nabers over
 * Tyler Allgeier. Allgeier had scored 16.1 and 20.3 in his last 2 games with Jeremiyah Love on IR, and the
 * engine's number (75% Sleeper's projection, 25% his season rate for this roster) does not weigh that role
 * change on its own. Nothing said so. The rule locked here: when a start/sit pair holds a QB, RB or TE whose
 * recent games came with the lead at his position out (`vacatedLead`), the reason says what the engine does
 * not see, in every place the reason prints (Game Day email, the /home and league-page row when it fits,
 * Coach `lineup_call`). It never changes the call.
 *
 * Real-league capture pinned Dec 19 (loadOr39Snapshot), Game Day clock, every seat.
 *
 *   npx tsx --tsconfig tsconfig.json evals/start-sit-blind-spot.test.ts
 */
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

const SEATS: [string, string][] = [
  ["izzydabomb", ""],
  ["MacCheese13", "942925945483186176"],
  ["ladovina11", "1132545318966460416"],
  ["Shhhh777", "1269133136407568384"],
  ["thomas798354", "1265314664598736896"],
];
const BLIND = /does not weigh that/;

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const L = await import("../src/lib/email/game-day/lineup");
  const P = await import("../src/lib/email/game-day/panel");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  type LP = import("../src/lib/email/game-day/lineup").LineupPlayer;

  console.log("1. vacatedLead, by its rules");
  const players = new Map<string, import("../src/lib/sleeper/schemas").SleeperPlayer>([
    ["me", { player_id: "me", full_name: "Back Up", team: "ARI", position: "RB", injury_status: null, status: "Active" } as never],
    ["lead", { player_id: "lead", full_name: "Lead Back", team: "ARI", position: "RB", injury_status: "IR", status: "Inactive" } as never],
  ]);
  const lp = (leadWeeks: [number, number][]) => new Map([["lead", new Map(leadWeeks)]]);
  const base = { playerId: "me", pos: "RB", team: "ARI", weeks: [10, 11, 12, 13], points: [1.4, 2.3, 16.1, 20.3], week: 15, projected: true, players };
  const leadPlayed: [number, number][] = [[1, 12], [2, 6], [3, 19.4], [8, 2.3], [9, 0], [12, 0], [13, 0]];
  const hit = L.vacatedLead({ ...base, leaguePoints: lp(leadPlayed) });
  check("the Allgeier shape fires, naming the lead and his last week", hit?.lead === "Lead Back" && hit.leadLastWeek === 8 && hit.leadStatus === "on IR" && hit.gamesBefore === 2, hit);
  const healthy = new Map(players); healthy.set("lead", { ...(players.get("lead") as object), injury_status: null, status: "Active" } as never);
  check("no read when the lead can play this week", L.vacatedLead({ ...base, players: healthy, leaguePoints: lp(leadPlayed) }) === null);
  check("no read when the lead played in the recent games", L.vacatedLead({ ...base, leaguePoints: lp([...leadPlayed.filter(([w]) => w !== 12), [12, 9]]) }) === null);
  check("no read when the jump moves the engine's number by under the swap bar", L.vacatedLead({ ...base, points: [9, 10, 12, 13], leaguePoints: lp(leadPlayed) }) === null);
  check("no read with fewer earlier games than recent ones (the season rate is mostly the new role)", L.vacatedLead({ ...base, weeks: [12, 13], points: [16.1, 20.3], leaguePoints: lp(leadPlayed) }) === null);
  check("no read for a WR (three start; one out does not hand the job over)", L.vacatedLead({ ...base, pos: "WR", leaguePoints: lp(leadPlayed) }) === null);
  check("a rate-only player needs a jump of the full swap bar", L.vacatedLead({ ...base, projected: false, points: [5, 6, 14, 16], leaguePoints: lp(leadPlayed) }) !== null && L.vacatedLead({ ...base, projected: true, points: [5, 6, 14, 16], leaguePoints: lp(leadPlayed) }) === null);

  console.log("\n2. The real lineups (Dec 19 capture, every seat)");
  const snap = loadOr39Snapshot();
  const own = { ...snap.user };
  const ns = snap.nfl_state as { season: string; week: number };
  const now = new Date(snap.captured_at);
  let found = 0;
  for (const [seat, uid] of SEATS) {
    (snap as { user: typeof own }).user = uid ? { user_id: uid, username: seat, display_name: seat } : own;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      console.log = () => {};
      const res = await loadLineupPanel({ username: seat, season: ns.season, week: ns.week, now, logTag: "eval" } as Parameters<typeof loadLineupPanel>[0]);
      console.log = log;
      if ("error" in res) { check(`${seat}: lineup panel loads`, false, res.error); continue; }
      const p = res.panel;
      const moves = P.collectMoves(p);
      for (const l of p.leagues) {
        const pairs: { bench: LP; starter: LP; kind: string }[] = [...l.swaps.map((s) => ({ ...s, kind: "swap" })), ...(l.closeCalls ?? []).map((c) => ({ ...c, kind: "close call" }))];
        const coach = coachLineupCall(l, ns.week);
        for (const pr of pairs) {
          const who = `${seat} · ${l.leagueName.trim()}: ${pr.kind} ${pr.bench.name} over ${pr.starter.name}`;
          const g = pr.bench.roleGrowth ?? pr.starter.roleGrowth;
          const line = P.blindSpotLine(pr);
          check(`${who}: a blind-spot line exactly when a player in the pair has a role-growth read`, !!line === !!g, line);
          if (!g) continue;
          found++;
          check(`${who}: the line names his recent points, the lead and the season rate`, g.points.every((x) => line.includes(x.toFixed(1))) && line.includes(g.lead) && line.includes(`${(pr.bench.roleGrowth ? pr.bench : pr.starter).ppg!.shrunk.toFixed(1)} a game`), line);
        }
        for (const s of l.swaps) {
          const blind = P.blindSpotLine(s);
          const why = P.swapWhy(s, P.namerFor(l));
          check(`${seat} · ${l.leagueName.trim()}: Game Day reason for ${s.bench.name} carries the blind spot only with a read`, blind === "" ? !BLIND.test(why) : why.endsWith(blind), why);
          const c = coach.swaps.find((x) => x.start === s.bench.name);
          check(`${seat} · ${l.leagueName.trim()}: Coach lineup_call carries the same blind spot for ${s.bench.name}`, (c?.blind_spot ?? "") === blind, c?.blind_spot);
          const m = moves.find((x) => x.leagueId === l.leagueId && x.clause.includes(s.bench.name));
          if (m) check(`${seat} · ${l.leagueName.trim()}: the move's reason carries it only with a read`, BLIND.test(m.why) === !!blind, m.why);
        }
        // The call itself never reads the blind spot: no move clause or verb changes.
        check(`${seat} · ${l.leagueName.trim()}: no move clause says "blind spot"`, P.lineupMoves(l).every((x) => !/blind spot|does not weigh/i.test(x)));
        const row = P.rowLine(l);
        if (/Blind spot:/.test(row)) check(`${seat} · ${l.leagueName.trim()}: the row fits`, [...row].length <= P.ROW_MAX_CHARS, row.length);
      }
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
    }
  }
  (snap as { user: typeof own }).user = own;
  check("the capture holds at least one pair with a blind spot", found > 0, found);

  console.log("\n3. Isaiah's case, by name");
  (snap as { user: typeof own }).user = own;
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  console.log = () => {};
  const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, logTag: "eval" } as Parameters<typeof loadLineupPanel>[0]);
  console.log = log;
  (restore as unknown as (() => void) | undefined)?.();
  if ("error" in res) throw new Error(res.error);
  const imag = res.panel.leagues.find((l) => l.leagueName.startsWith("Imaginary Football"));
  const sw = imag?.swaps.find((s) => s.bench.name === "Malik Nabers" && s.starter.name === "Tyler Allgeier");
  check("Imaginary Football: the call is still start Nabers over Allgeier", !!sw, imag?.swaps.map((s) => `${s.bench.name}>${s.starter.name}`));
  if (sw && imag) {
    const why = P.swapWhy(sw, P.namerFor(imag));
    check("its reason says Allgeier's last 2 games, Love on IR, and what the engine does not weigh", /Tyler Allgeier scored 16\.1 and 20\.3 in his last 2 games, and Jeremiyah Love \(on IR\) has not played since week 8\. The engine does not weigh that bigger role on its own: a quarter of its number is his season rate of 10\.4 a game, which counts 2 games before them\./.test(why), why);
    check("the /home and league-page row carries the short blind spot", /Blind spot: (Tyler )?Allgeier scored 16\.1 and 20\.3 his last 2 games with (Jeremiyah )?Love on IR; the engine does not weigh that\./.test(P.rowLine(imag)), P.rowLine(imag));
    console.log(`\n  ${why}\n  row: ${P.rowLine(imag)}`);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(err);
  process.exit(1);
});
