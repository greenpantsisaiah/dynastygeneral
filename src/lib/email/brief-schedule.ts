/**
 * When the weekly brief goes out. Mirrors the earliest hour of the
 * `/api/cron/weekly-brief` schedule in vercel.json ("0 13-21 * * 2": Tuesday
 * from 13:00 UTC, 7 AM CT); evals/decision-home.test.tsx fails if the two drift.
 */
export const BRIEF_CRON = { weekdayUtc: 2, hourUtc: 13 } as const;

/** The next brief send at or after `now`. */
export function nextBriefSend(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), BRIEF_CRON.hourUtc));
  let add = (BRIEF_CRON.weekdayUtc - d.getUTCDay() + 7) % 7;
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
