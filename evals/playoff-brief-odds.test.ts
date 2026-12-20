/**
 * The Tuesday brief prints the live-bracket title chance in playoff weeks
 * (issue #324, surfaces slice 1).
 *
 * Dec 15 is the first brief inside the fantasy playoffs for all of Isaiah's
 * leagues. Before this the playoff row said only "Playoffs, round 1 vs X:
 * win and you advance." with no number, because the season simulator stops
 * at playoff_week_start. The row now reads title_odds@v3 from the ONE
 * loader (loadPlayoffOdds) through teamPlayoffOdds.
 *
 * Every real league on the committed snapshot, every roster, as if week 15
 * (round 1) were next:
 *   - a team still in the title race (alive or on a bye) prints its title
 *     chance, and the printed number is the loader's number through formatOdds (the brief's symbol style, fmtPct);
 *   - a team with a game this week also prints its chance to win that game
 *     (matchup_win_odds@v2, registered); a bye team never does;
 *   - a team out of the bracket, in a consolation game, or eliminated
 *     prints no title chance.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/playoff-brief-odds.test.ts
 */

import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperBracketEntry, SleeperLeague, SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";
import type { DeskLeague } from "../src/lib/email/trade-desk/model";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  if (!cond) console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
}

type Roster = { roster_id: number; players?: string[] | null; settings?: Record<string, number> | null };

