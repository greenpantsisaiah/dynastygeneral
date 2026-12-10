/**
 * The league scout (/my-league, the "Scout every team" ad's landing; Isaiah
 * 2026-12-10): a Sleeper username in, one league scouted out, the email asked
 * for after the payoff (issue #591).
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-scout.test.tsx
 *
 * Runs loadLeagueScout on the committed real-league snapshot (izzydabomb,
 * every league he plays in) and checks that:
 *   - every "how to beat them" line is backed by the two builds' room facts or
 *     the opponent's plan, and none fires without its fact;
 *   - the scout's builds and the user's own plan are the brief's (one source);
 *   - a team in the title race is never read as a sell-off plan;
 *   - trade advice never reads as "now" once the deadline passed (best ball: none);
 *   - the rendered cards print plain words (no engine ids, no em dashes);
 *   - the public copy matches its claims-register rows.
 */

import * as React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { askThem, scoutAngles, theyNeed } from "../src/lib/scout/angles";
import type { TeamBuild } from "../src/lib/strategy/build/bands";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

function rooms(levels: Record<"QB" | "RB" | "WR" | "TE", ["elite" | "strong" | "middle" | "light", number]>): Pick<TeamBuild, "rooms"> {
  const r = {} as TeamBuild["rooms"];
  for (const [p, [level, rank]] of Object.entries(levels)) (r as Record<string, unknown>)[p] = { level, rank, index: 1, share: 0.25 };
  return { rooms: r };
}

