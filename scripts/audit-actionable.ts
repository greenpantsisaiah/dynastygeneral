/**
 * Runs the actionable-intelligence checks (docs/team/ACTIONABLE_INTELLIGENCE.md)
 * over rendered output: the game-day email, the weekly brief, and the static
 * /home and league renders from scripts/render-*-from-snapshot.*. design-qa and
 * engineers run it on every user-facing PR; findings go in the scorecard.
 *
 * Usage: npx tsx scripts/audit-actionable.ts <username> <file.html|file.txt> [...more]
 * Exit code 1 when any finding is reported.
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import {
  actAndHoldTogether,
  factlessLine,
  headlineFindings,
  linkLandsOnNamedLeague,
  priorityOnHeldTarget,
  sloganLine,
  type Finding,
} from "../src/lib/copy/actionable";

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&rarr;/g, "→").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");

function textLines(src: string, html: boolean): string[] {
  if (!html) return src.split("\n").map((l) => l.trim()).filter(Boolean);
  const body = src.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, "");
  return decode(body.replace(/<[^>]+>/g, "\n")).split("\n").map((l) => l.trim()).filter(Boolean);
}

function anchors(src: string): { label: string; href: string }[] {
  const out: { label: string; href: string }[] = [];
  for (const m of src.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) out.push({ href: decode(m[1]), label: decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() });
  return out;
}

function main() {
  const [username, ...files] = process.argv.slice(2);
  if (!username || files.length === 0) throw new Error("usage: audit-actionable.ts <username> <file> [...]");
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  const leagues = snap.leagues.map((e) => ({ name: e.league.name, id: e.league.league_id }));
  let total = 0;
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    const html = file.endsWith(".html");
    const lines = textLines(src, html);
    const found: { where: string; f: Finding }[] = [];
    const push = (where: string, f: Finding | null) => f && found.push({ where, f });
    lines.forEach((l, i) => {
      // Headline checks include the AI5 cross-reference check.
      for (const f of headlineFindings(l)) push(l, f);
      push(l, sloganLine(l));
      // Short summary lines (taglines, card subtitles) must carry a fact, a move or a verdict.
      const words = l.split(/\s+/).length;
      if (words >= 3 && words <= 10 && /\.$/.test(l) && /^[A-Z]/.test(l)) push(l, factlessLine(l));
      // A priority line checked against the action rows that follow it.
      if (/spend your time on|focus on|your priority is/i.test(l)) {
        const rows: { name: string; label: string; sub: string }[] = [];
        for (let j = i + 1; j < Math.min(lines.length, i + 40); j++) {
          const lg = leagues.find((x) => lines[j].includes(x.name) && /→|->/.test(lines[j]));
          if (lg) rows.push({ name: lg.name, label: lines[j], sub: lines[j + 1] ?? "" });
        }
        push(l, priorityOnHeldTarget(l, rows));
        for (const r of rows) if (l.includes(r.name)) push(`${r.label} / ${r.sub}`, actAndHoldTogether([l, r.label, r.sub]));
      }
    });
    if (html) for (const a of anchors(src)) push(`link "${a.label}"`, linkLandsOnNamedLeague(a.label, a.href, leagues));
    // Plain-text email links: "Open lineup: https://sleeper.com/..." after a league row.
    if (!html) for (const l of lines) {
      const m = l.match(/^(.*?):\s*(https?:\/\/\S+)$/);
      if (m) push(`link "${m[1]}"`, linkLandsOnNamedLeague(m[1], m[2], leagues));
    }
    const seen = new Set<string>();
    const uniq = found.filter(({ where, f }) => {
      const k = `${f.rule}|${where}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // AI1 is a heuristic over every short line (names and provenance can trip it), so it is a
    // review list for the judge, not a failure. Every other rule fails the audit.
    const hard = uniq.filter((x) => x.f.rule !== "AI1");
    const review = uniq.filter((x) => x.f.rule === "AI1");
    console.log(`\n${file}: ${hard.length} finding(s), ${review.length} line(s) for the judge to review`);
    for (const { where, f } of hard) console.log(`  ${f.rule}  ${f.detail}\n        at: ${where.slice(0, 160)}`);
    for (const { f } of review) console.log(`  review AI1  ${f.detail}`);
    total += hard.length;
  }
  console.log(`\n${total} finding(s) total`);
  if (total) process.exit(1);
}

main();
