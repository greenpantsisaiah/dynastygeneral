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
import { endSentence } from "../src/lib/voice/end-sentence";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { REPLY_HOW, SOFT_ASK_BANNED, replyAsk, thinnestRoom } from "../src/lib/voice/reply-ask";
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

/** A decision ask: ends with a one-word reply instruction, carries no soft phrase. */
function isDecisionAsk(a: string): boolean {
  const lower = a.toLowerCase();
  return /Reply (yes or no|sell or hold|fix or ride|with its name|with the player)\.$/.test(a) && !SOFT_ASK_BANNED.some((b) => lower.includes(b));
}

async function main() {
  console.log("1. replyAsk: every branch is a decision with a one-word answer");
  const room = { leagueName: "12 Man.", position: "TE", rank: 11, total: 12 };
  const asks = {
    none: replyAsk({ leagueCount: 0 }),
    trade: replyAsk({ leagueCount: 3, trades: 1 }),
    trades: replyAsk({ leagueCount: 3, trades: 2 }),
    call: replyAsk({ leagueCount: 3, call: true }),
    claim: replyAsk({ leagueCount: 3, claim: { leagueName: "Europa", add: "Jake Tonges" } }),
    offseason: replyAsk({ leagueCount: 3, offseason: [{ leagueName: "A", name: "Old Vet", lost: 2 }, { leagueName: "B", name: "Older Vet", lost: 6 }] }),
    room: replyAsk({ leagueCount: 3, thinnest: room }),
    strongRoom: replyAsk({ leagueCount: 3, thinnest: { ...room, rank: 3 } }),
    lastOne: replyAsk({ leagueCount: 1, leagueNames: ["777."] }),
    lastMany: replyAsk({ leagueCount: 3, leagueNames: ["A", "B", "C"] }),
  };
  for (const [k, a] of Object.entries(asks)) check(`${k}: "${a}"`, isDecisionAsk(a), a);
  check("trade beats a claim", replyAsk({ leagueCount: 1, trades: 1, claim: { leagueName: "x", add: "y" } }).startsWith("Will you make this trade"));
  check("the offseason ask names the biggest drop", asks.offseason.includes("Older Vet in B"));
  check("the room ask names the league, the room and its rank, one period after a name ending in one", asks.room === "Your TE room is 11th of 12 in 12 Man. Fixing it or riding it out? Reply fix or ride.", asks.room);
  check("a room in the top half is not called a hole", !asks.strongRoom.includes("room"));
  check("last resort is a decision, never a survey (design-qa on #749)", asks.lastOne === "What's one call in 777. you're stuck on? Reply with the player." && !/worth reading/i.test(asks.lastMany), asks.lastOne);
  const { roomsActionable } = await import("../src/lib/decisions/character");
  const base = { posture: null, strongest: null, weakest: { position: "TE", rank: 11, total: 12 }, rival: null };
  const me = (title_pct: number) => ({ wins: 5, losses: 9, ties: 0, title_pct, playoff_pct: 0.1 });
  const br = (kind: "alive" | "eliminated" | "consolation") => ({ kind, wins: 6, losses: 8, ties: 0, round: 1, title_pct: null });
  check("rooms: dynasty can always act", roomsActionable({ ...base, kind: "dynasty", me: null, bracket: br("eliminated") } as never));
  check("rooms: eliminated best ball cannot", !roomsActionable({ ...base, kind: "best_ball", me: null, bracket: br("eliminated") } as never));
  check("rooms: redraft alive in the bracket can", roomsActionable({ ...base, kind: "redraft", me: null, bracket: br("alive") } as never));
  check("rooms: redraft long shot (2% title) cannot", !roomsActionable({ ...base, kind: "redraft", me: me(0.02) } as never));
  check("rooms: redraft contender (20% title of 12) can", roomsActionable({ ...base, kind: "redraft", me: me(0.2) } as never));
  check("thinnestRoom picks the deepest hole by rank share", thinnestRoom([{ ...room, rank: 6, total: 12 }, { ...room, leagueName: "B", rank: 9, total: 10 }, null])?.leagueName === "B");
  check("the reply instruction is one line, no feelings", REPLY_HOW === "Hit reply. One word is fine. I read every reply.");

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
  check("free stays free comes first (C-029), then what it buys (C-066), then the lock and cap (C-028)", p8.lines[0] === c("C-029") && p8.lines[1] === FOUNDER_PRO_ADDS.replace(/^Founder Pro /, "It ") && p8.lines[2] === "Your price stays the same for as long as you keep it. First 100 accounts only." && c("C-028").includes("Your price stays the same for as long as you keep it.") && c("C-028").includes("first 100 accounts"));
  check("says \"Founder Pro\" at most once in the body", p8.lines.join(" ").split("Founder Pro").length <= 2, p8.lines.join(" "));
  check("the action is the trial, with renewal terms", p8.cta === "Start the 14-day free trial" && /Renews until you cancel/.test(p8.terms));
  check("Pro no longer claims Coach chats on every device (free since the history route opened to every account)", !/Coach chats/.test(FOUNDER_PRO_ADDS));
  const register = readFileSync("docs/team/claims-register.md", "utf8");
  for (const id of ["C-065", "C-066"]) check(`${id} is in the claims register`, register.includes(`| ${id} |`));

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
  const { founderAsk } = await import("../src/lib/email/trade-desk/render");
  const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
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
    const model = buildTradeDeskModel({ ownerName: "x", sleeperUsername: snap.user.username, tier: "pro", resultsWeek: built.resultsWeek, leagues: built.leagues, seasonStartDate: ns.season_start_date, now });
    const ask = founderAsk(model);
    check(`${label} brief: closes on a decision ("${ask}")`, isDecisionAsk(ask) && brief.text.includes(ask), ask);
    check(`${label} brief: no soft close anywhere`, !SOFT_ASK_BANNED.some((b) => brief.text.toLowerCase().includes(b)));

    const welcome = composeWelcomeFromLeagues({
      username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
      unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: built.leagues,
      resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now,
    });
    const wAsk = welcome.text.split("\n").find((l) => /^(Will you|Your \w+ room|Putting in|Shopping|Which Sleeper|Which league|What's one call)/.test(l)) ?? "";
    check(`${label} welcome: closes on a decision ("${wAsk}")`, isDecisionAsk(wAsk), welcome.text.slice(-900));
    check(`${label} welcome: the old feelings ask is gone`, !/care about most/i.test(welcome.text) && !SOFT_ASK_BANNED.some((b) => welcome.text.toLowerCase().includes(b)));
    if (/room is \d+\w\w of \d+ in /.test(wAsk)) {
      const league = wAsk.split(" in ")[1].split(" Fixing")[0].replace(/\.$/, "");
      const tile = welcome.tiles.find((t) => endSentence(t.leagueName.trim()).replace(/\.$/, "") === league);
      check(`${label} welcome: the room ask names a league the email shows`, !!tile, league);
      check(`${label} welcome: the room ask names a team that can still act on it`, !!tile?.roomsActionable, league);
    }
    // Every league as a one-league reader: never a room ask for a team that is out (design-qa on #749).
    for (const l of built.leagues) {
      const one = composeWelcomeFromLeagues({
        username: snap.user.username, displayName: snap.user.display_name, tier: "pro", appUrl: "https://dynastygeneral.app",
        unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street, Chicago, IL", leagues: [l],
        resultsWeek: built.resultsWeek, season: ns.season, seasonStartDate: ns.season_start_date, now,
      });
      const a1 = one.text.split("\n").find((x) => /^(Will you|Your \w+ room|Putting in|Shopping|Which Sleeper|Which league|What's one call)/.test(x)) ?? "";
      const out = one.tiles.some((t) => !t.roomsActionable);
      check(`${label} ${l.leagueName.trim()} alone: decision ask${out && /room is/.test(a1) ? " (BAD: room ask for a team that is out)" : ""}`, isDecisionAsk(a1) && !(out && /room is/.test(a1)), a1);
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
  const soft = walk("src").filter((f) => !f.endsWith("reply-ask.ts") && /care about most|See Founder Pro<|What would you want this email|See Pro tier features/.test(readFileSync(f, "utf8")));
  check("no source file carries the retired soft asks", soft.length === 0, soft.join(", "));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
