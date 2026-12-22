/**
 * The hourly incident watch, kept running when GitHub drops its schedule
 * (issue #522: 6 runs in 72 hours, Dec 6 to 8).
 *
 * - The watch (scripts/ops/incident-watch.mjs) stamps the heartbeat
 *   `incident-watch` at the end of every real run (POST /api/ops/incidents).
 * - A Vercel cron (/api/cron/incident-watch, vercel.json) reads that stamp
 *   every hour. A stamp under WATCH_DEDUPE_MINUTES old means the GitHub run
 *   already happened this hour (dedupe); otherwise it dispatches the same
 *   workflow through the GitHub API. The GitHub schedule stays the backstop.
 * - A stamp older than WATCH_MAX_GAP_HOURS logs `[incident-watch:gap]`,
 *   which records an incident; the watch's own heartbeat check files it on
 *   its next run.
 */

/** The heartbeat the watch stamps. Also in CRON_NAMES and the watch's gap table. */
export const WATCH_HEARTBEAT = "incident-watch";
/** The heartbeat the Vercel kick cron stamps (withCronIncidents). */
export const WATCH_KICK_HEARTBEAT = "incident-watch-kick";
/** A gap longer than this is an incident (issue #522 acceptance 2). */
export const WATCH_MAX_GAP_HOURS = 2;
/** A watch run this recent means this hour is covered: no second dispatch. */
export const WATCH_DEDUPE_MINUTES = 45;
export const WATCH_WORKFLOW = "incident-watch.yml";

export interface WatchGap {
  stale: boolean;
  /** Hours since the last run, rounded to one decimal; null when never stamped. */
  hours: number | null;
}

/** A never-stamped heartbeat is not a gap: the stamp ships with this change. */
export function watchGap(lastMs: number | null, nowMs: number): WatchGap {
  if (lastMs == null || !Number.isFinite(lastMs)) return { stale: false, hours: null };
  const hours = Math.round(((nowMs - lastMs) / 3_600_000) * 10) / 10;
  return { stale: nowMs - lastMs > WATCH_MAX_GAP_HOURS * 3_600_000, hours };
}

/** What the kick did about a gap, in words the incident can carry. */
export function kickOutcome(kick: KickResult | null): string {
  if (!kick) return "";
  if (kick.kicked) return "; the kick started a watch run";
  if (kick.reason === "no_token") return "; the kick could not start a run: GH_WATCH_TOKEN is not set in Vercel (owner step, DEPLOYMENT.md)";
  if (kick.reason === "dispatch_failed") return `; the kick could not start a run: GitHub answered ${kick.status ?? "with a network error"} to the dispatch`;
  return "";
}

/**
 * Logs the tagged line (an incident) when the watch has missed more than its
 * allowed gap. Pass the kick's result so the incident says why detection
 * stayed off (issues #944, #945: a missing token was silent for 6 hours).
 */
export function checkWatchGap(lastMs: number | null, nowMs: number, kick: KickResult | null = null): WatchGap {
  const gap = watchGap(lastMs, nowMs);
  if (gap.stale) {
    console.error(
      "[incident-watch:gap]",
      `the incident watch last ran ${gap.hours} hours ago (allowed ${WATCH_MAX_GAP_HOURS}); GitHub dropped its schedule, so detection was off for that time${kickOutcome(kick)}`,
    );
  }
  return gap;
}

/** Dispatch unless a watch run already covered this hour. */
export function shouldKick(lastMs: number | null, nowMs: number): boolean {
  if (lastMs == null || !Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= WATCH_DEDUPE_MINUTES * 60_000;
}

export type KickResult =
  | { kicked: true }
  | { kicked: false; reason: "recent_run" | "no_token" | "dispatch_failed"; status?: number };

/**
 * workflow_dispatch on main. Needs a token with Actions write on the repo
 * (env GH_WATCH_TOKEN). A failed dispatch logs `[incident-watch:dispatch]`.
 */
export async function dispatchWatch(args: {
  token: string | undefined;
  repo: string;
  fetchImpl?: typeof fetch;
}): Promise<KickResult> {
  const token = args.token?.trim();
  if (!token) return { kicked: false, reason: "no_token" };
  const f = args.fetchImpl ?? fetch;
  try {
    const res = await f(`https://api.github.com/repos/${args.repo}/actions/workflows/${WATCH_WORKFLOW}/dispatches`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
        "user-agent": "dynastygeneral-incident-watch",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    if (res.status === 204 || res.ok) return { kicked: true };
    let detail = "";
    try {
      detail = (await res.text()).slice(0, 200);
    } catch {
      /* body unreadable */
    }
    console.error("[incident-watch:dispatch]", `GitHub answered ${res.status} to the watch dispatch: ${detail}`);
    return { kicked: false, reason: "dispatch_failed", status: res.status };
  } catch (err) {
    console.error("[incident-watch:dispatch]", err instanceof Error ? err.message : String(err), err instanceof Error ? err.stack : "");
    return { kicked: false, reason: "dispatch_failed" };
  }
}

/** The whole hourly kick, pure apart from the injected reads and dispatch. */
export async function runWatchKick(args: {
  lastRunMs: number | null;
  nowMs: number;
  dispatch: () => Promise<KickResult>;
}): Promise<{ gap: WatchGap; kick: KickResult }> {
  const kick: KickResult = shouldKick(args.lastRunMs, args.nowMs)
    ? await args.dispatch()
    : { kicked: false, reason: "recent_run" };
  const gap = checkWatchGap(args.lastRunMs, args.nowMs, kick);
  return { gap, kick };
}
