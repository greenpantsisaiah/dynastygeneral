/**
 * Incident #629 (2026-12-12 16:00 UTC, Saturday Game Day): one email logged
 * `[email:lint-warn] ["contains exclamation point"]`. Game Day prints each
 * opponent as "Team (handle)" and the user's own team by its team name
 * (`teamLabel` / `myTeamName`), but `loadLineupPanel` exempted only league
 * names, handles and player names from the copy rules. A Sleeper team name
 * with a "!" (or "push", "EV", ...) tripped the lint on words we never wrote.
 *
 * Guard for the class, on the real-league snapshot: give every manager in
 * every league a team name carrying a banned token, replay the Saturday send,
 * and require (1) the email really prints those names and (2) the send lint
 * reports none of them. The weekly brief had the same miss and was fixed in
 * #548; this locks Game Day to the same one name list (`leagueUserNames`).
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); }
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  // Every manager gets a team name a real league could hold: a "!" and the word "Push".
  for (const lg of snap.leagues) {
    for (const u of lg.users as Array<{ display_name?: string; metadata?: Record<string, unknown> | null }>) {
      u.metadata = { ...(u.metadata ?? {}), team_name: `Push ${u.display_name ?? "Team"}!` };
    }
  }
  const ns = snap.nfl_state as { season: string; week: number };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { readFileSync } = await import("node:fs");
    const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
    const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
    const { leagueUserNames } = await import("../src/lib/email/trade-desk/lint");

    check("leagueUserNames carries a handle and its team name", (() => {
      const n = leagueUserNames([{ display_name: "KnewJack", metadata: { team_name: " Mud Crabs! " } }, { display_name: null, metadata: null }]);
      return n.includes("KnewJack") && n.includes("Mud Crabs!") && n.length === 2;
    })());

    const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
    const now = new Date(snap.captured_at);
    while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
    now.setUTCHours(16, 0, 0, 0);
    const res = await loadLineupPanel({ username: "izzydabomb", season: ns.season, week: ns.week, now, schedule, logTag: "team-names" });
    if ("error" in res) throw new Error(res.error);
    check("the snapshot replays at least one league", res.panel.leagues.length > 0);

    const email = composeGameDayEmail({
      ownerName: "izzy", panel: res.panel, appUrl: "https://dynastygeneral.app", username: "izzydabomb", userNames: res.userNames,
      unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now,
    });
    check("the email prints a manager's team name (the case is real)", /Push [^<\n]*!/.test(email.text), email.text.slice(0, 400));
    check("the lint does not flag a '!' inside a team name", !email.lint.includes("contains exclamation point"), email.lint);
    check("the lint does not flag 'push' inside a team name", !email.lint.some((l) => l.includes("push")), email.lint);
    check("the send lint is clean", email.lint.length === 0, email.lint);
  } finally {
    restore();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
