"use client";

/**
 * Usage meter. Polls /api/account/usage and renders a compact
 * "X of Y today" chip per feature. Supports two layouts:
 *   compact (chip): shown in Coach panel header. Single feature.
 *   detailed (table): shown on /account. All tracked features.
 *
 * Auto-refreshes every 30s while the panel is mounted so users see
 * the meter tick down as they use the app. Never blocks UI; renders
 * a placeholder during the first fetch.
 *
 * Per founder note 2026-04-24: "use consumption with very generous
 * limits and let them know how much they spent." This is the visible
 * meter that makes the volume-gate model feel like a budget the user
 * controls, not a wall they hit.
 */

import { useEffect, useState } from "react";
import { capWindowCopy, nextMonthResetLabel } from "@/lib/consumption/window-copy";

type Feature = "coach" | "briefing" | "multi_pick" | "verdict";

type FeatureUsage = {
  feature: Feature;
  window?: "day" | "week";
  used: number;
  cap: number;
  remaining: number;
  pct: number;
  near_cap: boolean;
};

type UsageResponse = {
  authenticated: boolean;
  tier: "free" | "pro";
  features: FeatureUsage[];
  day_pass_active: boolean;
  /** Free monthly spend ceiling reached (blocks even when counts are under cap). */
  monthly_limit_reached?: boolean;
  /**
   * True only when caps are actually enforced. While false (beta-open
   * mode) the meter shows plain counts: no "left", no cap colors, no
   * "Pro raises them". Missing reads as not enforced, so the meter never
   * sells a limit the server did not confirm.
   */
  enforced?: boolean;
};

const LABELS: Record<Feature, string> = {
  coach: "Coach turns",
  briefing: "Briefings",
  multi_pick: "Multi-pick rollouts",
  verdict: "Scout verdicts",
};

const REFRESH_MS = 30 * 1000;

