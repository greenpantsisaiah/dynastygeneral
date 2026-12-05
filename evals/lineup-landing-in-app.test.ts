/**
 * The lineup page keeps users in the app (Isaiah, 2026-12-04, 12 Man.).
 *
 * He tapped "Check 12 Man." on /home, read the call on /lineup/{id}, wanted
 * more, and tapped "Open 12 Man. in Sleeper". Sleeper opened a different
 * league: its phone app opens the last league viewed, and no link picks one.
 * His question: why send him to Sleeper at all when our own league page has
 * the deeper read?
 *
 * On the committed real-league snapshot, for every league the user is in
 * (12 Man. first), the rendered lineup page must:
 *   - make our own league page its main action, read as this user,
 *   - offer Coach opened on this lineup,
 *   - keep Sleeper as a secondary link that names no league,
 *   - never promise to open a league in Sleeper, in any copy.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lineup-landing-in-app.test.ts
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "ok " : "FAIL"} ${name}${!ok && detail ? `\n       ${detail}` : ""}`);
}

const USER = "izzydabomb";
const TWELVE_MAN = "1360709342365519872";

async function main() {
  const snap = loadRealLeagueSnapshot(USER);
  installSnapshotFetch(snap);
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { buildLineupLanding, SLEEPER_CHANGE_LABEL, SLEEPER_OPEN_LABEL } = await import("../src/lib/email/game-day/landing");
  const { LineupLandingView } = await import("../src/components/lineup/lineup-landing");
  const ns = snap.nfl_state as { season: string; week: number };
  const leagues = (snap.leagues as Array<{ league: { league_id: string; name: string } }>).map((l) => l.league);
  const ordered = [...leagues].sort((a, b) => (a.league_id === TWELVE_MAN ? -1 : b.league_id === TWELVE_MAN ? 1 : 0));
  check("the snapshot has 12 Man.", ordered[0]?.league_id === TWELVE_MAN, ordered.map((l) => l.name).join(", "));

  for (const lg of ordered) {
    const res = await loadLineupPanel({ username: USER, season: ns.season, week: ns.week, now: new Date(snap.captured_at), logTag: "eval", onlyLeagueId: lg.league_id });
    if ("error" in res) {
      check(`${lg.name}: lineup read`, false, res.error);
      continue;
    }
    const lineup = res.panel.leagues.find((l) => l.leagueId === lg.league_id) ?? null;
    const skipped = res.panel.skipped[0]?.reason ?? null;
    const v = buildLineupLanding({ leagueId: lg.league_id, leagueName: lg.name, week: ns.week, lineup, skipped, username: USER, season: ns.season });
    const html = renderToStaticMarkup(React.createElement(LineupLandingView, { v }));
    const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
      attrs: m[1],
      href: (m[1].match(/href="([^"]*)"/)?.[1] ?? "").replace(/&amp;/g, "&"),
      action: m[1].match(/data-action="([^"]*)"/)?.[1] ?? null,
      text: m[2].replace(/<[^>]+>/g, "").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").trim(),
    }));
    const text = html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
    const name = lg.name.trim();
    const primary = anchors.find((a) => a.action === "primary");
    const coach = anchors.find((a) => a.action === "coach");
    const sleeper = anchors.find((a) => a.action === "sleeper");
    const first = anchors[0];

    check(`${name}: the first link on the page is the main action`, first?.action === "primary", JSON.stringify(first));
    check(`${name}: the main action opens our league page as this user`, primary?.href === `/leagues/${lg.league_id}?username=${USER}`, primary?.href);
    check(`${name}: the main action is styled as the primary button and names no app but ours`, !!primary && /bg-accent/.test(primary.attrs) && !/sleeper/i.test(primary.text), primary?.text);
    if (lineup) {
      check(`${name}: Coach opens on this lineup`, !!coach && coach.href.startsWith(`/leagues/${lg.league_id}/coach?username=${USER}&season=${ns.season}&ask=`), coach?.href);
    }
    check(`${name}: Sleeper is a secondary link whose label names no league`, !!sleeper && !sleeper.text.includes(name) && !/bg-accent/.test(sleeper.attrs), JSON.stringify(sleeper));
    // design-qa on #400: "Make the change" only when the call has a change; skipped, kicked off, optimal and unread states just open Sleeper.
    const expected = v.verb === "Fix" ? SLEEPER_CHANGE_LABEL : SLEEPER_OPEN_LABEL;
    check(`${name}: the Sleeper label follows the call (${v.verb})`, !!sleeper && sleeper.text.startsWith(expected), `${v.verb} | ${sleeper?.text}`);
    check(`${name}: a call with nothing to change never says to change anything`, v.verb === "Fix" || !/make the change|before you change/i.test(text), text.match(/[^.]*(make the change|before you change)[^.]*/i)?.[0]);
    check(`${name}: no link sends the main path to sleeper.com`, anchors.filter((a) => /sleeper\.(com|app)/.test(a.href)).every((a) => a.action === "sleeper"), anchors.map((a) => a.href).join(" "));
    check(`${name}: no copy promises to open a league in Sleeper`, !/open [^.]{0,40} in Sleeper/i.test(text), text.match(/open [^.]{0,40} in Sleeper/i)?.[0]);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
