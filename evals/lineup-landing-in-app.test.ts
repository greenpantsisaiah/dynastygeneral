/**
 * The lineup page keeps users in the app (Isaiah, 2026-12-04, 12 Man.).
 *
 * He tapped "Check 12 Man." on /home, read the call on /lineup/{id}, wanted
 * more, and tapped "Open 12 Man. in Sleeper". Sleeper opened a different
 * league: its phone app opens the last league viewed, and no link picks one.
 * His question: why send him to Sleeper at all when our own league page has
 * the deeper read?
 *
 * Then (Isaiah, 2026-12-05, Finders Keepers): the email's "Fix Finders Keepers
 * lineup" button landed on more advice, and he made the change through the
 * small Sleeper link. A "Fix" button must land on the fix.
 *
 * On the committed real-league snapshot, for every league the user is in
 * (12 Man. first), the rendered lineup page must:
 *   - with a change to make: list it as steps (no long call paragraph), check
 *     the league name above the button, and make "Make the change in Sleeper"
 *     the first and only filled button; our league page and Coach secondary,
 *   - with nothing to change: make our own league page its main action, read
 *     as this user, with Sleeper a secondary link,
 *   - offer Coach opened on this lineup,
 *   - never name a league on a Sleeper label or promise to open one in Sleeper.
 *
 *   npx tsx --tsconfig tsconfig.json evals/lineup-landing-in-app.test.ts
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { readFileSync } from "node:fs";
import { BuildingPage, LEAGUE_BUILD_STEPS } from "../src/components/home/building-page";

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
  const { buildLineupLanding, SLEEPER_OPEN_LABEL } = await import("../src/lib/email/game-day/landing");
  const { collectMoves } = await import("../src/lib/email/game-day/panel");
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

    const league = anchors.find((a) => a.action === "league");
    if (v.verb === "Fix") {
      // Isaiah, 2026-12-05: "email says to fix as CTA, so I expect next screen to be a spot I fix it." The Fix page IS the fix step.
      check(`${name}: a page with a change lists it as steps`, v.steps.length > 0 && v.steps.every((s) => text.includes(s.replace(/\.$/, ""))), v.steps.join(" | "));
      check(`${name}: the fix page does not repeat the long call paragraph`, !text.includes(v.call), v.call.slice(0, 60));
      check(`${name}: the first link on the fix page is Sleeper, styled as the main button`, first?.action === "sleeper" && /bg-accent/.test(first.attrs), JSON.stringify(first));
      check(`${name}: the Sleeper button says to make the change and names no league`, !!sleeper && /^Make (the change|these changes) in Sleeper/.test(sleeper.text) && !sleeper.text.includes(name), sleeper?.text);
      check(`${name}: the league-name check sits above the Sleeper button`, text.indexOf(`says "${name.replace(/\.+$/, "")}"`) >= 0 && text.indexOf(`says "${name.replace(/\.+$/, "")}"`) < text.indexOf(sleeper?.text ?? "\u0000"), text.slice(0, 400));
      check(`${name}: our breakdown is a secondary link, as this user`, league?.href === `/leagues/${lg.league_id}?username=${USER}` && !/bg-accent/.test(league.attrs), JSON.stringify(league));
      check(`${name}: no other primary button competes with Sleeper`, !primary, JSON.stringify(primary));
    } else {
      check(`${name}: the first link on the page is the main action`, first?.action === "primary", JSON.stringify(first));
      check(`${name}: the main action opens our league page as this user`, primary?.href === `/leagues/${lg.league_id}?username=${USER}`, primary?.href);
      check(`${name}: the main action is styled as the primary button and names no app but ours`, !!primary && /bg-accent/.test(primary.attrs) && !/sleeper/i.test(primary.text), primary?.text);
      check(`${name}: Sleeper is a secondary link whose label names no league`, !!sleeper && !sleeper.text.includes(name) && !/bg-accent/.test(sleeper.attrs), JSON.stringify(sleeper));
      check(`${name}: the Sleeper label just opens Sleeper (${v.verb})`, !!sleeper && sleeper.text.startsWith(SLEEPER_OPEN_LABEL), `${v.verb} | ${sleeper?.text}`);
      check(`${name}: a call with nothing to change never says to change anything`, !/make the change|before you change/i.test(text), text.match(/[^.]*(make the change|before you change)[^.]*/i)?.[0]);
      check(`${name}: no steps on a page with nothing to change`, v.steps.length === 0, v.steps.join(" | "));
    }
    if (lineup) {
      check(`${name}: Coach opens on this lineup`, !!coach && coach.href.startsWith(`/leagues/${lg.league_id}/coach?username=${USER}&season=${ns.season}&ask=`), coach?.href);
    }
    if (v.verb === "Fix" && lineup) {
      // His exact case (Dec 5, Finders Keepers): the email card said "Start Kyle Monangai for Jadarian Price", button
      // "Fix Finders Keepers lineup", and the page must land on that step. As a rule over every Fix league, so a
      // refreshed snapshot keeps it: the email's first move for this league is a step on the page it opens.
      const firstMove = collectMoves({ ...res.panel, leagues: [lineup] })[0];
      // Same verb and same players (an empty-slot fill is worded "your empty QB" in the email and "the empty QB slot" on the page).
      const players = firstMove?.row.match(/[A-Z][\w.'-]+(?: [A-Z][\w.'-]+)+/g) ?? [];
      const verb = firstMove?.row.split(" ")[0] ?? "\u0000";
      check(`${name}: the email's first move is a step on the page the Fix button opens`, !!firstMove && players.length > 0 && v.steps.some((s) => s.startsWith(`${verb} `) && players.every((n) => s.includes(n))), `${firstMove?.row} || ${v.steps.join(" | ")}`);
    }
    check(`${name}: no link sends the main path to sleeper.com`, anchors.filter((a) => /sleeper\.(com|app)/.test(a.href)).every((a) => a.action === "sleeper"), anchors.map((a) => a.href).join(" "));
    check(`${name}: no copy promises to open a league in Sleeper`, !/open [^.]{0,40} in Sleeper/i.test(text), text.match(/open [^.]{0,40} in Sleeper/i)?.[0]);
  }

  // Incident #470: the league page streams a building screen first. The
  // browser journeys wait for it to clear by its aria-busy marker; if the
  // marker moves, the journeys would read the building screen as the page.
  const building = renderToStaticMarkup(React.createElement(BuildingPage, { title: "Building your league", note: "x", steps: LEAGUE_BUILD_STEPS }));
  check("building screen carries the aria-busy marker the journeys wait on", /aria-busy="true"/.test(building), building.slice(0, 120));
  const journeys = readFileSync("scripts/journeys/run.cjs", "utf8");
  check("journeys wait for the building screen to clear before reading a page", /aria-busy="true"/.test(journeys) && /await built\(page\)/.test(journeys));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
