/**
 * A season rate that no longer describes his role never stands alone (#1022, OR39).
 *
 * Isaiah, Sun Dec 20, Imaginary Football: "Laporta keeps scoring almost nothing and Cade is back with baker mayfield,
 * I'm not convinced on TE any reason Laporta would get 10". The close call printed LaPorta's season rate of 8.4 a game;
 * his last 8 weeks for that roster average 5.4 (14.2, 18.4 and 17.3 in September carry the rate).
 *
 * The rule: wherever a season rate prints for a start, hold or claim read (Game Day, /home and the league page rows,
 * the brief's waiver lines, Coach's lineup call), his last RECENT_RATE_WEEKS weeks print beside it when the two
 * differ by RECENT_RATE_GAP or more. The pick never reads the recent number.
 *
 * Real data: the Dec 19 capture (loadOr39Snapshot), Isaiah's seat, at the Saturday Game Day send.
 *
 *   npx tsx --tsconfig tsconfig.json evals/season-rate-recent.test.ts
 */
import { readFileSync } from "node:fs";
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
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
  const snap = loadOr39Snapshot();
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const L = await import("../src/lib/email/game-day/lineup");
  const W = await import("../src/lib/email/game-day/expected-words");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { buildLineupDesk } = await import("../src/lib/email/game-day/panel");
  const { coachLineupCall } = await import("../src/lib/coach/lineup-call");
  type LineupPlayer = import("../src/lib/email/game-day/lineup").LineupPlayer;
  const ns = snap.nfl_state as { week: number; season: string };
  const now = new Date("2026-12-19T16:00:00Z");
  console.log = () => {};
  const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, logTag: "rate-recent" });
  console.log = log;
  if ("error" in res) throw new Error(res.error);
  const email = composeGameDayEmail({ ownerName: "Isaiah", panel: res.panel, appUrl: "https://www.dynastygeneral.app", username: "izzydabomb", userNames: res.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true });

  console.log("\n1. Isaiah's case: LaPorta in Imaginary Football");
  const imag = res.panel.leagues.find((l) => l.leagueName.trim() === "Imaginary Football")!;
  const close = imag.closeCalls?.find((c) => c.bench.name === "Sam LaPorta");
  check("the close call compares LaPorta with Otton", !!close, imag.closeCalls?.map((c) => c.bench.name));
  check("LaPorta's last 8 weeks for this roster are 5.4 a game against an 8.4 season rate", close?.bench.ppg?.recent?.games === 8 && W.pts1(close.bench.ppg.recent.raw) === "5.4" && W.pts1(close.bench.ppg.shrunk) === "8.4", close?.bench.ppg);
  const line = email.text.split("\n").find((x) => x.includes("Imaginary Football, TE"));
  check("the Game Day close call prints both: \"season rate of 8.4 a game (5.4 over his last 8 games)\"", !!line && line.includes("his season rate of 8.4 a game (5.4 over his last 8 games)"), line);
  const call = coachLineupCall(imag, ns.week);
  const cb = call.bench.find((b) => b.name === "Sam LaPorta");
  check("Coach's lineup call carries it: recent_ppg 5.4 over 8 games", cb?.recent_ppg === 5.4 && cb.recent_games === 8, cb);
  const desk = buildLineupDesk(res.panel);
  const row = desk?.rows.find((r) => r.leagueName.trim() === "Imaginary Football");
  check("the /home and league-page row for Imaginary Football is built from the same panel", !!row);

  console.log("\n2. Every rated player on the capture: the rule and the counts");
  const players = new Map<string, { p: LineupPlayer; league: string }>();
  for (const l of res.panel.leagues) {
    const add = (p: LineupPlayer | null | undefined) => p?.ppg && players.set(`${l.leagueId}:${p.id}`, { p, league: l.leagueName.trim() });
    for (const c of l.closeCalls ?? []) { add(c.bench); add(c.starter); }
    for (const s of l.swaps ?? []) { add(s.bench); add(s.starter); }
    for (const f of l.fixes) { add(f.starter); add(f.replacement); }
  }
  const counts: Record<number, number> = { 2: 0, 2.5: 0, 3: 0, 4: 0 };
  for (const { p } of players.values()) {
    const r = p.ppg!.recent;
    if (!r) continue;
    const d = Math.abs(r.raw - p.ppg!.raw);
    for (const g of [2, 2.5, 3, 4]) if (d >= g) counts[g]++;
  }
  log(`  (players in a printed read: ${players.size}; recent rate ${L.RECENT_RATE_WEEKS} weeks off by 2+: ${counts[2]}, 2.5+: ${counts[2.5]}, 3+: ${counts[3]}, 4+: ${counts[4]}; the gap is ${L.RECENT_RATE_GAP})`);
  check("the capture has players the rule flags", counts[L.RECENT_RATE_GAP] > 0, counts);
  let stood = 0;
  for (const { p, league } of players.values()) {
    if (!L.recentDiffers(p.ppg!)) continue;
    const rates = [W.pts1(p.ppg!.shrunk), W.pts1(p.ppg!.raw)];
    const surname = p.name.split(" ").slice(-1)[0];
    for (const ln of email.text.split("\n")) {
      if (!ln.includes(league) || !ln.includes(surname)) continue;
      for (const rate of rates) {
        const m = ln.match(new RegExp(`(season rate of ${rate.replace(".", "\\.")} a game|averages ${rate.replace(".", "\\.")} points a game|${surname} [\\d.]+ and ${rate.replace(".", "\\.")})(.{0,40})`));
        if (m && !m[2].includes("over his last")) { stood++; check(`${league}: ${p.name}'s ${rate} carries his recent rate`, false, ln); }
      }
    }
  }
  check("no flagged season rate stands alone in the Game Day email", stood === 0, stood);

  console.log("\n3. Words and the pick");
  const base = { games: 10, raw: 10, shrunk: 9.5, var: 1 };
  check("one recent game reads \"over his last game\"", W.recentRateWords({ ...base, recent: { games: 1, raw: 4 } }) === "4.0 over his last game");
  check("two read \"over his last 2 games\", never \"1 of his last 1\"", W.recentRateWords({ ...base, recent: { games: 2, raw: 4 } }) === "4.0 over his last 2 games");
  check("a rate the sample-size shrink moved is not a role change (raw 20, recent 20)", W.recentAside({ raw: 20, recent: { games: 8, raw: 20 } }) === "");
  check("under the gap, nothing prints", W.recentAside({ ...base, recent: { games: 8, raw: 8 } }) === "");
  let moved = 0;
  for (const { p } of players.values()) if (L.expectedPts(p) !== L.expectedPts({ ...p, ppg: p.ppg ? { ...p.ppg, recent: null } : null })) moved++;
  check("expected points never read the recent rate (the pick does not change)", moved === 0, moved);
  check("the brief's waiver lines read the same rate builder", /ppgOf: \(id, pos\) => rosterRate\(/.test(readFileSync("src/lib/email/build-brief.ts", "utf8")));
  check("Coach's prompt names recent_ppg", readFileSync("src/lib/coach/build-prompt.ts", "utf8").includes("recent_ppg"));
  if (close?.bench.ppg?.recent && close.bench.proj != null) {
    const withRecentRate = L.PROJ_BLEND * close.bench.proj + (1 - L.PROJ_BLEND) * close.bench.ppg.recent.raw;
    log(`  (LaPorta vs Otton with his last-8 rate in place of the season rate: ${W.pts1(withRecentRate)} vs ${W.pts1(close.starterExp)}; season rate: ${W.pts1(close.benchExp)})`);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.log(e);
  process.exit(1);
});
