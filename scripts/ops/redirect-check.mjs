/**
 * Configured-URL redirect check for the hourly incident watch.
 *
 * Every URL we hand to someone else (canonical and og tags, robots, sitemap,
 * webhook endpoints) must answer without a redirect. Vercel 307s the apex
 * dynastygeneral.app to www; a URL that still names the apex costs every
 * crawler and email click a hop, and breaks server-to-server callers
 * outright (issue 169, the 2026-12-11 Stripe webhook). Rules for building
 * our URLs: src/lib/site-url.ts.
 */

/** URLs the live homepage, robots.txt and sitemap.xml advertise. */
export function advertisedUrls({ html = "", robots = "", sitemap = "" }) {
  const out = new Set();
  const tag = (re) => {
    for (const m of html.matchAll(re)) out.add(decode(m[1]));
  };
  tag(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/g);
  tag(/<meta[^>]+property="og:url"[^>]+content="([^"]+)"/g);
  tag(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/g);
  for (const m of robots.matchAll(/^\s*Sitemap:\s*(\S+)/gim)) out.add(m[1]);
  for (const m of sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) out.add(decode(m[1]));
  return [...out].filter((u) => /^https?:\/\//.test(u));
}

function decode(s) {
  return s.replace(/&amp;/g, "&");
}

/** A redirect on a URL we advertise is a fault; anything under 300 is fine. */
export function redirectFault(url, status, location) {
  if (status >= 300 && status < 400) return `${url} answers ${status} to ${location ?? "?"}`;
  return null;
}
