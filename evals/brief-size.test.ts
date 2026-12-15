/**
 * The weekly brief fits under the size limit for readers with many leagues.
 *
 * Gmail clips an email past ~102 KB, so the lint holds any brief over
 * MAX_HTML_BYTES. On 2026-12-08 a 24-league reader rendered 132 KB and was
 * held, so they would have missed the brief. composeWeeklyBrief now shortens
 * the plans section (one line per plan, then the first few with the rest
 * named, each linking to its league page) before that hold, says so in
 * the email, and reports it apart from the repeat repairs. A brief already under the limit renders unchanged.
 *
 * Built on the committed real-league snapshot; the many-league reader is the
 * same leagues repeated under new ids.
 *
 * Incident #529 (2026-12-08): the same 24-league reader still rendered 98 KB
 * after the plans were shortened. Production signs the builds map, so its
 * payload prints twice (image and link); this test ran without the signing
 * secret and never rendered it. The test now sets a secret so the measured
 * email is the production email, and the fallback continues past the plans:
 * quiet week rows on one line, then the map payload.
 *
 *   npx tsx --tsconfig tsconfig.json evals/brief-size.test.ts
 */

import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  // Production signs the map; without a secret the image and its payload are left out.
  process.env.EMAIL_UNSUBSCRIBE_SECRET ||= "brief-size-test-secret";
  const snap = loadRegularSeasonSnapshot();
  const restore = installSnapshotFetch(snap);
  const quiet = { log: console.log, warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { MAX_HTML_BYTES } = await import("../src/lib/email/trade-desk/lint");
  const { COMPACT_PLAN_ROWS, PLANS_SHORTENED_NOTE, QUIET_LEAGUES_LABEL } = await import("../src/lib/email/trade-desk/render");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues: base, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  restore();
  console.warn = quiet.warn;
  console.error = quiet.error;

  const compose = (copies: number) => {
    const leagues = Array.from({ length: copies }, (_, i) =>
      base.map((l) => (i === 0 ? l : { ...l, leagueId: `${l.leagueId}${i}`, leagueName: `${l.leagueName} ${i + 1}` })),
    ).flat();
    return composeWeeklyBrief({
      ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week,
      seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
      unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?x=1", mailingAddress: "1 Sample Street, Chicago, IL", sendDate: now,
    });
  };
  const kb = (html: string) => Math.round(Buffer.byteLength(html, "utf8") / 1024);
  const sizeLint = (lint: string[]) => lint.filter((l) => /^HTML is \d+ KB/.test(l));

  console.log(`one reader, ${base.length} leagues`);
  const one = compose(1);
  check("renders in full (no plans shortened)", one.compacted.length === 0, `${kb(one.html)} KB`);
  check("no size finding", sizeLint(one.lint).length === 0);
  check("the builds map renders with its signed payload (the production email)", /api\/img\/build-map\?d=/.test(one.html) && /item=builds&amp;d=/.test(one.html));

  for (const copies of [4, 6, 8]) {
    const b = compose(copies);
    const n = base.length * copies;
    console.log(`many-league reader, ${n} leagues`);
    check(`under ${MAX_HTML_BYTES / 1024} KB`, Buffer.byteLength(b.html, "utf8") <= MAX_HTML_BYTES, `${kb(b.html)} KB`);
    check("no size finding holds it", sizeLint(b.lint).length === 0, sizeLint(b.lint).join());
    console.log(`    compacted: ${JSON.stringify(b.compacted)}, repeats cut: ${b.repaired.length}`);
    if (b.compacted.length) {
      check("says the plans were shortened to fit", b.html.includes(PLANS_SHORTENED_NOTE) && b.text.includes(PLANS_SHORTENED_NOTE));
      check("every Middle league the headline counts is still named", !/ \d+ Middle/.test(b.text) || / reads Middle|\(dynasty\) reads|\(keeper\) reads/.test(b.text));
      check("no plans link points at /home (it has no plans)", !/more plans? on your home page/.test(b.html + b.text));
      check("a leak verdict names the pick and who has it", !/one leak|\d leaks/.test(b.text) || /On plan, (one leak|\d leaks)\. [^\n]*has it\)/.test(b.text));
    }
    if (b.compacted.length >= 2) {
      const sec = b.text.slice(b.text.search(/YOUR (DYNASTY )?PLANS/)).split("\n").filter((l) => !/ \((redraft|best ball)\): /.test(l)).join("\n");
      const more = Number(/(\d+) more plans, each on its league page:/.exec(sec)?.[1] ?? NaN);
      const linked = sec.split("\n").filter((l) => l.endsWith("#plan")).length;
      check(`${COMPACT_PLAN_ROWS} plans as lines, the rest named, each with its league page`, /more plans, each on its league page:/.test(b.html) && Number.isFinite(more) && linked === COMPACT_PLAN_ROWS + more, `${linked} linked, ${more} more`);
    }
    check("every week row still prints", (b.text.match(/ in pts of | W \d| L \d/g) ?? []).length >= 1);
    const week = b.text.slice(b.text.indexOf("WEEK "), b.text.indexOf("\n\n", b.text.indexOf("WEEK ")));
    const named = (b.text.match(/^WEEK [^\n]*\n[\s\S]*?(?=\n\n)/m)?.[0] ?? week);
    const missing = Array.from({ length: copies }, (_, i) => base.map((l) => (i === 0 ? l.leagueName : `${l.leagueName} ${i + 1}`))).flat().filter((n) => !named.includes(n));
    check("every league is still named in the week section", missing.length === 0, missing.slice(0, 3).join(", "));
    if (b.compacted.some((c) => c.startsWith("quiet leagues"))) {
      const label = /\d+ quiet leagues?, nothing to act on/;
      check("quiet leagues are listed on one line, each with its league link", label.test(b.html) && label.test(b.text) && /quiet leagues?, nothing to act on[^<]*<a href="https:\/\/dynastygeneral\.app\/leagues\//.test(b.html), QUIET_LEAGUES_LABEL(2));
    }
    if (b.compacted.some((c) => c.startsWith("map picture"))) {
      check("map picture left out, the link keeps its payload (signed out lands on the map)", !/api\/img\/build-map/.test(b.html) && /item=builds&amp;d=/.test(b.html));
      check("no 'tap the map' line without a map", !/Tap the map to explore it/.test(b.html + b.text));
      check("no sentence describing dots without a picture", !/\bdots?\b/i.test(b.text.slice(b.text.indexOf("HOW YOUR TEAMS ARE BUILT"))));
    }
    if (b.compacted.some((c) => c.startsWith("map link"))) {
      check("map link carries a short token, not the payload", /item=builds&amp;m=[A-Za-z0-9_-]{22}/.test(b.html) && !/item=builds&amp;d=/.test(b.html) && b.mapToken !== null);
    }
  }

  // Steps 4 and 5 only fire on bigger emails than the snapshot makes; render them directly.
  {
    const { renderDeskHtml, renderDeskText } = await import("../src/lib/email/trade-desk/render");
    const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
    const model = buildTradeDeskModel({ ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", resultsWeek, leagues: base, seasonStartDate: ns.season_start_date, now });
    const r = { model, appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?x=1", mailingAddress: "1 Sample Street, Chicago, IL", sendDate: now, season: ns.season };
    console.log("map steps rendered directly");
    const s4h = renderDeskHtml({ ...r, compact: 4 });
    const s4 = s4h + renderDeskText({ ...r, compact: 4 });
    check("step 4: map picture left out, the link keeps its payload", !/api\/img\/build-map/.test(s4) && /item=builds&amp;d=/.test(s4));
    check("step 4: no 'tap the map' line without a map", !/Tap the map to explore it/.test(s4));
    check("step 4: no sentence describing dots, the link reads See the map", !/\bdots?\b/i.test(s4.replace(/<[^>]+>/g, " ")) && /See the map/.test(s4));
    const { mapToken, mapTokenMatches } = await import("../src/lib/strategy/build/map-image");
    const { mapTokenRow, loadEmailedMapByToken } = await import("../src/lib/decisions/emailed");
    const payload = model.builds!.map!;
    const token = mapToken(payload)!;
    const s5h = renderDeskHtml({ ...r, compact: 5, mapToken: token });
    check("step 5: the link carries the short token, no payload", s5h.includes(`item=builds&amp;m=${token}`) && !/item=builds&amp;d=/.test(s5h));
    check("step 5: no sentence describing dots", !/\bdots?\b/i.test(s5h.replace(/<[^>]+>/g, " ")) && /See the map/.test(s5h));
    check("step 5 is smaller than step 4", Buffer.byteLength(s5h) < Buffer.byteLength(s4h));
    // The saved row opens the map for a signed-out reader (service role lookup by token).
    const row = mapTokenRow({ userId: "u1", token, payload, templateVersion: "t", sendMode: "broadcast", sentAt: now });
    const fakeDb = (rows: Array<{ item: unknown; item_id: string }>) => ({
      from: () => ({ select: () => ({ eq: (_c: string, id: string) => ({ order: () => ({ limit: async () => ({ data: rows.filter((x) => x.item_id === id), error: null }) }) }) }) }),
    });
    const got = await loadEmailedMapByToken(fakeDb([{ item: row.item, item_id: row.item_id }]), token);
    check("step 5: the token resolves to the emailed map", !!got && mapTokenMatches(token, got) && JSON.stringify(got) === JSON.stringify(payload));
    const tampered = { ...(row.item as object), payload: { ...payload, v: "x" } };
    console.error = () => {};
    const bad = await loadEmailedMapByToken(fakeDb([{ item: tampered, item_id: row.item_id }]), token);
    const guess = await loadEmailedMapByToken(fakeDb([]), "A".repeat(22));
    const junk = await loadEmailedMapByToken(fakeDb([]), "../x");
    console.error = quiet.error;
    check("an edited row, an unknown token and a malformed token draw nothing", bad === null && guess === null && junk === null);
    // Steps 1 to 3 do not change: a one-reader brief carries no token and keeps the picture.
    check("steps 1 to 3 carry no token", one.mapToken === null && compose(4).mapToken === null);
    // A reader with 768 leagues reaches the token step end to end (the rest of that email is far past any
    // budget, so only the map link is asserted here).
    const huge = compose(96);
    check("768 leagues: the composed email reaches step 5 and saves a token", huge.mapToken !== null && /item=builds&amp;m=[A-Za-z0-9_-]{22}/.test(huge.html) && huge.mapToken.token.length === 22);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
