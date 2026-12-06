/**
 * Game-time calls decided before the news, on the real snapshot with Sleeper's
 * projections replayed (design-qa on #468, Finders Keepers week 13): Jadarian
 * Price (Questionable, Mon 7:15 PM) printed under "Ruled out?" as "keep him in
 * unless he is out before Sun 3:05 PM", with Pat Bryant's kickoff as Price's
 * game, because the bench was ranked on projections and the fallback was
 * decided on season rates.
 *
 * Guards the class on every league of the snapshot:
 *   - every if-out row is a real if-then ("start X", "add ..."), never "keep him in";
 *   - every if-out row's time is the starter's own inactives (his kickoff minus 90 minutes);
 *   - a fallback that kicks off before the starter's inactives is an early call
 *     (StrategistFix.earlyCall), decided on one measure, and never an if-out row;
 *   - the Finders call is "Start Pat Bryant over Jadarian Price", with both numbers.
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const { pendingChecks, collectMoves } = await import("../src/lib/email/game-day/panel");
    const { ifOutRows } = await import("../src/lib/email/game-day/moves");
    const { INACTIVES_LEAD_MIN, PLAY_RATE, ctWhen } = await import("../src/lib/email/game-day/lineup");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    // The Saturday 10 AM CT send for the captured week.
    const now = new Date("2026-12-05T16:00:00Z");
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "early-calls" });
    if ("error" in res) throw new Error(res.error);
    const p = res.panel;
    check("the snapshot replays Sleeper's projections (every league read them)", p.leagues.length > 0 && p.leagues.every((l) => l.projected), p.leagues.map((l) => `${l.leagueName}:${l.projected}`).join(", "));

    const checks = pendingChecks(p);
    const rows = ifOutRows(checks, new Set(p.leagues.map((l) => l.leagueName)));
    check("every if-out row is an if-then, never 'keep him in'", rows.every((r) => r.acts.every((a) => !/^keep\b/i.test(a.act))), rows);
    for (const c of checks) {
      const l = p.leagues.find((x) => x.leagueName === c.league)!;
      const f = l.fixes.find((x) => x.kind === "game_time" && x.starter?.name === c.starter)!;
      const at = new Date(f.starter!.kickoff!.at.getTime() - INACTIVES_LEAD_MIN * 60_000);
      check(`${c.league}: ${c.starter}'s check is at his own inactives (${ctWhen(at, l.asOf)})`, c.at === at.getTime() && c.by === ctWhen(at, l.asOf), `${c.by} vs ${ctWhen(at, l.asOf)}`);
      check(`${c.league}: ${c.starter}'s fallback plays after that check`, !f.replacement?.kickoff || f.replacement.kickoff.at.getTime() >= at.getTime());
    }
    for (const l of p.leagues) {
      for (const f of l.fixes) {
        if (f.kind !== "game_time" || !f.replacement?.kickoff || !f.inactives) continue;
        if (f.replacement.kickoff.at.getTime() >= f.inactives.at.getTime()) continue;
        const ec = f.earlyCall;
        check(`${l.leagueName}: ${f.starter!.name} (fallback ${f.replacement.name} plays first) is an early call`, !!ec && f.startFallback === ec.start);
        if (ec) check(`${l.leagueName}: ${f.starter!.name}'s early call counts him at the ${f.starter!.injury} play rate`, Math.abs(ec.starterIfPlays - ec.starter * (PLAY_RATE[f.starter!.injury ?? ""] ?? 1)) < 1e-9 && ec.start === ec.fallback > ec.starterIfPlays, ec);
        check(`${l.leagueName}: ${f.starter!.name} is not an if-out row`, !checks.some((c) => c.league === l.leagueName && c.starter === f.starter!.name));
      }
    }

    // The Finders case itself.
    const fk = p.leagues.find((l) => /Finders/.test(l.leagueName))!;
    const price = fk.fixes.find((f) => f.starter?.name === "Jadarian Price");
    check("Finders: Price's fallback is Pat Bryant, kicking off before Price's inactives", price?.replacement?.name === "Pat Bryant" && !!price.earlyCall, price?.replacement?.name);
    const mv = collectMoves({ ...p, leagues: [fk] }).find((m) => /Jadarian Price/.test(m.row));
    check("Finders: the move is 'Start Pat Bryant over Jadarian Price'", mv?.row === "Start Pat Bryant over Jadarian Price", mv?.row);
    check("Finders: the why prints both numbers on one measure", !!mv && /Price: [\d.]+ points if he plays .+, [\d.]+ counting the 7 in 10 chance a Questionable player plays\. Bryant: 8\.5 \(Sleeper's projection\)\./.test(mv.why), mv?.why);

    const email = composeGameDayEmail({
      ownerName: "izzy", panel: p, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
      unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true,
    });
    check("email: no 'keep him in unless' anywhere", !/keep (him|[A-Z][\w.' -]+) in unless/i.test(email.text) && !/keep (him|[A-Z][\w.' -]+) in unless/i.test(email.html));
    check("email: Finders is not listed as already optimal", !/Already optimal:[^\n]*Finders/.test(email.text), (email.text.split("\n").find((x) => /Already optimal/.test(x)) ?? ""));
    check("email: the send lint is clean", email.lint.length === 0, email.lint.join(" | "));
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
