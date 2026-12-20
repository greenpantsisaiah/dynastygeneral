"use client";

/**
 * "What's new" chip. Slim and dismissible, in the top bar (SiteNav, via
 * HeaderExtras). Surfaces the LATEST release so testers notice shipped
 * changes without a manual changelog email. Tapped, the release note
 * opens under the bar.
 *
 * It used to float at the bottom-left of the viewport and sat on the
 * first decision on phones (issue #260). In the bar it is in flow and
 * never covers content.
 *
 * Source of truth is `src/lib/changelog/releases.ts`. The ribbon
 * renders LATEST_RELEASE; the full flowing history lives at
 * /changelog. To re-show the ribbon for everyone, add a newer release
 * (its version date becomes the new dismissal key).
 *
 * localStorage tracks the last version the user dismissed; if they
 * have dismissed the latest version we hide.
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LATEST_RELEASE } from "@/lib/changelog/releases";

const LATEST_VERSION = LATEST_RELEASE.version;
const CHANGES = LATEST_RELEASE.changes;

const STORAGE_KEY = "dc:changelog-seen-version";

export function WhatsNewRibbon() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // The homepage is for first-time visitors; a release note there sits
  // over the signup form on phones. Returning testers see it in the app.
  // Hidden where a fixed overlay would cover a signup or sign-in form.
  const path = usePathname();
  const onHome = path === "/" || path === "/login" || path.startsWith("/lineup/");

  useEffect(() => {
    try {
      const seen = window.localStorage.getItem(STORAGE_KEY);
      if (seen !== LATEST_VERSION) setVisible(true);
    } catch {
      // localStorage blocked. Silently skip; no ribbon is fine.
    }
  }, []);

  function dismiss() {
    try {
      window.localStorage.setItem(STORAGE_KEY, LATEST_VERSION);
    } catch {
      // ignore; the in-memory state below still hides for the session
    }
    setVisible(false);
  }

  if (!visible || onHome) return null;

  const note = (
    <div
      // Opened by a tap: the note drops under the top bar (header is
      // py-4 + h-9, about 4.25rem), full width on phone, 26rem at the
      // right edge on desktop. Portaled to <body> because the bar's
      // backdrop blur would trap a fixed child inside the bar.
      className="fixed inset-x-4 top-[4.5rem] z-50 flex justify-center sm:inset-x-auto sm:right-6"
      role="dialog"
      aria-label="What's new"
    >
      <div className="w-full max-w-md rounded-lg border border-accent/50 bg-surface/95 p-4 shadow-lg backdrop-blur sm:w-[26rem]">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
            What's new · {LATEST_VERSION}
          </span>
          <button
            type="button"
            onClick={dismiss}
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 transition hover:text-foreground"
            title="Dismiss until the next release"
            aria-label="Dismiss what's new"
          >
            Got it ✕
          </button>
        </div>
        <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          {LATEST_RELEASE.title}
        </div>
        <ul className="mt-3 space-y-2.5 border-t border-border-soft pt-3">
          {CHANGES.map((c) => (
            <li key={c.tag} className="flex items-start gap-2 text-xs leading-snug">
              <span className="mt-0.5 inline-flex shrink-0 items-center rounded-sm border border-accent/40 bg-accent/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
                {c.tag}
              </span>
              <span className="text-foreground">{c.text}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between">
          <Link
            href="/changelog"
            onClick={dismiss}
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent transition hover:underline"
          >
            See all releases →
          </Link>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 transition hover:text-foreground"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setExpanded((s) => !s)}
        data-header-extra="whats-new"
        className="inline-flex h-9 items-center gap-1 rounded-md border border-accent/50 px-1.5 font-mono text-[9px] uppercase tracking-[0.12em] text-accent transition hover:bg-accent/10 sm:gap-1.5 sm:px-3 sm:text-[10px] sm:tracking-[0.14em]"
        aria-expanded={expanded}
        aria-label={`What's new: ${CHANGES.length} changes`}
      >
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" />
        <span className="sm:hidden">New</span>
        <span className="hidden sm:inline">What's new</span>
      </button>
      {expanded && typeof document !== "undefined" && createPortal(note, document.body)}
    </>
  );
}
