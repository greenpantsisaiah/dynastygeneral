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
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { BUILD_AGE_BANDS, BUILD_STAR_BANDS, BUILD_POSITIONS, buildThirds, buildNameLine } from "../src/lib/strategy/build/classify";
import { mapPayload, readMapQuery, readMapQueryWhy, signedMapQuery } from "../src/lib/strategy/build/map-image";
import { mapPoint } from "../src/lib/strategy/build/geometry";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

function fs0Watch(): string {
  return require("node:fs").readFileSync("scripts/ops/incident-watch.mjs", "utf8");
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
  // A refusal names its cause, so the incident says what failed (#533 logged only the payload length).
  const why = (d: string | null, s: string | null, k = "k1") => { const r = readMapQueryWhy(d, s, k); return "reason" in r ? r.reason : "ok"; };
  check("a refusal names its cause", why(sp.get("d"), sp.get("s"), "k2") === "signature" && why(sp.get("d"), null) === "missing" && why(sp.get("d"), sp.get("s")) === "ok");
  const badLabel = { o: pay.o, m: pay.m.length ? [[...pay.m[0].slice(0, 3), "x".repeat(40), ...pay.m[0].slice(4)] as (typeof pay.m)[number]] : [] };
  const bq = new URLSearchParams(signedMapQuery(badLabel, "k1")!);
  check("an over-long label is refused as my_point", !pay.m.length || why(bq.get("d"), bq.get("s")) === "my_point");
  check("the image route logs the reason, not just a length", require("node:fs").readFileSync("src/app/api/img/build-map/route.tsx", "utf8").includes("refused map payload: ${read.reason}"));
  check("no secret, no image", signedMapQuery(pay, null) === null);
  const big = mapPayload(Array.from({ length: 500 }, () => ({ age: 25, topShare: 0.4, mine: null })));
  check("the payload is capped at 300 points", big.o.length + big.m.length === 300);

  console.log("3. The real-league snapshot (izzydabomb)");
  const snap = loadRegularSeasonSnapshot();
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

  // Pinned to the committed snapshot (refreshed 2026-12-12: 12 Man. and Finders Keepers lost a star
  // share, Dynasty Disasters added TreVeyon Henderson in the Stroud trade). Read from the regular-season pin (Dec 12 capture), so a weekly refresh never moves them.
  // 2026-12-15 (#738): the replay now prices with production's rubric values (captured signal rows), not the
  // market-only fallback. The age bands moved to that fixture's thirds (25.3 / 26.2), and three lines changed:
  // 12 Man. and Finders Keepers are no longer light at RB, The Final Countdown reads deep, not even.
  // 2026-12-20 (#917): young players are no longer marked down for age on a dynasty value, so young stars
  // read higher. Europa's QB room falls to bottom 3 (rivals' young QBs rose), and Dynasty Disasters'
  // top-3 share rises from deep to even.
  const want: Array<[string, string]> = [
    ["Europa", "Prime, WR-led, stars, light at QB and RB"],
    ["12 Man.", "Young, deep, no Elite room"],
    ["The Final Countdown", "Prime, RB-led, deep"],
    ["Dynasty Disasters", "Young, even, no Elite room, light at WR"],
    ["Finders Keepers", "Prime, WR-led, even"],
    // 2026-12-20 (#965): one-season leagues score on the market with no dynasty rubric. The pin predates the
    // redraft value set, so 777. replays the dynasty market unblended and its older players weigh more.
    ["777.", "Veteran, deep, no Elite room"],
  ];
  for (const [name, line] of want) {
    const l = leagues.find((x) => x.leagueName.startsWith(name));
    const mine = l?.builds?.find((b) => b.isMe);
    check(`${name} reads "${line}"`, mine?.nameLine === line, mine?.nameLine);
  }

  console.log("4. The brief section");
  const at = brief.html.indexOf("How your teams are built");
  const sec = brief.html.slice(at, brief.html.indexOf("Open the map and tap a team", at) + 200);
  check("the brief carries the section and its text twin", at > 0 && brief.text.includes("HOW YOUR TEAMS ARE BUILT"));
  check("the section comes before Your plans (plans read last, Isaiah 2026-12-07)", at < brief.html.indexOf("Your plans"));
  check("the image is the signed build map and links to the map on /home with the same payload", /<a href="https:\/\/dynastygeneral\.app\/home\?item=builds&amp;d=([A-Za-z0-9_-]+)&amp;s=([A-Za-z0-9_-]{22})&amp;src=email_brief#builds"[^>]*><img src="https:\/\/dynastygeneral\.app\/api\/img\/build-map\?d=\1&amp;s=\2"/.test(sec));
  check("the headline compares dynasty cores only, in years", /Youngest core: 12 Man\. \(24\.0 years\)\. Oldest: [^<]+ years\)\./.test(sec) && !/Oldest: 777\./.test(sec), sec.match(/Youngest[^<]*/)?.[0]);
  const { ROOMS_FOOTNOTE } = await import("../src/lib/strategy/build/bands");
  check("the footnote names the numbers (1.25 and 0.75 times the league's average share)", ROOMS_FOOTNOTE.includes("1.25 times") && ROOMS_FOOTNOTE.includes("0.75 times"));
  check("the room chips are on the map page, not in the email (Isaiah 2026-12-07)", !/(Elite|Strong|Middle|Light) &middot; \d/.test(sec) && !brief.text.includes(ROOMS_FOOTNOTE));
  check("no green Strong chip sits beside 'no standout room'", !/no standout room/.test(brief.html + brief.text));
  const src = sec.match(/\/api\/img\/build-map\?d=([A-Za-z0-9_-]+)&amp;s=([A-Za-z0-9_-]+)/);
  const payload = src ? readMapQuery(src[1], src[2]) : null;
  check("the image's payload verifies and carries every roster, the reader's 8 in color", !!payload && payload.o.length + payload.m.length === 92 && payload.m.length === 8, payload ? `${payload.o.length}+${payload.m.length}` : "none");
  check("the image's alt text names each team's line", leagues.every((l) => { const b = l.builds?.find((x) => x.isMe); return !b || sec.includes(b.nameLine); }));
  check("no background shorthand in the section (Gmail strips it)", !/[;"]background:/.test(sec));
  check("no retired posture word reaches the brief", !/\bbalanced\b|BALANCED|REBUILDER/.test(brief.html + brief.text));
  check("no em dash in the section", !/—/.test(sec) && !/—/.test(brief.text));
  check("the brief passes its content lint", brief.lint.length === 0, brief.lint.join(" | "));
  const { buildDots } = await import("../src/lib/email/trade-desk/builds");
  const { planDots } = await import("../src/lib/email/trade-desk/plans");
  const bd = buildDots(leagues);
  const pd = planDots(leagues);
  check("a plan league keeps its plan color on the map", [...pd].every(([id, c]) => bd.get(id) === c));
  check("every league on the map has its own color", new Set(bd.values()).size === bd.size && bd.size === 8);

  // Edge cases: no leagues, and only one-season leagues (best ball, redraft).
  const { buildBuildsSection } = await import("../src/lib/email/trade-desk/builds");
  check("no leagues, no builds section", buildBuildsSection([]) === null);
  check("leagues without builds, no builds section", buildBuildsSection(leagues.map((l) => ({ ...l, builds: undefined }))) === null);
  // A reader with only one-season leagues gets no map (age does not apply; the season plan prints the rooms), Isaiah 2026-12-15.
  const oneSeason = leagues.filter((l) => l.kind === "redraft" || l.kind === "best_ball").map((l) => ({ ...l, kind: "best_ball" as const }));
  check("one-season leagues only: no builds map", oneSeason.length > 0 && buildBuildsSection(oneSeason) === null);

  // Each label sits by its own dot (design-qa #441, 2026-12-05): no label box covers another named dot or label,
  // an unmoved label's nearest named dot is its own, and a moved label has a leader that crosses nothing named.
  const { imageMapLayout, IMAGE_MAP } = await import("../src/lib/strategy/build/geometry");
  const { homeLabelLayout, homeMapPoint, HOME_LABEL } = await import("../src/components/home/build-map");
  type Box = { l: number; t: number; r: number; b: number };
  const labelBoxes = (spots: Array<{ x: number; y: number; align: string }>, labels: string[], charW: number, lineH: number): Box[] =>
    spots.map((s, i) => { const w = labels[i].length * charW; const l = s.align === "left" ? s.x : s.x - w; return { l, t: s.y - lineH / 2, r: l + w, b: s.y + lineH / 2 }; });
  const hit = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const segHits = (x0: number, y0: number, x1: number, y1: number, q: Box) => Array.from({ length: 24 }, (_, k) => (k + 0.5) / 24).some((f) => { const x = x0 + (x1 - x0) * f; const y = y0 + (y1 - y0) * f; return x > q.l && x < q.r && y > q.t && y < q.b; });
  function labelsOk(dots: Array<{ x: number; y: number }>, spots: Array<{ x: number; y: number; align: string; moved: boolean }>, labels: string[], charW: number, lineH: number, dotR: number): string[] {
    const boxes = labelBoxes(spots, labels, charW, lineH);
    const dotBoxes = dots.map((d) => ({ l: d.x - dotR, t: d.y - dotR, r: d.x + dotR, b: d.y + dotR }));
    const bad: string[] = [];
    boxes.forEach((bx, i) => {
      if (boxes.some((o, j) => j !== i && hit(bx, o))) bad.push(`${labels[i]} overlaps a label`);
      if (dotBoxes.some((d, j) => j !== i && hit(bx, d))) bad.push(`${labels[i]} covers another team's dot`);
      const near = (j: number) => Math.hypot(Math.max(bx.l - dots[j].x, 0, dots[j].x - bx.r), Math.max(bx.t - dots[j].y, 0, dots[j].y - bx.b));
      if (!spots[i].moved && dots.some((_, j) => j !== i && near(j) < near(i))) bad.push(`${labels[i]} sits nearer another team's dot`);
      if (spots[i].moved) {
        const ex = spots[i].align === "left" ? bx.l - 4 : bx.r + 4;
        if (boxes.some((o, j) => j !== i && segHits(dots[i].x, dots[i].y, ex, spots[i].y, o)) || dotBoxes.some((d, j) => j !== i && segHits(dots[i].x, dots[i].y, ex, spots[i].y, d))) bad.push(`${labels[i]} leader crosses another team`);
      }
    });
    return bad;
  }
  const img = imageMapLayout(payload!.m);
  const imgBad = labelsOk(img.mine, img.spots, img.mine.map((m) => m.label), IMAGE_MAP.CHAR_W, IMAGE_MAP.LINE, IMAGE_MAP.DOT_R);
  check("image: each label sits by its own dot, a moved one has a clear leader", imgBad.length === 0, imgBad.join("; "));
  const homeMine = leagues.flatMap((l) => (l.builds ?? []).filter((b) => b.isMe).map((b) => ({ ...homeMapPoint(b.age, b.topShare), name: l.leagueName })));
  const homeSpots = homeLabelLayout(homeMine);
  const homeBad = labelsOk(homeMine, homeSpots, homeSpots.map((s) => s.label), HOME_LABEL.CHAR_W, HOME_LABEL.LINE, HOME_LABEL.DOT_R);
  check("/home: each label sits by its own dot, a moved one has a clear leader", homeBad.length === 0, homeBad.join("; "));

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
  const probe = await GET(new Request("https://dynastygeneral.app/api/img/build-map?probe=1"));
  check("the incident watch's probe draws the fixed sample as a PNG", probe.status === 200 && (probe.headers.get("content-type") ?? "").includes("image/png") && Buffer.from(await probe.arrayBuffer()).length > 5000);
  const watch = fs0Watch();
  check("the hourly incident watch probes the map image and the emailed map link", watch.includes('"/api/img/build-map?probe=1"') && watch.includes('"/home?item=builds"'));

  console.log("6. /home");
  const fs0 = await import("node:fs");
  const { BuildMap } = await import("../src/components/home/build-map");
  const homeLeagues = leagues.filter((l) => l.builds?.length).map((l) => ({ leagueId: l.leagueId, leagueName: l.leagueName.trim(), oneSeason: l.kind === "redraft" || l.kind === "best_ball", dot: bd.get(l.leagueId) ?? "#6B7280", href: `/leagues/${l.leagueId}`, builds: l.builds ?? [] }));
  const html = renderToStaticMarkup(React.createElement(BuildMap, { leagues: homeLeagues }));
  const first = homeLeagues[0].builds.find((b) => b.isMe)!;
  check("the /home map has id builds (the email's link target)", html.includes('id="builds"'));
  check("the /home map draws every roster", (html.match(/<circle /g) ?? []).length === 2 * rostersInSnapshot, String((html.match(/<circle /g) ?? []).length));
  check("the /home map labels each of the reader's teams", homeLeagues.every((l) => html.includes(`>${l.leagueName.replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, "").trim().slice(0, 13)}`)));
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