async function main() {
  console.log("1. The angle rules, on hand-built rooms");
  const me = rooms({ QB: ["middle", 6], RB: ["strong", 2], WR: ["light", 11], TE: ["elite", 1] });
  const them = rooms({ QB: ["middle", 5], RB: ["light", 12], WR: ["elite", 1], TE: ["light", 10] });
  check("they need your strongest match for their thinnest room", theyNeed(me, them) === "RB", String(theyNeed(me, them)));
  check("ask them for the room you most need that they can spare", askThem(me, them) === "WR");
  check("no angle without a room gap", theyNeed(me, me) === null && askThem(me, me) === null);
  const lines = scoutAngles({ me: me as TeamBuild, them: them as TeamBuild, plan: "rebuilder", totalTeams: 12, tradesPossible: true });
  check("three lines: they need, ask them, plan", lines.map((l) => l.kind).join(",") === "they_need,ask_them,plan", lines.map((l) => l.kind).join(","));
  check("the they-need line names both ranks", lines[0].text === "Light at RB (12th of 12). Your RB room is 2nd: they need what you have.", lines[0].text);
  check("the plan line prints the plan name, never an id", lines[2].text.startsWith("Patient build. ") && !lines[2].text.includes("rebuilder"), lines[2].text);
  check("no trades possible (best ball), no angles", scoutAngles({ me: me as TeamBuild, them: them as TeamBuild, plan: "tank", totalTeams: 12, tradesPossible: false }).length === 0);

  console.log("2. The real-league snapshot (izzydabomb)");
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const errors: string[] = [];
  console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(String).join(" ").slice(0, 200));
  console.log = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { RoomGrid, TeamScoutCard, tradeNote } = await import("../src/components/scout/league-scout-view");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const base = { username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now };
  const first = await loadLeagueScout(base);
  const scouts = [];
  if (first.ok) {
    for (const l of first.leagues) {
      const r = await loadLeagueScout({ ...base, leagueId: l.leagueId });
      if (r.ok && r.scout) scouts.push(r.scout);
    }
  }
  const brief = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval-scout", now });
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  check("the username resolves with every league", first.ok && first.leagues.length >= 6, first.ok ? String(first.leagues.length) : first.reason);
  check("the first league shown is a dynasty or keeper league", first.ok && ["dynasty", "keeper"].includes(first.leagues.find((l) => l.leagueId === first.picked)!.kind));
  check("every league scouts", first.ok && scouts.length === first.leagues.length, `${scouts.length} of ${first.ok ? first.leagues.length : 0}`);
  check("no [league-scout] errors on the snapshot", !errors.some((e) => e.includes("[league-scout")), errors.filter((e) => e.includes("[league-scout")).join(" | "));

  for (const s of scouts) {
    const b = brief.leagues.find((l) => l.leagueId === s.leagueId);
    const teams = s.teams;
    const meT = teams.find((t) => t.isMe);
    check(`${s.leagueName}: every roster, yours first`, teams.length === s.totalTeams && teams[0].isMe, `${teams.length}/${s.totalTeams}`);
    // One source: the scout's builds are the brief's builds.
    const sameBuilds = !!b && (b.builds ?? []).length === s.builds.length && (b.builds ?? []).every((x) => s.builds.find((y) => y.rosterId === x.rosterId)?.nameLine === x.nameLine);
    check(`${s.leagueName}: builds match the brief`, sameBuilds);
    if (b?.plan && meT) check(`${s.leagueName}: your plan matches the brief (${b.plan.category})`, meT.plan === b.plan.category, String(meT.plan));
    const planKind = s.kind === "dynasty" || s.kind === "keeper";
    check(`${s.leagueName}: plans exactly where plans exist (${s.kind})`, teams.every((t) => (planKind ? t.plan != null : t.plan == null)));
    // A team still in the title race never reads as a sell-off plan (posture/season.ts).
    const fair = 1 / s.totalTeams;
    const bad = teams.filter((t) => t.titlePct != null && t.titlePct >= fair && (t.plan === "tank" || t.plan === "teardown" || t.plan === "rebuilder"));
    check(`${s.leagueName}: no title-race team reads as a sell-off`, bad.length === 0, bad.map((t) => `${t.label} ${t.plan}`).join(", "));
    // Every angle is backed by its fact.
    const myB = meT?.build;
    let grounded = true;
    for (const t of teams.filter((x) => !x.isMe)) {
      for (const a of t.angles) {
        if (a.kind === "they_need") grounded &&= !!myB && !!t.build && t.build.rooms[a.pos!].level === "light" && ["elite", "strong"].includes(myB.rooms[a.pos!].level);
        if (a.kind === "ask_them") grounded &&= !!myB && !!t.build && myB.rooms[a.pos!].level === "light" && ["elite", "strong"].includes(t.build.rooms[a.pos!].level);
        if (a.kind === "plan") grounded &&= t.plan != null;
      }
    }
    check(`${s.leagueName}: every angle has its fact`, grounded);
    if (s.trade.open === false && s.trade.reason === "best_ball") check(`${s.leagueName}: best ball prints no trade angles`, teams.every((t) => t.angles.length === 0));
    if (s.trade.open === false && s.trade.reason === "deadline_passed" && planKind) check(`${s.leagueName}: a closed dynasty window says when it reopens`, !!s.trade.reopens && (tradeNote(s.trade) ?? "").includes(s.trade.reopens));
  }
  const withAngles = scouts.flatMap((s) => s.teams).filter((t) => t.angles.some((a) => a.kind !== "plan")).length;
  check("room angles fire somewhere across his leagues (the section is not empty in practice)", withAngles >= 5, String(withAngles));

  console.log("3. The rendered page parts");
  const html = scouts
    .map((s) => renderToStaticMarkup(<div><RoomGrid scout={s} />{s.teams.map((t) => <TeamScoutCard key={t.rosterId} t={t} totalTeams={s.totalTeams} />)}</div>))
    .join("");
  check("no engine ids on the page", !/\b(rebuilder|win_now|they_need|ask_them|best_ball|title_pct)\b/.test(html.replace(/id="[^"]*"/g, "")));
  check("no em dashes", !html.includes("—"));
  check("every card links from the grid", scouts.every((s) => s.teams.filter((t) => t.build).every((t) => html.includes(`href="#team-${t.rosterId}"`))));

  console.log("4. Copy and wiring");
  const copy = await import("../src/lib/landing/league-scout-copy");
  const reg = readFileSync("docs/team/claims-register.md", "utf8");
  const row = (id: string) => reg.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "";
  check("C-057 is the landing headline and subhead", row("C-057").includes(`${copy.SCOUT_HEADLINE} ${copy.SCOUT_SUBHEAD}`));
  check("C-058 is the email ask", row("C-058").includes(copy.SCOUT_EMAIL_HEADING) && row("C-058").includes(copy.scoutEmailAsk("{GAME_DAY_WEEKDAY}")));
  {
    // Isaiah 2026-12-10: the email ask shows what the email brings, each with its sample.
    const perks = copy.scoutEmailPerks("{GAME_DAY_WEEKDAY}");
    check("C-058 names both perk titles", perks.every((p) => row("C-058").includes(`${p.when}: ${p.title}`)));
    check("the Tuesday perk quotes C-011", row("C-011").includes(perks[0].line));
    check("the game-day perk quotes C-055", row("C-055").includes(perks[1].line));
    const { SampleWeekResults, SAMPLE_WEEK_ROWS } = await import("../src/components/landing/sample-week-results");
    const { playoffDelta } = await import("../src/lib/email/trade-desk/model");
    const { formatOdds } = await import("../src/lib/strategy/verdict/format-odds");
    const sample = renderToStaticMarkup(<SampleWeekResults />).replace(/<[^>]+>/g, " ");
    check("week sample prints each league's odds the way the email does", SAMPLE_WEEK_ROWS.every((r) => sample.includes(formatOdds(r.now))));
    check("week sample prints each change the way the email does", SAMPLE_WEEK_ROWS.every((r) => {
      const d = playoffDelta({ playoff_now: r.now, playoff_before: r.before } as never) ?? 0;
      return d === 0 || sample.includes(`${d > 0 ? "+" : "\u2212"}${Math.abs(d)}`);
    }));
    check("week sample has no week number or year", !/\bWeek \d|\b20[2-3]\d\b/.test(sample));
    check("week sample uses the game-day sample's made-up leagues", SAMPLE_WEEK_ROWS.every((r) => readFileSync("src/components/landing/sample-game-day.tsx", "utf8").includes(`"${r.league}"`)));
    {
      const { PLAN_CARD_NAMES } = await import("../src/lib/landing/founder-story");
      const gd = readFileSync("src/components/landing/sample-game-day.tsx", "utf8");
      check("week sample's opponents appear in no other sample", SAMPLE_WEEK_ROWS.every((r) => !gd.includes(r.oppName) && !(PLAN_CARD_NAMES.teams as readonly string[]).includes(r.oppName)));
    }
    check("no em dashes in the week sample", !sample.includes("\u2014"));
  }
  const page = readFileSync("src/app/my-league/[username]/page.tsx", "utf8");
  check("the result page is rate limited", page.includes('checkRateLimit("league-scout"'));
  check("the email form there asks only for the email", page.includes("<ScoutEmailAsk username={cleaned}") && readFileSync("src/components/scout/scout-email-ask.tsx", "utf8").includes("knownUsername={username}"));
  check("the result page keeps the ad's utm tags on its links", page.includes("keepUtm(sp"));
  {
    const ask = readFileSync("src/components/scout/scout-email-ask.tsx", "utf8");
    check("the email ask shows both samples before the form", page.includes("<ScoutEmailAsk") && ask.includes("<SampleWeekResults />") && ask.includes("<SampleGameDay />") && ask.indexOf("<SampleGameDay />") < ask.indexOf("<BriefSignupForm"));
  }
  check("the landing button names where it lands", copy.SCOUT_BUTTON === "Scout my league" && readFileSync("src/components/scout/scout-username-form.tsx", "utf8").includes("/my-league/"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
