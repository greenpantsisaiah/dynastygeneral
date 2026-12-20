/**
 * Trend alarm job. Run daily by .github/workflows/trend-alarm.yml after the funnel-daily report.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/ops/trend-alarm.ts            (opens / updates issues)
 *   DRY_RUN=1 npx tsx --tsconfig tsconfig.json scripts/ops/trend-alarm.ts  (prints only)
 *
 * Reads signups and app opens per full Central day from GET /api/ops/funnel/daily (HEALTH_TOKEN, counts
 * only) and the open ready-issue count per day from GitHub, then for each metric that went the wrong
 * way two days running opens one `trend-alarm` issue (owner, deadline, numbers), or comments on the one
 * already open. Rules: src/lib/ops/trend-alarm.ts. Every failure logs `[trend-alarm:*]` and exits 1, so
 * a broken alarm is a failed workflow run, never a silent one.
 *
 * Env: PROD_URL, HEALTH_TOKEN, GITHUB_REPOSITORY (default greenpantsisaiah/dynastygeneral), DRY_RUN,
 * ONLY (comma list of metrics to read, e.g. "ready_issues").
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dayWindows } from "../../src/lib/growth/daily-funnel";
import {
  alarmIssue,
  alarmLabel,
  alarmUpdate,
  readTrend,
  readyCountByDay,
  TREND_ALARM_LABEL,
  TREND_SPECS,
  type TrendMetric,
  type TrendPoint,
} from "../../src/lib/ops/trend-alarm";

const REPO = process.env.GITHUB_REPOSITORY || "greenpantsisaiah/dynastygeneral";
const PROD_URL = (process.env.PROD_URL || "https://www.dynastygeneral.app").replace(/\/$/, "");
const TOKEN = process.env.HEALTH_TOKEN?.trim();
const DRY = process.env.DRY_RUN === "1";
const ONLY = (process.env.ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const DAYS = 8;

const gh = (args: string[], input?: string) => execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
const ghJson = <T>(path: string, extra: string[] = []): T => JSON.parse(gh(["api", path, ...extra]));
const summary = (t: string) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${t}\n`);
const wanted = (m: TrendMetric) => !ONLY.length || ONLY.includes(m);

async function funnelSeries(): Promise<Partial<Record<TrendMetric, TrendPoint[]>>> {
  if (!wanted("signups") && !wanted("app_opens")) return {};
  if (!TOKEN) {
    // Missing secret is a broken alarm, said out loud (same secret as incident-watch).
    console.error("[trend-alarm:no-token] HEALTH_TOKEN not set: signups and app opens not read");
    process.exitCode = 1;
    return {};
  }
  const res = await fetch(`${PROD_URL}/api/ops/funnel/daily?days=${DAYS}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  if (!res.ok) throw new Error(`funnel daily HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { days: { day: string; partial: boolean; signups: number; active: number | null }[] };
  const full = body.days.filter((d) => !d.partial);
  return {
    signups: full.map((d) => ({ day: d.day, value: d.signups })),
    app_opens: full.map((d) => ({ day: d.day, value: d.active })),
  };
}

function readySeries(nowMs: number): TrendPoint[] {
  const issues: { created_at: string; closed_at: string | null; pull_request?: unknown }[] = [];
  for (let page = 1; page < 30; page++) {
    const batch = ghJson<typeof issues>(`repos/${REPO}/issues?labels=ready&state=all&per_page=100&page=${page}`);
    issues.push(...batch.filter((i) => !i.pull_request));
    if (batch.length < 100) break;
  }
  const full = dayWindows(nowMs, DAYS).filter((w) => !w.partial);
  return readyCountByDay(issues, full.map((w) => ({ day: w.label, endMs: w.end })));
}

function ensureLabels(names: string[]) {
  const have = new Set(ghJson<{ name: string }[]>(`repos/${REPO}/labels?per_page=100`).map((l) => l.name));
  for (const name of names) {
    if (have.has(name)) continue;
    try {
      gh(["api", "-X", "POST", `repos/${REPO}/labels`, "-f", `name=${name}`, "-f", "color=B60205", "-f", "description=Opened by the trend alarm: a number went the wrong way two days running"]);
    } catch (err) {
      console.error("[trend-alarm:label]", name, err instanceof Error ? err.message : err);
    }
  }
}

async function main() {
  const nowMs = Date.now();
  const series: Partial<Record<TrendMetric, TrendPoint[]>> = await funnelSeries();
  if (wanted("ready_issues")) series.ready_issues = readySeries(nowMs);
  for (const metric of Object.keys(TREND_SPECS) as TrendMetric[]) {
    const points = series[metric];
    if (!points) continue;
    const read = readTrend(metric, points);
    const line = `${metric}: ${read.window.map((p) => `${p.day} ${p.value ?? "n/a"}`).join(", ")} -> ${read.wrongWay ? "WRONG WAY" : read.recovered ? "recovered" : "ok"}`;
    console.log(`[trend-alarm] ${line}`);
    summary(`- ${line}`);
    const open = ghJson<{ number: number; html_url: string; pull_request?: unknown }[]>(`repos/${REPO}/issues?labels=${encodeURIComponent(alarmLabel(metric))}&state=open&per_page=5`).filter((i) => !i.pull_request);
    if (open.length) {
      const note = alarmUpdate(read);
      if (!note) continue;
      const last = read.window[read.window.length - 1].day;
      const comments = ghJson<{ body: string }[]>(`repos/${REPO}/issues/${open[0].number}/comments?per_page=100`);
      if (comments.some((c) => c.body.includes(last))) continue; // one comment per day
      if (DRY) console.log(`[dry] comment #${open[0].number}: ${note}`);
      else gh(["api", "-X", "POST", `repos/${REPO}/issues/${open[0].number}/comments`, "-F", "body=@-"], `${note}\n\n_Trend alarm workflow._`);
      continue;
    }
    if (!read.wrongWay) continue;
    const issue = alarmIssue(read, nowMs);
    if (DRY) {
      console.log(`[dry] would open: ${issue.title}\n${issue.body}\nlabels: ${issue.labels.join(", ")}`);
      continue;
    }
    ensureLabels([TREND_ALARM_LABEL, alarmLabel(metric)]);
    const args = ["api", "-X", "POST", `repos/${REPO}/issues`, "-f", `title=${issue.title}`, "-F", "body=@-", ...issue.labels.flatMap((l) => ["-f", `labels[]=${l}`])];
    const made = JSON.parse(gh(args, `${issue.body}\n\n---\n_Opened by the trend alarm workflow (scripts/ops/trend-alarm.ts)._`)) as { html_url: string };
    console.log(`[trend-alarm] opened ${made.html_url}`);
    summary(`Opened ${made.html_url}`);
  }
}

main().catch((err) => {
  console.error("[trend-alarm:failed]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
  process.exit(1);
});
