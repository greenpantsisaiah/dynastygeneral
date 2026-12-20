/**
 * THE trend alarm (Isaiah, 2026-12-19: "We talked about being on the front foot, anticipation, fixing
 * backlog issues, being more than a reporter, so many times"). The daily report had shown the ready
 * backlog growing for days (21 to 30) and nobody acted. A report that repeats a worsening number is not
 * a team; this module turns a number going the wrong way two full days running into an issue with an
 * owner seat, a deadline and the numbers, labelled `ready` and `trend-alarm`, which the engineer lanes
 * take before any other ready issue (`.claude/agents/engineer.md`, queue step 1).
 *
 * Pure: the workflow (`scripts/ops/trend-alarm.ts`, `.github/workflows/trend-alarm.yml`) reads the
 * series (signups and app opens from `/api/ops/funnel/daily`, the ready count from GitHub) and opens,
 * updates or reports recovery on the issue. Contract: docs/team/FUNNEL.md "Trend alarm".
 */

export type TrendMetric = "signups" | "app_opens" | "ready_issues";

/** One full Central day's value; null when the day was not collected (never read as 0). */
export interface TrendPoint {
  day: string;
  value: number | null;
}

export interface TrendSpec {
  metric: TrendMetric;
  /** Words a reader sees. */
  label: string;
  /** "up" when more is better (signups), "down" when less is better (open ready issues). */
  good: "up" | "down";
  /** The seat that owns the number (docs/team/FUNNEL.md "Seat ownership"). */
  owner: string;
  /** Hours from the alarm to the owner's first fix or written cause. */
  deadlineHours: number;
  lane: "lane:engine" | "lane:surfaces";
  /** What the owner does first: the acceptance criteria printed on the issue. */
  firstMoves: string[];
}

export const TREND_SPECS: Record<TrendMetric, TrendSpec> = {
  signups: {
    metric: "signups",
    label: "Real signups a day",
    good: "up",
    owner: "marketing-lead (with growth-paid for paid channels)",
    deadlineHours: 24,
    lane: "lane:surfaces",
    firstMoves: [
      "Find the step that dropped: visits, form starts, submits, results by outcome and accounts per campaign, from the latest `Growth stats (daily)` comment. Name it in a comment.",
      "Rule out a break first: an open `incident`, a failed signup outcome (`sleeper_down`, `server_error`, `bad_username`), or a deploy in the window. A break is fixed before anything else.",
      "If nothing broke, ship the one change that moves the step that dropped (a page fix, a paused or replaced ad, a flagged landing variant) and say which number it should move.",
    ],
  },
  app_opens: {
    metric: "app_opens",
    label: "Accounts that used the app a day",
    good: "up",
    owner: "product-steward",
    deadlineHours: 24,
    lane: "lane:surfaces",
    firstMoves: [
      "Check that the count is real first: `[product-events:silent]` incidents, a failed email send (the brief and Game Day bring most opens), the email-click row in the daily report.",
      "If the drop is real, name which surface lost people (/home, the league page, email arrivals) and ship the fix or the next email link that brings them back.",
    ],
  },
  ready_issues: {
    metric: "ready_issues",
    label: "Open issues labelled ready",
    good: "down",
    owner: "engineer lanes A and B (thread \"Burn down the ready backlog\")",
    deadlineHours: 24,
    lane: "lane:engine",
    firstMoves: [
      "Run an extra lane now, not at the next scheduled time: claim the top `priority:1` ready issues until the count is back under the first day's value.",
      "Any PR waiting on a check with no seat running it (Coach score, design-qa, renders) gets that check run by the lane, per `engineer.md` queue step 2.",
      "Comment the count after each merge so the next day's read shows the turn.",
    ],
  },
};

/** The streak: the last `days + 1` known full days and whether each move went the wrong way. */
export interface TrendRead {
  spec: TrendSpec;
  /** Oldest first: the day the slide started, then each worse day. */
  window: TrendPoint[];
  wrongWay: boolean;
  /** Last day back to (or past) where the slide started: an open alarm can say so. */
  recovered: boolean;
}

/** How many consecutive wrong-way days fire the alarm (Isaiah's rule: two days running). */
export const ALARM_DAYS = 2;

const worse = (good: "up" | "down", from: number, to: number) => (good === "up" ? to < from : to > from);

/**
 * Two full days running in the wrong direction, each strictly worse than the day before. A day with
 * no value breaks the streak (an uncollected day is not evidence of a drop).
 */
