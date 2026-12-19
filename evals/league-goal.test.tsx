/**
 * League goal (issue #833, slice 2): the four fixed choices, the salvage read,
 * and when the control shows, on the committed real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-goal.test.tsx
 *
 * Out of the title race (Europa, Finders Keepers, Dynasty Disasters at week
 * 14: 0% playoff odds) shows the control for a signed-in viewer on their own
 * roster. A team in the title race (The Final Countdown, 777., Imaginary
 * Football) does not. Signed out or another manager's roster never shows it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { loadRegularSeasonSnapshot, REGULAR_SEASON_PIN } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

async function main() {
  const origError = console.error;
  const errors: string[] = [];
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
  const { LEAGUE_GOALS, LEAGUE_GOAL_LABEL, GOAL_QUESTION, readLeagueGoal, isLeagueGoal, goalControlShown } = await import("../src/lib/goals/league-goal");
  const { LeagueGoalControl } = await import("../src/components/league/league-goal-control");
  const { loadWeekInputs } = await import("../src/lib/decisions/week-decisions");
  const { leagueOutOfRace } = await import("../src/lib/email/trade-desk/plans");
  const { goalConsequenceLine } = await import("../src/lib/goals/league-goal");
  const { flagOn } = await import("../src/lib/flags/server");
  const { loadDraftOrderRule } = await import("../src/lib/players/draft-order-rule");

  // The four choices and their words.
  check("four choices in order", JSON.stringify(LEAGUE_GOALS) === JSON.stringify(["finish_high", "doesnt_matter", "avoid_last", "finish_last"]));
  check("labels are the approved words", LEAGUE_GOAL_LABEL.finish_high === "Finish as high as I can" && LEAGUE_GOAL_LABEL.doesnt_matter === "It does not matter to me" && LEAGUE_GOAL_LABEL.avoid_last === "Do not finish last" && LEAGUE_GOAL_LABEL.finish_last === "Finish last");

  // Salvage read: nothing or junk is not_set, never a default choice.
  check("no row reads not_set", readLeagueGoal(null) === "not_set" && readLeagueGoal(undefined) === "not_set");
  errors.length = 0;
  check("a bad value reads not_set and logs [league-goal:bad-value]", readLeagueGoal("tank_hard") === "not_set" && errors.some((e) => e.includes("[league-goal:bad-value]")));
  check("each choice reads back as itself", LEAGUE_GOALS.every((g) => readLeagueGoal(g) === g && isLeagueGoal(g)));

  // Pure visibility rule.
  check("shown only signed in, own roster, out of race", goalControlShown({ signedIn: true, viewingOwnRoster: true, outOfRace: true }));
  check("hidden signed out", !goalControlShown({ signedIn: false, viewingOwnRoster: true, outOfRace: true }));
  check("hidden on another manager's roster", !goalControlShown({ signedIn: true, viewingOwnRoster: false, outOfRace: true }));
  check("hidden in the title race", !goalControlShown({ signedIn: true, viewingOwnRoster: true, outOfRace: false }));

  // Real-league snapshot.
  const snap = loadRegularSeasonSnapshot();
  const nfl = snap.nfl_state as { week: number; season: string; season_type: string };
  const restore = installSnapshotFetch(snap);
  try {
    const inputs = await loadWeekInputs({ username: REGULAR_SEASON_PIN.username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now: new Date(snap.captured_at), logTag: "league-goal", withCharacter: true });
    const shownFor = (name: string) => {
      const l = inputs.leagues.find((x) => x.leagueName.startsWith(name));
      if (!l) throw new Error(`league ${name} missing from the snapshot`);
      return goalControlShown({ signedIn: true, viewingOwnRoster: true, outOfRace: leagueOutOfRace(l) });
    };
    for (const n of ["Europa", "Finders Keepers", "Dynasty Disasters"]) check(`${n} (out of the race) shows the control`, shownFor(n));
    for (const n of ["The Final Countdown", "777.", "Imaginary Football"]) check(`${n} (in the title race) does not`, !shownFor(n));
  } finally {
    restore();
  }

  // Render: unanswered shows the question and four choices; saved shows the choice and a way to change it.
  const fresh = renderToStaticMarkup(createElement(LeagueGoalControl, { leagueId: "1", leagueName: "Europa", initial: "not_set", consequence: goalConsequenceLine(null, "Europa", true) }));
  check("unanswered render has the question", fresh.includes(GOAL_QUESTION));
  check("unanswered render has all four choices", LEAGUE_GOALS.every((g) => fresh.includes(LEAGUE_GOAL_LABEL[g])));
  const saved = renderToStaticMarkup(createElement(LeagueGoalControl, { leagueId: "1", leagueName: "Europa", initial: "avoid_last", consequence: goalConsequenceLine(null, "Europa", true) }));
  check("saved render shows the saved choice and Change", saved.includes("Do not finish last") && saved.includes("Change") && !saved.includes("Finish as high as I can"));
  check("render has no em dash or exclamation point", !/\u2014|!/.test(fresh.replace(/<!--.*?-->/g, "") + saved.replace(/<!--.*?-->/g, "")));
  check("unanswered render does not claim it saved", !fresh.includes("Saved for this league"));
  check("saved render says it is saved", saved.includes("Saved for this league"));

  // Flag: dark by default, on only by override; the page gates on it.
  const prevOv = process.env.FLAG_OVERRIDES;
  delete process.env.FLAG_OVERRIDES;
  check("flag off by default for a signed-in user (control hidden)", !flagOn("league_goal_control", "some-user"));
  process.env.FLAG_OVERRIDES = "league_goal_control=on";
  check("flag on only by explicit override", flagOn("league_goal_control", "some-user"));
  if (prevOv === undefined) delete process.env.FLAG_OVERRIDES;
  else process.env.FLAG_OVERRIDES = prevOv;
  const pageSrc = readFileSync(join(__dirname, "..", "src/app/leagues/[leagueId]/page.tsx"), "utf8");
  check("league page gates the control on the league_goal_control flag", /flagOn\("league_goal_control"/.test(pageSrc));

  // Consequence line per rule basis.
  const L = (r: Parameters<typeof goalConsequenceLine>[0], follow = false) => goalConsequenceLine(r, "Europa", follow);
  check("reverse record line", L({ rule: "reverse_record", basis: "detected", season: "2025" }) === "Your 2026 rookie draft went by reverse record.");
  check("max points line", L({ rule: "max_points", basis: "detected", season: "2025" }).includes("by max points"));
  check("playoff finish line", L({ rule: "playoff_finish", basis: "detected", season: "2025" }).includes("by playoff finish"));
  check("toilet bowl lines name who picks first", L({ rule: "toilet_bowl", basis: "detected", season: "2025", toilet_bowl_order: "winner_first" }).includes("its winner first") && L({ rule: "toilet_bowl", basis: "detected", season: "2025", toilet_bowl_order: "loser_first" }).includes("its loser first"));
  const unconfirmed = [
    L(null), L({ rule: "unknown", basis: "no_history" }), L({ rule: "unknown", basis: "no_match" }),
    L({ rule: "reverse_record", basis: "detected_tie", season: "2025", tied_with: ["max_points"] }),
  ];
  check("unknown, no_history, no_match, tie and a failed load all say not confirmed", unconfirmed.every((u) => u.includes("is not confirmed") && u.includes("no finish is promised the top pick")));
  check("unconfirmed lines never say Finish last gets the pick", unconfirmed.every((u) => !/reverse record|finish last gets|worst record/i.test(u)));
  check("the follow-your-answer sentence renders only when asked", !L({ rule: "reverse_record", basis: "detected", season: "2025" }).includes("follow your answer") && L({ rule: "reverse_record", basis: "detected", season: "2025" }, true).includes("follow your answer"));
  check("consequence lines have no em dash or exclamation point", unconfirmed.concat(L({ rule: "reverse_record", basis: "detected", season: "2025" }, true)).every((u) => !/\u2014|!/.test(u)));
  check("render carries the consequence line", fresh.includes("How Europa orders its rookie draft is not confirmed"));
  // Real leagues: the committed snapshot has no draft-order history yet, so every dynasty / keeper league
  // loads as not confirmed (first-season leagues or no captured prior season), and the line says so.
  {
    const snap2 = loadRegularSeasonSnapshot();
    const restore2 = installSnapshotFetch(snap2);
    const errs: string[] = [];
    const prev = console.error;
    console.error = (...a: unknown[]) => void errs.push(a.map(String).join(" "));
    try {
      for (const l of snap2.leagues.filter((x) => ["Europa", "Finders Keepers", "Dynasty Disasters", "The Final Countdown"].some((n) => x.league.name.startsWith(n)))) {
        const r = await loadDraftOrderRule({ leagueId: l.league.league_id }).catch(() => null);
        const line = goalConsequenceLine(r, l.league.name.trim(), true);
        check(`${l.league.name.trim()}: line is a draft-rule line or says not confirmed`, line.startsWith("Your ") || line.includes("is not confirmed"), line);
        if (!r || r.rule === "unknown") check(`${l.league.name.trim()}: unknown never names the top pick as a prize`, !/gets the (1\.01|top pick)/.test(line));
      }
    } finally {
      console.error = prev;
      restore2();
    }
  }

  // Wiring: the page uses the shared rule, and the route validates the enum.
  const page = readFileSync(join(__dirname, "..", "src/app/leagues/[leagueId]/page.tsx"), "utf8");
  check("league page gates the control with goalControlShown + leagueOutOfRace", page.includes("goalControlShown(") && page.includes("leagueOutOfRace("));
  const route = readFileSync(join(__dirname, "..", "src/app/api/league-goal/route.ts"), "utf8");
  check("route validates the enum, rate limits, requires auth", route.includes("z.enum(LEAGUE_GOALS)") && route.includes('checkRateLimit("league-goal"') && route.includes("auth_required"));
  const migration = readFileSync(join(__dirname, "..", "supabase/migrations/0026_league_goals.sql"), "utf8");
  check("migration checks the four values and enables RLS", LEAGUE_GOALS.every((g) => migration.includes(`'${g}'`)) && migration.includes("enable row level security") && migration.includes("auth.uid() = user_id"));

  console.error = origError;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
