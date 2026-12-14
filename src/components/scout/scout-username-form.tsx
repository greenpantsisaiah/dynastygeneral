"use client";

/**
 * Username-first step of the league scout (/my-league, issue #591): one field,
 * one button, no email. Counts the visit and the form start on the shared
 * funnel (same visit id the email step uses), then opens the scouted league.
 * The ad's utm tags ride along to the result page, so the email step there is
 * credited to the same campaign.
 */

import { useEffect, useRef, useState } from "react";
import { beacon, watchEngagement } from "@/components/landing/brief-signup-form";

/** `hash`: the section of the result page to open at (the /offseason landing opens "#offseason"). */
export function ScoutUsernameForm({ submitLabel, hash }: { submitLabel: string; hash?: string }) {
  const started = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [going, setGoing] = useState(false);

  useEffect(() => {
    beacon("landing_view");
    // Stayed or bounced (2026-12-12): the scout ad lands here.
    return watchEngagement(() => beacon("landing_engaged"));
  }, []);

  function onStart() {
    if (started.current) return;
    started.current = true;
    beacon("signup_form_start");
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget).get("username") ?? "").trim().replace(/^@/, "");
    if (!raw) {
      setProblem("Type your Sleeper username.");
      return;
    }
    setGoing(true);
    const qs = window.location.search;
    window.location.assign(`/my-league/${encodeURIComponent(raw)}${qs}${hash ? `#${hash}` : ""}`);
  }

  return (
    <form noValidate onSubmit={onSubmit} onFocus={onStart} onInput={() => setProblem(null)} className="mt-6 max-w-md">
      <label className="block">
        <span className="sr-only">Sleeper username</span>
        <input
          name="username"
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Your Sleeper username"
          className="h-12 w-full rounded-md border border-accent/60 bg-surface px-4 text-base text-foreground outline-none transition placeholder:text-muted-2 focus:border-accent"
        />
      </label>
      <button
        type="submit"
        disabled={going}
        className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-60"
      >
        {going ? "Scouting your league…" : submitLabel}
      </button>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      )}
      <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">No email to look · Sleeper read-only</p>
    </form>
  );
}
