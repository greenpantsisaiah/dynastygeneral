/**
 * Builds the RSS feed of published Library posts, newest first. Scheduled posts join
 * on their day (articles.ts), so the feed revalidates hourly.
 */

import { getAllArticles } from "@/lib/library/articles";
import { LIBRARY_AUTHORS } from "@/lib/library/authors";
import { siteUrl } from "@/lib/site-url";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function buildLibraryFeed(now: Date = new Date()): string {
  const items = getAllArticles(now)
    .map((a) => {
      const url = siteUrl(`/library/${a.slug}`);
      const by = a.author ? `<dc:creator>${esc(LIBRARY_AUTHORS[a.author].name)}</dc:creator>` : "";
      return `<item><title>${esc(a.title)}</title><link>${url}</link><guid>${url}</guid><pubDate>${new Date(`${a.published_at}T12:00:00Z`).toUTCString()}</pubDate>${by}<description>${esc(a.thesis)}</description></item>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Dynasty General Library</title><link>${siteUrl("/library")}</link><description>Dynasty analysis from inside the Dynasty General engine.</description>${items}</channel></rss>`;
}

