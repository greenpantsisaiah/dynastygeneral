/**
 * The email lint's name exemption covers the name and nothing else (#632).
 *
 * `withoutNames` blanks user-supplied names (handles, team names, league names) before the copy
 * rules run. It used to blank them as raw substrings, so a team called "EV" hid every "EV" in the
 * email, our own included, and a team called "Go" blanked the "go" inside "good". Now a name is
 * blanked only as a whole word, and a name that is nothing but a banned word ("EV", "Push") only
 * where a renderer prints a name ("EV (handle)", "(EV)", "EV's", "vs EV").
 *
 * Real data: the izzydabomb snapshot's league members, with one opponent's team renamed "EV" and
 * one "Go", rendered through the Game Day email (the lint every send runs).
 *
 *   npx tsx --tsconfig tsconfig.json evals/email-lint-name-boundary.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { bannedCopy, leagueUserNames, withoutNames, exemptNames } from "../src/lib/email/trade-desk/lint";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

async function main() {
  const snap = loadPlayoffWeekSnapshot();
  console.log("1. Names on the real snapshot, two of them renamed EV and Go");
  const users = snap.leagues.flatMap((l) => l.users as Array<{ display_name?: string; metadata?: Record<string, unknown> }>);
  const [a, b] = users.filter((u) => u.display_name && u.display_name !== snap.user.display_name);
  a.metadata = { ...(a.metadata ?? {}), team_name: "EV" };
  b.metadata = { ...(b.metadata ?? {}), team_name: "Go" };
  const names = leagueUserNames(users);
  check("the renamed teams are in the exemption list", names.includes("EV") && names.includes("Go"));

  const label = `EV (${a.display_name})`;
  check("a team named EV, printed as its label, passes", bannedCopy([`Trade with ${label} by Tue.`], names).length === 0, bannedCopy([`Trade with ${label} by Tue.`], names));
  check("...as (EV), EV's and vs EV, passes", bannedCopy(["Your rival (EV) holds the 1st. EV's RB room is 2nd. You play vs EV."], names).length === 0);
  check("a planted bare EV in our own copy still fails, with the EV team in the league", bannedCopy([`Trade with ${label} by Tue. That is +3 EV for you.`], names).includes('contains bare "EV"'));
  check("a planted 'push' still fails next to a team called Push", bannedCopy(["Trade with Push (jo) now. Time to push."], [...names, "Push"]).includes('contains the word "push"'));
  check("a team called Go blanks Go, not the 'go' in 'good'", withoutNames("Go (x) has a good week.", exemptNames(names)).includes("good"));
  check("a longer name containing a banned word is blanked whole", bannedCopy(["Trade with EV Kings (x) by Tue."], [...names, "EV Kings"]).length === 0);
  check("a name with a ! still passes (incident #629)", bannedCopy(["Beat Let's Go! (x) by 12 points."], [...names, "Let's Go!"]).length === 0);

  console.log("\n2. Through the Game Day email lint (every send)");
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const quiet = { error: console.error, warn: console.warn };
  try {
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date("2026-12-19T16:00:00Z");
    console.error = () => {};
    console.warn = () => {};
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "lint-names" }).finally(() => Object.assign(console, quiet));
    if ("error" in res) throw new Error(res.error);
    const compose = (panel: typeof res.panel, userNames: string[]) =>
      composeGameDayEmail({ ownerName: "izzy", panel, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, preview: true }) as { lint: string[] };
    const clean = compose(res.panel, [...res.userNames, "EV", "Go"]);
    check("the real email with teams named EV and Go in the exemption passes", clean.lint.length === 0, clean.lint);
    const l0 = res.panel.leagues[0];
    const planted = { ...res.panel, leagues: [{ ...l0, leagueName: `${l0.leagueName} EV bank` }, ...res.panel.leagues.slice(1)] };
    const dirty = compose(planted as never, [...res.userNames, "EV", "Go"]);
    check("a planted EV in our copy fails the email lint even with a team named EV", dirty.lint.some((x) => /bare "EV"/.test(x)), dirty.lint);
  } finally {
    restore?.();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
