/**
 * Email link source tag (issue #365): every link an email sends into our own
 * pages carries `src=email_brief|email_game_day|email_welcome`, so the page it
 * lands on can record an `email_open_click` product event
 * (`recordPageView` / `recordEmailClick` in src/lib/growth/product-events.ts).
 *
 * One pass over the finished body, not a tag per link builder: a link added
 * to any email later is tagged without anyone remembering to. Skipped:
 * `/api/` links (unsubscribe, hold, send now, images), links to other sites,
 * and links that already carry a `src=`.
 */
import type { EmailSource } from "@/lib/growth/product-events";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Add `src=<source>` to one URL. `amp` is the query separator for this body ("&amp;" in HTML). */
export function tagUrl(url: string, source: EmailSource, amp = "&", reader?: string | null): string {
  const hashAt = url.indexOf("#");
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  if (/[?&;]src=/.test(base)) return url;
  const sep = base.includes("?") ? amp : "?";
  // The reader token (`emailReaderToken`) lets a signed-out reader open their own read (welcome only).
  const r = reader ? `${amp}r=${encodeURIComponent(reader)}` : "";
  return `${base}${sep}src=${source}${r}${hash}`;
}

/**
 * Paths where `src/proxy.ts` moves `r=` into the reader cookie and strips it
 * from the address. Only these get the token, so no other page (/connect, the
 * site root) keeps it in the address bar, a bookmark or a screenshot.
 */
export function readerPath(path: string): boolean {
  const p = path.split(/[?#]/)[0];
  return p === "/home" || p.startsWith("/leagues/");
}

/**
 * Tag every link to `appUrl` in an email body. `html: true` joins with
 * `&amp;` (hrefs are HTML-escaped); plain text joins with `&`.
 */
export function tagEmailLinks(body: string, appUrl: string, source: EmailSource, opts: { html: boolean; reader?: string | null }): string {
  const origin = appUrl.replace(/\/+$/, "");
  if (!origin) return body;
  // The origin, then a path that starts with "/" (or nothing), up to a quote,
  // whitespace, a tag bracket or a closing paren.
  const re = new RegExp(`${escapeRe(origin)}(?=[/?#"'\\s<)]|$)[^"'\\s<>)]*`, "g");
  return body.replace(re, (url) => {
    const path = url.slice(origin.length);
    if (path.startsWith("/api/")) return url;
    // Text bodies end sentences with a period after a link.
    const trail = !opts.html && /[.,;:]$/.test(url) ? url.slice(-1) : "";
    const core = trail ? url.slice(0, -1) : url;
    return tagUrl(core, source, opts.html ? "&amp;" : "&", readerPath(path) ? opts.reader : null) + trail;
  });
}

/** Links to `appUrl` pages in a body that carry no `src=` (for tests and previews). */
export function untaggedAppLinks(body: string, appUrl: string): string[] {
  const origin = appUrl.replace(/\/+$/, "");
  const re = new RegExp(`${escapeRe(origin)}(?=[/?#"'\\s<)]|$)[^"'\\s<>)]*`, "g");
  return [...body.matchAll(re)].map((m) => m[0]).filter((u) => !u.slice(origin.length).startsWith("/api/") && !/[?&;]src=/.test(u));
}
