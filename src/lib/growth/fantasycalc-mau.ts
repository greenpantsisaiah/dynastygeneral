/**
 * FantasyCalc monthly-active-user line (#583).
 *
 * FantasyCalc's terms (effective 2026-10-10) allow free use of its values
 * under 1,000 monthly active users; at 1,000 we need written permission
 * (decision record #360, #369: move off FantasyCalc before then). This
 * counts real accounts active in the last 30 Central days from the
 * activity sets (`recordActiveUser`), team and test accounts excluded,
 * and alarms at half the limit so the swap starts with weeks to spare.
 *
 * Counts only: no email, id or username leaves this module.
 */
export const FANTASYCALC_MAU_LIMIT = 1000;
/** Log `[fantasycalc:mau]` (opens an incident) from this count up. */
export const FANTASYCALC_MAU_ALERT_AT = 500;
export const MAU_DAYS = 30;
/** First Central day the activity sets were written (#451, 2026-12-05). */
export const ACTIVE_TRACKING_SINCE = "2026-12-05";

export type MauRead = {
  /** Real accounts active in the window; null when the sets could not be read. */
  count: number | null;
  /** First day counted (later than the window start when tracking began inside it). */
  from: string;
  /** True when tracking began inside the 30-day window. */
  partial: boolean;
  alert: boolean;
};

/**
 * `days` are the window's Central day labels, oldest first. A member counts
 * only when it is a real account id (`realIds`, internal accounts removed).
 */
export function countMau(args: {
  activeByDay: Map<string, string[]> | null;
  days: string[];
  realIds: Set<string>;
}): MauRead {
  const first = args.days[0] ?? ACTIVE_TRACKING_SINCE;
  const partial = first < ACTIVE_TRACKING_SINCE;
  const from = partial ? ACTIVE_TRACKING_SINCE : first;
  if (!args.activeByDay) return { count: null, from, partial, alert: false };
  const seen = new Set<string>();
  for (const d of args.days) for (const id of args.activeByDay.get(d) ?? []) if (args.realIds.has(id)) seen.add(id);
  return { count: seen.size, from, partial, alert: seen.size >= FANTASYCALC_MAU_ALERT_AT };
}

const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The report line. */
export function mauLine(m: MauRead): string {
  const limit = FANTASYCALC_MAU_LIMIT.toLocaleString("en-US");
  if (m.count == null) return `**Monthly active users (${MAU_DAYS} days):** not read today (activity sets unavailable), against the ${limit} FantasyCalc limit.`;
  const since = m.partial ? `, counted since ${dayLabel(m.from)} when tracking started` : "";
  const alarm = m.alert ? ` Past the ${FANTASYCALC_MAU_ALERT_AT} alarm: start the move off FantasyCalc (#360).` : "";
  return `**Monthly active users (${MAU_DAYS} days):** ${m.count.toLocaleString("en-US")} of ${limit} FantasyCalc limit${since}.${alarm}`;
}

const alerted = new Set<string>();

/** Log `[fantasycalc:mau]` once per UTC day at or past the alarm. Returns true when it logged. */
export function alertMau(m: MauRead, nowMs: number, log: (tag: string, msg: string) => void = console.error): boolean {
  if (!m.alert || m.count == null) return false;
  const day = new Date(nowMs).toISOString().slice(0, 10);
  if (alerted.has(day)) return false;
  alerted.add(day);
  log("[fantasycalc:mau]", `${m.count} monthly active accounts of the ${FANTASYCALC_MAU_LIMIT} FantasyCalc free-use limit (alarm at ${FANTASYCALC_MAU_ALERT_AT})`);
  return true;
}
