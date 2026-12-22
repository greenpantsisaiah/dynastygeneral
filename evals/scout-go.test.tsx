/**
 * The scout form works before its script loads (Dec 20). 338 of 349 scout-ad
 * visits this week came from Facebook's or Instagram's in-app browser; on
 * Slow 4G the form shows about 2 s before the script takes it over, and a tap
 * in that window reloaded the landing and threw the username away. The form
 * now sends a plain GET to /api/scout-go, which opens the same URL the
 * script would: the scouted league, the ad's tags, the section.
 *
 *   npx tsx --tsconfig tsconfig.json evals/scout-go.test.tsx
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { scoutGoUrl } from "../src/lib/scout/scout-go";
import { ScoutUsernameForm } from "../src/components/scout/scout-username-form";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const O = "https://www.dynastygeneral.app";
console.log("1. The fallback opens what the script would");
const t = scoutGoUrl({ username: " @izzydabomb ", at: "you", referer: `${O}/team-type?utm_source=facebook&utm_campaign=team-type-1&utm_content=nine`, origin: O });
check("team-type: league, tags and #you", t === "/my-league/izzydabomb?utm_source=facebook&utm_campaign=team-type-1&utm_content=nine#you", t);
const m = scoutGoUrl({ username: "Big Dawg", at: null, referer: `${O}/my-league?utm_source=facebook&username=old`, origin: O });
check("my-league: name encoded, stale username tag dropped, no section", m === "/my-league/Big%20Dawg?utm_source=facebook", m);
const o = scoutGoUrl({ username: "x", at: "offseason", referer: `${O}/offseason`, origin: O });
check("offseason opens at #offseason", o === "/my-league/x#offseason", o);
const bad = scoutGoUrl({ username: "x", at: "javascript:alert(1)", referer: "https://evil.example/my-league?utm_source=spam", origin: O });
check("an unknown section and another site's tags are dropped", bad === "/my-league/x", bad);
const blank = scoutGoUrl({ username: "  ", at: "you", referer: `${O}/team-type?utm_source=facebook`, origin: O });
check("a blank submit goes back to its own landing with its tags", blank === "/team-type?utm_source=facebook", blank);
check("no referer still lands", scoutGoUrl({ username: "x", at: null, referer: null, origin: O }) === "/my-league/x");

console.log("2. The rendered form submits without its script");
for (const hash of [undefined, "you", "offseason"]) {
  const html = renderToStaticMarkup(<ScoutUsernameForm submitLabel="Go" hash={hash} />);
  check(`form (${hash ?? "no section"}) is a GET to /api/scout-go`, /<form[^>]*action="\/api\/scout-go"[^>]*method="get"/.test(html), html.match(/<form[^>]*>/)?.[0]);
  check(`form (${hash ?? "no section"}) carries its section`, hash ? html.includes(`name="at" value="${hash}"`) : !html.includes('name="at"'));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