async function fetchUsage(): Promise<UsageResponse | null> {
  try {
    const res = await fetch("/api/account/usage", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as UsageResponse;
  } catch {
    return null;
  }
}

/**
 * Compact one-feature chip. Used in Coach panel header.
 *
 * "Coach: 3/5 today" green; "Coach: 5/5 today" amber/red.
 * Hidden for anonymous users (they'll get a sign-in prompt elsewhere).
 */
export function UsageChip({ feature }: { feature: Feature }) {
  const [usage, setUsage] = useState<FeatureUsage | null>(null);
  const [authed, setAuthed] = useState(true);
  const [dayPass, setDayPass] = useState(false);
  const [monthlyLimit, setMonthlyLimit] = useState(false);
  const [enforced, setEnforced] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const data = await fetchUsage();
      if (cancelled || !data) return;
      setAuthed(data.authenticated);
      setDayPass(data.day_pass_active);
      setMonthlyLimit(Boolean(data.monthly_limit_reached));
      setEnforced(data.enforced === true);
      const f = data.features.find((x) => x.feature === feature);
      if (f) setUsage(f);
    }
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [feature]);

  if (!authed) return null;
  if (!usage) return null;

  // Day Pass active: chip flips to a celebratory accent, ignoring
  // the cap entirely. The user paid for unlimited; the meter should
  // confirm it instead of ticking down toward a wall they removed.
  if (dayPass) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-sm border border-accent/60 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-accent"
        title="Day Pass active. 24h unlimited; cap is paused."
      >
        <span className="inline-block h-1 w-1 rounded-full bg-accent" />
        Day Pass · unlimited
      </span>
    );
  }

  if (monthlyLimit) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-sm border border-danger/60 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-danger"
        title={`Free monthly limit reached. Resumes ${nextMonthResetLabel()} at midnight UTC.`}
      >
        <span className="inline-block h-1 w-1 rounded-full bg-danger" />
        Monthly limit reached
      </span>
    );
  }

  if (!enforced) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-sm border border-border-strong px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted"
        title={`${usage.used} ${LABELS[feature].toLowerCase()} ${capWindowCopy(usage.window ?? "day").period}. Tracked, not limited.`}
      >
        {usage.used} used {capWindowCopy(usage.window ?? "day").period}
      </span>
    );
  }

  const tone = usage.remaining === 0
    ? "border-danger/60 text-danger"
    : usage.near_cap
      ? "border-warning/60 text-warning"
      : "border-border-strong text-muted";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${tone}`}
      title={`${usage.used} of ${usage.cap} ${LABELS[feature].toLowerCase()} ${capWindowCopy(usage.window ?? "day").period}. ${capWindowCopy(usage.window ?? "day").reset}`}
    >
      <span
        className={`inline-block h-1 w-1 rounded-full ${
          usage.remaining === 0
            ? "bg-danger"
            : usage.near_cap
              ? "bg-warning"
              : "bg-success"
        }`}
      />
      {usage.used}/{usage.cap} {capWindowCopy(usage.window ?? "day").period}
    </span>
  );
}

/**
 * Detailed all-features panel. Used on /account so the user can
 * see their full daily budget at a glance.
 */
export function UsageDetail() {
  const [data, setData] = useState<UsageResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const fresh = await fetchUsage();
      if (!cancelled && fresh) setData(fresh);
    }
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  if (!data || !data.authenticated) return null;
  const windowCopy = capWindowCopy(data.features[0]?.window ?? "day");
  const enforced = data.enforced === true;

  if (!enforced) {
    return (
      <div className="mt-8 rounded-lg border border-border-strong bg-surface px-5 py-5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
            {windowCopy.adjective} usage
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
            {windowCopy.resetShort} · tier: {data.tier}
          </span>
        </div>
        <p className="mt-2 text-xs text-muted">
          Counted so you can see your use. No limits apply right now, and
          the weekly email is never counted.
        </p>
        <ul className="mt-4 space-y-2">
          {data.features.map((f) => (
            <li
              key={f.feature}
              className="flex items-baseline justify-between gap-2 font-mono text-[11px]"
            >
              <span className="text-foreground">{LABELS[f.feature]}</span>
              <span className="text-muted">{f.used} used</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="mt-8 rounded-lg border border-border-strong bg-surface px-5 py-5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          {windowCopy.adjective} usage
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
          {windowCopy.resetShort} · tier: {data.tier}
        </span>
      </div>
      {data.tier === "free" && (
        <p className="mt-2 text-xs text-muted">
          The weekly email is never counted. Hit a cap and want to keep
          going? Pro raises them.
        </p>
      )}
      {data.monthly_limit_reached && !data.day_pass_active && (
        <div className="mt-3 rounded-md border border-danger/50 bg-danger/10 px-3 py-2 text-xs text-foreground">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-danger">
            Monthly free limit reached ·
          </span>{" "}
          Free use for this month is used up. Everything below resumes{" "}
          {nextMonthResetLabel()} at midnight UTC.
        </div>
      )}

      {data.day_pass_active && (
        <div className="mt-3 rounded-md border border-accent/50 bg-accent/10 px-3 py-2 text-xs text-foreground">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
            Day Pass active ·
          </span>{" "}
          Caps paused for the next 24 hours. Use everything as much as
          you want.
        </div>
      )}
      <ul className="mt-4 space-y-3">
        {data.features.map((f) => (
          <li key={f.feature}>
            <div className="flex items-baseline justify-between gap-2 font-mono text-[11px]">
              <span className="text-foreground">{LABELS[f.feature]}</span>
              <span
                className={
                  data.monthly_limit_reached && !data.day_pass_active
                    ? "text-muted"
                    : f.remaining === 0
                    ? "text-danger"
                    : f.near_cap
                      ? "text-warning"
                      : "text-muted"
                }
              >
                {data.monthly_limit_reached && !data.day_pass_active
                  ? `${f.used} of ${f.cap} · paused`
                  : `${f.used} of ${f.cap} (${f.remaining} left)`}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-sm bg-surface-2">
              <div
                className={`h-full ${
                  f.remaining === 0
                    ? "bg-danger/70"
                    : f.near_cap
                      ? "bg-warning/70"
                      : "bg-success/60"
                }`}
                style={{ width: `${Math.round(f.pct * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
