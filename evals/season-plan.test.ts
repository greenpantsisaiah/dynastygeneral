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
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot, loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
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
const SEASON_NAMES = ["Title run", "Title game", "Champion", "Playoff team", "Bubble", "Long shot", "Out of the race", "Season over"];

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
  const { buildSeasonPlan, isOneSeasonKind, seasonPlanHold } = await import("../src/lib/strategy/posture/season-plan");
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
    // design-qa round 2 on #739: in the many-league brief the claim cap (topClaims) left Imaginary Football's
    // Baker Mayfield out, and its plan said "no fix on waivers". Every season card whose league has a claim
    // names that add, as the move or the ranked-out hold, and the page (same inputs) says the same.
    const { rankedOutHolds } = await import("../src/lib/email/trade-desk/model");
    for (const l of oneSeason) {
      const best = l.waivers?.[0];
      if (!best) continue;
      const at = all.brief.text.indexOf(`${l.leagueName} (${l.kind === "best_ball" ? "best ball" : "redraft"}): `);
      const sec = all.brief.text.slice(at, all.brief.text.indexOf("#plan", at));
      check(`${phase} · all leagues · ${l.leagueName.trim()}: the season card names its league's claim (${best.add.name})`, at > 0 && sec.includes(best.add.name), sec);
      check(`${phase} · all leagues · ${l.leagueName.trim()}: no "no fix on waivers" when a claim exists`, !/no fix on waivers|no waiver claim named|No free agent would start|No waiver claim clears the bar/.test(sec), sec);
      const claim = all.brief.claims.find((c) => c.leagueId === l.leagueId) ?? null;
      const page = buildSeasonPlan(l, { claim, hold: seasonPlanHold(l), rankedOut: rankedOutHolds(all.leagues).find((h) => h.leagueId === l.leagueId) ?? null });
      check(`${phase} · all leagues · ${l.leagueName.trim()}: the league page names the same add`, page.move.text.includes(best.add.name), page.move.text);
    }
    // design-qa round 3 on #739: "would gain 5 ... a claim of the same size first ... (4-point gain)".
    for (const line of all.brief.text.split("\n").filter((x) => /same size first/.test(x))) {
      const mine = /would gain (\d+) value points?/.exec(line)?.[1];
      const theirs = /\((\d+)-point gain\)/.exec(line)?.[1];
      check(`${phase}: "same size" only when the two gains print the same`, mine === theirs, line);
    }
    for (const l of oneSeason) {
      const at = all.brief.text.indexOf(`${l.leagueName} (${l.kind === "best_ball" ? "best ball" : "redraft"}): `);
      const best = l.waivers?.[0];
      if (at < 0 || !best) continue;
      const sec = all.brief.text.slice(at, all.brief.text.indexOf("#plan", at));
      check(`${phase} · all leagues · ${l.leagueName.trim()}: the left-out add is named once on the card`, sec.split(best.add.name).length - 1 === 1, sec);
    }
    check(`${phase}: no plan link starts "Your The" (any name reads)`, !/Your The /.test(all.brief.text + all.brief.html));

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

      const claim = brief.claims.find((c) => c.leagueId === l.leagueId) ?? null;
      const card = buildSeasonPlan(l, { named: true, claim, hold: seasonPlanHold(l) });
      const head = `${l.leagueName} (${l.kind === "best_ball" ? "best ball" : "redraft"}): `;
      const at = t.indexOf(head);
      check(`${phase} · ${lg}: the brief has a season plan`, at > 0 && /YOUR SEASON PLAN/.test(t), t.slice(0, 200));
      const sec = t.slice(at, t.indexOf("#plan", at));
      const plan = sec.slice(head.length).split("\n")[0];
      check(`${phase} · ${lg}: the plan has a season plan name`, SEASON_NAMES.includes(plan), plan);
      // design-qa on #739: the read is this team's facts joined, never the format's rule every redraft team shares.
      check(`${phase} · ${lg}: the read is not the generic format sentence`, !/resets at next season's draft|Every move is for this title|All in on this title/i.test(t), sec);
      if (!["Season over", "Out of the race", "Champion"].includes(plan)) check(`${phase} · ${lg}: the brief prints the team's read`, sec.includes(card.means), card.means);
      if (!["Season over", "Out of the race", "Champion"].includes(plan)) {
        const thin = /Thinnest: (QB|RB|WR|TE)/.exec(sec)?.[1];
        const opp = l.playoff?.opponent;
        check(`${phase} · ${lg}: the read names the thinnest room or the game ahead`, (!!thin && card.means.includes(thin)) || (!!opp && card.means.includes(opp)), card.means);
      }
      if (/YOUR SEASON PLAN/.test(t)) {
        const head = t.slice(t.indexOf("YOUR SEASON PLAN")).split("\n")[1] ?? "";
        check(`${phase} · ${lg}: the section headline is a fact, not the chip repeated`, /\d|title chance|champion|is over/i.test(head) && !new RegExp(`^${plan}\\.?$`, "i").test(head.trim()), head);
      }
      check(`${phase} · ${lg}: no colon straight after a league name ending in "."`, !(lg.endsWith(".") && new RegExp(`${lg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[:]`).test(t + brief.subject)), t.split("\n").find((x) => lg.endsWith(".") && x.includes(`${lg}:`)));
      check(`${phase} · ${lg}: it ends in one move or one hold`, (sec.match(/^(Move|Hold): /gm) ?? []).length === 1, sec);
      if (!["Season over", "Out of the race", "Champion"].includes(plan)) {
        check(`${phase} · ${lg}: it names the strongest and thinnest room`, /Strongest room: (QB|RB|WR|TE), \d+(st|nd|rd|th) of \d+\. Thinnest: (QB|RB|WR|TE), \d+(st|nd|rd|th) of \d+\./.test(sec), sec);
        // Only when there is a race to read: a bracket or title odds (the synthetic bracket frame has neither for leagues whose bracket Sleeper never posted).
        if (l.playoff || l.titleField) {
          // One league: the section headline gives the title field, and the card says it once (not again under the chip).
          const sectionHead = t.slice(t.indexOf("YOUR SEASON PLAN")).split("\n")[1] ?? "";
          check(`${phase} · ${lg}: it says where the team stands in the title race`, /title chance/.test(sec) || /title chance/.test(sectionHead), sec);
          check(`${phase} · ${lg}: the title field is said once, not in both the headline and the card`, !(/title chance/.test(sec) && /title chance/.test(sectionHead)), sec);
        }
      }
      const opp = l.playoff?.opponent;
      if (opp && plan !== "Season over") check(`${phase} · ${lg}: the plan names the week table's opponent`, new RegExp("(vs|against) ").test(sec) && sec.includes(opp), opp);
      check(`${phase} · ${lg}: no age map for a one-season reader`, !/HOW YOUR TEAMS ARE BUILT/.test(t) && !/build-map/.test(brief.html));
      check(`${phase} · ${lg}: the plan never says "ride your starters" (the lineup card can name changes the same week)`, !/ride your starters/i.test(sec), sec);
      check(`${phase} · ${lg}: no banned word in the plan`, !BANNED.some(([re]) => re.test(sec.replace(lg, ""))), sec);

      // The league page prints the same plan (unnamed sentences, same plan name, same rooms).
      // The page passes the brief's own hold (seasonPlanHold) and claim, so its move matches the email's.
      const page = buildSeasonPlan(l, { claim, hold: seasonPlanHold(l) });
      const html = renderToStaticMarkup(React.createElement(SeasonPlanCardView, { card: page, leagueName: lg, kind: l.kind === "best_ball" ? "best_ball" : "redraft", }));
      check(`${phase} · ${lg}: the league page card prints the email's plan name and rooms`, page.name === card.name && html.includes(page.name) && (!card.rooms || html.includes(card.rooms)) && html.includes('id="plan"'));
      check(`${phase} · ${lg}: the league page's move matches the brief's (same kind, same checked-waivers fact)`, page.move.kind === card.move.kind && (!seasonPlanHold(l) || claim || (page.move.text.includes("best unrostered") === card.move.text.includes("best unrostered"))), `${page.move.text} | ${card.move.text}`);
      check(`${phase} · ${lg}: the league page card has no Coach button (Coach does not read the season plan yet)`, !/Ask Coach/.test(html));
      // QA 2026-12-16 (777., week 15): the page printed the checked-waivers card and then the plan's
      // hold with the same paragraph, one above the other. When the page already shows the hold as a
      // card, the plan names the call and the lineup, never the hold's reasoning again.
      const hold = seasonPlanHold(l);
      if (hold && !claim) {
        const shown = buildSeasonPlan(l, { claim, hold, holdShown: true });
        const why = /^No claim in .+?: ([\s\S]*)$/.exec(hold.line)?.[1] ?? hold.line;
        const firstWhy = why.split(/[.;]/)[0].trim();
        check(`${phase} · ${lg}: with the hold card on the page, the plan does not repeat its paragraph`, shown.move.kind === "hold" && !shown.move.text.includes(firstWhy) && /^Hold: no waiver claim/.test(shown.move.text) && !/this week this week/.test(shown.move.text), shown.move.text);
      }
    }
  }

  // Incident #752 (Dec 15, week 15): the brief told Imaginary Football, a redraft team in a playoff
  // game, "add Baker Mayfield, drop Raheim Sanders" while Sleeper projected Mayfield 17.3 under Bryce
  // Young's 19.1, and #739's first claim order ranked that add as a title-race "lineup fix". A claim is
  // a lineup fix only when the add would start (claimRank reads startsThisWeek, #750's starts-check).
  {
    // The pinned Dec 15 capture: this names that week's players, and Imaginary Football lost its round-1 game on Dec 21.
    const live = loadPlayoffWeekSnapshot();
    const ns = live.nfl_state as { season: string; week: number; season_type: string };
    const restore = installSnapshotFetch(live, { sleeperWeeks: true });
    const quiet = [console.error, console.warn];
    console.error = () => {};
    console.warn = () => {};
    try {
      const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
      const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
      const { rankableClaims, rankedOutHolds } = await import("../src/lib/email/trade-desk/model");
      const { claimRank } = await import("../src/lib/email/trade-desk/waivers");
      const now = new Date("2026-12-15T15:00:00Z");
      const { leagues, resultsWeek } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [] });
      const brief = composeWeeklyBrief({
        ownerName: briefOwnerName(live.user.display_name, live.user.username), sleeperUsername: "izzydabomb", tier: "pro", leagues, resultsWeek,
        nflWeek: ns.week, season: ns.season, appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?preview=1", mailingAddress: "1 Sample Street", sendDate: now, preview: true,
      });
      // Week-15 projections straight from the replayed Sleeper capture, not from our code.
      const weeks = JSON.parse(readFileSync(live.sleeper_weeks_file!, "utf8")) as {
        projections: Record<string, Array<{ player_id: string; stats?: Record<string, number> }>>;
      };
      const proj = new Map((weeks.projections[String(ns.week)] ?? []).map((e) => [e.player_id, e.stats?.pts_ppr ?? 0]));
      const P = live.players as Record<string, { position?: string }>;
      console.log("\nDec 15 week 15: a lineup fix is a claim whose add would start");
      for (const c of rankableClaims(leagues)) {
        if (claimRank(c) !== 2) continue;
        const lg = live.leagues.find((x) => x.league.league_id === c.leagueId)!;
        const me = lg.rosters.find((r) => r.owner_id === live.user.user_id) as { starters?: string[] };
        const starters = (me.starters ?? []).filter((id) => P[id]?.position === c.position);
        const addP = proj.get(c.add.id) ?? 0;
        check(`${c.leagueName.trim()}: ${c.add.name} (${addP}) ranks as a lineup fix only because he projects above a starter`, starters.some((id) => (proj.get(id) ?? 0) < addP), JSON.stringify(starters.map((id) => [id, proj.get(id)])));
      }
      const imag = leagues.find((l) => l.leagueName.startsWith("Imaginary"))!;
      const card = buildSeasonPlan(imag, { named: true, claim: brief.claims.find((c) => c.leagueId === imag.leagueId) ?? null, hold: seasonPlanHold(imag), rankedOut: rankedOutHolds(leagues).find((h) => h.leagueId === imag.leagueId) ?? null });
      const seen = [brief.text, brief.html, card.means, card.move.text, ...(imag.waivers ?? []).map((c) => c.add.name), ...rankedOutHolds(leagues).map((h) => h.line)].join("\n");
      check("Imaginary Football: Baker Mayfield appears nowhere (no claim, no ranked-out line, no plan read)", !/Baker Mayfield|Mayfield/.test(seen), seen.split("\n").find((x) => /Mayfield/.test(x)));
      // A plan read never says no free agent would start: the checked hold proves only that no claim clears
      // the 2-point projection edge (design-qa on #759: Geno Smith 20.1 sat 1.0 over Bryce Young's 19.1).
      check("Dec 15 brief: no plan read says no free agent would start", !/No free agent would start|nobody on waivers would start/i.test(brief.text), brief.text.split("\n").find((x) => /would start/i.test(x)));
      check("Dec 15 brief: a hold move has one colon per sentence (never \"Hold: no claim in X: ...\")", !/Hold: no claim in [^.\n]*: /.test(brief.text), brief.text.split("\n").find((x) => /Hold: no claim in [^.]*: /.test(x)));
      check("Imaginary Football: Raheim Sanders is never the drop", !(imag.waivers ?? []).some((c) => c.drop?.name === "Raheim Sanders"));
      check("Dec 15 brief: lint clean", brief.lint.length === 0, brief.lint.join(" | "));

      // #773 (customer seats, Dec 16): a tie below 1st read "you have the tied for the 2nd-best title chance"
      // and never named the tied team. One clause (titleRankClause) for both lines, any place.
      console.log("\nTied title chances (#773): one wording at any place, naming the tied team");
      const { titleRankClause, titleField } = await import("../src/lib/strategy/posture/season-plan");
      const cards = leagues.map((l) => buildSeasonPlan(l, { named: true, claim: null, hold: seasonPlanHold(l), rankedOut: null }));
      const lines = [brief.text, ...cards.flatMap((c) => [c.lead, c.standing ?? ""])].join("\n");
      check("Dec 15 brief and every season card: never \"have the tied\"", !/have the tied/.test(lines), lines.split("\n").find((x) => /have the tied/.test(x)));
      const realF = imag.titleField!;
      const fav = realF.favorite!;
      const tie2 = titleField({ myTitlePct: 0.2, others: [{ label: fav.label, title_pct: 0.4 }, { label: "Shhhh777", title_pct: 0.2 }, { label: "Other", title_pct: 0.05 }] });
      check("a tie at 2nd names the tied team and the favorite", titleRankClause(tie2) === `you are tied with Shhhh777 for the 2nd-best title chance; ${fav.label} has the best`, titleRankClause(tie2));
      const tie1 = titleField({ myTitlePct: 0.35, others: [{ label: fav.label, title_pct: 0.35 }, { label: "Other", title_pct: 0.1 }] });
      check("a tie at 1st names the tied team once", titleRankClause(tie1) === `you are tied with ${fav.label} for the best title chance`, titleRankClause(tie1));
      const three = titleField({ myTitlePct: 0.2, others: [{ label: fav.label, title_pct: 0.4 }, { label: "Shhhh777", title_pct: 0.2 }, { label: "Bo", title_pct: 0.2 }] });
      check("two tied names join with \"and\"", titleRankClause(three) === `you are tied with Shhhh777 and Bo for the 2nd-best title chance; ${fav.label} has the best`, titleRankClause(three));
      const andName = titleField({ myTitlePct: 0.2, others: [{ label: fav.label, title_pct: 0.4 }, { label: "Salt and Pepper", title_pct: 0.2 }, { label: "Bo", title_pct: 0.2 }] });
      check("a tied name holding \"and\" gets a count and semicolons", titleRankClause(andName) === `you are tied with 2 other teams (Salt and Pepper; Bo) for the 2nd-best title chance; ${fav.label} has the best`, titleRankClause(andName));
      const solo2 = titleField({ myTitlePct: 0.2, others: [{ label: fav.label, title_pct: 0.4 }, { label: "Other", title_pct: 0.05 }] });
      check("no tie at 2nd: \"you have the 2nd-best\"", titleRankClause(solo2) === `you have the 2nd-best title chance; ${fav.label} has the best`, titleRankClause(solo2));
      // QA 2026-12-16: at 1st the runner-up read "Y is next", which on a bye week, right after
      // "round 2 is week 16", reads as the next opponent. The clause names a title rank, never a matchup.
      const solo1 = titleField({ myTitlePct: 0.4, others: [{ label: fav.label, title_pct: 0.2 }, { label: "Other", title_pct: 0.05 }] });
      check("best alone: the runner-up \"has the next best\", never \"is next\"", titleRankClause(solo1) === `you have the best title chance; ${fav.label} has the next best`, titleRankClause(solo1));
      check("no season card or brief line says a rival \"is next\"", !/ is next\b/.test(lines), lines.split("\n").find((x) => / is next\b/.test(x)));
      const tiedCard = buildSeasonPlan({ ...imag, titleField: tie2 }, { named: true, claim: null, hold: seasonPlanHold(imag), rankedOut: null });
      check("Imaginary Football with a tie at 2nd: the headline names the tie", /^You are tied with Shhhh777 for the 2nd-best title chance of the 4 teams still alive in Imaginary Football; .+ has the best\.$/.test(tiedCard.lead), tiedCard.lead);
      check("Imaginary Football with a tie at 2nd: the standing line names the tie", (tiedCard.standing ?? "").includes(`you are tied with Shhhh777 for the 2nd-best title chance; ${fav.label} has the best.`), tiedCard.standing ?? "");
    } finally {
      [console.error, console.warn] = quiet;
      restore?.();
    }
  }

  console.log(`\nseason plan: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
