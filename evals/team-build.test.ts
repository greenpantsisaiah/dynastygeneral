/**
 * How your teams are built (Isaiah, 2026-12-05): the builds map in the
 * Tuesday brief (an image that taps through to /home) and live on /home.
 *
 *   npx tsx --tsconfig tsconfig.json evals/team-build.test.ts
 *
 * Runs the live brief builder on the committed real-league snapshot
 * (izzydabomb): the fixed bands sit at the fixture's thirds, Isaiah's eight
 * teams read the lines he saw in the mockup, the brief section renders Gmail-safe
 * with a signed image linking to /home#builds, the image route refuses a tampered
 * payload, and /home renders the same lines.
 */

import { renderToStaticMarkup } from "react-dom/server";
import * as React from "react";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { BUILD_AGE_BANDS, BUILD_STAR_BANDS, BUILD_POSITIONS, buildThirds, buildNameLine } from "../src/lib/strategy/build/classify";
import { mapPayload, readMapQuery, signedMapQuery } from "../src/lib/strategy/build/map-image";
import { mapPoint } from "../src/lib/strategy/build/geometry";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  process.env.CRON_SECRET = process.env.CRON_SECRET || "eval-secret";

  console.log("1. The words");
  check("a build with a lead room reads age, lead, stars", buildNameLine({ ageBand: "young", starBand: "stars", lead: "WR", light: ["RB"] }) === "Young, WR-led, stars, light at RB");
  check("a build with no lead room says so (never the retired word balanced)", buildNameLine({ ageBand: "prime", starBand: "deep", lead: null, light: [] }) === "Prime, deep, no Elite room");
  check("the map puts younger left and more stars higher", mapPoint(23, 0.4).x < mapPoint(28, 0.4).x && mapPoint(26, 0.5).y < mapPoint(26, 0.3).y);

  console.log("2. The signed image payload");
  const pay = mapPayload([{ age: 25.2, topShare: 0.41, mine: { dot: "#047857", label: "Europa", nameLine: "Prime, WR-led, stars, light at RB", rooms: "m9,l9,e1,s4" } }, { age: 27, topShare: 0.33, mine: null }]);
  const q = signedMapQuery(pay, "k1")!;
  const sp = new URLSearchParams(q);
  check("a signed payload reads back", JSON.stringify(readMapQuery(sp.get("d"), sp.get("s"), "k1")) === JSON.stringify(pay));
  check("a tampered payload is refused", readMapQuery(sp.get("d")!.slice(0, -2) + "AA", sp.get("s"), "k1") === null);
  check("another key's signature is refused", readMapQuery(sp.get("d"), sp.get("s"), "k2") === null);
  check("no secret, no image", signedMapQuery(pay, null) === null);
  const big = mapPayload(Array.from({ length: 500 }, () => ({ age: 25, topShare: 0.4, mine: null })));
  check("the payload is capped at 300 points", big.o.length + big.m.length === 300);

  console.log("3. The real-league snapshot (izzydabomb)");
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  console.log = () => {};
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  const brief = composeWeeklyBrief({
    ownerName: briefOwnerName(snap.user.display_name, snap.user.username),
    sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
    appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
  });
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  const all = leagues.flatMap((l) => l.builds ?? []);
  const rostersInSnapshot = leagues.reduce((s, l) => s + (l.builds ? l.builds.length : 0), 0);
  check("every league carries builds", leagues.every((l) => (l.builds?.length ?? 0) >= 8), leagues.map((l) => `${l.leagueName}:${l.builds?.length ?? 0}`).join(", "));
  check("the fixture has 92 rosters with a build", all.length === 92, String(all.length));
  const t = buildThirds(all);
  check("the age bands sit at the fixture's thirds (within 0.1 years)", Math.abs(t.age[0] - BUILD_AGE_BANDS[0]) <= 0.1 && Math.abs(t.age[1] - BUILD_AGE_BANDS[1]) <= 0.1, JSON.stringify(t.age));
  check("the star bands sit at the fixture's thirds (within 0.01)", Math.abs(t.stars[0] - BUILD_STAR_BANDS[0]) <= 0.01 && Math.abs(t.stars[1] - BUILD_STAR_BANDS[1]) <= 0.01, JSON.stringify(t.stars));
  check("each league's room ranks run 1 to N once per room", leagues.every((l) => BUILD_POSITIONS.every((pos) => {
    const ranks = (l.builds ?? []).map((b) => b.rooms[pos].rank).sort((a, b) => a - b);
    return ranks.every((r, i) => r === i + 1);
  })));
  check("no age band holds more than half the rosters", (["young", "prime", "veteran"] as const).every((b) => all.filter((x) => x.ageBand === b).length <= all.length / 2));
  check("the lead room leads: it is the build's Elite room with the highest index", all.every((b) => !b.lead || (b.rooms[b.lead].level === "elite" && BUILD_POSITIONS.every((p) => b.rooms[p].level !== "elite" || b.rooms[p].index <= b.rooms[b.lead!].index))));
  check("a light room is bottom 3 in its league", all.every((b) => b.light.every((p) => b.rooms[p].rank > b.rooms[p].of - 3)));
  check("exactly one build per league is the reader's", leagues.every((l) => (l.builds ?? []).filter((b) => b.isMe).length === 1));

  const want: Array<[string, string]> = [
    ["Europa", "Prime, WR-led, stars, light at RB"],
    ["12 Man.", "Young, deep, no Elite room"],
    ["The Final Countdown", "Prime, RB-led, even"],
    ["Dynasty Disasters", "Young, stars, no Elite room, light at RB and WR"],
    ["Finders Keepers", "Prime, WR-led, stars, light at RB"],
    ["777.", "Prime, deep, no Elite room"],
  ];
  for (const [name, line] of want) {
    const l = leagues.find((x) => x.leagueName.startsWith(name));
    const mine = l?.builds?.find((b) => b.isMe);
    check(`${name} reads "${line}"`, mine?.nameLine === line, mine?.nameLine);
  }

  console.log("4. The brief section");
  const at = brief.html.indexOf("How your teams are built");
  const sec = brief.html.slice(at, brief.html.indexOf("Explore the map on your home page", at) + 700);
  check("the brief carries the section and its text twin", at > 0 && brief.text.includes("HOW YOUR TEAMS ARE BUILT"));
  check("the section comes after Your dynasty plans", brief.html.indexOf("Your dynasty plans") < at);
  check("the image is the signed build map and links to the map on /home with the same payload", /<a href="https:\/\/dynastygeneral\.app\/home\?item=builds&amp;d=([A-Za-z0-9_-]+)&amp;s=([A-Za-z0-9_-]{22})#builds"[^>]*><img src="https:\/\/dynastygeneral\.app\/api\/img\/build-map\?d=\1&amp;s=\2"/.test(sec));
  check("the headline compares dynasty cores only, in years", /Youngest core: 12 Man\. \(24\.0 years\)\. Oldest: [^<]+ years\)\./.test(sec) && !/Oldest: 777\./.test(sec), sec.match(/Youngest[^<]*/)?.[0]);
  const { ROOMS_FOOTNOTE } = await import("../src/lib/strategy/build/bands");
  check("the footnote names the numbers (1.25 and 0.75 times the league's average share)", ROOMS_FOOTNOTE.includes("1.25 times") && ROOMS_FOOTNOTE.includes("0.75 times") && sec.includes("starters plus one backup") && brief.text.includes(ROOMS_FOOTNOTE));
  check("no green Strong chip sits beside 'no standout room'", !/no standout room/.test(brief.html + brief.text));
  const src = sec.match(/\/api\/img\/build-map\?d=([A-Za-z0-9_-]+)&amp;s=([A-Za-z0-9_-]+)/);
  const payload = src ? readMapQuery(src[1], src[2]) : null;
  check("the image's payload verifies and carries every roster, the reader's 8 in color", !!payload && payload.o.length + payload.m.length === 92 && payload.m.length === 8, payload ? `${payload.o.length}+${payload.m.length}` : "none");
  check("the image's alt text names each team's line", leagues.every((l) => { const b = l.builds?.find((x) => x.isMe); return !b || sec.includes(b.nameLine); }));
  check("every chip cell with a background carries bgcolor (Gmail)", (sec.match(/<td[^>]*background-color/g) ?? []).length >= 32 && (sec.match(/<td[^>]*background-color/g) ?? []).every((x) => /bgcolor=/.test(x)));
  check("no background shorthand in the section (Gmail strips it)", !/[;"]background:/.test(sec));
  check("redraft leagues say age matters less", /one season, so age matters less/.test(sec));
  check("no retired posture word reaches the brief", !/\bbalanced\b|BALANCED|REBUILDER/.test(brief.html + brief.text));
  check("no em dash in the section", !/—/.test(sec) && !/—/.test(brief.text));
  check("the brief passes its content lint", brief.lint.length === 0, brief.lint.join(" | "));
  const { buildDots } = await import("../src/lib/email/trade-desk/builds");
  const { planDots } = await import("../src/lib/email/trade-desk/plans");
  const bd = buildDots(leagues);
  const pd = planDots(leagues);
  check("a plan league keeps its plan color on the map", [...pd].every(([id, c]) => bd.get(id) === c));
  check("every league on the map has its own color", new Set(bd.values()).size === bd.size && bd.size === 8);

  console.log("5. The image route");
  const { GET } = await import("../src/app/api/img/build-map/route");
  const ok = await GET(new Request(`https://dynastygeneral.app/api/img/build-map?${src![0].split("?")[1].replace(/&amp;/g, "&")}`));
  const png = ok.status === 200 ? Buffer.from(await ok.arrayBuffer()) : Buffer.alloc(0);
  check("the route draws the brief's map as a PNG", ok.status === 200 && (ok.headers.get("content-type") ?? "").includes("image/png") && png.subarray(1, 4).toString() === "PNG" && png.length > 5000, `${ok.status} ${png.length} bytes`);
  check("image labels carry no emoji (no font fetch at send time)", !!payload && payload.m.every((m) => !/\p{Extended_Pictographic}/u.test(m[3])));
  console.error = () => {};
  const bad = await GET(new Request(`https://dynastygeneral.app/api/img/build-map?d=${src![1]}&s=AAAAAAAAAAAAAAAAAAAAAA`));
  console.error = quiet.error;
  check("the route refuses a bad signature", bad.status === 400);

  console.log("6. /home");
  const fs0 = await import("node:fs");
  const { BuildMap } = await import("../src/components/home/build-map");
  const homeLeagues = leagues.filter((l) => l.builds?.length).map((l) => ({ leagueId: l.leagueId, leagueName: l.leagueName.trim(), oneSeason: l.kind === "redraft" || l.kind === "best_ball", dot: bd.get(l.leagueId) ?? "#6B7280", href: `/leagues/${l.leagueId}`, builds: l.builds ?? [] }));
  const html = renderToStaticMarkup(React.createElement(BuildMap, { leagues: homeLeagues }));
  const first = homeLeagues[0].builds.find((b) => b.isMe)!;
  check("the /home map has id builds (the email's link target)", html.includes('id="builds"'));
  check("the /home map draws every roster", (html.match(/<circle /g) ?? []).length === 2 * rostersInSnapshot, String((html.match(/<circle /g) ?? []).length));
  check("the /home map labels each of the reader's teams", homeLeagues.every((l) => html.includes(`>${l.leagueName.replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, "").trim().slice(0, 13)}`)));
  check("the /home map steps the floating pills aside", /id="builds" data-floating-avoid=""/.test(html));
  const homeSrc = fs0.readFileSync("src/app/home/page.tsx", "utf8");
  check("a signed-out tap on the emailed map gets the map view, not the login wall (before the redirect)", homeSrc.indexOf("item === BUILDS_ITEM") > 0 && homeSrc.indexOf("item === BUILDS_ITEM") < homeSrc.indexOf("redirect(loginHref)") && /readMapQuery\(mapD/.test(homeSrc));
  const feedSrc = fs0.readFileSync("src/components/home/decision-feed.tsx", "utf8");
  check("the /home map sits below the week's decisions", feedSrc.indexOf("<BuildMap leagues") > feedSrc.indexOf("<QuietList") && feedSrc.indexOf("<BuildMap leagues") > feedSrc.indexOf("<ClaimCard"));
  const viewOnly = renderToStaticMarkup(React.createElement(BuildMap, { leagues: [{ ...homeLeagues[0], builds: homeLeagues[0].builds.map((b) => ({ ...b, label: "" })) }], othersTappable: false }));
  check("the view-only map never makes other rosters tappable", !/r="12"/.test(viewOnly) && /Tap one of your teams/.test(viewOnly));
  check("the /home map opens on the reader's first team with the brief's words", html.includes(first.nameLine.replace(/'/g, "&#x27;")));
  const fs = await import("node:fs");
  check("/home passes the builds to the map", /builds=\{/.test(fs.readFileSync("src/app/home/page.tsx", "utf8")));
  check("the server page hands the client map data, never a function (RSC)", /<BuildMap leagues=\{builds\.map\(\(b\) => \(\{ \.\.\.b, href: hrefs\.league\(b\.leagueId\) \}\)\)\} \/>/.test(fs.readFileSync("src/components/home/decision-feed.tsx", "utf8")));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
