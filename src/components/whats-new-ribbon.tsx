"use client";

/**
 * "What's new" ribbon. Slim, dismissible, fixed near the bottom-left
 * corner of the viewport. Surfaces the LATEST release so testers
 * notice shipped changes without a manual changelog email.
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
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFloatingPillsHidden } from "@/components/floating-pills";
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
  // Phones: step aside while typing or while the Coach input sits under
  // the pill row (floating-pills.ts). An expanded note stays put.
  const pillsHidden = useFloatingPillsHidden();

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

  if (!visible || onHome || (pillsHidden && !expanded)) return null;

  return (
    <div
      // Collapsed (phone AND desktop): a small pill on the bottom row,
      // mirroring the Feedback pill (h-10, bottom-4 right-4), so neither
      // pill masks a tile header or rival row (design-qa #227, Isaiah
      // 2026-11-29). The body reserves the row (layout.tsx pb-16) so the
      // last content always clears both pills. Expanded, it opens as a
      // card above the row: full width on phone, 26rem on desktop.
      className={`pointer-events-none fixed z-30 flex ${
        expanded ? "inset-x-0 bottom-16 justify-center px-4 sm:inset-x-auto sm:left-4 sm:px-0" : "bottom-4 left-4"
      }`}
      role="status"
      aria-label="What's new"
    >
      <div
        className={`pointer-events-auto border border-accent/50 bg-surface/95 shadow-lg backdrop-blur transition-all ${
          expanded ? "w-full max-w-md rounded-lg p-4 sm:w-[26rem]" : "flex h-10 items-center rounded-full px-3"
        }`}
      >
        <div className="flex w-full items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setExpanded((s) => !s)}
            className="flex flex-1 items-center gap-2 text-left"
            aria-expanded={expanded}
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" />
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
              <span className="sm:hidden">New</span>
              <span className="hidden sm:inline">What's new</span>
              {expanded && <span className="hidden sm:inline"> · {LATEST_VERSION}</span>}
            </span>
            <span className="font-mono text-[10px] text-muted-2">
              {expanded ? "▼" : "▶"} {CHANGES.length}
            </span>
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 transition hover:text-foreground"
            title="Dismiss until the next release"
            aria-label="Dismiss what's new"
          >
            {expanded && <span className="hidden sm:inline">Got it </span>}✕
          </button>
        </div>
        {expanded && (
          <>
            <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              {LATEST_RELEASE.title}
            </div>
            <ul className="mt-3 space-y-2.5 border-t border-border-soft pt-3">
              {CHANGES.map((c) => (
                <li
                  key={c.tag}
                  className="flex items-start gap-2 text-xs leading-snug"
                >
                  <span className="mt-0.5 inline-flex shrink-0 items-center rounded-sm border border-accent/40 bg-accent/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
                    {c.tag}
                  </span>
                  <span className="text-foreground">{c.text}</span>
                </li>
              ))}
            </ul>
            <Link
              href="/changelog"
              onClick={dismiss}
              className="mt-3 inline-block font-mono text-[10px] uppercase tracking-[0.14em] text-accent transition hover:underline"
            >
              See all releases →
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
