/**
 * The welcome email is a first read worth opening (Isaiah 2026-12-18 on the
 * [Preview] welcome: "I'm supposed to reply to the email like it's a prompt?
 * Seemed thin and possibly a duplicate?").
 *
 * Goal: a new signup's first email helps him win the decision in front of
 * him this week, then pulls him into the app. Three failures, one class
 * each, checked on the committed real-league snapshots (a regular-season
 * week and a playoff week), every league, and every league alone:
 *   1. Thin: the email named no decision while /home and the Game Day email
 *      had lineup changes for the same teams. Each team's lineup call from
 *      the shared desk (loadLineupDesk) now sits under its tile, and no team
 *      with a change is hidden under "and N more".
 *   2. Prompt: the close asked him to "Reply fix or ride". The close is the
 *      founder line (FOUNDER_REPLY); the action is the buttons.
 *   3. Repeat: the close restated a room rank the tile printed. No room rank
 *      ("9th of 10") prints twice in one league's block, and the close names
 *      no league and no rank.
 * The rendered check at 390px and 1280px is scripts/check-welcome-render.ts.
 *
 *   npx tsx --tsconfig tsconfig.json evals/welcome-first-read.test.ts
 */
import { loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { FOUNDER_REPLY, SOFT_ASK_BANNED } from "../src/lib/voice/reply-ask";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

async function main() {
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWelcomeFromLeagues } = await import("../src/lib/email/welcome-send");
  const { loadLineupDesk } = await import("../src/lib/decisions/week-decisions");
  const { weekCalls } = await import("../src/lib/email/welcome-brief");

  for (const [label, snap] of [
    ["regular season (week 14 pin)", loadRegularSeasonSnapshot()],
    ["playoff week (latest capture)", loadRealLeagueSnapshot("izzydabomb", { allowStale: true })],
  ] as const) {
    console.log(label);
    installSnapshotFetch(snap);
    const quiet = { warn: console.warn, error: console.error, info: console.info };
    console.warn = () => {};
    console.error = () => {};
    console.info = () => {};
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    const [built, desk] = await Promise.all([
      buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true }),
      loadLineupDesk({ username: snap.user.username, season: ns.season, week: ns.week, logTag: "eval:lineups", now }),
    ]);
    Object.assign(console, quiet);
    const compose = (leagues: typeof built.leagues) =>
      composeWelcomeFromLeagues({
        username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues, lineups: desk,
        resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now,
      });

    check("the lineup desk read on the snapshot", !!desk && desk.rows.length > 0, String(desk?.rows.length));
    const w = compose(built.leagues);
    const calls = weekCalls(desk);

    // 1. Thin: every lineup change is in the email, under its own team.
    for (const r of desk?.rows ?? []) {
      check(`${r.leagueName.trim()}: its ${r.verb === "Fix" ? "change" : "check"} prints under its tile`, w.text.includes(r.verdict), r.verdict);
    }
    if ((desk?.count ?? 0) > 0) {
      check("the headline leads with the number of lineup changes", w.text.includes(`${desk!.count} lineup change${desk!.count === 1 ? "" : "s"} to make this week`));
      check("the subject leads with the number and names the first move", /^\d+ lineup changes? this week\. First: /.test(w.subject), w.subject);
      check("the hero button names the changes and opens them (OR31)", desk!.count === 1 ? w.html.includes(">Open this lineup<") && /\/lineup\//.test(w.html) : w.html.includes(`>See your ${desk!.count} lineup changes<`));
      for (const r of desk!.rows.filter((x) => x.verb === "Fix")) {
        const why = desk!.whys?.[r.leagueId] ?? [];
        check(`${r.leagueName.trim()}: the change prints with its reason (OR2)`, why.length > 0 && why.every((y) => w.text.includes(y)), why.join(" | "));
      }
    }

    // 2. Prompt: no reply ask, the founder line instead.
    check("closes on the founder line", w.text.includes(FOUNDER_REPLY));
    check("no reply prompt or soft ask anywhere", !SOFT_ASK_BANNED.some((b) => w.text.toLowerCase().includes(b)));

    // 3. Repeat: a room rank prints once per league block; the close names no league or rank.
    const blocks = w.text.split("\nYOUR TEAMS")[1]?.split(/\n(?=\S)/) ?? [];
    for (const b of blocks) {
      const ranks = b.match(/\b\d+(st|nd|rd|th) of \d+\b/g) ?? [];
      const dup = ranks.find((x, i) => ranks.indexOf(x) !== i);
      check(`${b.split("\n")[0].slice(0, 40)}: no room rank printed twice`, !dup, dup);
    }
    const close = w.text.slice(w.text.indexOf(FOUNDER_REPLY), w.text.indexOf("Isaiah, founder"));
    check("the close repeats no league and no rank", !/\b\d+(st|nd|rd|th) of \d+\b/.test(close) && !built.leagues.some((l) => close.includes(l.leagueName.trim())), close);
    check("lint clean", w.lint.length === 0, w.lint.join(" | "));

    // Every league alone (a one-league signup is the common ad case).
    for (const l of built.leagues) {
      const one = compose([l]);
      const c = calls.get(l.leagueId);
      check(`${l.leagueName.trim()} alone: its lineup call prints${c ? "" : " (none this week)"}, no reply prompt`, (!c || one.text.includes(c.verdict)) && one.text.includes(FOUNDER_REPLY) && !SOFT_ASK_BANNED.some((b) => one.text.toLowerCase().includes(b)), c?.verdict);
    }

    // Without the desk (outside the regular season, or a failed read) the email still sends.
    const none = composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
      unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: built.leagues, lineups: null,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now,
    });
    check("no desk: still a clean email that opens on where the teams stand", none.lint.length === 0 && /Where your \d+ teams stand/.test(none.text) && !none.text.includes("This week ·"));
    // The headline is never restated as the first sentence (design-qa on #832, OR6), alone or together.
    for (const e of [w, none, ...built.leagues.map((l) => compose([l]))]) {
      const lines = e.text.split("\n");
      const hi = lines.findIndex((x) => /^(Where your|No lineup changes|\d+ lineup change)/.test(x));
      check(`headline "${lines[hi]}" is not restated in the next line`, hi >= 0 && !lines[hi + 1]?.startsWith(lines[hi].split(" ").slice(0, 3).join(" ")), lines[hi + 1]);
      check("the intro never calls a bye or consolation a playoff game", !/this week's playoff games?\b/.test(e.text));
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
