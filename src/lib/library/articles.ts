/**
 * Library article catalog. Lookup by slug, list by tag, list all.
 *
 * Adding articles: drop a `LibraryArticle` export in
 * `src/lib/library/articles/<slug>.ts` and add it to the array here.
 * The Library route auto-renders.
 *
 * Scheduled posts (the analyst series, 2026-12-19): a post whose
 * `published_at` is after today (Central time) is in the catalog but not
 * public. Lists, slug lookups, the sitemap and the feed skip it until its
 * day; the Library routes revalidate hourly so it appears without a deploy.
 */

import { article as agingCliffRb } from "./articles/aging-cliff-rb";
import { article as leagueAvgEvBankIsNegative } from "./articles/league-avg-ev-bank-is-negative";
import { article as sell27YearOldRunningBack } from "./articles/sell-27-year-old-running-back";
import { article as sell30YearOldTightEnd } from "./articles/sell-30-year-old-tight-end";
import { article as whatRookieAdpActuallyMeasures } from "./articles/what-rookie-adp-actually-measures";
import { article as whenToStopPushingDynasty } from "./articles/when-to-stop-pushing-dynasty";
import { article as whereYourRookiePickLands } from "./articles/where-your-rookie-pick-lands";
import { article as whichDynastyPlanIsYourTeamOn } from "./articles/which-dynasty-plan-is-your-team-on";
import type { AnalystId, LibraryArticle } from "./types";

const ALL_ARTICLES: LibraryArticle[] = [
  agingCliffRb,
  leagueAvgEvBankIsNegative,
  whatRookieAdpActuallyMeasures,
  sell27YearOldRunningBack,
  whichDynastyPlanIsYourTeamOn,
  whenToStopPushingDynasty,
  sell30YearOldTightEnd,
  whereYourRookiePickLands,
];

/** Today's date in Central time, as YYYY-MM-DD. */
export function libraryToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Preview deployments show scheduled posts, so Isaiah can read a post on
 * the PR's preview link before its day. Production never does.
 */
function showScheduled(): boolean {
  return process.env.VERCEL_ENV === "preview" || process.env.LIBRARY_SHOW_SCHEDULED === "1";
}

/** True once a post's day has come (Central time), or on a preview deployment. */
export function isPublished(a: LibraryArticle, now: Date = new Date()): boolean {
  return showScheduled() || a.published_at <= libraryToday(now);
}

/** Every article in the catalog, scheduled ones included. Tests and review only. */
export function getCatalog(): LibraryArticle[] {
  return [...ALL_ARTICLES];
}

export function getAllArticles(now: Date = new Date()): LibraryArticle[] {
  return ALL_ARTICLES.filter((a) => isPublished(a, now)).sort((a, b) =>
    b.published_at.localeCompare(a.published_at),
  );
}

export function getArticleBySlug(slug: string, now: Date = new Date()): LibraryArticle | null {
  const a = ALL_ARTICLES.find((x) => x.slug === slug);
  return a && isPublished(a, now) ? a : null;
}

export function getArticlesByTag(tag: string): LibraryArticle[] {
  return getAllArticles().filter((a) => a.tags.includes(tag));
}

export function getArticlesByAuthor(id: AnalystId): LibraryArticle[] {
  return getAllArticles().filter((a) => a.author === id);
}
