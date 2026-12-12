/**
 * When to trade by, as a day and time (desk1 review, 2026-11-26: "Deadline:
 * Week 12" made the reader do date math). Sleeper's trade_deadline names the
 * LAST week trades are allowed, not a moment; trades stay open through that
 * week (`tradeWindow` closes once the NFL week is past it). Evidence: in
 * Dynasty Disasters (deadline week 14) Isaiah's Stroud trade went through
 * Fri Dec 11, 2026, after week 14's Thursday game (#620).
 *
 * The brief prints the SAFE time inside that week: noon CT on its last game
 * day, before the Monday night game (Sunday's games in week 18, which has no
 * Monday game, so Sat). Sleeper does not document whether the lock is at the
 * last kickoff or when the week processes, so the earlier honest moment.
 *
 * Before #620 this printed the deadline week's FIRST kickoff (Thu 7:15 PM
 * CT), a full weekend before the real lock: from Thursday night to Monday of
 * every deadline week, pages showed a past "trades close" time beside an open
 * window and told sellers their last chance was over.
 */

const DAY_MS = 86_400_000;

export interface TradeBy {
  week: number;
  /** "Thu Dec 3, 7:15 PM CT" */
  label: string;
  /** Midnight UTC of the kickoff day, for sorting and tests. */
  day: Date;
  /** The kickoff moment as an ISO time (Central time; noon CT when only the day is known). */
  iso: string;
}

/** Central time offset in hours for a date (CDT -5 from the second Sunday of March to the first Sunday of November, else CST -6). */
export function ctOffset(d: Date): number {
  const y = d.getUTCFullYear();
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(y, month, 1));
    return Date.UTC(y, month, 1 + ((7 - first.getUTCDay()) % 7) + 7 * (n - 1));
  };
  const t = d.getTime();
  return t >= nthSunday(2, 2) && t < nthSunday(10, 1) ? -5 : -6;
}
function isoAt(day: Date, hour: number, minute: number): string {
  const off = ctOffset(day);
  return new Date(day.getTime() + ((hour - off) * 60 + minute) * 60_000).toISOString();
}

export function tradeBy(deadlineWeek: number | null, seasonStartDate: string | null | undefined): TradeBy | null {
  if (deadlineWeek == null || !seasonStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(seasonStartDate)) return null;
  const thu = nflWeekThursday(deadlineWeek, seasonStartDate);
  if (!thu) return null;
  const fmt = (d: Date, wd: string) =>
    `${wd} ${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(d)}`;
  if (deadlineWeek >= 18) {
    const sat = new Date(thu.getTime() + 2 * DAY_MS);
    return { week: deadlineWeek, label: fmt(sat, "Sat"), day: sat, iso: isoAt(sat, 12, 0) };
  }
  const mon = new Date(thu.getTime() + 4 * DAY_MS);
  return { week: deadlineWeek, label: `${fmt(mon, "Mon")}, 12:00 PM CT`, day: mon, iso: isoAt(mon, 12, 0) };
}

/**
 * THE trade-by clock at a moment: `tradeBy` plus whether its safe time is
 * already behind `now`. Every surface that prints a trade-by reads this, so a
 * page rendered on the deadline week's last game day, after noon, never
 * prints that time in the future tense. Sleeper's week still reads the
 * deadline week until it processes, so `tradeWindow` stays open for those
 * hours; only the safe time has passed. `passed` is false when `now` is
 * unknown.
 */
export function tradeByAt(
  deadlineWeek: number | null,
  seasonStartDate: string | null | undefined,
  now: Date | null | undefined,
): (TradeBy & { passed: boolean }) | null {
  const by = tradeBy(deadlineWeek, seasonStartDate);
  if (!by) return null;
  return { ...by, passed: !!now && Date.parse(by.iso) <= now.getTime() };
}

/**
 * The Thursday that opens NFL week N (Sleeper's season_start_date is the
 * Wednesday before week 1). Null when the start date is missing or malformed.
 */
export function nflWeekThursday(week: number, seasonStartDate: string | null | undefined): Date | null {
  if (!seasonStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(seasonStartDate)) return null;
  const start = new Date(`${seasonStartDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return null;
  let firstThu = start.getTime();
  while (new Date(firstThu).getUTCDay() !== 4) firstThu += DAY_MS;
  return new Date(firstThu + (week - 1) * 7 * DAY_MS);
}

/** "Mon Jan 4": the last NFL game day of a week (Monday night; week 18 has no Monday game, so Sunday). */
export function nflWeekLastGameDay(week: number, seasonStartDate: string | null | undefined): { label: string; day: Date } | null {
  const thu = nflWeekThursday(week, seasonStartDate);
  if (!thu) return null;
  const offset = week >= 18 ? 3 : 4;
  const day = new Date(thu.getTime() + offset * DAY_MS);
  const wd = week >= 18 ? "Sun" : "Mon";
  return { day, label: `${wd} ${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(day)}` };
}
