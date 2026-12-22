/**
 * Seller-line offers obey the offer canonical (issue #326), on the committed
 * real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json evals/seller-line-offers.test.ts [--week13 | --playoffs]
 *
 * The brief's "League shifts" seller line once offered Drake Maye (Out) for
 * Omarion Hampton in 777., a redraft league. Every seller line must offer a
 * piece the other manager can use, inside the +/-15% band, name an injured
 * piece's status, never hand a dynasty rebuilder an older piece, and end with
 * a fairness phrase and a trade-by.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listRealLeagueSnapshots, loadRealLeagueSnapshot, loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { offerablePieces, offerFairness, type OfferPiece } from "../src/lib/strategy/verdict/ask";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { recentProductionReader } from "../src/lib/players/recent-production";
import { clearlyOutscores } from "../src/lib/email/trade-desk/league-week";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const piece = (id: string, value: number, extra: Partial<OfferPiece> = {}): OfferPiece => ({ player_id: id, name: id, position: "QB", value, age: 25, status: null, ...extra });

async function main() {
  console.log("clearlyOutscores");
  check("5.8 over 5.7 is noise", !clearlyOutscores(5.8, 5.7));
  check("20.1 over 17.2 is a real edge", clearlyOutscores(20.1, 17.2));
  check("a big starter needs 10% more (26 over 24 is not enough)", !clearlyOutscores(26, 24) && clearlyOutscores(27, 24));
  console.log("offerablePieces");
  const pool = [piece("hurt", 32, { status: "Out" }), piece("ok", 30), piece("far", 20), piece("old", 33, { age: 31 })];
  const redraft = offerablePieces({ targetValue: 33, targetAge: 26, pieces: pool, leagueType: "redraft", sellerRebuilding: true }).map((p) => p.player_id);
  check("redraft: never an Out piece, even to a rebuilder", !redraft.includes("hurt"), redraft.join(","));
  check("redraft: outside the band is dropped", !redraft.includes("far"));
  check("redraft: closest in-band first", redraft[0] === "old", redraft.join(","));
  const dyn = offerablePieces({ targetValue: 33, targetAge: 26, pieces: pool, leagueType: "dynasty", sellerRebuilding: true }).map((p) => p.player_id);
  check("dynasty rebuilder: injured piece allowed", dyn.includes("hurt"), dyn.join(","));
  check("dynasty rebuilder: no piece older than the target", !dyn.includes("old"), dyn.join(","));
  const dynContender = offerablePieces({ targetValue: 33, targetAge: 26, pieces: pool, leagueType: "dynasty", sellerRebuilding: false }).map((p) => p.player_id);
  check("dynasty, seller not rebuilding: no injured piece", !dynContender.includes("hurt"));
  check("fairness: about even inside 5%", offerFairness(32, 33) === "about even by the engine's trade values");
  check("fairness: you add", offerFairness(37, 33) === "you add 12% by the engine's trade values");
  check("fairness: under", offerFairness(29, 33) === "12% under his value, so expect a counter");

  const origWarn = console.warn;
  const origLog = console.log;
  const origError = console.error;
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
  const UNAVAILABLE = new Set(["Out", "IR", "PUP", "Suspended", "COV", "NA"]);

  type Snap = ReturnType<typeof loadRealLeagueSnapshot>;
  // --week13 reads the Dec 1 capture (week 12 final, Dynasty Disasters still
  // open to week 14). Its own process: the Sleeper and value caches are
  // per-process, so a second izzydabomb run in one process reads the first.
  // --playoffs reads the pinned Dec 19 capture, whose round-1 week prints a seller line. The live capture
  // may print none: once a league's season is settled there is no seller to name.
  const week13 = process.argv.includes("--week13");
  const playoffs = process.argv.includes("--playoffs");
  const runs: Array<{ label: string; username: string; snap: Snap }> = week13
    ? [{ label: "izzydabomb (week 13)", username: "izzydabomb", snap: JSON.parse(readFileSync(join(__dirname, "fixtures/look-back/izzydabomb-week12-final.json"), "utf8")) as Snap }]
    : playoffs
    ? [{ label: "izzydabomb (week 15)", username: "izzydabomb", snap: loadOr39Snapshot() }]
    : listRealLeagueSnapshots().map((u) => ({ label: u, username: u, snap: loadRealLeagueSnapshot(u, { allowStale: true }) }));

  let lines = 0;
  for (const { label, username, snap } of runs) {
    const restore = installSnapshotFetch(snap);
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    console.warn = () => {};
    console.log = () => {};
    console.error = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const model = buildTradeDeskModel({ ownerName: "eval", tier: "pro", resultsWeek, leagues, seasonStartDate: ns.season_start_date, now });
    console.warn = origWarn;
    console.log = origLog;
    console.error = origError;
    restore();
    console.log(`\n${label}`);
    const players = snap.players as Record<string, { full_name?: string; injury_status?: string | null; age?: number | null; team?: string | null }>;
    // NFL teams playing in the week ahead, from the committed schedule the replay serves.
    const playing = new Set(parseNflSchedule(readFileSync(join(__dirname, "fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), ns.season, resultsWeek + 1).byTeam.keys());
    const byName = new Map(Object.values(players).map((p) => [p.full_name ?? "", p]));
    const idByName = new Map(Object.entries(players).map(([id, p]) => [p.full_name ?? "", id]));
    type SnapLeague = { league: { league_id: string; settings: { type?: number } }; rosters: Array<{ roster_id: number; owner_id: string | null; co_owners?: string[] | null; starters?: string[] }>; matchups: Record<string, Array<{ roster_id: number; starters?: string[] }>> };
    for (const l of model.leagues) {
      const lg = (snap.leagues as unknown as SnapLeague[]).find((x) => x.league.league_id === l.leagueId);
      const redraft = (lg?.league.settings.type ?? 0) === 0;
      // The lineup set for the week ahead: the week after the results week, else Sleeper's roster starters.
      const mine = lg?.rosters.find((r) => r.owner_id === snap.user.user_id || (r.co_owners ?? []).includes(snap.user.user_id));
      const ahead = lg?.matchups[String(resultsWeek + 1)]?.find((m) => m.roster_id === mine?.roster_id)?.starters;
      const lineup = new Set(ahead?.length ? ahead : mine?.starters ?? []);
      const gives: string[] = [];
      for (const s of l.week?.shifts ?? []) {
        if (s.role !== "seller" || !s.action) continue;
        lines++;
        const [get, give] = s.action_players;
        const m = s.action.match(/Offer (.+?) \((\d+)(, [a-z A-Z]+)?\) for (.+?) \((\d+)\)/);
        const where = `${l.leagueName}: ${s.action}`;
        check(`${l.leagueName}: offer parses`, !!m, s.action);
        if (!m) continue;
        const [gv, tv] = [Number(m[2]), Number(m[5])];
        check(`${l.leagueName}: give inside the +/-15% band`, Math.abs(gv - tv) <= tv * 0.15 + 1, where);
        const g = byName.get(give);
        const hurt = !!g?.injury_status && UNAVAILABLE.has(g.injury_status);
        if (redraft) check(`${l.leagueName}: redraft never offers an unavailable player`, !hurt, where);
        if (hurt) check(`${l.leagueName}: an injured piece names his status`, !!m[3], where);
        if (g?.injury_status === "Questionable" || g?.injury_status === "Doubtful") check(`${l.leagueName}: a ${g.injury_status} piece names his status`, (m[3] ?? "").includes(g.injury_status), where);
        const t = byName.get(get);
        const rebuilding = /^At (\d+|<2)% to make the playoffs/.test(s.action);
        if (!redraft && rebuilding && typeof t?.age === "number") check(`${l.leagueName}: rebuilder never gets an older piece`, typeof g?.age === "number" && g.age <= t.age, where);
        check(`${l.leagueName}: carries a fairness phrase`, /about even|you add \d+%|under his value/.test(s.action), where);
        // The trade-by is said once per league, on the first seller line (2026-12-02: two lines carrying it blocked the brief).
        const firstSeller = (l.week?.shifts ?? []).find((x) => x.role === "seller" && x.action) === s;
        if (l.verdict?.trade_window.open && l.verdict.trade_window.deadline_week != null) check(`${l.leagueName}: the first seller line ends with a trade-by, later ones do not repeat it`, firstSeller === /Send it before .+, the .+ week \d+ deadline\.$/.test(s.action), where);
        check(`${l.leagueName}: no em dash`, !s.action.includes("\u2014"));
        const giveId = idByName.get(give);
        gives.push(give);
        check(`${l.leagueName}: the piece offered is not in this week's lineup`, !!giveId && !lineup.has(giveId), where);
        const over = s.action.match(/start over your (.+?) \(\d+\)/)?.[1] ?? "";
        check(`${l.leagueName}: the player he would start over is in this week's lineup`, lineup.has(idByName.get(over) ?? ""), where);
        // "He would start over your X" is a this-week claim: the target must be outscoring X lately (#332 review).
        const readR = recentProductionReader({ matchupsByWeek: lg?.matchups ?? {}, throughWeek: resultsWeek });
        const [rt, rw] = [readR(idByName.get(get) ?? ""), readR(idByName.get(over) ?? "")];
        check(`${l.leagueName}: the target clearly outscores the player he would start over, per game`, rt?.perGame != null && (rw?.perGame == null || clearlyOutscores(rt.perGame, rw.perGame)), `${get} ${rt?.perGame?.toFixed(1)} vs ${over} ${rw?.perGame?.toFixed(1)}`);
        check(`${l.leagueName}: no noise-level "start over" (Bateman 5.8 over Tez Johnson 5.7)`, !(get === "Rashod Bateman" && over === "Tez Johnson"), where);
        const tStatus = byName.get(get)?.injury_status ?? null;
        const tTeam = byName.get(get)?.team ?? null;
        check(`${l.leagueName}: the target's team plays this week (no bye)`, playing.size === 0 || (!!tTeam && playing.has(tTeam)), `${get}: ${tTeam}`);
        check(`${l.leagueName}: the target can play this week`, !tStatus || !(UNAVAILABLE.has(tStatus) || tStatus === "Doubtful"), `${get}: ${tStatus}`);
        if (l.leagueName === "777.") check("777.: the Drake Maye offer is gone", !/Offer Drake Maye/.test(s.action), where);
        check(`${l.leagueName}: no "start over" claim for a target without a role (Kaelon Black)`, !/for Kaelon Black/.test(s.action), where);
      }
      if (gives.length) check(`${l.leagueName}: no piece is offered to two sellers`, new Set(gives).size === gives.length, gives.join(", "));
    }
  }
  // Week 13's one value pair (Kaelon Black, 0.6 points, over Jordan Mason, 16.2) is now dropped (#332 review).
  if (playoffs) check("the pinned playoff week produces a seller line to check", lines >= 1, String(lines));
  else console.log(`  (${lines} seller lines checked)`);
  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
