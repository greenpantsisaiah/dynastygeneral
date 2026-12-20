"use client";

import { useEffect, useState } from "react";
import { DynastyGeneralLogo } from "@/components/dynasty-general-logo";

/**
 * What the visitor sees while /home or a league page renders (ad funnel
 * audit 2026-12-05: a multi-league signup waited 14 to 21 seconds on a
 * frozen landing page). Each step is work every render does, in that order:
 * Sleeper reads, roster values, the position-group ranks, then the week's
 * decisions. The season simulator is not a step: it declines before week 2
 * and once the playoffs start (C-007 forbids always-on wording). Steps
 * advance on a timer because the server cannot report progress through a
 * streamed boundary; the last step holds until the page arrives, so nothing
 * claims "done".
 */
export const HOME_BUILD_STEPS = [
  "Reading your leagues from Sleeper",
  "Valuing every roster in each league",
  "Ranking every position group against the league",
  "Finding this week's moves",
] as const;

export const LEAGUE_BUILD_STEPS = [
  "Reading your league from Sleeper",
  "Valuing every roster in the league",
  "Ranking every position group against the league",
  "Finding this week's moves",
] as const;

/** The Game Day lineup link (/lineup/{league}): the same reads loadLineupPanel runs, in order (#758). */
export const LINEUP_BUILD_STEPS = [
  "Reading your league from Sleeper",
  "Reading this week's projections and injury news",
  "Checking each starter against your bench and free agents",
] as const;

export const STEP_MS = 3500;

export function stepAt(elapsedMs: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.floor(elapsedMs / STEP_MS)));
}

export function BuildingPage({
  title,
  note,
  steps,
}: {
  title: string;
  note: string;
  steps: readonly string[];
}) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = window.setInterval(() => setStep(stepAt(Date.now() - t0, steps.length)), 500);
    return () => window.clearInterval(id);
  }, [steps.length]);
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col justify-center px-6 py-16" aria-busy="true">
      <DynastyGeneralLogo size={28} className="h-7 w-7 text-accent" />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted">{note}</p>
      <ol className="mt-6 space-y-3" aria-live="polite">
        {steps.map((label, i) => (
          <li key={label} className={`flex items-center gap-3 text-sm ${i <= step ? "text-foreground" : "text-muted-2"}`}>
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${i < step ? "bg-accent" : i === step ? "animate-pulse bg-accent" : "bg-border-strong"}`}
              aria-hidden
            />
            {label}
          </li>
        ))}
      </ol>
    </main>
  );
}
