/**
 * "What kind of dynasty team do you have?" (Isaiah 2026-12-14, go 2026-12-19):
 * the /team-type landing, its ad lines, and the "What it means" lines on the
 * league scout's "Your team" card.
 *
 *   npx tsx --tsconfig tsconfig.json evals/team-type.test.tsx
 *
 * Checks that:
 *   - the counts the ads print ("9 kinds of dynasty team", "six plans") are
 *     what the engine produces, and on the committed real-league snapshot
 *     (izzydabomb) all nine builds really occur;
 *   - every roster's build has one meaning line, from one source (BUILD_MEANS);
 *   - a real username's "Your team" card prints the build line the brief
 *     prints for that league, the build's meaning, and (dynasty and keeper
 *     only) the plan's meaning; a redraft team gets no plan sentence;
 *   - the landing shows the form before a labeled made-up sample that is
 *     produced by the app's own code;
 *   - the public copy matches its claims-register rows.
 */

import * as React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { BUILD_AGE_ORDER, BUILD_COUNT, BUILD_MEANS, BUILD_STAR_ORDER, BUILD_AGE_BANDS, BUILD_STAR_BANDS, AGE_BAND_COUNT, STAR_BAND_COUNT, BUILD_ROSTERS_MEASURED, BUILD_LEAGUES_MEASURED, ageBandOf, buildMeans, buildRead, buildNameLine, buildShortName, starBandOf } from "../src/lib/strategy/build/bands";
import { PLAN_ORDER, planMeans, planName } from "../src/lib/strategy/posture/plan";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("1. The counts and the nine lines");
  const cells = BUILD_AGE_ORDER.flatMap((a) => BUILD_STAR_ORDER.map((s) => ({ ageBand: a, starBand: s })));
  const lines = cells.map((c) => buildMeans(c));
  check("the engine makes 9 builds (3 age bands by 3 star bands)", BUILD_COUNT === 9 && cells.length === 9);
  check("the engine names 6 plans", PLAN_ORDER.length === 6);
  check("every build has its own line", new Set(lines).size === 9 && lines.every((l) => l.length > 30 && l.length < 190));
  check("the bands cover every roster: any age and share lands in one of the nine", [[20, 0.2], [25.5, 0.38], [25.6, 0.39], [26.3, 0.43], [26.4, 0.44], [33, 0.8]].every(([a, s]) => !!BUILD_MEANS[ageBandOf(a)]?.[starBandOf(s)]));
  // Stats steward on #852: a build line states the two measurements and nothing else.
  const beyond = /\b(sell|sale|tank|rebuild|contend|trade|injur|bye|depth|bench|lacks?|centerpiece|win|season|risk|best|good|time|built|decides?)\b/i;
  check("no line claims more than its two bands measure (no quality, depth, injury, direction or forecast word)", !lines.some((l) => beyond.test(l)), lines.filter((l) => beyond.test(l)).join(" | "));
  check("every line prints the classifier's own cutoffs and says whose thirds they are", lines.every((l) => /92 rosters we measured/.test(l) && (l.includes(String(BUILD_AGE_BANDS[0])) || l.includes(String(BUILD_AGE_BANDS[1]))) && (l.includes(`${Math.round(BUILD_STAR_BANDS[0] * 100)}%`) || l.includes(`${Math.round(BUILD_STAR_BANDS[1] * 100)}%`))));
  const edge = buildRead({ age: 25.34, topShare: 0.434, ageBand: ageBandOf(25.34), starBand: starBandOf(0.434) }).join(" ");
  check("a team at a cutoff prints its real number with enough decimals to sit in its band, never a moved one", edge.includes("Core age 25.34,") && edge.includes("hold 43.4%"), edge);
  check("a team away from a cutoff prints one decimal and a whole percent", buildRead({ age: 25.91, topShare: 0.462, ageBand: "prime", starBand: "stars" }).join(" ").includes("Core age 25.9,") && buildRead({ age: 25.91, topShare: 0.462, ageBand: "prime", starBand: "stars" }).join(" ").includes("hold 46%"));
  check("no em dashes, no exclamation points", !/[—!]/.test(lines.join(" ")));
  check("short names read like the build line", buildShortName({ ageBand: "prime", starBand: "stars" }) === "Prime, stars" && buildNameLine({ ageBand: "prime", starBand: "stars", lead: "WR", light: [] }).startsWith("Prime, WR-led, stars"));

  console.log("2. The real-league snapshot (izzydabomb)");
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { TeamScoutCard } = await import("../src/components/scout/league-scout-view");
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
  const brief = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval-team-type", now });
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  check("every league scouts", scouts.length === 8, String(scouts.length));
  const all = scouts.flatMap((s) => s.builds);
  const seen = new Set(all.map((b) => `${b.ageBand}/${b.starBand}`));
  check("all nine builds occur among the real rosters", seen.size === 9, `${seen.size} of 9 across ${all.length} rosters`);
  check("every real build has a meaning line", all.every((b) => buildMeans(b).length > 0));
  const count = (f: (b: (typeof all)[number]) => boolean) => all.filter(f).length;
  check("the snapshot is the 92 rosters in 8 leagues the copy names", all.length === BUILD_ROSTERS_MEASURED && scouts.length === BUILD_LEAGUES_MEASURED, `${all.length} in ${scouts.length}`);
  check("the printed band counts are the snapshot's own (stats steward: the bands are not exact thirds)", BUILD_AGE_ORDER.every((a) => count((b) => b.ageBand === a) === AGE_BAND_COUNT[a]) && BUILD_STAR_ORDER.every((s) => count((b) => b.starBand === s) === STAR_BAND_COUNT[s]), `age ${BUILD_AGE_ORDER.map((a) => count((b) => b.ageBand === a)).join("/")} star ${BUILD_STAR_ORDER.map((s) => count((b) => b.starBand === s)).join("/")}`);
  check("no line calls a band a third", !/\bthird\b/.test(lines.join(" ")));
  let planTeams = 0;
  for (const s of scouts) {
    const me = s.teams.find((t) => t.isMe);
    const briefMe = brief.leagues.find((l) => l.leagueId === s.leagueId)?.builds?.find((b) => b.isMe);
    if (!me?.build || !briefMe) {
      check(`${s.leagueName}: your team has a build on the scout and in the brief`, false);
      continue;
    }
    const html = renderToStaticMarkup(<TeamScoutCard t={me} totalTeams={s.totalTeams} thisSeason={s.trade.open === false} />).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    const hasPlan = s.kind === "dynasty" || s.kind === "keeper";
    const ok =
      me.build.nameLine === briefMe.nameLine &&
      html.includes(me.build.nameLine) &&
      html.includes('id="you"') &&
      html.includes("What it means") &&
      buildRead(me.build, { age: hasPlan }).every((l) => html.includes(l)) &&
      (hasPlan || !html.includes("Core age")) &&
      !beyond.test(buildRead(me.build).join(" ")) &&
      (hasPlan ? !!me.plan && !!me.planMeans && me.planMeans.startsWith(planName(me.plan)) && html.includes(me.planMeans) && html.includes("The plan:") : !me.planMeans && !html.includes("The plan:"));
    if (hasPlan) planTeams++;
    check(`${s.leagueName} (${s.kind}): the card prints the brief's build, its meaning${hasPlan ? " and the plan's" : ", the top-3 share only, no age or plan sentence"}`, ok, `${me.build.nameLine} / ${me.planMeans ?? "no plan"}`);
    const other = s.teams.find((t) => !t.isMe && t.build);
    check(`${s.leagueName}: an opponent's card carries no "What it means"`, !other || !renderToStaticMarkup(<TeamScoutCard t={other} totalTeams={s.totalTeams} />).includes("What it means"));
  }
  check("the snapshot has dynasty or keeper teams with a plan sentence", planTeams >= 4, String(planTeams));

  console.log("3. The landing");
  const copy = await import("../src/lib/landing/team-type-copy");
  const { SampleTeamType, SAMPLE_TEAM_TYPE, SAMPLE_TEAM_TYPE_PLAN, SAMPLE_TEAM_TYPE_LEAGUE, sampleTeamTypeTop } = await import("../src/components/landing/sample-team-type");
  const sample = renderToStaticMarkup(<SampleTeamType />).replace(/&#x27;/g, "'");
  check("the sample is labeled and names a made-up league", sample.includes(copy.TEAM_TYPE_SAMPLE_LABEL) && sample.includes(SAMPLE_TEAM_TYPE_LEAGUE.leagueName));
  check("the sample's build line is the app's own", SAMPLE_TEAM_TYPE.nameLine === buildNameLine(SAMPLE_TEAM_TYPE) && sample.includes(SAMPLE_TEAM_TYPE.nameLine));
  check("the sample prints the build's and the plan's meaning from the engine", buildRead(SAMPLE_TEAM_TYPE).every((l) => sample.includes(l)) && sample.includes(planMeans(SAMPLE_TEAM_TYPE_PLAN)));
  check("the sample's rooms agree with its build line", SAMPLE_TEAM_TYPE.lead === "WR" && SAMPLE_TEAM_TYPE.rooms.WR.level === "elite" && SAMPLE_TEAM_TYPE.light.join() === "TE");
  const real = ["izzydabomb", ...scouts.map((s) => s.leagueName), ...scouts.flatMap((s) => s.teams.map((t) => t.label))];
  check("the sample names no real league or manager from the snapshot", !real.some((n) => n.length > 3 && sample.includes(n)));
  const page = readFileSync("src/app/team-type/page.tsx", "utf8");
  check("the form comes before the sample, and opens the result at your team", page.indexOf("<ScoutUsernameForm") < page.indexOf("<SampleTeamType />") && page.includes('hash="you"'));
  check("the page prints the nine lines and six plans from the engine, not its own", page.includes("AGE_BAND_MEANS[a]") && page.includes("STAR_BAND_MEANS[s]") && page.includes("BUILD_MEASURED_NOTE") && page.includes("PLAN_ORDER.map") && page.includes("planDefinition(c)") && page.includes("planJob(c)") && !/sell depth|window is open|\b25\.\d|\b4\d%/i.test(page));
  check("the result card and the landing share one meaning component", readFileSync("src/components/landing/sample-team-type.tsx", "utf8").includes("<BuildMeaning") && readFileSync("src/components/scout/league-scout-view.tsx", "utf8").includes("<BuildMeaning"));
  check("the sitemap lists the page", readFileSync("src/app/sitemap.ts", "utf8").includes("/team-type"));

  console.log("4. Copy and claims");
  const reg = readFileSync("docs/team/claims-register.md", "utf8");
  const row = (id: string) => reg.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "";
  check("the subhead prints the engine's counts", copy.TEAM_TYPE_SUBHEAD.includes("sort into 9 builds") && copy.TEAM_TYPE_SUBHEAD.includes("one of 6 plans"));
  check("C-073 is the landing headline and subhead", row("C-073").includes(`${copy.TEAM_TYPE_HEADLINE} ${copy.TEAM_TYPE_SUBHEAD}`));
  check("C-074 carries every build line verbatim", lines.every((l) => row("C-074").includes(l)), lines.filter((l) => !row("C-074").includes(l)).join(" | "));
  check("C-075 carries every ad line verbatim", copy.TEAM_TYPE_ADS.every((a) => row("C-075").includes(a.headline) && row("C-075").includes(a.primary)));
  check("the card ad quotes the sample card", copy.TEAM_TYPE_ADS[2].primary.startsWith(`${SAMPLE_TEAM_TYPE.nameLine}. Plan: ${planName(SAMPLE_TEAM_TYPE_PLAN)}.`), copy.TEAM_TYPE_ADS[2].primary);
  const allCopy = [copy.TEAM_TYPE_HEADLINE, copy.TEAM_TYPE_SUBHEAD, copy.TEAM_TYPE_TICKER, ...copy.TEAM_TYPE_ADS.flatMap((a) => [a.headline, a.primary])].join(" ");
  check("no copy promises an email, and none says real about a made-up team", !/\bemail|brief|every week|weekly\b/i.test(allCopy) && !/\breal\b/i.test(allCopy));
  check("no em dashes or exclamation points in the copy", !/[—!]/.test(allCopy));
  check("ad URLs land on /team-type with the campaign tags", copy.TEAM_TYPE_ADS.map((a) => a.content).join() === "nine,plan,card" && copy.TEAM_TYPE_ADS.every((a) => copy.teamTypeAdUrl(a.content) === `https://www.dynastygeneral.app/team-type?utm_source=meta&utm_medium=paid&utm_campaign=team-type-1&utm_content=${a.content}`));

  const at = (iso: string) => sampleTeamTypeTop(new Date(iso)).find((p) => p.name === "Jayden Daniels")?.age;
  check("sample ages come from birth dates: Jayden Daniels is 25 the day before his birthday, 26 on it", at("2026-12-17T12:00:00Z") === 25 && at("2026-12-18T12:00:00Z") === 26, `${at("2026-12-17T12:00:00Z")}/${at("2026-12-18T12:00:00Z")}`);
  check("sample ages are whole years over a full year (Chase 26 on 2026-12-19, 27 on 2027-03-01)", sampleTeamTypeTop(new Date("2026-12-19T12:00:00Z"))[0].age === 26 && sampleTeamTypeTop(new Date("2027-03-01T12:00:00Z"))[0].age === 27);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
