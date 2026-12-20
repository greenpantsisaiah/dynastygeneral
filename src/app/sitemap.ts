import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-url";
import { getAllArticles } from "@/lib/library/articles";
import { AUTHOR_ROTATION } from "@/lib/library/authors";

/** Scheduled Library posts join the sitemap on their day (articles.ts). */
export const revalidate = 3600;

const BASE = siteOrigin();

/**
 * Every public page a search engine or AI crawler should find. A landing
 * page an ad points at belongs here too (/my-league, /offseason): search
 * visitors convert on the homepage at 21% (Dec 12 to 17), so pages that
 * search can't find are traffic we leave on the table (2026-12-18).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const articles = getAllArticles().map((a) => ({
    url: `${BASE}/library/${a.slug}`,
    lastModified: new Date(a.last_updated_at ?? a.published_at),
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));
  return [
    { url: BASE, lastModified: new Date(), changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/my-league`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/offseason`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/team-type`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE}/how-it-works`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE}/pricing`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE}/scout`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.7 },
    { url: `${BASE}/scoreboard`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.9 },
    { url: `${BASE}/scoreboard/methodology`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/methodology`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/library`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.7 },
    ...articles,
    ...AUTHOR_ROTATION.map((id) => ({ url: `${BASE}/library/analysts/${id}`, lastModified: new Date(), changeFrequency: "weekly" as const, priority: 0.5 })),
    { url: `${BASE}/changelog`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.5 },
    { url: `${BASE}/built-by`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
    { url: `${BASE}/login`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE}/privacy`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE}/terms`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
  ];
}