export function readTrend(metric: TrendMetric, points: readonly TrendPoint[]): TrendRead {
  const spec = TREND_SPECS[metric];
  const window = points.slice(-(ALARM_DAYS + 1));
  const known = window.length === ALARM_DAYS + 1 && window.every((p) => p.value != null);
  let wrongWay = known;
  for (let i = 1; known && i < window.length; i++) if (!worse(spec.good, window[i - 1].value!, window[i].value!)) wrongWay = false;
  const last = points[points.length - 1]?.value;
  const prev = points[points.length - 2]?.value;
  const recovered = last != null && prev != null && !worse(spec.good, prev, last) && last !== prev;
  return { spec, window, wrongWay, recovered };
}

/** The issue's stable search key: one open alarm per metric. */
export const alarmLabel = (metric: TrendMetric) => `alarm:${metric}`;
export const TREND_ALARM_LABEL = "trend-alarm";

const shortDay = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

/** Deadline in Central time, from when the alarm fires. */
export function deadlineLabel(nowMs: number, hours: number): string {
  return new Date(nowMs + hours * 3_600_000).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  });
}

export interface AlarmIssue {
  title: string;
  body: string;
  labels: string[];
}

/** The issue a wrong-way read opens: owner, deadline, the numbers, the first moves. */
export function alarmIssue(read: TrendRead, nowMs: number): AlarmIssue {
  const { spec, window } = read;
  const first = window[0], last = window[window.length - 1];
  const dir = spec.good === "up" ? "down" : "up";
  const title = `Trend alarm: ${spec.label.toLowerCase()} ${dir} ${ALARM_DAYS} days running (${first.value} on ${shortDay(first.day)} to ${last.value} on ${shortDay(last.day)})`;
  const rows = window.map((p) => `| ${p.day} | ${p.value} |`).join("\n");
  const body = [
    `**Owner:** ${spec.owner}`,
    `**Deadline:** ${deadlineLabel(nowMs, spec.deadlineHours)} CT for the first fix shipped or the cause written here.`,
    `**Why this exists:** a number going the wrong way two days running is staffed the same day it shows, not repeated in a report (rearchitecture/PRINCIPLES.md, "The backlog interaction", Isaiah 2026-12-19).`,
    "",
    `| Day (Central) | ${spec.label} |`,
    "|---|---|",
    rows,
    "",
    "**First moves (acceptance criteria):**",
    ...spec.firstMoves.map((m, i) => `${i + 1}. ${m}`),
    "",
    `**Done when:** the owner has commented the cause and the change shipped, and a full day reads ${spec.good === "up" ? "at or above" : "at or below"} ${first.value} (the day before the slide). The alarm comments here when that happens; the owner closes it.`,
    "",
    "Engineer lanes take `trend-alarm` issues before any other ready issue (`.claude/agents/engineer.md`, queue step 1).",
  ].join("\n");
  return { title, body, labels: ["ready", "priority:1", TREND_ALARM_LABEL, alarmLabel(spec.metric), spec.lane] };
}

/** The follow-up on an open alarm: still sliding (a new day's numbers) or recovered. */
export function alarmUpdate(read: TrendRead): string | null {
  const last = read.window[read.window.length - 1];
  if (!last || last.value == null) return null;
  if (read.recovered) return `Recovered: ${read.spec.label.toLowerCase()} ${last.value} on ${last.day}, better than the day before. Owner: comment the cause and close when the slide is undone.`;
  if (read.wrongWay) return `Still sliding: ${read.spec.label.toLowerCase()} ${last.value} on ${last.day}. ${read.window.map((p) => `${p.day} ${p.value}`).join(", ")}.`;
  return null;
}

/**
 * Open ready issues at the end of each Central day, from every issue that carries the `ready` label
 * now: created by the end of the day and not yet closed then. An issue that lost the label is not
 * counted on any day, so past days read slightly low; the direction across consecutive days is what
 * the alarm reads.
 */
export function readyCountByDay(
  issues: readonly { created_at: string; closed_at: string | null }[],
  dayEnds: readonly { day: string; endMs: number }[],
): TrendPoint[] {
  return dayEnds.map(({ day, endMs }) => ({
    day,
    value: issues.filter((i) => Date.parse(i.created_at) < endMs && (i.closed_at == null || Date.parse(i.closed_at) >= endMs)).length,
  }));
}
