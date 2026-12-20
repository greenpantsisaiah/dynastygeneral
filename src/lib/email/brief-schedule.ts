/**
 * When the weekly brief goes out. Mirrors the earliest hour of the
 * `/api/cron/weekly-brief` schedule in vercel.json ("0 13-21 * * 2": Tuesday
 * from 13:00 UTC, 7 AM CT); evals/decision-home.test.tsx fails if the two drift.
 */
export const BRIEF_CRON = { weekdayUtc: 2, hourUtc: 13 } as const;

/** The next brief send at or after `now`. */
export function nextBriefSend(now: Date): Date {
  return nextWeeklySend(BRIEF_CRON, now);
}

/**
 * When the game-day email goes out: the earliest hour of the
 * `/api/cron/game-day` schedule in vercel.json ("0 16,17 * * 6": Saturday
 * 16:00 UTC, 10 AM CT). Isaiah, 2026-12-05: "Saturday's totally when I'm
 * thinking about this. Sunday at 10am is too late." The Sunday inactives
 * check stays inside the email as the if-out table.
 */
export const GAME_DAY_CRON = { weekdayUtc: 6, hourUtc: 16 } as const;

/** "Saturday": the game-day send day, for copy (never a hardcoded weekday). */
export const GAME_DAY_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][GAME_DAY_CRON.weekdayUtc];

/**
 * True from this week's game-day send until the next brief: the email that sets this week's lineups has
 * already gone, so copy must not point to it as still coming (#918: Sunday's league page said "Saturday's
 * game-day email sets your lineup"). The window is "the next game-day send comes after the next brief".
 */
export function gameDayEmailSent(now: Date): boolean {
  return nextWeeklySend(GAME_DAY_CRON, now).getTime() > nextBriefSend(now).getTime();
}

/** The next send at or after `now` for a weekly cron slot. */
export function nextWeeklySend(slot: { weekdayUtc: number; hourUtc: number }, now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), slot.hourUtc));
  let add = (slot.weekdayUtc - d.getUTCDay() + 7) % 7;
  if (add === 0 && d.getTime() <= now.getTime()) add = 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d;
}

/** "Tue Dec 1" in Central time: the day the next brief reprices a league. */
export function nextBriefDayLabel(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" }).formatToParts(nextBriefSend(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("month")} ${get("day")}`;
}

/** "Dec 6" in Central time: the day of the next game-day email (look-back empty state). */
export function nextGameDayLabel(now: Date): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" }).format(nextWeeklySend(GAME_DAY_CRON, now));
}
