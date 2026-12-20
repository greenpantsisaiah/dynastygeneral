"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { EMAIL_USE, SIGNUP_DONE, type LandingSeason } from "@/lib/landing/season-lead";
import { track } from "@/lib/analytics";
import { signupSourceFromLanding } from "@/lib/growth/signup-source";
import { signupFieldProblem } from "@/lib/growth/signup-fields";
import { ENGAGED_SECONDS } from "@/lib/growth/funnel-constants";

type State =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "done"; username: string }
  | { kind: "error"; message: string };

const VISIT_KEY = "dg_visit";

/** Random per-tab visit id (no PII). Null when storage is blocked. */
function visitId(): string | null {
  try {
    let id = window.sessionStorage.getItem(VISIT_KEY);
    if (!id) {
      id = crypto.randomUUID().replace(/-/g, "");
      window.sessionStorage.setItem(VISIT_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** First-party funnel beacon (issue #231). Never throws, never awaited. */
export function beacon(
  event: "landing_view" | "landing_engaged" | "lookup_click" | "signup_form_start" | "signup_submit" | "scout_submit" | "scout_result_view",
  /** scout_result_view only: the username has a dynasty or keeper league. */
  extra?: { dynasty?: boolean },
) {
  try {
    void fetch("/api/funnel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        event,
        ...(extra?.dynasty !== undefined ? { dynasty: extra.dynasty } : {}),
        visit_id: visitId(),
        // Playwright, Puppeteer and Selenium set this; the server drops the
        // event so test runs never count as visits (2026-12-11).
        automated: navigator.webdriver === true,
        source: signupSourceFromLanding({
          search: window.location.search,
          referrer: document.referrer,
          ownHost: window.location.hostname,
        }),
      }),
    }).catch(() => {});
  } catch {
    // Measurement must never reach the page.
  }
}

/**
 * Counts a landing visit only once a person can see the page, then watches
 * for engagement. Facebook and Instagram load ad landing pages in the
 * background before a tap (and browsers prerender), which counted visits no
 * one saw: scout-test-1 logged 105 visits against Meta's 79 landing page
 * views, 99 of them in an app's browser (2026-12-15). A page that is never
 * shown sends nothing. Returns the cleanup.
 */
export function watchLanding(): () => void {
  let stopEngaged: (() => void) | null = null;
  let counted = false;
  const visible = () =>
    document.visibilityState === "visible" &&
    !(document as Document & { prerendering?: boolean }).prerendering;
  const count = () => {
    if (counted || !visible()) return;
    counted = true;
    document.removeEventListener("visibilitychange", count);
    document.removeEventListener("prerenderingchange", count);
    beacon("landing_view");
    stopEngaged = watchEngagement(() => beacon("landing_engaged"));
  };
  document.addEventListener("visibilitychange", count);
  document.addEventListener("prerenderingchange", count);
  count();
  return () => {
    document.removeEventListener("visibilitychange", count);
    document.removeEventListener("prerenderingchange", count);
    stopEngaged?.();
  };
}

/**
 * Calls `onEngaged` once, when the visitor has had the page visible for
 * ENGAGED_SECONDS (time in a background tab does not count) or has scrolled
 * past the first screen. Splits a bounce from a read (2026-12-12). Returns
 * the cleanup.
 */
export function watchEngagement(onEngaged: () => void): () => void {
  let done = false;
  let seconds = 0;
  const fire = () => {
    if (done) return;
    done = true;
    cleanup();
  };
  const tick = window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    seconds += 1;
    if (seconds >= ENGAGED_SECONDS) {
      fire();
      onEngaged();
    }
  }, 1000);
  const onScroll = () => {
    if (window.scrollY > window.innerHeight) {
      fire();
      onEngaged();
    }
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  function cleanup() {
    window.clearInterval(tick);
    window.removeEventListener("scroll", onScroll);
  }
  return () => {
    done = true;
    cleanup();
  };
}

/**
 * The one signup on the homepage: email + Sleeper username. Posts to
 * /api/brief-signup, which creates the account and stores the Sleeper
 * identity so the Tuesday brief can find every league. On success the
 * button opens a view-only /home preview of those leagues (public Sleeper
 * data, no session); signing in keeps it. There is no confirm click.
 */
/** priceTag: `priceShort(founderProOpen())` from the server parent. */
export function BriefSignupForm({
  priceTag,
  submitLabel = "Show me what I built",
  knownUsername = null,
  season = "in_season",
}: {
  priceTag: string;
  /** Button text; the homepage message test uses one label on every arm. */
  submitLabel?: string;
  /**
   * Username-first (the league scout, /my-league; issue #591): the visitor
   * already gave the username and saw their league, so the form asks only
   * for the email. The visit was counted on the landing step (same tab, same
   * visit id), so this form never sends a second landing_view.
   */
  knownUsername?: string | null;
  /** The homepage's season (#808): the offseason promises only the Tuesday offseason brief. */
  season?: LandingSeason;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const started = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (knownUsername) return;
    return watchLanding();
  }, [knownUsername]);

  function onFormStart() {
    if (started.current) return;
    started.current = true;
    beacon("signup_form_start");
    keepFormInView(formRef.current);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "").trim();
    const sleeper_username = String(fd.get("sleeper_username") ?? "").trim();
    // A tap on the button counts as a submit even when a field is missing,
    // so "submitted, no result" in the daily report reads as "stopped by
    // a field check" instead of vanishing (issue #487).
    beacon("signup_submit");
    const problem = signupFieldProblem({ email, sleeper_username });
    if (problem) {
      setState({ kind: "error", message: problem });
      return;
    }
    setState({ kind: "submitting" });
    try {
      const res = await fetch("/api/brief-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          sleeper_username,
          visit_id: visitId(),
          // Which channel sent this signup (utm tags on the landing URL,
          // or the referring site). Optional; never blocks the signup.
          source: signupSourceFromLanding({
            search: window.location.search,
            referrer: document.referrer,
            ownHost: window.location.hostname,
          }),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        username?: string;
      };
      if (!res.ok || !json.ok) {
        setState({
          kind: "error",
          message: json.error ?? "Signup failed. Retry in a moment.",
        });
        return;
      }
      track({ event: "brief_signup" });
      track({ event: "sign_up", method: "homepage" });
      setState({ kind: "done", username: json.username ?? sleeper_username });
      // Give GTM a moment to send before the page unloads. Capped, so a
      // slow or blocked tag can never hold the redirect.
      await new Promise((r) => setTimeout(r, 300));
      // Straight to the payoff: the signup set a view-only /home preview
      // of these leagues, so open it without a second click.
      window.location.assign("/home");
    } catch {
      setState({ kind: "error", message: "Network error. Retry in a moment." });
    }
  }

  if (state.kind === "done") {
    // The signup response set a view-only /home preview of these leagues.
    const href = "/home";
    return (
      <div className="mt-8 max-w-xl rounded-lg border border-accent/40 bg-accent/10 p-5">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          You&apos;re in
        </div>
        <p className="mt-2 text-base text-foreground">
          {SIGNUP_DONE[season]}
        </p>
        <Link
          href={href}
          className="mt-4 inline-flex h-11 items-center justify-center rounded-md bg-accent px-5 text-sm font-semibold text-black transition hover:brightness-110"
        >
          Open my teams →
        </Link>
      </div>
    );
  }

  const submitting = state.kind === "submitting";
  return (
    <form
      id="start"
      ref={formRef}
      noValidate
      onSubmit={onSubmit}
      onFocus={(e) => {
        // Only a field counts as starting the form; a tap on the Terms,
        // Privacy or no-email link is not a form start (2026-12-12).
        if (e.target instanceof HTMLInputElement) onFormStart();
      }}
      onInput={() => {
        // The field message names what to fix; once they start fixing it, clear it.
        if (state.kind === "error") setState({ kind: "idle" });
      }}
      className="mt-6 max-w-xl scroll-mt-24 sm:mt-8">
      {knownUsername ? (
        <input type="hidden" name="sleeper_username" value={knownUsername} />
      ) : (
        <label className="block">
          <span className="sr-only">Sleeper username</span>
          <input
            name="sleeper_username"
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Your Sleeper username"
            className={`${inputCls} border-accent/60`}
          />
        </label>
      )}
      <label className={knownUsername ? "block" : "mt-3 block"}>
        <span className="sr-only">Email</span>
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          placeholder="Your email"
          aria-describedby="email-use"
          className={inputCls}
        />
      </label>
      <p id="email-use" className="mt-1.5 text-xs text-muted-2">
        {EMAIL_USE[season]}
      </p>
      <button
        type="submit"
        disabled={submitting}
        className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-60"
      >
        {submitting ? "Finding your leagues…" : submitLabel}
      </button>
      {state.kind === "error" && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {state.message}
        </p>
      )}
      <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
        {priceTag} · Sleeper read-only · Unsubscribe from any email, no
        login
      </p>
      <p className="mt-2 text-xs text-muted-2">
        By signing up you agree to the{" "}
        <a href="/terms" className="text-accent underline underline-offset-2">
          Terms
        </a>{" "}
        and{" "}
        <a href="/privacy" className="text-accent underline underline-offset-2">
          Privacy Policy
        </a>
        .
        {!knownUsername && (
          <>
            {" "}No email?{" "}
            <Link href="/connect" onClick={() => beacon("lookup_click")} className="text-accent underline underline-offset-2">
              Look up your leagues without one
            </Link>
            .
          </>
        )}
      </p>
    </form>
  );
}

/**
 * Phones (issue #487): once the keyboard opens, the email field and the
 * button sit under it, so a visitor who typed a username never sees how
 * to finish. Scroll the form to the top of the screen after the keyboard
 * settles so the button stays above it. No-op on wide screens.
 */
function keepFormInView(form: HTMLFormElement | null) {
  try {
    if (!form || window.innerWidth >= 640) return;
    window.setTimeout(() => form.scrollIntoView({ block: "start", behavior: "smooth" }), 350);
  } catch {
    // Layout help only; never reaches the signup.
  }
}

// text-base (16px) prevents iOS Safari auto-zoom on focus.
const inputCls =
  "h-12 w-full rounded-md border border-border-strong bg-surface px-4 text-base text-foreground outline-none transition placeholder:text-muted-2 focus:border-accent";