async function main() {
  const { loadPlayoffOdds, teamPlayoffOdds } = await import("../src/lib/strategy/verdict/playoff-odds");
  const { playoffSettings } = await import("../src/lib/strategy/verdict/load");
  const { playoffStatus, playoffStatusLine } = await import("../src/lib/sleeper/playoff-status");
  const { playoffOddsText } = await import("../src/lib/email/trade-desk/render");
  const { formatOdds } = await import("../src/lib/strategy/verdict/format-odds");
  const { PLAYOFF_ODDS_TYPE, PLAYOFF_GAME_TYPE } = await import("../src/lib/strategy/verdict/playoff-odds");
  const { predictionType } = await import("../src/lib/predictions/registry");

  // Every number the playoff row prints has a live registered prediction type
  // (PR #584 review: the game chance had none). Title: title_odds@v3; game: matchup_win_odds@v2.
  for (const id of [PLAYOFF_ODDS_TYPE, PLAYOFF_GAME_TYPE]) {
    const t = predictionType(id);
    check(`${id} is registered and live`, !!t && t.status !== "retired", t ? t.status : "missing");
  }
  check("the game chance is scoped to the bracket sim", /simulateBracket/.test(predictionType(PLAYOFF_GAME_TYPE)?.metric ?? ""));

  const snap = loadRegularSeasonSnapshot();
  const players = new Map(Object.entries(snap.players as Record<string, SleeperPlayer>));
  const restore = installSnapshotFetch(snap);
  const quiet = console.error;
  console.error = () => {};

  // Same frame as evals/playoff-odds.test.ts: weeks 1-12 final, round 1 next.
  const scoredThrough = 12;
  let leagues = 0;
  let racers = 0;
  let games = 0;
  let outs = 0;
  try {
    for (const entry of snap.leagues) {
      const league = entry.league as SleeperLeague;
      const winners = (entry.winners_bracket ?? []) as SleeperBracketEntry[];
      if (winners.length === 0) continue;
      const ps = playoffSettings(league);
      const matchupsByWeek: Record<number, SleeperMatchup[]> = {};
      for (const [w, rows] of Object.entries(entry.matchups as Record<string, SleeperMatchup[]>)) {
        if (Number(w) <= scoredThrough) matchupsByWeek[Number(w)] = rows;
      }
      const rosters = entry.rosters as Roster[];
      const name = String(league.name).trim();
      const week = ps.playoffWeekStart;
      const roundType = Number((league.settings as Record<string, unknown> | undefined)?.playoff_round_type ?? 0);
      leagues++;
      for (const r of rosters) {
        const po = await loadPlayoffOdds({ league, rosters, firstUnplayedWeek: week, track: r.roster_id, matchupsByWeek, playersMap: players, winners, sims: 4000 });
        check(`${name}: the bracket sim runs`, po.ok, po.ok ? undefined : po.reason);
        if (!po.ok) continue;
        const odds = teamPlayoffOdds(po, { rosterId: r.roster_id, aheadWeek: week });
        const status = playoffStatus({ week, playoffWeekStart: ps.playoffWeekStart, roundType, rosterId: r.roster_id, winners });
        const l = { playoff: { status, line: playoffStatusLine(status, "Team X"), result: null, odds } } as unknown as DeskLeague;
        const text = playoffOddsText(l);
        const tag = `${name} roster ${r.roster_id} (${status.kind})`;
        if (status.kind === "alive" || status.kind === "bye") {
          racers++;
          check(`${tag}: prints a title chance`, !!text && /to win the title\.$/.test(text), String(text));
          check(`${tag}: the title chance is the loader's number`, !!text && !!odds && text.includes(`${formatOdds(odds.title_pct, { style: "symbol" })} to win the title`), `${text} vs ${odds?.title_pct}`);
          if (status.kind === "alive") {
            games++;
            check(`${tag}: a game this week prints its win chance`, !!odds && odds.game_win_pct != null && !!text && text.startsWith(`${formatOdds(odds.game_win_pct, { style: "symbol" })} to win this game`), String(text));
          } else {
            check(`${tag}: a bye prints no game chance`, !!text && !/this game/.test(text), String(text));
          }
        } else {
          outs++;
          check(`${tag}: no title chance off the title path`, text == null, String(text));
        }
        check(`${tag}: no em dash`, !(text ?? "").includes("—"));
      }
    }
  } finally {
    console.error = quiet;
    restore();
  }
  await wholeEmail();
  check("covered real leagues", leagues >= 6, String(leagues));
  check("covered alive teams with a game", games >= 8, String(games));
  check("covered teams off the title path", outs >= 4, String(outs));
  console.log(`playoff brief odds: ${leagues} leagues, ${racers} teams in the race, ${games} with a game, ${outs} off the path`);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

/**
 * The whole email in a playoff week (design-qa on #584). Frame: the committed
 * snapshot with Tuesday Dec 1 as the send clock (weeks 1-12 final) and every
 * league's playoffs starting week 13, except 12 Man., kept in its regular
 * season. So one email prints regular-season chances AND bracket chances:
 *   - the method footer states the rounding and the "no graded track record"
 *     caveat once, not twice;
 *   - a one-league email never reads "in all 1 league".
 */
async function wholeEmail() {
  const base = loadRegularSeasonSnapshot();
  const frame = (keep: (name: string) => boolean, regular: (name: string) => boolean) => {
    const s = JSON.parse(JSON.stringify(base)) as typeof base;
    s.captured_at = "2026-12-01T14:00:00.000Z";
    s.leagues = s.leagues.filter((e) => keep(String((e.league as SleeperLeague).name)));
    for (const e of s.leagues) {
      const lg = e.league as SleeperLeague;
      (lg.settings as Record<string, unknown>).playoff_week_start = regular(String(lg.name)) ? 15 : 13;
    }
    return s;
  };
  const render = async (s: typeof base) => {
    const restore = installSnapshotFetch(s);
    const quiet = console.error;
    console.error = () => {};
    try {
      const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
      const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
      const ns = s.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
      const now = new Date(s.captured_at);
      const { leagues, resultsWeek } = await buildBriefLeagues({ username: s.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] });
      return composeWeeklyBrief({
        ownerName: briefOwnerName(s.user.display_name, s.user.username), sleeperUsername: s.user.username, tier: "pro", leagues, resultsWeek,
        nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?preview=1", mailingAddress: "1 Sample Street", sendDate: now, preview: true,
      });
    } finally {
      console.error = quiet;
      restore();
    }
  };
  const count = (t: string, needle: string) => t.split(needle).length - 1;

  const mixed = await render(frame(() => true, (n) => n.startsWith("12 Man")));
  check("mixed week: a bracket chance prints", /to win the title\./.test(mixed.text));
  check("mixed week: the rounding is stated once", count(mixed.text, "rounded to 5 points") === 1, String(count(mixed.text, "rounded to 5 points")));
  check("mixed week: the track-record caveat is stated once", count(mixed.text, "no graded track record") === 1, String(count(mixed.text, "no graded track record")));
  check("mixed week: the footer names both sources", /simulated seasons/.test(mixed.text) && /Sleeper bracket the same way/.test(mixed.text));
  check("mixed week: lint clean", mixed.lint.length === 0, mixed.lint.join(" | "));

  const one = await render(frame((n) => n.startsWith("The Final"), () => false));
  check("one league: never 'in all 1'", !/in all 1 /.test(one.text), one.text.split("\n").find((l) => /in all 1 /.test(l)));
  // One league is named, never "your 1 league" (Isaiah, 2026-12-15).
  check("one league: names the league", /Title still in reach in The Final Countdown\./.test(one.text) && !/your 1 league|in 1 league|across your 1\b/i.test(one.text), one.text.split("\n").slice(6, 10).join(" / "));
  check("one league: the caveat is stated once", count(one.text, "no graded track record") === 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
