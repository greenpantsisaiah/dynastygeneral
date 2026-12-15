/**
 * Where a "Fix / Open lineup" button goes, for the Game Day email and /home.
 *
 * Bug (Isaiah, 2026-11-29, iPhone Gmail): the buttons linked straight to
 * sleeper.com/leagues/{id}/team. On a phone that opens a browser, the
 * browser bounces to the App Store, and "Open" launches Sleeper on the last
 * league viewed, not the league on the button. Sleeper publishes no deep
 * link that selects a league in the app, so a direct Sleeper link can never
 * promise the right league on mobile.
 *
 * Canonical: every lineup button goes to OUR per-league lineup page,
 * /lineup/{leagueId}?u={username}. That page always shows the right league
 * (its name, the matchup and the exact moves) and then hands off to Sleeper
 * with a plain instruction for switching leagues there. A sleeper.com link
 * in a lineup button is a lint failure (lintLineupLinks).
 */

import { decodeEntities, nameKey } from "@/lib/email/trade-desk/lint";
import { buttonLeagueName } from "./panel";

export { buttonLeagueName };

export const lineupPagePath = (leagueId: string, username: string) =>
  `/lineup/${encodeURIComponent(leagueId)}?u=${encodeURIComponent(username)}`;

export function lineupPageHref(appUrl: string, leagueId: string, username: string): string {
  return `${appUrl.replace(/\/+$/, "")}${lineupPagePath(leagueId, username)}`;
}

/** Sleeper's web lineup page. Only the lineup page's own handoff button uses it. */
export const sleeperWebLineupHref = (leagueId: string) => `https://sleeper.com/leagues/${encodeURIComponent(leagueId)}/team`;

/** League id a lineup-page URL points at, or null when the URL is not one. */
export function leagueIdOfLineupHref(href: string): string | null {
  const m = /\/lineup\/([^/?#]+)\?u=[^&#]+/.exec(href);
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * QA (owner feedback 2026-11-29): every lineup button in an email must land
 * on the league it names. Checks each anchor whose text names a league (or
 * sits in that league's games row) resolves to that league's id, and that no
 * lineup button points straight at sleeper.com.
 */
export function lintLineupLinks(html: string, leagues: Array<{ leagueId: string; leagueName: string }>): string[] {
  const out: string[] = [];
  const ids = new Set(leagues.map((l) => l.leagueId));
  const anchors = [...html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: decodeEntities(m[1]),
    text: decodeEntities(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(),
  }));
  // Longest name first, so "12 Man. Dynasty" is not read as "12 Man.".
  const byLength = [...leagues]
    .map((l) => ({ ...l, key: nameKey(buttonLeagueName(l.leagueName).replace(/\.+$/, "")) }))
    .filter((l) => l.key.length > 0)
    .sort((x, y) => y.key.length - x.key.length);
  for (const a of anchors) {
    if (!/lineup|^(Fix|Check|Open)\b/i.test(a.text)) continue;
    if (/sleeper\.(com|app)/.test(a.href)) {
      out.push(`lineup button "${a.text}" links straight to Sleeper, which opens the last-viewed league on a phone`);
      continue;
    }
    const id = leagueIdOfLineupHref(a.href);
    if (!id) {
      out.push(`lineup button "${a.text}" does not link to a league lineup page`);
      continue;
    }
    if (!ids.has(id)) out.push(`lineup button "${a.text}" links to a league that is not in this email (${id})`);
    const textKey = nameKey(a.text);
    const named = byLength.find((l) => textKey.includes(l.key));
    if (!named) out.push(`lineup button "${a.text}" does not say which league it opens`);
    else if (named.leagueId !== id) out.push(`button "${a.text}" names ${named.leagueName.trim()} but opens league ${id}`);
  }
  return out;
}
