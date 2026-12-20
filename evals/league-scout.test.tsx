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
import { askThem, MAX_PIECE_OPPONENTS, scoutAngles, theyNeed, type ScoutPiece, type ScoutRoster } from "../src/lib/scout/angles";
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
  const piece = (name: string, pos: "QB" | "RB" | "WR" | "TE", value: number, extra: Partial<ScoutPiece> = {}): ScoutPiece => ({ name, pos, age: 25, value, pastPeak: false, available: true, ...extra });
  const roster = (rooms: Partial<Record<"QB" | "RB" | "WR" | "TE", ScoutPiece[]>>): ScoutRoster => ({
    rooms: { QB: [], RB: [], WR: [], TE: [], ...rooms },
    starters: { QB: 1, RB: 2, WR: 3, TE: 1 },
  });
  const mine = roster({ RB: [piece("Ace Back", "RB", 90), piece("Two Back", "RB", 70), piece("Hurt Back", "RB", 60, { available: false }), piece("Spare Back", "RB", 40)], TE: [piece("Top End", "TE", 80), piece("Spare End", "TE", 30)] });
  const theirs = roster({ WR: [piece("W1", "WR", 90), piece("W2", "WR", 80), piece("W3", "WR", 70), piece("Spare Wide", "WR", 50)], QB: [piece("Old Arm", "QB", 60, { age: 36, pastPeak: true })], TE: [piece("Old End", "TE", 20, { age: 33, pastPeak: true })] });
  const lines = scoutAngles({ me: me as TeamBuild, them: them as TeamBuild, plan: "rebuilder", totalTeams: 12, tradesPossible: true, myRoster: mine, theirRoster: theirs });
  check("three lines: they need, ask them, plan", lines.map((l) => l.kind).join(",") === "they_need,ask_them,plan", lines.map((l) => l.kind).join(","));
  check("they-need names your first healthy spare past the starters", lines[0].text === "Light at RB (12th of 12). Yours is 2nd: offer Spare Back, your RB4.", lines[0].text);
  check("ask-them names their spare", lines[1].text === "Elite at WR (1st of 12). Yours is 11th: ask for Spare Wide, their WR4.", lines[1].text);
  check("a seller's plan line names their most valuable veteran", lines[2].text === "Patient build, so their veterans are for sale. Ask about Old Arm (QB, 36), their most valuable player past his peak years.", lines[2].text);
  const buyer = scoutAngles({ me: me as TeamBuild, them: them as TeamBuild, plan: "win_now", totalTeams: 12, tradesPossible: true, myRoster: mine, theirRoster: theirs });
  check("a buyer's plan line shops your spare in their thinnest other room", buyer[2]?.text === "Win-now push, so they pay for help now. Their TE room is 10th of 12: shop Spare End, your TE2, for a pick.", buyer[2]?.text);
  check("Middle gets no sentence (OR20: no status recital)", scoutAngles({ me: me as TeamBuild, them: them as TeamBuild, plan: "balanced", totalTeams: 12, tradesPossible: true, myRoster: mine, theirRoster: theirs }).every((l) => l.kind !== "plan"));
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
  const { RoomGrid, ScoutOpponents, TeamScoutCard, tradeNote } = await import("../src/components/scout/league-scout-view");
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

  // #258 (customer seats, Dec 16): lincolnenglish in 12 Man. is 0-14, out of
  // the bracket, 5th in roster value and holds the 1.01. A decided season
  // with top-half picks reads Patient build, never Middle.
  const twelve = scouts.find((s) => s.leagueName === "12 Man.");
  const tanker = twelve?.teams.find((t) => t.label === "lincolnenglish");
  check("12 Man.: lincolnenglish (0-14, out of the bracket, top-half picks) reads Patient build, not Middle", tanker?.plan === "rebuilder", `${tanker?.label}: ${tanker?.plan}`);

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
    // QA 2026-12-19 (12 Man.): a plan the ranks alone would not give (a 4th in
    // roster value on Win-now push, a 5th on Patient build) says on its card
    // that this season set it, in the third person, so the card never
    // contradicts the plan definitions /team-type just printed.
    const half = Math.ceil(s.totalTeams / 2);
    const offRanks = teams.filter((t) => !t.isMe && t.valueRank != null && (((t.plan === "contender" || t.plan === "win_now") && t.valueRank > 3) || ((t.plan === "rebuilder" || t.plan === "teardown") && t.valueRank <= half)));
    check(`${s.leagueName}: every off-ranks opponent plan names the season that set it`, offRanks.every((t) => !!t.planSeason), offRanks.filter((t) => !t.planSeason).map((t) => `${t.label} ${t.plan} ${t.valueRank}`).join(", "));
    check(`${s.leagueName}: no opponent season note says "you"`, teams.every((t) => !t.planSeason || !/\byou\b/i.test(t.planSeason)));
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
    // design-qa on #592: no sentence repeats across cards, and every plan line names a player.
    const texts = teams.flatMap((t) => t.angles.map((a) => a.text));
    check(`${s.leagueName}: no angle sentence appears on two cards`, new Set(texts).size === texts.length, texts.filter((x, i) => texts.indexOf(x) !== i).join(" | "));
    // #867 (12 Man., Dec 20): Brenton Strange pitched to five of eleven opponents, three times to mid-pack TE rooms.
    // Numbers stripped, so "6th of 12" vs "8th of 12" still reads as the same sentence.
    const bare = texts.map((x) => x.replace(/\d+(st|nd|rd|th)?/g, "#"));
    check(`${s.leagueName}: no angle sentence repeats with its numbers stripped`, new Set(bare).size === bare.length, bare.filter((x, i) => bare.indexOf(x) !== i).join(" | "));
    const mineNamed = new Map<string, number>();
    for (const t of teams.filter((x) => !x.isMe)) for (const a of t.angles) if (a.mine && a.player) mineNamed.set(a.player, (mineNamed.get(a.player) ?? 0) + 1);
    const over = [...mineNamed].filter(([, c]) => c > MAX_PIECE_OPPONENTS);
    check(`${s.leagueName}: none of your players is offered on more than ${MAX_PIECE_OPPONENTS} cards`, over.length === 0, over.map(([p, c]) => `${p} x${c}`).join(", "));
    const bestOver = [...mineNamed.keys()].filter((p) => s.best.filter((b) => b.text.includes(`offer ${p}`)).length > MAX_PIECE_OPPONENTS);
    check(`${s.leagueName}: the best-angles line offers no player more than ${MAX_PIECE_OPPONENTS} times`, bestOver.length === 0, bestOver.join(", "));
    const midBuy = teams.filter((x) => !x.isMe && x.build).flatMap((t) => t.angles.filter((a) => a.kind === "plan" && a.mine && a.pos && t.build!.rooms[a.pos].rank <= s.totalTeams / 2).map((a) => `${t.label} ${a.pos} ${t.build!.rooms[a.pos!].rank}`));
    check(`${s.leagueName}: no buyer plan line pitches into a top-half room`, midBuy.length === 0, midBuy.join(", "));
    check(`${s.leagueName}: every plan line names a player`, teams.every((t) => t.angles.filter((a) => a.kind === "plan").every((a) => !!a.player && a.text.includes(a.player))));
    check(`${s.leagueName}: no "No direction yet" line`, !texts.some((x) => /No direction yet/.test(x)));
    const roomAngles = teams.some((t) => t.angles.some((a) => a.kind !== "plan"));
    check(`${s.leagueName}: the best-angles line leads when room angles exist`, !roomAngles || (s.best.length > 0 && s.best.length <= 3));
    if (s.trade.open === false && s.trade.reason === "best_ball") check(`${s.leagueName}: best ball prints no trade angles`, teams.every((t) => t.angles.length === 0));
    if (s.trade.open === false && s.trade.reason === "deadline_passed" && planKind) check(`${s.leagueName}: a closed dynasty window says when it reopens`, !!s.trade.reopens && (tradeNote(s.trade) ?? "").includes(s.trade.reopens));
  }
  const withAngles = scouts.flatMap((s) => s.teams).filter((t) => t.angles.some((a) => a.kind !== "plan")).length;
  check("room angles fire somewhere across his leagues (the section is not empty in practice)", withAngles >= 5, String(withAngles));

  console.log("3. The rendered page parts");
  const html = scouts
    .map((s) => renderToStaticMarkup(<div><RoomGrid scout={s} />{s.teams.filter((t) => t.isMe).map((t) => <TeamScoutCard key={t.rosterId} t={t} totalTeams={s.totalTeams} />)}<ScoutOpponents scout={s} /></div>))
    .join("");
  check("no engine ids on the page", !/\b(rebuilder|win_now|they_need|ask_them|best_ball|title_pct)\b/.test(html.replace(/id="[^"]*"/g, "")));
  check("no em dashes", !html.includes("\u2014"));
  check("opponent season notes render on their cards", scouts.flatMap((s) => s.teams).filter((t) => t.planSeason).every((t) => html.includes(t.planSeason!.replace(/'/g, "&#x27;"))));
  check("closed windows label the odds as this season's", scouts.filter((x) => x.trade.open === false && x.teams.some((t) => t.titlePct != null)).every((x) => html.includes("this season")));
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
    check("the email ask shows both samples before the form", page.includes("<ScoutEmailAsk") && ask.includes("<SampleWeekResults />") && ask.includes("<SampleGameDay />") && ask.indexOf("<SampleGameDay />") < ask.lastIndexOf("<BriefSignupForm"));
    // #881: after the regular season Game Day stops and only dynasty and keeper leagues get the
    // Tuesday offseason brief, so the offseason ask sells that brief alone, in the homepage's words.
    const { ScoutEmailAsk } = await import("../src/components/scout/scout-email-ask");
    const sl = await import("../src/lib/landing/season-lead");
    const { GAME_DAY_WEEKDAY } = await import("../src/lib/email/brief-schedule");
    const off = renderToStaticMarkup(<ScoutEmailAsk username="izzydabomb" priceTag="$10" season="offseason" />);
    const on = renderToStaticMarkup(<ScoutEmailAsk username="izzydabomb" priceTag="$10" />);
    const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ");
    check("offseason ask: no game-day email, no week table", !/game-day|game day|lineup email|What happened to each of your teams|Who to root for/i.test(text(off)) && !text(off).includes(` ${GAME_DAY_WEEKDAY} `), text(off).slice(0, 300));
    check("offseason ask: the homepage's offseason brief lines, word for word (C-077)", [sl.OFFSEASON_BRIEF_KICKER, sl.OFFSEASON_BRIEF_HEADING, ...sl.OFFSEASON_BRIEF_LINES.flatMap((l) => [l.title, l.line])].every((w) => text(off).includes(w)));
    check("offseason ask: the line under the field is the offseason one", text(off).includes(sl.EMAIL_USE.offseason) && !text(off).includes(sl.EMAIL_USE.in_season));
    check("in-season ask unchanged: both perks and the in-season email line", text(on).includes("Who to root for and against") && text(on).includes(sl.EMAIL_USE.in_season));
    check("the result page reads the homepage's season on the same Sleeper state", /<ScoutEmailAsk [^>]*season=\{landingReadFor\(nfl, flagOn\("landing_season_lead", "homepage"\)\)\.season\}/.test(page));
    check("offseason ask leads with C-058's promise: every league opens", text(off).includes(copy.SCOUT_EMAIL_OPENS) && text(off).indexOf(copy.SCOUT_EMAIL_OPENS) < text(off).indexOf(sl.OFFSEASON_BRIEF_LINES[0].title) && copy.scoutEmailAsk("Saturday").startsWith(copy.SCOUT_EMAIL_OPENS));
    check("the render script reads the page's season, so --season-type=post renders the offseason ask", /<ScoutEmailAsk [^>]*season=\{landingReadFor\(\{ season_type: seasonType, week: nflWeek \}, true\)\.season\}/.test(readFileSync("scripts/render-league-scout.tsx", "utf8")));
    check("the homepage section reads the same offseason list", readFileSync("src/components/landing/brief-sections.tsx", "utf8").includes("OFFSEASON_BRIEF_LINES.map"));
  }
  check("the landing button names where it lands", copy.SCOUT_BUTTON === "Scout my league" && readFileSync("src/components/scout/scout-username-form.tsx", "utf8").includes("/my-league/"));

  {
    // The sample under the form (Isaiah 2026-12-15): the page shows a scouted
    // league before it asks for a username, made-up names, real scout code.
    const { SampleScout, sampleScout } = await import("../src/components/landing/sample-scout");
    const sampleHtml = renderToStaticMarkup(<SampleScout />);
    const sc0 = sampleScout();
    check("the sample is labeled made-up", sampleHtml.includes(copy.SCOUT_SAMPLE_LABEL) && copy.SCOUT_SAMPLE_LABEL.includes("made-up") && copy.SCOUT_SAMPLE_LABEL.includes("dynasty") && sc0.kind === "dynasty" && sampleHtml.includes(copy.SCOUT_SAMPLE_LEAGUE));
    check("no em dashes in the scout sample", !sampleHtml.includes("\u2014"));
    const sc = sampleScout();
    const shown = sc.teams.filter((o) => o.rosterId === 2 || o.rosterId === 3);
    check("both sample opponents carry an angle that names a player", shown.length === 2 && shown.every((o) => o.angles.some((a) => Boolean((a as { player?: string }).player))), shown.map((o) => o.angles.length).join(","));
    const src = readFileSync("src/components/landing/sample-scout.tsx", "utf8");
    const names = [...src.matchAll(/(?:label|name): "([^"]+)"/g), ...src.matchAll(/\["([A-Z][a-z]+ [A-Z][a-z]+)", "(?:QB|RB|WR|TE)"/g)].map((m) => m[1]).filter((n) => n !== "You");
    const { PLAN_CARD_NAMES } = await import("../src/lib/landing/founder-story");
    const others = ["sample-game-day", "sample-week-results", "sample-teams", "sample-offseason"].map((f) => readFileSync(`src/components/landing/${f}.tsx`, "utf8")).join("\n");
    const clash = [copy.SCOUT_SAMPLE_LEAGUE, ...names].filter((n) => others.includes(`"${n}"`) || (PLAN_CARD_NAMES.teams as readonly string[]).includes(n) || PLAN_CARD_NAMES.league === n);
    check("scout sample names appear in no other sample", clash.length === 0, clash.join(", "));
    const landing = readFileSync("src/app/my-league/page.tsx", "utf8");
    check("the landing shows the sample after the form", landing.indexOf("<SampleScout />") > landing.indexOf("<ScoutUsernameForm"));
    check("the landing asks for the username again after the sample", landing.lastIndexOf("<ScoutUsernameForm") > landing.indexOf("<SampleScout />"));
    check("C-065 is the sample label and note", row("C-065").includes(copy.SCOUT_SAMPLE_LABEL) && row("C-065").includes(copy.SCOUT_SAMPLE_NOTE));
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
