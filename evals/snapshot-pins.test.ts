/**
 * The real-league fixtures come in two kinds (incident #724, Dec 15 2026):
 *   - the live snapshot (evals/fixtures/real-leagues), refreshed every week,
 *     for checks of the current phase of the season;
 *   - the regular-season pin (REGULAR_SEASON_PIN), the last capture before
 *     the fantasy playoffs, for checks of regular-season behavior and for
 *     checks that name a player, record or plan.
 * The Dec 15 refresh moved the live snapshot into the playoffs and failed 27
 * suites: some had nothing left to exercise (no keep-or-sell card, no season
 * sim, no open trade window), the rest pinned last week's records. This file
 * keeps the pin usable and keeps "update on each refresh" literals out.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/snapshot-pins.test.ts
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRegularSeasonSnapshot, loadPlayoffWeekSnapshot, PLAYOFF_WEEK_PIN, REGULAR_SEASON_PIN, isStale } from "./fixtures/real-leagues/load";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) passed++;
  else failed++;
  console.log(`  ${cond ? "✓" : "✗"} ${name}${!cond && detail ? ` (${detail})` : ""}`);
}

const pin = loadRegularSeasonSnapshot();
const ns = pin.nfl_state as { week: number; season_type: string };
check("the pin is a regular-season capture", ns.season_type === "regular");
check("the pin names its own Sleeper weeks file", pin.sleeper_weeks_file === REGULAR_SEASON_PIN.weeksFile);
const before = pin.leagues.filter((l) => Number((l.league.settings as Record<string, unknown> | undefined)?.playoff_week_start ?? 0) > ns.week);
check("every league in the pin is still in its regular season", before.length === pin.leagues.length, `${before.length} of ${pin.leagues.length}`);
const open = pin.leagues.filter((l) => Number((l.league.settings as Record<string, unknown> | undefined)?.trade_deadline ?? 0) >= ns.week);
check("at least one league in the pin has trades open (keep-or-sell and trade cards have something to exercise)", open.length > 0);
check("the pin is exempt from the 8-day rule only through its own loader (the live loader still refuses it)", isStale(pin.captured_at, Date.parse(pin.captured_at) + 9 * 86_400_000));

// The playoff-week pin (incident #854): the Dec 15 week-15 capture the waiver hold and hurt-starter cases name.
const po = loadPlayoffWeekSnapshot();
const poWeek = Number((po.nfl_state as { week?: number }).week ?? 0);
check("the playoff-week pin names its own Sleeper weeks file", po.sleeper_weeks_file === PLAYOFF_WEEK_PIN.weeksFile);
check("the playoff-week pin has a league in its playoffs", po.leagues.some((l) => {
  const start = Number((l.league.settings as Record<string, unknown> | undefined)?.playoff_week_start ?? 0);
  return start > 0 && start <= poWeek;
}));
check("the playoff-week pin is a different capture from the regular-season pin", po.captured_at !== pin.captured_at);

// No eval pins a live-snapshot fact with a promise to edit it every refresh: such a check reads the pin instead.
const dir = __dirname;
const offenders = readdirSync(dir)
  .filter((f) => /\.test\.tsx?$/.test(f) && f !== "snapshot-pins.test.ts")
  .filter((f) => /update (it |them )?on each refresh/i.test(readFileSync(join(dir, f), "utf8")));
check('no eval says "update on each refresh" (read the regular-season pin instead)', offenders.length === 0, offenders.join(", "));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
