/**
 * Library analyst posts (the daily series, Isaiah 2026-12-19).
 *
 *   npx tsx --tsconfig tsconfig.json evals/library-posts.test.ts
 *
 * Locks, for every post with an author (scheduled ones included):
 *   - it has a facts module, and every number it prints comes from those
 *     facts, which call the engine's canonicals (an engine change that
 *     moves a number fails the post until the post is updated);
 *   - no LLM tell, em dash or exclamation point;
 *   - a valid analyst, a question, a table, and unknowns;
 *   - scheduled posts stay off every public list until their day, and the
 *     sitemap and RSS feed carry exactly the published ones.
 * Plus the rotation: consecutive analyst posts never share an author.
 */

import { getAllArticles, getArticleBySlug, getCatalog, isPublished } from "../src/lib/library/articles";
import { AUTHOR_ROTATION, authorDisclosure, LIBRARY_AUTHORS } from "../src/lib/library/authors";
import { POST_FACTS } from "../src/lib/library/facts";
import { buildLibraryFeed } from "../src/lib/library/feed";
import { lintPost } from "../src/lib/library/post-lint";
import sitemap from "../src/app/sitemap";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}${detail ? ` (${detail})` : ""}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

const posts = getCatalog().filter((a) => a.author);
check("at least five analyst posts", posts.length >= 5, `${posts.length}`);

for (const a of posts) {
  console.log(`\n── ${a.slug} (${a.author}) ──`);
  const factsOf = POST_FACTS[a.slug];
  check("has a facts module", !!factsOf);
  if (!factsOf) continue;
  const issues = lintPost(a, factsOf());
  check("every number from facts, no tells, no em dash, no exclamation", issues.length === 0, issues.map((i) => `${i.kind}: ${i.detail}`).join(" | "));
  check("author is one of the three analysts", AUTHOR_ROTATION.includes(a.author!));
  check("has a search question", !!a.question && a.question.endsWith("?"));
  check("title carries a year", /\b20\d\d\b/.test(a.title));
  const tables = [a.hero_table, ...a.beats.map((b) => b.table)].filter(Boolean);
  check("has at least one table, none empty", tables.length > 0 && tables.every((t) => t!.rows.length > 0 && t!.rows.every((r) => r.length === t!.head.length)));
  check("names what is unknown", a.unknowns.length > 40);
  check("published_at is a date", /^\d{4}-\d{2}-\d{2}$/.test(a.published_at));
}

console.log("\n── the lint bites ──");
{
  const a = posts[0];
  const f = POST_FACTS[a.slug]();
  const kinds = (extra: string) => lintPost({ ...a, thesis: `${a.thesis} ${extra}` }, f).map((i) => i.kind);
  check("an invented number fails", kinds("Teams that sell win 37% more often.").includes("number"));
  check("an LLM tell fails", kinds("Let's dive in.").includes("tell"));
  check("an exclamation point fails", kinds("Sell now!").includes("exclamation"));
}

console.log("\n── byline ──");
for (const id of AUTHOR_ROTATION) {
  const d = authorDisclosure(id);
  check(`${id} disclosure says he is not a person and that AI drafted it`, d.includes("not a person") && d.includes("AI drafted") && d.startsWith(LIBRARY_AUTHORS[id].name));
}

console.log("\n── rotation ──");
const ordered = [...posts].sort((a, b) => a.published_at.localeCompare(b.published_at));
check("no analyst writes two posts in a row", ordered.every((a, i) => i === 0 || a.author !== ordered[i - 1].author));
check("no two posts on one day", new Set(ordered.map((a) => a.published_at)).size === ordered.length);

console.log("\n── scheduling ──");
const before = new Date("2026-12-20T18:00:00Z");
const pub = getAllArticles(before);
check("a post dated after today is not listed", pub.every((a) => isPublished(a, before)) && !pub.some((a) => a.slug === "where-your-rookie-pick-lands"));
check("a scheduled post is not found by slug", getArticleBySlug("where-your-rookie-pick-lands", before) === null);
const after = new Date("2027-01-15T18:00:00Z");
check("every post is listed once its day comes", posts.every((a) => getArticleBySlug(a.slug, after) !== null));
const feed = buildLibraryFeed();
const urls = sitemap().map((e) => e.url);
for (const a of getCatalog()) {
  const live = isPublished(a);
  check(`${a.slug}: sitemap and feed match its status (${live ? "live" : "scheduled"})`, urls.some((u) => u.endsWith(`/library/${a.slug}`)) === live && feed.includes(`/library/${a.slug}<`) === live);
}
for (const id of AUTHOR_ROTATION) check(`sitemap lists the ${id} page`, urls.some((u) => u.endsWith(`/library/analysts/${id}`)));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
