/**
 * Inactives checks by their own clock (#695, design-qa on #691, Europa week 14): a Monday 5:45 PM check
 * ("If Jakobi Meyers is ruled out: Europa, start Brian Thomas Jr.") was counted in "one Sun 10:30 AM
 * inactives check for 3", sat in the Sunday calendar event, and ended "Thomas Jr.." with two periods.
 *
 * On the pinned playoff-week capture (izzydabomb, Dec 15 week 15, the Saturday send), plus one late-game check added to a real
 * league's roster shape (the same snapshot has no Monday starter this week):
 *   1. every check group has its own header, its own table rows and its own calendar event (the event's
 *      start is that group's clock, its notes list only that group's rows);
 *   2. the hero counts each clock on its own ("Sun 10:30 AM for 2 game-time calls, Mon 5:45 PM for 1");
 *   3. no visible text, calendar note or subject holds ".." and "Jr." / "Sr." / initials end a sentence once.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-check-clocks.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}
const z = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

async function main() {
  // The Dec 15 week-15 Saturday send (#854): the check-grouping cases need a real game-time call to copy,
  // and a live refresh may have none (Dec 19: none from this seat).
  const snap = loadPlayoffWeekSnapshot();
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const log = console.error;
  console.error = () => {};
  try {
    const { endSentence, tidy, pendingChecks } = await import("../src/lib/email/game-day/panel");
    const { checkGroups, calendarHref, ifOutRows } = await import("../src/lib/email/game-day/moves");
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail, heroSubline } = await import("../src/lib/email/game-day/email");

    check("endSentence: Jr. keeps one period", endSentence("start Brian Thomas Jr.") === "start Brian Thomas Jr.");
    check("endSentence: Sr. and initials keep one period", endSentence("start Ken Walker Sr.") === "start Ken Walker Sr." && endSentence("start D.J. Moore.") === "start D.J. Moore.");
    check("endSentence: a plain name gets a period", endSentence("start Mason") === "start Mason.");
    check("tidy: collapses a doubled period after a name", tidy("start Brian Thomas Jr..") === "start Brian Thomas Jr.");

    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date(snap.captured_at);
    while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
    now.setUTCHours(16, 0, 0, 0);
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "check-clocks" });
    if ("error" in res) throw new Error(res.error);
    const real = res.panel;

    // The real panel, then the same panel with Europa's Monday check (Meyers out, Brian Thomas Jr. in).
    const base = pendingChecks(real);
    check("the snapshot holds at least one real inactives check", base.length > 0, base.length);
    const seed = real.leagues.flatMap((l) => l.fixes.map((f) => ({ l, f }))).find(({ f }) => f.kind === "game_time" && f.starter && f.replacement && f.inactives && !f.startFallback && !f.earlyCall);
    if (!seed) throw new Error("no game_time fix to copy");
    const mon = new Date(seed.f.inactives!.at.getTime() + 31 * 3600_000);
    const lateFix = {
      ...seed.f,
      starter: { ...seed.f.starter!, name: "Jakobi Meyers" },
      replacement: { ...seed.f.replacement!, name: "Brian Thomas Jr.", kickoff: seed.f.replacement!.kickoff ? { ...seed.f.replacement!.kickoff, at: new Date(mon.getTime() + 3600_000) } : seed.f.replacement!.kickoff },
      inactives: { at: mon, label: "Mon 5:45 PM" },
      lock: new Date(mon.getTime() + 3600_000),
    };
    const withLate = { ...real, leagues: real.leagues.map((l) => (l === seed.l ? { ...l, fixes: [...l.fixes, lateFix] } : l)) };

    for (const [label, panel] of [["real", real], ["with a Monday check", withLate]] as const) {
      const checks = pendingChecks(panel);
      const groups = checkGroups(checks);
      const email = composeGameDayEmail({
        ownerName: "izzy", panel, appUrl: "https://www.dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
        unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true,
      });
      const lines = email.text.split("\n");
      check(`${label}: one group per distinct clock`, groups.length === new Set(checks.map((c) => c.by)).size && groups.every((g) => g.checks.every((c) => c.by === g.by)), groups.map((g) => g.by));
      check(`${label}: groups run earliest first`, groups.every((g, i) => i === 0 || groups[i - 1].at <= g.at));
      for (const g of groups) {
        const hdr = lines.findIndex((x) => x.includes(`Inactives check, ${g.by} CT`));
        check(`${label}: the text has a header for ${g.by}`, hdr >= 0);
        const next = lines.slice(hdr + 1).findIndex((x) => /^\s{2}\S/.test(x));
        const block = lines.slice(hdr + 1, next < 0 ? undefined : hdr + 1 + next);
        const rows = ifOutRows(g.checks);
        check(`${label}: ${g.by}'s block lists exactly its ${rows.length} rows`, block.filter((x) => /is ruled out:/.test(x)).length === rows.length && rows.every((r) => block.some((x) => x.includes(`If ${r.starter} is ruled out`))), block);
        const cal = calendarHref(g.checks, panel.week)!;
        const q = new URL(cal).searchParams;
        check(`${label}: ${g.by}'s calendar event starts at that clock`, q.get("dates")!.startsWith(z(g.at)), q.get("dates"));
        check(`${label}: ${g.by}'s calendar notes hold only its rows`, rows.every((r) => q.get("details")!.includes(`If ${r.starter} is ruled out`)) && (q.get("details")!.match(/is ruled out/g) ?? []).length === rows.length, q.get("details"));
        check(`${label}: the text links ${g.by}'s own event`, block.some((x) => x.includes(cal)));
        check(`${label}: the html has ${g.by}'s own calendar button`, email.html.includes(`Add ${g.by} check to Google Calendar`));
      }
      const eventCount = lines.filter((x) => /Add the .* check to Google Calendar/.test(x)).length;
      check(`${label}: one calendar event per clock`, eventCount === groups.length, { eventCount, groups: groups.length });
      const sub = heroSubline({ panel, lineupHref: () => "", appUrl: "https://www.dynastygeneral.app" });
      for (const g of groups) check(`${label}: the hero names ${g.by} with its own count`, groups.length === 1 ? sub.includes(g.by) && sub.includes(`${g.rows.length} game-time call`) : sub.includes(`${g.by} for ${g.rows.length} game-time call`), sub);
      const visible = [email.subject, email.text, email.html.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/g, " ")].join("\n");
      const noUrls = visible.replace(/https?:\S+/g, "");
      check(`${label}: no doubled period in any visible text`, !/[^.\s]\.\.(?!\.)/.test(noUrls), noUrls.match(/.{30}[^.\s]\.\.(?!\.).{10}/)?.[0]);
      check(`${label}: no doubled period in a calendar note`, groups.every((g) => !new URL(calendarHref(g.checks, panel.week)!).searchParams.get("details")!.includes("..")));
    }
    const lateText = composeGameDayEmail({ ownerName: "izzy", panel: withLate, appUrl: "https://www.dynastygeneral.app", username: "izzydabomb", unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true, userNames: res.userNames }).text;
    check("the Monday check ends 'Brian Thomas Jr.' with one period", /start Brian Thomas Jr\.(\s|$)/.test(lateText) && !lateText.includes("Jr.."));
    check("the Monday check is not under the Sunday header", !/Sun 10:30 AM CT[^\n]*\n(?:    [^\n]*\n)*?    If Jakobi Meyers/.test(lateText));
  } finally {
    console.error = log;
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
