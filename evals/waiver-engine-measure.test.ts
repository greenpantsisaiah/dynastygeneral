/**
 * Issue #860 (OR39): waiver claims and hold lines decide and explain on the engine's expected points,
 * the same number the lineup row prints, never raw Sleeper projections.
 *
 * Isaiah, Dec 19: "the reason our product exists is to sometimes second-guess Sleeper." #858 made the
 * start/sit reasons lead with the engine's numbers; this locks the rest of the class (claims, holds,
 * close calls, the season-leader hold) on the committed real-league snapshot (playoff week pin), from
 * two seats:
 *   1. no claim, hold, close-call or season-leader sentence leads with Sleeper's number;
 *   2. parity: a player named in a claim or hold prints the same expected points as the lineup panel
 *      (Game Day, /home, the league page, Coach) prints for him the same day.
 *
 *   npx tsx --tsconfig tsconfig.json evals/waiver-engine-measure.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { rawBesideRateExplained } from "./expected-trace";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type Seat = { seat: string; uid: string };
const SLEEPER_LEAD = /(^|\. )Sleeper projects |by Sleeper's projection|Sleeper points this week|in Sleeper's projected points/;

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadPlayoffWeekSnapshot();
  const own = { ...snap.user };
  const seats: Seat[] = [{ seat: own.username, uid: own.user_id }, { seat: "thomas798354", uid: "1265314664598736896" }];
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const now = new Date("2026-12-15T15:00:00Z");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
  const { expectedPts } = await import("../src/lib/email/game-day/lineup");
  const { closeCallWhy, seasonLeaders, seasonLeaderLine } = await import("../src/lib/email/game-day/panel");
  const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);

  let compared = 0;
  for (const s of seats) {
    (snap as { user: typeof own }).user = { user_id: s.uid, username: s.seat, display_name: s.seat };
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      console.log = () => {};
      const { leagues } = await buildBriefLeagues({ username: s.seat, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] });
      const res = await loadLineupPanel({ username: s.seat, season: ns.season, week: ns.week, now, schedule, logTag: "eval", claimAdds: new Map() });
      console.log = log;
      if ("error" in res) throw new Error(res.error);
      console.log(`\n${s.seat}`);
      for (const l of leagues) {
        const L = l.leagueName.trim();
        const lines = [...(l.waivers ?? []).map((c) => c.reason), ...(l.waivers ?? []).map((c) => c.dropWhy ?? ""), ...(l.waiverHolds ?? []).map((h) => h.line)].filter(Boolean);
        const lu = res.panel.leagues.find((x) => x.leagueId === l.leagueId);
        if (lu) {
          lines.push(...(lu.closeCalls ?? []).map((c) => closeCallWhy(c, lu)));
          lines.push(...seasonLeaders(lu).map((x) => seasonLeaderLine(x, lu)));
        }
        for (const line of lines) {
          check(`${L}: no sentence leads with Sleeper's number`, !SLEEPER_LEAD.test(line), line);
          check(`${L}: a raw average beside a season rate says what separates them`, rawBesideRateExplained(line), line);
        }
        // Close calls: the inputs sentence names the starter first, the order the title does (design-qa on #865).
        for (const c of lu?.closeCalls ?? []) {
          const why = closeCallWhy(c, lu!);
          const inputs = why.slice(Math.max(0, why.search(/It blends|so both are|Neither has/)));
          const key = (n: string) => n.split(" ").find((w, i, a) => i > 0 && !/^(Jr|Sr|II|III|IV)\.?$/.test(w)) ?? a0(n);
          const a0 = (n: string) => n.split(" ")[0];
          const sLast = key(c.starter.name), bLast = key(c.bench.name);
          const si = inputs.indexOf(sLast), bi = inputs.indexOf(bLast);
          check(`${L}: close call ${c.bench.name} over ${c.starter.name} labels each input with its player, starter first`, si >= 0 && bi >= 0 && si < bi, why);
        }

        // Parity: the expected points each claim or hold prints for a player against the lineup panel's.
        if (!lu) continue;
        const panelExp = new Map<string, number>();
        const put = (name: string, v: number | null | undefined) => { if (v != null && Number.isFinite(v)) panelExp.set(name, Math.round(v * 10) / 10); };
        for (const b of lu.benchAtSend ?? []) { put(b.name, b.exp); if (b.vs) put(b.vs.starter, b.vs.starterExp); }
        for (const w of lu.swaps ?? []) { put(w.bench.name, expectedPts(w.bench)); put(w.starter.name, expectedPts(w.starter)); }
        for (const c of lu.closeCalls ?? []) { put(c.bench.name, c.benchExp); put(c.starter.name, c.starterExp); }
        for (const line of lines) {
          for (const m of line.matchAll(/your (?:\d+\w\w-)?best (?:QB|RB|WR|TE), (.+?) \(([\d.]+)\)/g)) {
            const [, who, pts] = m;
            const p = panelExp.get(who.trim());
            if (p == null) continue;
            compared++;
            check(`${L}: ${who.trim()} prints ${pts} in the brief and ${p.toFixed(1)} in the lineup panel`, Math.abs(p - Number(pts)) < 0.05, line);
          }
        }
      }
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
      (snap as { user: typeof own }).user = own;
    }
  }
  check("the parity check compared at least one player (it is not vacuous)", compared > 0, compared);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(err);
  process.exit(1);
});
