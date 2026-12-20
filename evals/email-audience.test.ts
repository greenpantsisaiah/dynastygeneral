/**
 * Test sends read as tests, and one person gets one copy (Isaiah,
 * 2026-12-08). The Week 13 brief put six emails in his inbox in a minute:
 * four went to his test aliases (isaiah+adwalk1/2/3, isaiah+dgtest) under
 * subjects identical to a customer's, and two more were the same "2 claims
 * worth making: add Mason Rudolph in 12 Man." brief as the dgtest copy. He
 * could not tell tests from real sends, so he could not tell if anything
 * was wrong.
 *
 * Locks: (1) audienceFor marks team aliases, agent tags and test domains as
 * tests and keeps a customer's own plus address and the founder's own
 * address real; (2) planAudience sends one copy per inbox + Sleeper user
 * and skips a test account that reads a customer's Sleeper user; (3) a
 * real-league brief rendered for a test account carries "[Test]" and the
 * banner while the customer's copy is byte-identical; (4) every content
 * send (brief, game day, welcome) goes through the rule.
 *
 *   npx tsx --tsconfig tsconfig.json evals/email-audience.test.ts
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { audienceFor, inboxKey, markForAudience, planAudience, TEST_SUBJECT_PREFIX, type AudienceConfig } from "../src/lib/email/audience";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const FOUNDER = "isaiah@nextupleader.com";
// Env as production has it: the founder on ADMIN_EMAILS.
const cfg: AudienceConfig = { team: new Set([FOUNDER]) };
// No env at all: the journey account's inbox still makes the aliases tests.
const bare: AudienceConfig = { team: new Set() };

console.log("audienceFor");
for (const a of ["isaiah+adwalk1@nextupleader.com", "isaiah+adwalk2@nextupleader.com", "isaiah+adwalk3@nextupleader.com", "isaiah+dgtest@nextupleader.com", "ISAIAH+AdWalk1@NextUpLeader.com", "fan+qa1@gmail.com", "x@example.com"]) {
  check(`${a} is a test account`, audienceFor(a, cfg) === "test");
}
for (const a of ["isaiah+adwalk1@nextupleader.com", "isaiah+dgtest@nextupleader.com"]) {
  check(`${a} is a test account with no env set`, audienceFor(a, bare) === "test");
}
for (const a of [FOUNDER, "fan@gmail.com", "fan+dynasty@gmail.com", "coach.bob@yahoo.com"]) {
  check(`${a} is a real account`, audienceFor(a, cfg) === "customer");
}

console.log("inboxKey");
check("plus tag dropped", inboxKey("Isaiah+adwalk1@NextUpLeader.com") === FOUNDER);
check("gmail dots dropped", inboxKey("first.last@gmail.com") === inboxKey("firstlast+x@googlemail.com"));
check("dots kept off gmail", inboxKey("first.last@yahoo.com") !== inboxKey("firstlast@yahoo.com"));

console.log("planAudience: the Dec 8 Week 13 inbox");
const rows = [
  { userId: "adwalk1", email: "isaiah+adwalk1@nextupleader.com", sleeperUsername: "apollo_tester" },
  { userId: "adwalk2", email: "isaiah+adwalk2@nextupleader.com", sleeperUsername: "bghostine76" },
  { userId: "adwalk3", email: "isaiah+adwalk3@nextupleader.com", sleeperUsername: "griddy_tester" },
  { userId: "dgtest", email: "isaiah+dgtest@nextupleader.com", sleeperUsername: "izzydabomb" },
  { userId: "real", email: "founder.personal@gmail.com", sleeperUsername: "izzydabomb" },
  { userId: "real-dots", email: "founder.per.sonal@gmail.com", sleeperUsername: "IzzyDaBomb" },
  { userId: "fan1", email: "fan@gmail.com", sleeperUsername: "fan1" },
  { userId: "fan1-other-inbox", email: "fan@work.com", sleeperUsername: "fan1" },
  { userId: "nouser", email: "new@gmail.com", sleeperUsername: null },
  { userId: "nouser2", email: "new+2@gmail.com", sleeperUsername: null },
];
// Shuffle: the plan must not depend on query order.
for (const order of [rows, [...rows].reverse()]) {
  const p = planAudience(order, cfg);
  const sends = ["real", "real-dots"].filter((u) => p.get(u)?.duplicateOf === null);
  check("one copy for the two real izzydabomb accounts on one Gmail inbox", sends.length === 1 && p.get(sends[0])?.audience === "customer", sends.join(","));
  check("the other one is skipped as its duplicate", ["real", "real-dots"].filter((u) => u !== sends[0]).every((u) => p.get(u)?.duplicateOf === sends[0]));
  check("dgtest (izzydabomb) is skipped as a duplicate of the real izzydabomb copy", p.get("dgtest")?.duplicateOf === sends[0]);
  check("the ad walk-through accounts still send, as tests", ["adwalk1", "adwalk2", "adwalk3"].every((u) => p.get(u)?.audience === "test" && p.get(u)?.duplicateOf === null));
  check("a customer on two different inboxes gets both (could be two people)", p.get("fan1")?.duplicateOf === null && p.get("fan1-other-inbox")?.duplicateOf === null);
  check("accounts with no Sleeper user are never merged", p.get("nouser")?.duplicateOf === null && p.get("nouser2")?.duplicateOf === null);
}

async function realLeague() {
  console.log("a real-league brief, marked for a test account");
  process.env.EMAIL_UNSUBSCRIBE_SECRET ||= "audience-test-secret";
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
  restore();
  console.warn = quiet.warn;
  console.error = quiet.error;
  const brief = composeWeeklyBrief({
    ownerName: "Izzy", sleeperUsername: snap.user.username, tier: "pro", leagues, resultsWeek, nflWeek: ns.week,
    seasonStartDate: ns.season_start_date, season: ns.season, appUrl: "https://dynastygeneral.app",
    unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Main St", sendDate: now, preview: false,
  });
  const email = { subject: brief.subject, html: brief.html, text: brief.text };
  const test = markForAudience(email, { audience: "test", email: "isaiah+dgtest@nextupleader.com", sleeperUsername: snap.user.username });
  const real = markForAudience(email, { audience: "customer", email: FOUNDER, sleeperUsername: snap.user.username });
  check("test subject starts [Test]", test.subject === `${TEST_SUBJECT_PREFIX} ${brief.subject}`, test.subject);
  check("test banner names the account and the Sleeper user", test.html.includes("isaiah+dgtest@nextupleader.com") && test.html.includes(snap.user.username) && test.html.includes("No customer got this copy"));
  check("test banner sits right after <body>", /<body[^>]*>\s*<table[^>]*bgcolor="#5B2A86"/.test(test.html));
  check("text twin opens with TEST.", test.text.startsWith("TEST. "));
  check("the customer's copy is unchanged", real.subject === brief.subject && real.html === brief.html && real.text === brief.text);
  check("marking twice does not stack prefixes", markForAudience(test, { audience: "test", email: "a+qa@x.com", sleeperUsername: null }).subject.startsWith(`${TEST_SUBJECT_PREFIX} ${brief.subject.slice(0, 5)}`));
  check("test banner has no em dash", !/—/.test(test.html));
}

function wiring() {
  console.log("every content send goes through the rule");
  const root = process.cwd();
  const CONTENT = ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts", "src/lib/email/welcome-send.ts", "src/lib/email/welcome-resend.ts"];
  for (const f of CONTENT) {
    const src = readFileSync(join(root, f), "utf8");
    check(`${f} marks test accounts (markForAudience)`, /markForAudience\(/.test(src));
    check(`${f} sends the marked subject`, /subject: (preview \? `\[Preview\] \$\{marked\.subject\}` : )?marked\.subject/.test(src));
  }
  for (const f of CONTENT.slice(0, 2)) {
    const src = readFileSync(join(root, f), "utf8");
    check(`${f} plans the audience (loadAudiencePlan) and skips duplicates`, /loadAudiencePlan\(/.test(src) && /duplicateOf/.test(src));
  }
}

realLeague()
  .then(() => {
    wiring();
    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
