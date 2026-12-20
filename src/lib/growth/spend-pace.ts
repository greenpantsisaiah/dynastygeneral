/**
 * Spend pace per approved item (issue #703).
 *
 * The one table of approved spend caps, and the pure model that turns each
 * item's month-to-date spend into a pace to month end. The daily growth
 * report prints one line per item; an item whose pace reaches
 * PACE_ALERT_SHARE of its cap logs `[spend:pace]` (opens an incident).
 *
 * Bug class: Dec 4 to 11 the Coach eval workflow spent about $310 against
 * an approved $80 a month. Spend was checked weekly from a hand-kept ledger
 * while three things spend daily; Isaiah found it on his card first.
 *
 * Rule: a source that cannot be read prints "not read", never $0.
 */

/** Monthly ceiling across every item (Isaiah 2026-12-14, raised from $500). */
export const MONTHLY_CEILING_USD = 700;

/** Pace at or above this share of a cap logs `[spend:pace]`. */
export const PACE_ALERT_SHARE = 0.8;

export type SpendPeriod = "day" | "week" | "month";

export type SpendCap = {
  id: SpendItemId;
  label: string;
  /** Approved amount per period, USD. */
  cap_usd: number;
  period: SpendPeriod;
  /** When and where the cap was approved. */
  approved: string;
};

export type SpendItemId = "meta_ads" | "anthropic_prod" | "anthropic_ci" | "mako";

/**
 * Every approved spend item and its cap. Change a cap here and nowhere else.
 * `anthropic_prod` reads ANTHROPIC_DAILY_USD_CAP at call time (see spendCaps).
 */
export const SPEND_CAPS: SpendCap[] = [
  { id: "meta_ads", label: "Meta ads", cap_usd: 60, period: "week", approved: "decision card 2026-12-14" },
  { id: "anthropic_prod", label: "Anthropic API, production", cap_usd: 30, period: "day", approved: "ANTHROPIC_DAILY_USD_CAP, Isaiah 2026-12-15" },
  { id: "anthropic_ci", label: "Anthropic API, CI", cap_usd: 0, period: "month", approved: "key removed from CI 2026-12-11 (#595)" },
  { id: "mako", label: "Mako", cap_usd: 0, period: "month", approved: "no paid plan approved" },
];

/** The caps with the production Anthropic cap read from the env it is enforced by. */
export function spendCaps(env: Record<string, string | undefined> = process.env): SpendCap[] {
  const raw = Number.parseFloat(env.ANTHROPIC_DAILY_USD_CAP ?? "");
  return SPEND_CAPS.map((c) => (c.id === "anthropic_prod" && Number.isFinite(raw) && raw > 0 ? { ...c, cap_usd: raw } : c));
}

/** One item's month-to-date read. `usd: null` = the source could not be read. */
export type SpendRead = {
  id: SpendItemId;
  usd: number | null;
  /** When the counter started, if after the month start (a partial month). */
  since_ms?: number | null;
  /** Why it could not be read, printed after "not read". */
  reason?: string;
};

export type SpendPace = {
  cap: SpendCap;
  /** The cap over the whole month (a day or week cap scaled to the month). */
  month_cap_usd: number;
  mtd_usd: number | null;
  /** Projected month-end spend at the current daily rate. */
  pace_usd: number | null;
  /** pace / month cap; Infinity for spend against a $0 cap. */
  pace_share: number | null;
  alert: boolean;
  partial_since_ms: number | null;
  reason?: string;
};

const DAY_MS = 86_400_000;

export function monthBounds(nowMs: number): { start: number; end: number; days: number } {
  const d = new Date(nowMs);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return { start, end, days: Math.round((end - start) / DAY_MS) };
}

export function monthCap(cap: SpendCap, daysInMonth: number): number {
  if (cap.period === "day") return cap.cap_usd * daysInMonth;
  if (cap.period === "week") return (cap.cap_usd * daysInMonth) / 7;
  return cap.cap_usd;
}

/**
 * Pace to month end: spend so far over elapsed days, times the days in the
 * month. Elapsed days count from the counter start when it began mid-month,
 * floored at one day so the first hours of a month do not project wildly.
 */
