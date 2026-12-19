/**
 * Closing CTAs: the founder's reply ask and the Founder Pro pitch.
 *
 * Isaiah 2026-12-15 on the welcome email's close ("Which of these teams do
 * you care about most? Hit reply..." then the price and "See Founder Pro"):
 * "That CTA is weak." The class: a close that asks for feelings instead of a
 * decision, and an offer with no reason tied to the reader. Fixed at the
 * shared layer (`replyAsk` in src/lib/voice/reply-ask.ts, `founderProPitch`
 * in src/lib/billing/founder-pro-pitch.ts); this test runs both emails on the
 * committed real-league snapshot (regular season and a playoff week) and
 * fails if either close goes soft again.
 *
 *   npx tsx --tsconfig tsconfig.json evals/cta-copy.test.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { FOUNDER_REPLY, SOFT_ASK_BANNED } from "../src/lib/voice/reply-ask";
import { founderProPitch } from "../src/lib/billing/founder-pro-pitch";
import { FOUNDER_PRO_ADDS } from "../src/lib/billing/founder-pro";
import { FOUNDER_PRO_LINES } from "../src/lib/landing/pricing-includes";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

async function main() {
  console.log("1. The founder close: replies reach a person; the email's action is its buttons (Isaiah 2026-12-18)");
  check("one plain line, no prompt", FOUNDER_REPLY === "Questions, or a number that looks wrong? Reply to this email. It comes straight to me.");
  check("the close carries no soft or prompt phrase", !SOFT_ASK_BANNED.some((x) => FOUNDER_REPLY.toLowerCase().includes(x)));

  console.log("2. founderProPitch: free first, a question tied to the reader, approved claim rows only");
  const c = (id: string) => FOUNDER_PRO_LINES.find((l) => l.claim === id)!.text;
  const p8 = founderProPitch(8);
  const p1 = founderProPitch(1);
  check("names the reader's league count", p8.head === "Worth $10 a month for an analyst on all 8 of your leagues?", p8.head);
  check("one league reads singular", p1.head === "Worth $10 a month for an analyst on your league?", p1.head);
  // Each reader gets their own count, never a fixed number (merge seat on #749).
  for (const n of [2, 3, 5, 14]) {
    check(`head counts ${n} leagues`, founderProPitch(n).head.includes(`all ${n} of your leagues`), founderProPitch(n).head);
  }
  check("free stays free comes first (C-029), then what it buys (C-068), then the lock and cap (C-028)", p8.lines[0] === c("C-029") && p8.lines[1] === FOUNDER_PRO_ADDS.replace(/^Founder Pro /, "It ") && p8.lines[2] === "Your price stays the same for as long as you keep it. First 100 accounts only." && c("C-028").includes("Your price stays the same for as long as you keep it.") && c("C-028").includes("first 100 accounts"));
  check("says \"Founder Pro\" at most once in the body", p8.lines.join(" ").split("Founder Pro").length <= 2, p8.lines.join(" "));
  check("the action is the trial, with renewal terms", p8.cta === "Start the 14-day free trial" && /Renews until you cancel/.test(p8.terms));
  check("Pro no longer claims Coach chats on every device (free since the history route opened to every account)", !/Coach chats/.test(FOUNDER_PRO_ADDS));
  const register = readFileSync("docs/team/claims-register.md", "utf8");
  for (const id of ["C-067", "C-068"]) check(`${id} is in the claims register`, register.includes(`| ${id} |`));

  console.log("3. Real-league snapshot: the welcome email and the brief close on a decision");
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, info: console.info };
  console.warn = () => {};
  console.error = () => {};
  console.info = () => {};
  const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { composeWelcomeFromLeagues } = await import("../src/lib/email/welcome-send");
  const { founderProOpen } = await import("../src/lib/billing/founder-pro-open");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const reg = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, withCharacter: true });
  const regPlans = reg.leagues.filter((l) => l.playoffRules?.playoffWeekStart);
  const playoffWeek = Math.min(...regPlans.map((l) => l.playoffRules!.playoffWeekStart!));
  const po = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: playoffWeek, seasonType: "regular", logTag: "eval", now, withCharacter: true });
  Object.assign(console, quiet);

  for (const [label, built, week] of [["regular season", reg, ns.week], ["playoff week", po, playoffWeek]] as const) {
    const brief = composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username, tier: "pro",
      leagues: built.leagues, resultsWeek: built.resultsWeek, nflWeek: week, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)", sendDate: now, preview: true,
    });
    check(`${label} brief: closes on the founder line, no reply prompt`, brief.text.includes(FOUNDER_REPLY) && !SOFT_ASK_BANNED.some((b) => brief.text.toLowerCase().includes(b)));

    const welcome = composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
      unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: built.leagues,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now,
    });
    check(`${label} welcome: closes on the founder line, no reply prompt (Isaiah 12-18: "reply to the email like it's a prompt?")`, welcome.text.includes(FOUNDER_REPLY) && !SOFT_ASK_BANNED.some((b) => welcome.text.toLowerCase().includes(b)), welcome.text.slice(-900));
    for (const l of built.leagues) {
      const one = composeWelcomeFromLeagues({
        username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: [l],
        resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now,
      });
      check(`${label} ${l.leagueName.trim()} alone: no reply prompt`, one.text.includes(FOUNDER_REPLY) && !SOFT_ASK_BANNED.some((b) => one.text.toLowerCase().includes(b)));
    }
    if (founderProOpen()) {
      const pitch = founderProPitch(built.leagues.length);
      check(`${label} welcome: Pro pitch names this reader's ${built.leagues.length} leagues`, welcome.text.includes(pitch.head) && welcome.html.includes(pitch.head.replace("$", "$")), pitch.head);
      check(`${label} welcome: one tap to checkout, no "See Founder Pro"`, welcome.html.includes("/api/checkout?plan=pro_monthly") && !welcome.text.includes("See Founder Pro") && !welcome.html.includes("See Founder Pro"));
      check(`${label} welcome: lint clean`, welcome.lint.length === 0, welcome.lint.join(" | "));
    }
  }

  console.log("4. No surface keeps the old asks");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
    });
  const soft = walk("src").filter((f) => !f.endsWith("reply-ask.ts") && /care about most|See Founder Pro<|What would you want this email|See Pro tier features|Reply fix or ride|One word is fine/.test(readFileSync(f, "utf8")));
  check("no source file carries the retired soft asks", soft.length === 0, soft.join(", "));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
