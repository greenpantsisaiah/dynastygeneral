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
    const { pendingChecks, collectMoves, earlyReason, namerFor } = await import("../src/lib/email/game-day/panel");
    const { ifOutRows } = await import("../src/lib/email/game-day/moves");
    const { INACTIVES_LEAD_MIN, PLAY_RATE, SWAP_GAP_PTS, ctWhen, earlyCallFor } = await import("../src/lib/email/game-day/lineup");
    type Fix = import("../src/lib/email/game-day/lineup").StrategistFix;
    // design-qa round 3 on #468: the approved row is one short sentence ("Monangai averages 14.2 points a game;
    // Price averages 8.6."). The reason stays one sentence of at most MAX_REASON_WORDS words, "averages" is
    // only ever the raw average Sleeper shows, and a runner-up within the swap bar is named.
    const MAX_REASON_WORDS = 30;
    const reasonChecks = (label: string, f: Fix, l: import("../src/lib/email/game-day/lineup").LeagueLineup) => {
      const t = earlyReason(f, namerFor(l));
      const words = t.split(/\s+/).filter(Boolean).length;
      check(`${label}: the reason is one sentence of at most ${MAX_REASON_WORDS} words`, words <= MAX_REASON_WORDS && !/\.\s+[A-Z]/.test(t), `${words} words: ${t}`);
      const raws = new Map<string, number | null>();
      for (const pl of [f.starter, f.replacement]) if (pl) raws.set(pl.name.split(" ").slice(-1)[0], pl.ppg?.raw ?? null);
      if (f.earlyCall?.runnerUp) raws.set(f.earlyCall.runnerUp.name.split(" ").slice(-1)[0], f.earlyCall.runnerUp.raw);
      const avgs = [...t.matchAll(/(\S+) averages ([\d.]+)/g)];
      check(`${label}: every "averages" number is that player's raw average`, avgs.every(([, who, n]) => { const r = raws.get(who); return r != null && Number(n) === Math.round(r * 10) / 10; }), t);
      const ru = f.earlyCall?.runnerUp;
      if (ru) check(`${label}: the runner-up within ${SWAP_GAP_PTS} points is named`, t.includes(ru.name.split(" ").slice(-1)[0]), t);
    };
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    // The Saturday 10 AM CT send for the captured week (16:00 UTC on the Saturday of the snapshot's week),
    // so a refreshed snapshot replays its own week, not a date pinned to an older one.
    const now = new Date(snap.captured_at);
    while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
    now.setUTCHours(16, 0, 0, 0);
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
        if (ec) check(`${l.leagueName}: ${f.starter!.name}'s early call counts him at the ${f.starter!.injury} play rate`, Math.abs(ec.starterIfPlays - ec.starter * (PLAY_RATE[f.starter!.injury ?? ""] ?? 1)) < 1e-9 && ec.start === (ec.thinFallbackGames != null ? f.starter!.injury === "Doubtful" : ec.fallback > ec.starterIfPlays), ec);
        check(`${l.leagueName}: ${f.starter!.name} is not an if-out row`, !checks.some((c) => c.league === l.leagueName && c.starter === f.starter!.name));
        if (ec) {
          reasonChecks(`${l.leagueName}: ${f.starter!.name}`, f, l);
          // The same call on the rate-only path (Sleeper projections missing) prints raw averages.
          reasonChecks(`${l.leagueName}: ${f.starter!.name} (rate only)`, { ...f, earlyCall: { ...ec, basis: "rate" } }, l);
        }
      }
    }

    // The Finders case (Dec 4 snapshot: Jadarian Price, Questionable Mon 7:15 PM, with Pat Bryant kicking off first)
    // as a rule over every early call the refreshed snapshot holds, so the weekly refresh cannot retire it:
    // a start reads "Start {fallback} over {starter}" with the reason the engine compared; a hold is no move.
    const early = p.leagues.flatMap((l) => l.fixes.filter((f) => f.kind === "game_time" && !!f.earlyCall && !!f.starter && !!f.replacement).map((f) => ({ l, f })));
    check("the snapshot holds at least one early call (Finders' Price on Dec 4, 777.'s Dowdle on Dec 12)", early.length > 0, p.leagues.map((l) => l.leagueName).join(", "));
    for (const { l, f } of early) {
      const label = `${l.leagueName}: ${f.starter!.name}`;
      const asStart = (x: Fix): Fix => ({ ...x, startFallback: true, earlyCall: { ...earlyCallFor({ ...x.starter!, injury: "Doubtful" }, x.replacement!), start: true } });
      // The call as made, and the same call as a start (Doubtful), both through the shared move wording.
      for (const [how, fx] of [["as made", f], ["as a start", f.earlyCall!.start ? f : asStart(f)]] as const) {
        const lg = { ...l, fixes: l.fixes.map((x) => (x === f ? fx : x)) };
        const mv = collectMoves({ ...p, leagues: [lg] }).find((m) => m.row.includes(f.starter!.name));
        if (fx.earlyCall!.start) {
          check(`${label} (${how}): the move is 'Start ${f.replacement!.name} over ${f.starter!.name}'`, mv?.row === `Start ${f.replacement!.name} over ${f.starter!.name}`, mv?.row);
          const want = earlyReason(fx, namerFor(lg));
          check(`${label} (${how}): the why is the reason the engine compared`, !!mv && mv.why === want, `${mv?.why} | want ${want}`);
          const ru = fx.earlyCall!.runnerUp;
          if (ru) check(`${label} (${how}): the runner-up within the swap bar is named`, !!mv && mv.why.includes(ru.name.split(" ").slice(-1)[0]), mv?.why);
        } else {
          check(`${label} (${how}): a held call is no move`, !mv, mv?.row);
        }
      }
    }

    const email = composeGameDayEmail({
      ownerName: "izzy", panel: p, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
      unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true,
    });
    check("email: no 'keep him in unless' anywhere", !/keep (him|[A-Z][\w.' -]+) in unless/i.test(email.text) && !/keep (him|[A-Z][\w.' -]+) in unless/i.test(email.html));
    for (const { l } of early) check(`email: ${l.leagueName} (an early call) is not listed as already optimal`, !new RegExp(`Already optimal:[^\\n]*${l.leagueName.split(" ")[0].replace(/[.]/g, "\\.")}`).test(email.text), (email.text.split("\n").find((x) => /Already optimal/.test(x)) ?? ""));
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