export function spendPace(cap: SpendCap, read: SpendRead | undefined, nowMs: number): SpendPace {
  const { start, end, days } = monthBounds(nowMs);
  const month_cap_usd = monthCap(cap, days);
  const usd = read?.usd ?? null;
  const since = read?.since_ms != null && read.since_ms > start ? read.since_ms : null;
  if (usd == null) {
    return { cap, month_cap_usd, mtd_usd: null, pace_usd: null, pace_share: null, alert: false, partial_since_ms: since, reason: read?.reason ?? "no source wired" };
  }
  const from = since ?? start;
  const elapsed = Math.max(1, (nowMs - from) / DAY_MS);
  const remaining = Math.max(0, (end - nowMs) / DAY_MS);
  const pace_usd = usd + (usd / elapsed) * remaining;
  const pace_share = month_cap_usd > 0 ? pace_usd / month_cap_usd : pace_usd > 0 ? Infinity : 0;
  return { cap, month_cap_usd, mtd_usd: usd, pace_usd, pace_share, alert: pace_share >= PACE_ALERT_SHARE, partial_since_ms: since };
}

export type SpendReport = {
  items: SpendPace[];
  /** Sum of the items that were read. */
  read_mtd_usd: number;
  read_pace_usd: number;
  unread: string[];
  ceiling_usd: number;
};

export function buildSpendReport(reads: SpendRead[], nowMs: number, caps: SpendCap[] = spendCaps()): SpendReport {
  const byId = new Map(reads.map((r) => [r.id, r]));
  const items = caps.map((c) => spendPace(c, byId.get(c.id), nowMs));
  const read = items.filter((i) => i.mtd_usd != null);
  return {
    items,
    read_mtd_usd: read.reduce((a, i) => a + (i.mtd_usd ?? 0), 0),
    read_pace_usd: read.reduce((a, i) => a + (i.pace_usd ?? 0), 0),
    unread: items.filter((i) => i.mtd_usd == null).map((i) => i.cap.label),
    ceiling_usd: MONTHLY_CEILING_USD,
  };
}

const usd = (n: number) => `$${n < 10 && n % 1 !== 0 ? n.toFixed(2) : Math.round(n).toLocaleString("en-US")}`;
const capText = (c: SpendCap) => (c.cap_usd === 0 ? "$0 approved" : `cap ${usd(c.cap_usd)} a ${c.period}`);
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** One report line per item, plain words. */
export function spendItemLine(p: SpendPace, monthName: string): string {
  const head = `${p.cap.label} (${capText(p.cap)})`;
  if (p.mtd_usd == null) return `${head}: not read (${p.reason}).`;
  const since = p.partial_since_ms ? ` since ${dayLabel(p.partial_since_ms)}, when the counter started` : ` in ${monthName}`;
  const capPart = p.month_cap_usd > 0 ? ` against ${usd(p.month_cap_usd)} for the month (${Math.round((p.pace_share ?? 0) * 100)}%)` : p.pace_usd ? " against $0 approved" : "";
  const flag = p.alert ? (p.month_cap_usd > 0 && (p.pace_share ?? 0) < 1 ? " Past 80% of its cap." : " Over its cap.") : "";
  return `${head}: ${usd(p.mtd_usd)}${since}, on pace for ${usd(p.pace_usd ?? 0)}${capPart}.${flag}`;
}

export function renderSpendMarkdown(r: SpendReport, nowMs: number): string {
  const monthName = new Date(nowMs).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const L: string[] = [];
  L.push(`**Spend pace, ${monthName}** (approved caps in src/lib/growth/spend-pace.ts)`);
  L.push("");
  for (const p of r.items) L.push(`- ${spendItemLine(p, monthName)}`);
  const unread = r.unread.length ? ` Not read: ${r.unread.join(", ")}; check those by hand against the ledger.` : "";
  L.push(`- **All read items:** ${usd(r.read_mtd_usd)} so far, on pace for ${usd(r.read_pace_usd)} against the ${usd(r.ceiling_usd)} monthly ceiling.${unread}`);
  return L.join("\n");
}

const alerted = new Set<string>();

/**
 * Log `[spend:pace]` once per item per UTC day for each item at or past
 * PACE_ALERT_SHARE of its cap. Returns the ids logged (for tests).
 */
export function alertSpendPace(r: SpendReport, nowMs: number, log: (tag: string, msg: string) => void = console.error): SpendItemId[] {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const monthName = new Date(nowMs).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const out: SpendItemId[] = [];
  for (const p of r.items) {
    if (!p.alert) continue;
    const key = `${p.cap.id}:${day}`;
    if (alerted.has(key)) continue;
    alerted.add(key);
    out.push(p.cap.id);
    log("[spend:pace]", spendItemLine(p, monthName));
  }
  return out;
}
