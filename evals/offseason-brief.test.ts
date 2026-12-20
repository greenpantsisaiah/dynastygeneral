/**
 * Issue #264: the weekly brief must keep sending after the NFL regular
 * season. Before this fix both email crons exited when Sleeper's
 * nfl_state.season_type was not "regular", so every account went silent
 * from mid-January to September, the months dynasty managers trade picks.
 *
 * Runs the LIVE brief pipeline (buildBriefLeagues -> composeOffseasonBrief)
 * on the committed real-league snapshot with season_type "post" and "off",
 * and checks:
 *   1. every league gets offseason facts and a move or hold line (no blank league),
 *   2. the content lint is clean (no BLOCK finding),
 *   3. Dynasty Disasters names who holds Isaiah's own 2027 1st (Tight Cheeks
 *      Shop, 1.01 by final max points, the order the league drafts by) and the three 1sts he holds,
 *   4. redraft and best ball leagues say the season is over with no invented move,
 *   5. a played title game names the champion,
 *   6. the subject leads with picks (a fact, never "Brief"),
 *   7. the cron runs the offseason path instead of exiting, and an unreadable
 *      NFL state logs the [cron:weekly-brief:skipped] tag (an incident).
 *
 *   npm run test:offseason-brief
 *   OFFSEASON_OUT=<dir> also writes each render for screenshots.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(id: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${id}${!ok && detail ? ` (${detail})` : ""}`);
}

const USERNAME = "izzydabomb";
const DYNASTY_DISASTERS = "Dynasty Disasters";

async function main() {
  const base = loadRealLeagueSnapshot(USERNAME, { allowStale: true });
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeOffseasonBrief, isOffseasonType } = await import("../src/lib/email/offseason-brief");
  const { classifyLint } = await import("../src/lib/email/lint-policy");

  check("season types: post and off are offseason, regular and pre are not", isOffseasonType("post") && isOffseasonType("off") && !isOffseasonType("regular") && !isOffseasonType("pre"));

  for (const seasonType of ["post", "off"] as const) {
    console.log(`\nseason_type ${seasonType}`);
    const snap = structuredClone(base);
    (snap.nfl_state as Record<string, unknown>).season_type = seasonType;
    (snap.nfl_state as Record<string, unknown>).week = seasonType === "off" ? 0 : 19;
    // A played title game in Dynasty Disasters: Sweat91's roster wins the p 1 game.
    const dd = snap.leagues.find((l) => l.league.name.trim() === DYNASTY_DISASTERS);
    const sweat = dd?.rosters.find((r) => {
      const u = dd.users.find((x) => x.user_id === r.owner_id);
      return (u?.display_name as string | undefined)?.toLowerCase() === "sweat91";
    });
    if (dd && sweat) {
      const other = dd.rosters.find((r) => r.roster_id !== sweat.roster_id)!;
      dd.winners_bracket = [{ r: 3, m: 7, t1: sweat.roster_id, t2: other.roster_id, w: sweat.roster_id, l: other.roster_id, p: 1 }];
    }
    const restore = installSnapshotFetch(snap);
    try {
      const ns = snap.nfl_state as { season: string; week: number; season_type: string };
      const { leagues } = await buildBriefLeagues({ username: USERNAME, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval:offseason" });
      check(`${seasonType}: every league is built (${leagues.length} of ${snap.leagues.length})`, leagues.length === snap.leagues.length);
      check(`${seasonType}: every league has offseason facts`, leagues.every((l) => l.offseason != null), leagues.filter((l) => !l.offseason).map((l) => l.leagueName).join(", "));
      check(`${seasonType}: no league carries in-season week rows or waiver claims`, leagues.every((l) => l.week == null && (l.waivers ?? []).length === 0));

      const brief = composeOffseasonBrief({
        ownerName: "izzydabomb",
        sleeperUsername: USERNAME,
        leagues,
        appUrl: "https://www.dynastygeneral.app",
        unsubscribeUrl: "https://www.dynastygeneral.app/api/email/unsubscribe?u=test",
        mailingAddress: "123 Test St, Chicago, IL 60601",
      });
      const verdict = classifyLint(brief.lint);
      check(`${seasonType}: content lint has no BLOCK finding`, verdict.block.length === 0, verdict.block.join(", "));
      check(`${seasonType}: every league says what to do (a move or an honest hold)`, brief.reads.every((r) => r.move.trim().length > 20), brief.reads.filter((r) => r.move.trim().length <= 20).map((r) => r.leagueName).join(", "));
      check(`${seasonType}: every played league prints its final record and place`, brief.reads.every((r) => !r.offseason?.record || /^Finished \d+-\d+(-\d+)?, \d+(st|nd|rd|th) of \d+\./.test(r.result ?? "")));

      const ddRead = brief.reads.find((r) => r.leagueName === DYNASTY_DISASTERS);
      check(`${seasonType}: Dynasty Disasters read exists`, !!ddRead);
      if (ddRead) {
        check(`${seasonType}: Dynasty Disasters names who holds Isaiah's own 1st, 1.01 (the league drafts by max points, #786)`, /^Tight Cheeks Shop.* holds your own 2027 1st, 1\.01 by final max points\.$/.test(ddRead.ownPick ?? ""), ddRead.ownPick ?? "null");
        check(`${seasonType}: Dynasty Disasters lists the three 2027 1sts he holds`, /^Your 2027 1sts by final max points: .*from .*, .*from .*and .*from /.test(ddRead.picks ?? ""), ddRead.picks ?? "null");
        check(`${seasonType}: Dynasty Disasters names the champion`, /won the title\./.test(ddRead.result ?? ""), ddRead.result ?? "null");
        check(`${seasonType}: Dynasty Disasters prints a plan`, /^Your plan: /.test(ddRead.plan ?? ""), ddRead.plan ?? "null");
      }
      const resets = brief.reads.filter((r) => r.kindLabel === "Redraft" || r.kindLabel === "Best ball");
      check(`${seasonType}: redraft and best ball leagues exist in the snapshot`, resets.length > 0);
      check(`${seasonType}: redraft and best ball say no move is left (no invented advice)`, resets.every((r) => /no move left in this league\./.test(r.move) && r.plan == null && r.picks == null), resets.map((r) => r.move).join(" | "));
      const dynastyReads = brief.reads.filter((r) => r.kindLabel === "Dynasty" || r.kindLabel === "Keeper");
      check(`${seasonType}: dynasty and keeper leagues read "next season starts now": shop while trades are open, or no age reason to sell`, dynastyReads.every((r) => /^Next season starts now/.test(r.move) && (/while trades are open/.test(r.move) || /age gives you no reason to sell this offseason\.$/.test(r.move))), dynastyReads.map((r) => r.move).join(" | "));
      check(`${seasonType}: subject leads with picks, never "Brief"`, /^You hold \d+ first-round picks? in \d+ leagues?; the earliest projects 1\.\d\d/.test(brief.subject) && !/brief/i.test(brief.subject), brief.subject);
      check(`${seasonType}: every league link opens that league for this reader`, brief.reads.every((r) => brief.html.includes(`/leagues/${r.leagueId}?username=${USERNAME}`)));
      check(`${seasonType}: links carry src=email_brief`, /src=email_brief/.test(brief.html) && /src=email_brief/.test(brief.text));

      const out = process.env.OFFSEASON_OUT;
      if (out) {
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, `offseason-${seasonType}.html`), brief.html);
        writeFileSync(join(out, `offseason-${seasonType}.txt`), `Subject: ${brief.subject}\n\n${brief.text}`);
      }
    } finally {
      restore();
    }
  }

  console.log("\ncron");
  const route = readFileSync(join(__dirname, "../src/app/api/cron/weekly-brief/route.ts"), "utf8");
  check("weekly brief cron no longer exits outside the regular season", !/not_regular_season/.test(route) && /composeOffseasonBrief\(/.test(route));
  check("weekly brief cron reads the season before the send gate (notice and send agree on the template)", route.indexOf("getNflState()") > -1 && route.indexOf("getNflState()") < route.indexOf("readSendGate("));
  const gameDay = readFileSync(join(__dirname, "../src/app/api/cron/game-day/route.ts"), "utf8");
  check("Game Day exits before its send gate outside the regular season, with a log line", gameDay.indexOf("regular_season_only") > -1 && gameDay.indexOf("regular_season_only") < gameDay.indexOf("readSendGate("));

  // A forced skip: Sleeper's state endpoint fails, so the cron cannot tell the season.
  const errors: unknown[][] = [];
  const origError = console.error;
  const origFetch = globalThis.fetch;
  console.error = (...a: unknown[]) => { errors.push(a); };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (u.includes("/state/nfl")) return new Response("down", { status: 503 });
    throw new Error(`unexpected fetch in forced-skip test: ${u}`);
  }) as typeof fetch;
  try {
    delete process.env.CRON_SECRET;
    const { GET } = await import("../src/app/api/cron/weekly-brief/route");
    const res = await GET(new Request("https://www.dynastygeneral.app/api/cron/weekly-brief?dry=1"));
    check("a forced skip answers 503 (opens a cron incident)", res.status === 503, String(res.status));
  } catch (err) {
    check("a forced skip answers 503 (opens a cron incident)", false, err instanceof Error ? err.message : String(err));
  } finally {
    console.error = origError;
    globalThis.fetch = origFetch;
  }
  check("a forced skip logs [cron:weekly-brief:skipped]", errors.some((a) => a[0] === "[cron:weekly-brief:skipped]"), JSON.stringify(errors.map((a) => a[0])));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
