/**
 * The weekly brief fits under the size limit for readers with many leagues.
 *
 * Gmail clips an email past ~102 KB, so the lint holds any brief over
 * MAX_HTML_BYTES. On 2026-12-08 a 24-league reader rendered 132 KB and was
 * held, so they would have missed the brief. composeWeeklyBrief now shortens
 * the plans section (one line per plan, then the first few plus a link)
 * before that hold. A brief already under the limit renders unchanged.
 *
 * Built on the committed real-league snapshot; the many-league reader is the
 * same leagues repeated under new ids.
 *
 *   npx tsx --tsconfig tsconfig.json evals/brief-size.test.ts
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);
  const quiet = { log: console.log, warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { MAX_HTML_BYTES } = await import("../src/lib/email/trade-desk/lint");
  const { COMPACT_PLAN_ROWS } = await import("../src/lib/email/trade-desk/render");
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
  check("renders in full (no plans shortened)", !one.repaired.some((r) => r.startsWith("Plans")), `${kb(one.html)} KB`);
  check("no size finding", sizeLint(one.lint).length === 0);

  for (const copies of [4, 6, 8]) {
    const b = compose(copies);
    const n = base.length * copies;
    console.log(`many-league reader, ${n} leagues`);
    check(`under ${MAX_HTML_BYTES / 1024} KB`, Buffer.byteLength(b.html, "utf8") <= MAX_HTML_BYTES, `${kb(b.html)} KB`);
    check("no size finding holds it", sizeLint(b.lint).length === 0, sizeLint(b.lint).join());
    if (b.repaired.some((r) => r.startsWith("Plans listed up to"))) {
      check(`lists at most ${COMPACT_PLAN_ROWS} plans plus a link to the rest`, /more plans on your home page/.test(b.html) && /more plans on your home page/.test(b.text));
    }
    check("every week row still prints", (b.text.match(/ in pts of | W \d| L \d/g) ?? []).length >= 1);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
