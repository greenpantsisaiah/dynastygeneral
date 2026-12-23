import { useEffect, useState } from "react";

/**
 * Client-side: send a crashed page's error to the incident log
 * (/api/ops/client-error). Best effort, never throws, at most once per
 * page load per message.
 */
const sent = new Set<string>();

export function reportClientError(error: Error & { digest?: string }, boundary: string): void {
  try {
    if (typeof window === "undefined") return;
    const message = (error?.message || "unknown client error").slice(0, 300);
    if (sent.has(message)) return;
    sent.add(message);
    const body = JSON.stringify({
      boundary,
      message,
      digest: error?.digest ?? null,
      path: window.location.pathname,
      stack: (error?.stack ?? "").split("\n").slice(0, 4).join(" | ").slice(0, 300),
    });
    const url = "/api/ops/client-error";
    if (navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
    } else {
      void fetch(url, { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
    }
  } catch {
    /* never let reporting break the error page */
  }
}

/** Session key holding when this tab last reloaded itself for a lost file. */
export const RELOAD_KEY = "dg:chunk-reload";
/** One automatic reload per tab in this window, so a file that never loads ends on the error page. */
export const RELOAD_WINDOW_MS = 5 * 60_000;

/** A script file of the page failed to load (dropped connection, or a release mid-swap). Not a bug in the page's code. */
export function isChunkLoadError(error: { name?: string; message?: string } | null | undefined): boolean {
  return error?.name === "ChunkLoadError" || /^(Failed to load chunk|Loading (CSS )?chunk \S+ failed)/i.test(error?.message ?? "");
}

/** True when a lost file may still be fixed by one reload. False when the tab cannot remember that it tried. */
export function mayReloadForChunk(
  error: { name?: string; message?: string },
  store: Pick<Storage, "getItem"> | null,
  nowMs: number,
): boolean {
  if (!isChunkLoadError(error) || !store) return false;
  const last = Number(store.getItem(RELOAD_KEY) ?? 0);
  return !(nowMs - last < RELOAD_WINDOW_MS);
}

/** The tab's storage, or null when it cannot be written: without a memory of the try, a reload could loop. */
function tabStore(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    window.sessionStorage.setItem(`${RELOAD_KEY}:probe`, "1");
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * What both error boundaries do with a crash (incident #1092). It is always
 * reported. When the crash is a script file that failed to load, the page
 * reloads itself once, because React's retry reuses the failed file and never
 * recovers; `retry` does a full reload for the same reason.
 */
export function useCrashRecovery(
  error: Error & { digest?: string },
  boundary: "global" | "page",
  unstable_retry: () => void,
): { reloading: boolean; retry: () => void } {
  const [reloading] = useState(() => mayReloadForChunk(error, tabStore(), Date.now()));
  useEffect(() => {
    console.error(boundary === "global" ? "[global-error]" : "[error-boundary]", error);
    reportClientError(error, boundary);
  }, [error, boundary]);
  useEffect(() => {
    if (!reloading) return;
    window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    window.location.reload();
  }, [reloading]);
  return { reloading, retry: isChunkLoadError(error) ? () => window.location.reload() : unstable_retry };
}
