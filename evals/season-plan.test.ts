/**
 * A one-league reader gets real strategy (Isaiah, 2026-12-15): "This email is
 * to a user who has only one league. It feels like it's missing some oomph
 * around strategy or strategic thinking into the season or next season, or
 * positioning." The brief he saw (a one-league redraft account, 777.) had no
 * plan at all: redraft read "no plan to track" and the section dropped out,
 * the build map printed "Veteran, even, no Elite room" with an age axis that
 * does not apply to a roster that resets, and the copy said "your 1 league".
 *
 * On the committed real-league pin (every league of izzydabomb, one at a
 * time, plus the whole account), in a bracket week and in the regular season:
 *   - every redraft and best ball league gets a season plan with its plan
 *     name, where it stands (the bracket path or the title field), the
 *     format's rule (nothing carries over), its rooms and one move or hold;
 *   - the plan's standing names the same opponent as the week table;
 *   - a one-league email names the league, never "your 1 league", "in 1
 *     league" or "rosters in your leagues", and the table header has a gap;
 *   - a reader with only one-season leagues gets no age map;
 *   - the league page card prints the same plan the email prints;
 *   - every email passes the brief's content lint.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/season-plan.test.ts
 */

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { SleeperLeague } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && detail ? ` (${detail})` : ""}`);
}

type Snap = ReturnType<typeof loadRegularSeasonSnapshot>;
const SEASON_NAMES = ["Title run", "Title game", "Champion", "Playoff team", "Bubble", "Long shot", "Season over"];

/** The pin, optionally narrowed to some leagues and moved into the bracket (send Tue Dec 1, playoffs from week 13). */
function frame(base: Snap, keep: (name: string) => boolean, bracket: boolean): Snap {
  const s = JSON.parse(JSON.stringify(base)) as Snap;
  if (bracket) s.captured_at = "2026-12-01T14:00:00.000Z";
  s.leagues = s.leagues.filter((e) => keep(String((e.league as SleeperLeague).name)));
  if (bracket) for (const e of s.leagues) ((e.league as SleeperLeague).settings as Record<string, unknown>).playoff_week_start = 13;
  return s;
}

async function render(s: Snap) {
  const restore = installSnapshotFetch(s);
  const quiet = console.error;
  console.error = () => {};
  try {
    const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const ns = s.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(s.captured_at);
    const { leagues, resultsWeek } = await buildBriefLeagues({ username: s.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] });
    const brief = composeWeeklyBrief({
      ownerName: briefOwnerName(s.user.display_name, s.user.username), sleeperUsername: s.user.username, tier: "pro", leagues, resultsWeek,
      nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
      unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?preview=1", mailingAddress: "1 Sample Street", sendDate: now, preview: true,
    });
    return { brief, leagues };
  } finally {
    console.error = quiet;
    restore();
  }
}

async function main() {
  const base = loadRegularSeasonSnapshot();
  const { buildSeasonPlan, isOneSeasonKind } = await import("../src/lib/strategy/posture/season-plan");
  const { SeasonPlanCardView } = await import("../src/components/league/season-plan-card");
  const { BANNED } = await import("../src/lib/email/trade-desk/lint");
  const names = base.leagues.map((e) => String((e.league as SleeperLeague).name));

  for (const bracket of [true, false]) {
    const phase = bracket ? "bracket week" : "regular season";
    // The whole account first: the one-season leagues among dynasty ones.
    const all = await render(frame(base, () => true, bracket));
    const oneSeason = all.leagues.filter((l) => isOneSeasonKind(l.kind));
    check(`${phase}: the account has one-season leagues to test`, oneSeason.length >= 2, String(oneSeason.length));
    check(`${phase}: whole account lint clean`, all.brief.lint.length === 0, all.brief.lint.join(" | "));
    check(`${phase}: no "no plan to track" line`, !/no plan to track/.test(all.brief.text));

    // Then each league alone: the one-league reader Isaiah saw.
    for (const name of names) {
      const { brief, leagues } = await render(frame(base, (n) => n === name, bracket));
      const l = leagues[0];
      if (!l) continue;
      const t = brief.text;
      const lg = l.leagueName.trim();
      check(`${phase} · ${lg}: never "your 1 league", "in 1 league" or "rosters in your leagues"`, !/your 1 league|in 1 league|across your 1\b|in all 1 |rosters in your leagues|of your 1 dynasty/i.test(t + brief.subject), t.split("\n").find((x) => /your 1 league|in 1 league|your leagues|of your 1/i.test(x)));
      check(`${phase} · ${lg}: the week table header has a gap between League and the week ("LEAGUEWEEK 14" on a phone)`, /<td style="padding:0 10px 6px 0;">/.test(brief.html));
      check(`${phase} · ${lg}: lint clean`, brief.lint.length === 0, brief.lint.join(" | "));
      if (!isOneSeasonKind(l.kind)) continue;

      const card = buildSeasonPlan(l, { named: true });
      const head = `${l.leagueName} (${l.kind === "best_ball" ? "best ball" : "redraft"}): `;
      const at = t.indexOf(head);
      check(`${phase} · ${lg}: the brief has a season plan`, at > 0 && /YOUR SEASON PLAN/.test(t), t.slice(0, 200));
      const sec = t.slice(at, t.indexOf("#plan", at));
      const plan = sec.slice(head.length).split("\n")[0];
      check(`${phase} · ${lg}: the plan has a season plan name`, SEASON_NAMES.includes(plan), plan);
      check(`${phase} · ${lg}: it says nothing on the roster carries to next season`, /resets at next season's draft, so nothing on this roster carries over/.test(sec));
      check(`${phase} · ${lg}: it ends in one move or one hold`, (sec.match(/^(Move|Hold): /gm) ?? []).length === 1, sec);
      if (plan !== "Season over" && plan !== "Champion") {
        check(`${phase} · ${lg}: it names the strongest and thinnest room`, /Strongest room: (QB|RB|WR|TE), \d+(st|nd|rd|th) of \d+\. Thinnest: (QB|RB|WR|TE), \d+(st|nd|rd|th) of \d+\./.test(sec), sec);
        // Only when there is a race to read: a bracket or title odds (the synthetic bracket frame has neither for leagues whose bracket Sleeper never posted).
        if (l.playoff || l.titleField) check(`${phase} · ${lg}: it says where the team stands in the title race`, /title chance/.test(sec), sec);
      }
      const opp = l.playoff?.opponent;
      if (opp && plan !== "Season over") check(`${phase} · ${lg}: the plan names the week table's opponent`, sec.includes(`vs ${opp}`), opp);
      check(`${phase} · ${lg}: no age map for a one-season reader`, !/HOW YOUR TEAMS ARE BUILT/.test(t) && !/build-map/.test(brief.html));
      check(`${phase} · ${lg}: no banned word in the plan`, !BANNED.some(([re]) => re.test(sec.replace(lg, ""))), sec);

      // The league page prints the same plan (unnamed sentences, same plan name, same rooms).
      const page = buildSeasonPlan(l, {});
      const html = renderToStaticMarkup(React.createElement(SeasonPlanCardView, { card: page, leagueName: lg, kind: l.kind === "best_ball" ? "best_ball" : "redraft", coachHref: "/coach" }));
      check(`${phase} · ${lg}: the league page card prints the email's plan name and rooms`, page.name === card.name && html.includes(page.name) && (!card.rooms || html.includes(card.rooms)) && html.includes('id="plan"'));
    }
  }

  console.log(`\nseason plan: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
