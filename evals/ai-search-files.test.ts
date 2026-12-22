/**
 * Files for search engines and AI assistants (2026-12-18: search is the
 * only channel making accounts, 10 of 10 tagged since Dec 12).
 *
 *   npx tsx --tsconfig tsconfig.json evals/ai-search-files.test.ts
 *
 * Locks: public/llms.txt exists, every product line in it is an approved
 * claims-register row word for word (the reviewer's block on #403), it
 * carries no pricing sentence, and every link is www; the sitemap lists
 * the ad landing pages and every Library article; robots.txt still lets
 * every crawler read the public site.
 */
import { readFileSync } from "node:fs";
import sitemap from "../src/app/sitemap";
import robots from "../src/app/robots";
import { getAllArticles } from "../src/lib/library/articles";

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

console.log("\n── llms.txt ──");
const llms = readFileSync("public/llms.txt", "utf8");
const register = readFileSync("docs/team/claims-register.md", "utf8");
const approved = register
  .split("\n")
  .filter((l) => /^\| C-\d+ \|/.test(l))
  .map((l) => l.split("|").map((c) => c.trim()))
  .filter((cells) => /^approved/.test(cells[cells.length - 2] ?? ""))
  .map((cells) => cells[2]);
const claimLines = llms
  .split("\n")
  .filter((l) => l.startsWith("- ") && !l.startsWith("- ["))
  .map((l) => l.slice(2).trim());
const summary = (llms.match(/^> (.+)$/m) ?? [])[1] ?? "";
check("has product lines", claimLines.length >= 5, `${claimLines.length}`);
for (const line of [summary, ...claimLines]) {
  check(`approved claim verbatim: ${line.slice(0, 50)}...`, approved.some((a) => a === line || a.startsWith(line)));
}
check("no pricing sentence (pricing lives on /pricing)", !/free during|\$\d|per month|a month/i.test(llms));
const links = [...llms.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map((m) => m[1]);
// Every ad landing page is linked for AI assistants too (/team-type went live
// 2026-12-19 after llms.txt was written and was missing until 2026-12-20).
for (const p of ["/my-league", "/offseason", "/team-type"]) {
  check(`llms.txt links ${p}`, links.some((u) => u === `https://www.dynastygeneral.app${p}`));
}
check("every link is https://www.dynastygeneral.app", links.length > 0 && links.every((u) => u.startsWith("https://www.dynastygeneral.app")), links.filter((u) => !u.startsWith("https://www.")).join(" "));
check("no em dash", !llms.includes("\u2014"));

console.log("\n── sitemap + robots ──");
const urls = sitemap().map((e) => e.url);
for (const p of ["/my-league", "/offseason", "/team-type", "/library", "/methodology", "/changelog"]) {
  check(`sitemap lists ${p}`, urls.some((u) => u.endsWith(p)));
}
check("sitemap lists every Library article", getAllArticles().every((a) => urls.some((u) => u.endsWith(`/library/${a.slug}`))));
check("sitemap has no duplicates", new Set(urls).size === urls.length);
const r = robots();
const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
check("robots lets every crawler read /", rules.some((x) => x.userAgent === "*" && x.allow === "/"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
