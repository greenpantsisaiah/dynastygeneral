/**
 * Coach never calls a producing rookie, or a lineup starter, safe to taxi.
 *
 * The case (2026-12-15, Max-plan Coach card pass, week 15): `taxi_advisable`
 * read only last season's usage, which a rookie does not have, so every
 * producing rookie read "no established, rising, or projected near-term
 * role; safe to stash". Carnell Tate (70% snaps, 15.2 PPR points a game, in
 * the lineup), Caleb Douglas, Malachi Fields, and Cade Klubnik (the lineup's
 * QB1) all carried it.
 *
 * Fix: `assessTaxiAdvisable` takes this season's profile (a real role now,
 * by the same bars as last year's), and `keepStartersOffTaxi` clears any
 * player this week's lineup call starts.
 *
 * Real data: the Coach prompt for every izzydabomb league on the committed
 * real-league snapshot (season stats replayed).
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-taxi-this-season.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { assessTaxiAdvisable, keepStartersOffTaxi } from "../src/lib/coach/taxi-advisable";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type P = {
  name: string;
  years_exp: number | null;
  taxi_eligible: boolean;
  taxi_advisable: boolean;
  taxi_advisable_reason: string;
};

async function main() {
  console.log("1. The rule");
  const now = { snap_share: 0.7, snap_share_basis: "season", snap_share_in_games_played: 0.83, games_played: 11, targets_per_game: 7.7, adot: null, drop_rate: null, rz_targets_per_game: null, targets: 85 } as never;
  check("a rookie with a real role this season is not advised onto taxi", !assessTaxiAdvisable({ taxiEligible: true, prevOpportunity: null, prevPrevOpportunity: null, redraftAdp: null, thisSeasonOpportunity: now }).advisable);
  check("a rookie with no role anywhere still can be", assessTaxiAdvisable({ taxiEligible: true, prevOpportunity: null, prevPrevOpportunity: null, redraftAdp: null, thisSeasonOpportunity: null }).advisable);
  const line = { position: "RB", ppg: 9.6, slots: 48 };
  const scoring = assessTaxiAdvisable({ taxiEligible: true, prevOpportunity: null, prevPrevOpportunity: null, redraftAdp: null, thisSeasonOpportunity: null, thisSeasonScoring: { ppg: 11.2, games: 10, line, scoring: "PPR" } });
  check("a rookie scoring above the startable line is not advised onto taxi", !scoring.advisable && /startable line at RB \(9.6, the 48th best rostered RB\)/.test(scoring.reason), scoring.reason);
  check("two games above the line is not enough", assessTaxiAdvisable({ taxiEligible: true, prevOpportunity: null, prevPrevOpportunity: null, redraftAdp: null, thisSeasonOpportunity: null, thisSeasonScoring: { ppg: 11.2, games: 2, line, scoring: "PPR" } }).advisable);
  const kept = keepStartersOffTaxi([{ name: "Cade Klubnik", taxi_advisable: true, taxi_advisable_reason: "x" }], ["Cade Klubnik"]);
  check("a lineup starter is cleared", (kept[0]!.taxi_advisable as boolean) === false);

  console.log("2. Real Coach prompt, every league");
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const quiet = { warn: console.warn, error: console.error };
  let starterChecks = 0;
  let rookiesProducing = 0;
  let scoringStarters = 0;
  const named = new Map<string, P>();
  for (const { league } of snap.leagues) {
    console.error = () => {};
    console.warn = () => {};
    const built = await buildCoachPrompt({
      leagueId: league.league_id,
      username: "izzydabomb",
      message: "Who should go on my taxi squad?",
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
    }).finally(() => Object.assign(console, quiet));
    if (!built.ok) continue;
    const me = (built.contextPayload as { me?: { players?: P[]; lineup_call?: { starters: Array<{ name: string | null }> } | null } }).me;
    const players = me?.players ?? [];
    for (const p of players) named.set(`${league.name.trim()}|${p.name}`, p);
    const starters = new Set((me?.lineup_call?.starters ?? []).map((s) => s.name).filter(Boolean));
    for (const p of players.filter((x) => starters.has(x.name) && x.taxi_eligible)) {
      starterChecks++;
      check(`${league.name.trim()}: ${p.name} starts this week and is not advised onto taxi`, !p.taxi_advisable, p.taxi_advisable_reason);
    }
    const cards = (built.contextPayload as { inflections?: Array<{ player_name: string; resolutions: Array<{ window: string; in_season_read?: { games_played: number; line: string }; signals: Array<{ name: string; observation: string }> }> }> }).inflections ?? [];
    for (const c of cards) {
      const r = c.resolutions.find((x) => x.window === "rookie_debut");
      const prod = r?.signals.find((s) => s.name === "This season's production");
      const m = prod?.observation.match(/; ([\d.]+) against a startable line of ([\d.]+) /);
      const p = players.find((x) => x.name === c.player_name);
      if (!m || !p || !p.taxi_eligible || (r?.in_season_read?.games_played ?? 0) < 3 || Number(m[1]) < Number(m[2])) continue;
      scoringStarters++;
      check(`${league.name.trim()}: ${c.player_name} scores ${m[1]} against a ${m[2]} startable line and is not advised onto taxi`, !p.taxi_advisable, p.taxi_advisable_reason);
    }
    for (const c of cards) {
      const r = c.resolutions.find((x) => x.window === "rookie_debut");
      const m = r?.in_season_read?.line.match(/(\d+)% snaps/);
      const p = players.find((x) => x.name === c.player_name);
      if (!m || !p || !p.taxi_eligible || Number(m[1]) < 50) continue;
      rookiesProducing++;
      // (snap-share case below; scoring case after the loop)
      check(`${league.name.trim()}: ${c.player_name} (${m[1]}% snaps this season) is not advised onto taxi`, !p.taxi_advisable, p.taxi_advisable_reason);
    }
  }
  check("lineup starters who are taxi-eligible are on the snapshot (teeth)", starterChecks > 0, String(starterChecks));
  check("rookies with a real role this season are on the snapshot (teeth)", rookiesProducing > 0, String(rookiesProducing));
  check("rookies scoring at a starter's line are on the snapshot (teeth)", scoringStarters > 0, String(scoringStarters));
  const emmett = named.get("12 Man.|Emmett Johnson");
  check("Emmett Johnson (12 Man., 37% snaps, 11.2 PPR points a game) is not advised onto taxi", !!emmett && !emmett.taxi_advisable, emmett?.taxi_advisable_reason);
  const tate = named.get("12 Man.|Carnell Tate");
  check("Carnell Tate (12 Man., the reported case) is not advised onto taxi", !!tate && !tate.taxi_advisable, tate?.taxi_advisable_reason);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
