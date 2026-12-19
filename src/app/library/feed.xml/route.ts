/** RSS feed of published Library posts (builder: src/lib/library/feed.ts). */

import { buildLibraryFeed } from "@/lib/library/feed";

export const revalidate = 3600;

export function GET() {
  return new Response(buildLibraryFeed(), {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
}
