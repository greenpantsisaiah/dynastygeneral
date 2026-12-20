/**
 * Weekly brief email (Tuesday Trade Desk, BUILD_SPEC PR 1): one fixture per
 * edge state the spec names (trades, 0 trades, best ball only, past
 * deadline only, no leagues, 8+ leagues, sim refused), each rendered and
 * run through the content lint; free vs Pro; escaping; compliance; send
 * guard; unsubscribe tokens.
 * Run: npm run test:weekly-brief
 */

import { briefResultsWeek } from "../src/lib/email/build-brief";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SleeperMatchup } from "../src/lib/sleeper/schemas";
import { buildContendOrSellVerdict, type ContendOrSellVerdict } from "../src/lib/strategy/verdict/compose";
import { buildSimInputFromSleeper } from "../src/lib/strategy/verdict/from-sleeper";
import { DEFAULT_SIMS } from "../src/lib/strategy/verdict/season-sim";
import { lastCompletedWeek } from "../src/lib/strategy/verdict/weeks";
import { buildLeagueWeek, fmtPct, playoffRange, shiftAction } from "../src/lib/email/trade-desk/league-week";
import { buildAskLadder } from "../src/lib/strategy/verdict/ask";
import { emailedTradeRows, overlayEmailedTrades } from "../src/lib/decisions/emailed";
import type { TradeItem } from "../src/lib/decisions/items";
import { decisionItemHref } from "../src/lib/decisions/ids";
import { leagueHref } from "../src/lib/email/trade-desk/render";
import { tradeBy, tradeByAt } from "../src/lib/email/trade-desk/deadline";
import { resolveMailingAddress } from "../src/lib/email/mailing-address";
import { lintDecisionItems, BANNED_SUBJECT_LEAD, withoutScorePairs } from "../src/lib/email/trade-desk/lint";
import { inactiveRosterIds } from "../src/lib/sleeper/manager-activity";
import { playoffStatusLine } from "../src/lib/sleeper/playoff-status";
import { briefFrom } from "../src/lib/email/sender";
import { strategist } from "../src/lib/strategy/verdict/voices";
import type { DeskLeague } from "../src/lib/email/trade-desk/model";
import { briefRenderTier, composeWeeklyBrief, WEEKLY_BRIEF_TEMPLATE_VERSION } from "../src/lib/email/weekly-brief";
import { tagEmailLinks, tagUrl, untaggedAppLinks } from "../src/lib/email/link-source";
import { FLAGS } from "../src/lib/flags/registry";
import { unsubscribeToken, verifyUnsubscribeToken } from "../src/lib/email/unsubscribe";
import { owedLandingSignups, WELCOME_LAUNCHED_AT } from "../src/lib/email/welcome-send";
import { briefSendKind, emailSendStatus, honorForce, previewRecipients, resolveSendMode, versionDate, HOLD_LEAD_HOURS, OWNER_PREVIEW_EMAIL, SEND_NOW_WINDOW_HOURS } from "../src/lib/email/send-guard";
import { BRIEF_CRON, GAME_DAY_CRON, GAME_DAY_WEEKDAY, nextWeeklySend } from "../src/lib/email/brief-schedule";
import { SENTENCE_END } from "../src/lib/email/trade-desk/lint";
import { alreadySentIds, gateFromRows, holdKind, holdUrl, inNoticeWindow, noticeKind, sendLabel, sendNowKind, sendNowUrl, slotDate, verifyHold, verifySendNow, withHoldBanner } from "../src/lib/email/holds";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` (${detail})` : ""}`);
  }
}

// ---------- fixture league: 12 teams, weeks 1-11 scored, 12-14 left ----------
const ids = Array.from({ length: 12 }, (_, i) => i + 1);
const RESULTS_WEEK = 11;
function season(): Record<number, SleeperMatchup[]> {
  const out: Record<number, SleeperMatchup[]> = {};
  for (let w = 1; w <= 14; w++) {
    const rows: SleeperMatchup[] = [];
    for (let k = 0; k < 6; k++) {
      const a = ids[(k + w) % 12];
      const b = ids[(11 - k + w) % 12];
      for (const id of [a, b]) {
        const pts = w <= RESULTS_WEEK ? 90 + id * 4 + (((id * 7 + w * 13) % 21) - 10) * 2 : 0;
        rows.push({ roster_id: id, matchup_id: k + 1, points: pts, starters: [`p${id}`] } as SleeperMatchup);
      }
    }
    out[w] = rows;
  }
  return out;
}
const matchups = season();
const ME = 3; // a weak team, so the analysts lean sell
const sim = buildSimInputFromSleeper({ rosterIds: ids, matchupsByWeek: matchups, firstUnplayedWeek: RESULTS_WEEK + 1, playoffWeekStart: 15, playoffTeams: 6 });
function verdict(window: ContendOrSellVerdict["trade_window"] = { open: true, deadline_week: 12 }, tag = ""): ContendOrSellVerdict {
  const r = buildContendOrSellVerdict({
    sim,
    rosterId: ME,
    sims: 2000,
    now: new Date("2026-11-25T18:00:00Z"),
    tradeWindow: window,
    players: [
      { player_id: "old", name: `Old Receiver${tag}`, position: "WR", age: 33, value: 35, ppg_started: 16, weeks_started: 9, replacement_ppg: 8 },
      { player_id: "vet", name: `Vet Back${tag}`, position: "RB", age: 29, value: 28, ppg_started: 12, weeks_started: 9, replacement_ppg: 9 },
    ],
    buyers: () => ids.map((id) => ({ roster_id: id, label: id === 11 ? `<script>Evil</script>${tag}` : `Team ${id}${tag}`, title_pct: 0, playoff_pct: 0, startable_at_pos: id % 4, starters_at_pos: 3 })),
  });
  if (!r.ok) throw new Error(r.reason);
  // Production attaches the ask ladder in load.ts; odd buyers get none so
  // the card's "named return or no card" rule is exercised.
  for (const c of r.verdict.candidates) {
    for (const b of c.buyers) {
      b.ask = b.roster_id % 2 === 1 ? null : buildAskLadder({ targetValue: c.player.value, excludePosition: c.player.position, offers: [
        { player_id: `y${b.roster_id}`, name: `Young Piece ${b.roster_id}`, position: c.player.position === "TE" ? "WR" : "TE", value: c.player.value, age: 23 },
        { player_id: `pick:2027:2:${b.roster_id}`, kind: "pick", name: "2027 2nd", position: "PICK", value: c.player.value * 0.9, age: null },
      ] });
    }
  }
  return r.verdict;
}
const week = (bestBall = false) =>
  buildLeagueWeek({
    rosters: ids.map((id) => ({ roster_id: id, manager: `Team ${id}`, is_me: id === ME, player_ids: [`p${id}`], starters: [`p${id}`] })),
    matchupsByWeek: matchups,
    resultsWeek: RESULTS_WEEK,
    playoffWeekStart: 15,
    playoffTeams: 6,
    bestBall,
  });
const BEST_BALL = { open: false as const, reason: "best_ball" as const, deadline_week: null, label: "Best ball league: no trades, waivers or lineup moves, so there is nothing to buy or sell." };
const PAST = { open: false as const, reason: "deadline_passed" as const, deadline_week: 11, label: "Trade deadline passed after week 11, so there is nothing to buy or sell until the offseason." };
const closed = (w: typeof BEST_BALL | typeof PAST) => ({ ...verdict(w), candidates: [] });

const L = (id: string, name: string, kind: DeskLeague["kind"], v: ContendOrSellVerdict | null, bb = false): DeskLeague => ({ leagueId: id, leagueName: name, kind, verdict: v, week: week(bb) });
const compose = (leagues: DeskLeague[], tier: "free" | "pro" = "pro", ownerName = "Izzy") =>
  composeWeeklyBrief({
    ownerName, tier, leagues, resultsWeek: RESULTS_WEEK, nflWeek: 12,
    appUrl: "https://dynastygeneral.app",
    unsubscribeUrl: "https://dynastygeneral.app/api/email/unsubscribe?u=x&t=y",
    mailingAddress: "PO Box 1, Chicago IL",
    sendDate: new Date("2026-12-01T13:00:00Z"),
  });

const sv = verdict();
check("fixture: the analysts lean sell (2+ of 3)", sv.panel.voices.filter((v) => v.stance === "sell" || v.stance === "lean_sell").length >= 2, sv.panel.voices.map((v) => v.stance).join(","));

const FIXTURES: Record<string, DeskLeague[]> = {
  trades: [L("1", "Finders & Keepers", "dynasty", sv), L("2", "Jabroni", "best_ball", closed(BEST_BALL), true)],
  zero_trades: [L("1", "Europa", "dynasty", closed(PAST)), L("2", "Jabroni", "best_ball", closed(BEST_BALL), true)],
  best_ball_only: [L("2", "Jabroni", "best_ball", closed(BEST_BALL), true)],
  past_deadline_only: [L("1", "Europa", "dynasty", closed(PAST))],
  no_leagues: [],
  many_leagues: Array.from({ length: 9 }, (_, i) => L(`m${i}`, `League ${i + 1}`, i % 2 ? "redraft" : "dynasty", i < 4 ? verdict({ open: true, deadline_week: 12 }, ` ${i + 1}`) : closed(PAST))),
  sim_refused: [{ leagueId: "r", leagueName: "Too Early", kind: "redraft", verdict: null, week: null, note: "No read this week (not enough scored weeks this season to estimate weekly variance)." }],
};

console.log("\n── every edge fixture renders lint-clean (free and pro) ──");
for (const [name, leagues] of Object.entries(FIXTURES)) {
  for (const tier of ["free", "pro"] as const) {
    const b = compose(leagues, tier);
    check(`${name} / ${tier}: lint clean`, b.lint.length === 0, b.lint.join(" | "));
    // RENDER_DIR=<dir> writes each fixture for screenshots (QUALITY_BAR item 3).
    if (process.env.RENDER_DIR) writeFileSync(join(process.env.RENDER_DIR, `fixture_${name}_${tier}.html`), b.html);
  }
}

console.log("\n── trade cards ──");
const pro = compose(FIXTURES.trades, "pro");
const free = compose(FIXTURES.trades, "free");
check("one card for the open league, none for best ball", (pro.text.match(/WORTH TRYING/g) ?? []).length === 1);
check("card is phrased as an attempt to a short buyer", /Offer (Old Receiver|Vet Back) to Team \d+, who (is short a starting|has no)/.test(pro.text));
check("subject leads with the trade count and deadline day", /^\d+ trades? worth trying( before \w{3} \w{3} \d+)?: offer .+ to .+$/.test(pro.subject), pro.subject);
check("subject never leads with the product name", !BANNED_SUBJECT_LEAD.test(pro.subject));
for (const bad of ["Brief: week 11", "Weekly brief for you", "Dynasty General: week 11", "brief week 11"]) check(`subject lint rejects "${bad}"`, BANNED_SUBJECT_LEAD.test(bad));
check("subject lint allows the no-trade hook", !BANNED_SUBJECT_LEAD.test("Week 11 is in: 3-4 across your 8 leagues"));
check("hero counts the cards and cites the simulator constant", pro.text.includes("1 trade worth trying") && pro.text.includes(`${DEFAULT_SIMS.toLocaleString("en-US")} simulated seasons`));
check("verdict says 'if the price is right'", pro.text.includes("lean sell, if the price is right"));
check("fallback names next buyers or why keeping is fine", pro.text.includes("If it doesn't land:"));
check("best ball league is in the week table, never a card", pro.text.includes("Jabroni (Best ball") && !/WORTH TRYING[^\n]*Jabroni/.test(pro.text));
check("pro gets the offer button, free the locked panel", pro.html.includes("Open the offer to") && !free.html.includes("Open the offer to") && free.html.includes("Pro · The offer"));
check("free still sees the analysts and the buyer", free.text.includes("Moneyballer") && /Offer .* to Team \d+/.test(free.text));
check("no card title appears twice (no abbreviated preview up top)", (pro.text.match(/Offer (Old Receiver|Vet Back) to/g) ?? []).length === 1);

console.log("\n── zero trades and closed-only states ──");
const zero = compose(FIXTURES.zero_trades);
check("0 trades: says so in the headline", zero.text.includes("No trades worth trying this week."));
check("0 trades: explains the closed leagues", zero.text.includes("past the trade deadline or best ball"));
check("0 trades: the close is the founder line, never the old survey or a reply prompt", !zero.text.includes("What would you want this email to tell you next Tuesday?") && zero.text.includes("Reply to this email. It comes straight to me.") && !/Reply (yes or no|sell or hold|fix or ride)\./.test(zero.text) && !/worth reading/i.test(zero.text));
check("0 trades: subject is the week, not a card", zero.subject.startsWith("Week 11 is in"));
check("closed leagues never show sell words", !/Sell now|Lean sell|Open the offer/.test(compose(FIXTURES.best_ball_only).text + compose(FIXTURES.past_deadline_only).text));

console.log("\n── no leagues, many leagues, sim refused ──");
const none = compose(FIXTURES.no_leagues);
check("no leagues: connect nudge", none.html.includes("/connect") && none.text.includes("Connect Sleeper"));
const many = compose(FIXTURES.many_leagues);
check("9 leagues: every league rendered (no cap)", FIXTURES.many_leagues.every((l) => many.text.includes(l.leagueName)));
check("9 leagues: at most 3 cards", (many.text.match(/WORTH TRYING/g) ?? []).length <= 3);
const refused = compose(FIXTURES.sim_refused);
check("sim refused: shows the reason, no numbers", refused.text.includes("not enough scored weeks") && refused.text.includes("no odds yet"));

console.log("\n── week table ──");
check("record and result render with one-decimal scores", /\(Dynasty, \d+-\d+\): [WL] \d+\.\d-\d+\.\d/.test(pro.text), pro.text.split("\n").find((l) => l.includes("Finders")));
check("winning score bold in html", /<b style="font-weight:700;[^"]*">\d+\.\d<\/b>/.test(pro.html), (pro.html.match(/<b style="font-weight:700[^<]*<\/b>/g) ?? []).slice(0, 2).join(" "));
check("best ball shows points rank", /Jabroni \(Best ball[^)]*\): \d+(st|nd|rd|th) in pts of 12/.test(pro.text));

console.log("\n── compliance + escaping ──");
for (const [n, b] of [["free", free], ["pro", pro], ["none", none]] as const) {
  check(`${n}: unsubscribe + address in html and text`, b.html.includes("unsubscribe") && b.text.includes("PO Box 1, Chicago IL") && b.html.includes("PO Box 1, Chicago IL"));
  check(`${n}: beta + founder line`, /BETA/.test(b.html) && b.text.includes("Reply to this email. It comes straight to me.") && !b.text.includes("Hit reply") && b.text.includes("Isaiah, founder"));
  check(`${n}: FantasyCalc credit links fantasycalc.com in html and text (issue #360)`, b.html.includes('href="https://fantasycalc.com"') && b.text.includes("FantasyCalc (https://fantasycalc.com)"));
}
// Design QA 2026-12-02: the week table scrolled 6 px sideways at 390 px because
// three of its four columns refused to wrap. Only the result column may.
{
  const rows = (pro.html.match(/<tr><td style="padding:10px 6px 10px 0;[\s\S]*?<\/tr>/g) ?? []);
  const stiff = rows.map((r) => (r.match(/<td style="[^"]*white-space:nowrap/g) ?? []).length);
  check("week table: at most one no-wrap cell per row (fits 390 px)", rows.length > 0 && stiff.every((n) => n <= 1), stiff.join(","));
}
check("team names are escaped in html", !pro.html.includes("<script>Evil") );
check("league name is escaped", pro.html.includes("Finders &amp; Keepers"));
const nameless = compose(FIXTURES.trades, "pro", "");
check("nameless owner: no dangling separator", !nameless.text.includes("· Week 11 is in") || nameless.text.split("\n")[2].startsWith("Week 11 is in"));

console.log("\n── email link source (#365) ──");
{
  const tagged = compose(FIXTURES.trades, "pro", "Izzy");
  const APP = "https://dynastygeneral.app";
  check("every app link in the brief carries src=email_brief (html and text)", untaggedAppLinks(tagged.html, APP).length === 0 && untaggedAppLinks(tagged.text, APP).length === 0 && tagged.html.includes("src=email_brief"), [...untaggedAppLinks(tagged.html, APP), ...untaggedAppLinks(tagged.text, APP)].slice(0, 3).join(" "));
  check("unsubscribe and image links are left alone", !/\/api\/[^"\s]*src=email_brief/.test(tagged.html));
  check("tagUrl keeps the fragment last and joins with &amp; in html", tagUrl("https://a.app/home?item=builds#builds", "email_brief", "&amp;") === "https://a.app/home?item=builds&amp;src=email_brief#builds");
  check("tagUrl adds ? when there is no query", tagUrl("https://a.app/leagues/1", "email_brief") === "https://a.app/leagues/1?src=email_brief");
  check("tagUrl never double-tags", tagUrl("https://a.app/home?src=email_welcome", "email_brief") === "https://a.app/home?src=email_welcome");
  check("text: a trailing period stays outside the link", tagEmailLinks("Open https://a.app/home.", "https://a.app", "email_brief", { html: false }) === "Open https://a.app/home?src=email_brief.");
  check("other sites are untouched", tagEmailLinks('<a href="https://sleeper.com/x">', "https://a.app", "email_brief", { html: true }) === '<a href="https://sleeper.com/x">');
  check("a host that only starts like ours is untouched", tagEmailLinks("https://a.apple.com/x", "https://a.app", "email_brief", { html: false }) === "https://a.apple.com/x");
}

console.log("\n── content lint catches what it should ──");
const atName = compose(FIXTURES.trades, "pro", "someone@example.com");
check("lint: @ in greeting", atName.lint.some((l) => l.includes("@")));
const bad = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: FIXTURES.trades, resultsWeek: RESULTS_WEEK, nflWeek: 12, appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "", expectedLeagueIds: ["1", "2", "ghost"] });
check("lint: missing postal address", bad.lint.some((l) => l.includes("postal address")));
check("lint: a league neither rendered nor explained", bad.lint.some((l) => l.includes("ghost")));
const wrongWeek = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: FIXTURES.trades, resultsWeek: 7, nflWeek: 12, appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "PO" });
check("lint: week label disagrees with nfl_state", wrongWeek.lint.some((l) => l.includes("disagrees")));
const preview = composeWeeklyBrief({ ownerName: "a@b.c", tier: "pro", leagues: FIXTURES.trades, resultsWeek: RESULTS_WEEK, nflWeek: 12, appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "PO", preview: true });
check("preview lists lint failures on top", preview.text.startsWith("PREVIEW ONLY"));

console.log("\n── helpers ──");
check("fmtPct clamps the ends", fmtPct(0.001) === "<2%" && fmtPct(0.995) === ">98%" && fmtPct(0.43) === "45%");
check("ranges per spec", playoffRange(0.85) === "favorite" && playoffRange(0.6) === "in_the_hunt" && playoffRange(0.3) === "bubble" && playoffRange(0.1) === "long_shot" && playoffRange(0.01) === "no_chance" && playoffRange(0.24) === "bubble");
const tue = new Date("2026-12-01T15:00:00Z");
const sun = new Date("2026-11-29T23:00:00Z");
check("week final on Tuesday only when every row scored", lastCompletedWeek({ nflWeek: 11, matchupsByWeek: matchups, now: tue }) === 11);
check("Sunday night is not final even when every team scored", lastCompletedWeek({ nflWeek: 11, matchupsByWeek: matchups, now: sun }) === 10);
{
  // The header week is the one every league has finished, never the last league read (#383 review).
  {
    const errs: unknown[][] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { errs.push(a); };
    const split = briefResultsWeek([13, 12, 13], 13, "t");
    const same = briefResultsWeek([12, 12], 13, "t");
    console.error = orig;
    check("brief header week is the earliest finished week across leagues", split === 12 && same === 12, `${split} ${same}`);
    check("a split across leagues logs a tagged line (opens an incident)", errs.length === 1 && String(errs[0][0]) === "[t:results-week-split]");
    check("no leagues falls back to the week before nfl_state", briefResultsWeek([], 13) === 12);
  }
  // An abandoned roster that scored 0.0 must not hold the whole league a week behind.
  const withZero = { ...matchups, 11: (matchups[11] ?? []).map((r, i) => (i === 0 ? { ...r, points: 0 } : r)) };
  check("week final on Tuesday even when one abandoned roster scored 0", lastCompletedWeek({ nflWeek: 11, matchupsByWeek: withZero, now: tue }) === 11);
  const unplayed = { ...matchups, 11: (matchups[11] ?? []).map((r) => ({ ...r, points: 0 })) };
  check("an unplayed week (all 0) is not final on Tuesday", lastCompletedWeek({ nflWeek: 11, matchupsByWeek: unplayed, now: tue }) === 10);
}
check("after Sleeper flips, the prior week is final", lastCompletedWeek({ nflWeek: 12, matchupsByWeek: matchups, now: tue }) === 11);
{
  // Inactive manager (#240): 0.0 in BOTH of the last 2 finished weeks, never just one.
  const wk = (zeros: number[]) => [1, 2, 3, 4, 5, 6].map((id) => ({ roster_id: id, matchup_id: id, points: zeros.includes(id) ? 0 : 100 } as SleeperMatchup));
  const both = inactiveRosterIds({ 10: wk([1, 2]), 11: wk([1]) }, 11);
  check("inactive: 0.0 in both of the last 2 weeks is flagged", both.has(1));
  check("inactive: 0.0 in only one of the last 2 weeks is not", !both.has(2));
  check("inactive: 0.0 in only the latest week is not", !inactiveRosterIds({ 10: wk([]), 11: wk([3]) }, 11).has(3));
  check("inactive: with one finished week nobody is flagged", inactiveRosterIds({ 1: wk([1]) }, 1).size === 0);
  const unplayed = [1, 2, 3, 4, 5, 6].map((id) => ({ roster_id: id, matchup_id: id, points: 0 } as SleeperMatchup));
  check("inactive: an unplayed week never counts", inactiveRosterIds({ 10: wk([1]), 11: unplayed }, 11).size === 0);
  // Score-pair lint exemption covers only the renderers' final-score shapes.
  for (const t of ["W 174.3-0.0", "L 0.0 -134.6", "Lost 0.0-134.6 to Gridirongoat", "Beat Mud Crabs 88.2-0.0, now 7-4", "after a 0.0-121.4 loss"])
    check(`score pair exempt: ${t}`, !/\b0\.0\b/.test(withoutScorePairs(t)));
  for (const t of ["Bench gain 12.0-0.0", "projected 0.0 points", "range 0.0-4.1"])
    check(`bare 0.0 still blocks: ${t}`, /\b0\.0\b/.test(withoutScorePairs(t)));
  check("bye copy: round 1 names the next game week", playoffStatusLine({ kind: "bye", round: 1, opponentRosterId: null, final: false, next: { round: 2, week: 16, final: false } }, null) === "First-round bye: no game this week; your round 2 game is week 16.");
  check("bye copy: round 2 is not called first-round", playoffStatusLine({ kind: "bye", round: 2, opponentRosterId: null, final: false, next: { round: 3, week: 17, final: true } }, null) === "Bye: no game this week; your title game is week 17.");
}
check("template version bumped for the Trade Desk", WEEKLY_BRIEF_TEMPLATE_VERSION.includes("desk"));


console.log("\n── desk1 review fixes ──");
// #620: Sleeper's deadline week is the last week trades are allowed (a trade went through Fri Dec 11 in a
// week-14 league), so the safe time is that week's last game day at noon CT, never its Thursday kickoff.
check("trade-by: week 12 is its Monday, noon CT", tradeBy(12, "2026-09-09")?.label === "Mon Nov 30, 12:00 PM CT", tradeBy(12, "2026-09-09")?.label);
check("trade-by: week 13 is its Monday, noon CT", tradeBy(13, "2026-09-09")?.label === "Mon Dec 7, 12:00 PM CT");
check("trade-by: week 14 (Dynasty Disasters) is still ahead on Fri Dec 11 (#620)", tradeByAt(14, "2026-09-09", new Date("2026-12-11T21:00:00Z"))?.passed === false && tradeByAt(14, "2026-09-09", new Date("2026-12-14T19:00:00Z"))?.passed === true);
check("trade-by: no deadline or no start date prints no day", tradeBy(null, "2026-09-09") === null && tradeBy(12, null) === null);
const dated = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: FIXTURES.trades, resultsWeek: RESULTS_WEEK, nflWeek: 12, seasonStartDate: "2026-09-09", appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "PO Box 1, Chicago IL" });
check("hero names the trade-by day", dated.text.includes("1 trade worth trying before Mon Nov 30, 12:00 PM CT."), dated.text.split("\n")[3]);
check("card chip names the trade-by day", dated.text.includes("Trade before Mon Nov 30, 12:00 PM CT"));
check("dated brief is lint clean", dated.lint.length === 0, dated.lint.join(" | "));
const late = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: FIXTURES.trades, resultsWeek: RESULTS_WEEK, nflWeek: 12, seasonStartDate: "2026-09-09", appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "PO Box 1, Chicago IL", sendDate: new Date("2026-11-30T20:23:00Z") });
check("a send after the trade-by time drops that trade", !late.text.includes("before Mon Nov 30") && !late.text.includes("WORTH TRYING"), late.text.split("\n")[3]);
check("past-deadline brief is lint clean", late.lint.length === 0, late.lint.join(" | "));
const early = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: FIXTURES.trades, resultsWeek: RESULTS_WEEK, nflWeek: 12, seasonStartDate: "2026-09-09", appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "PO Box 1, Chicago IL", sendDate: new Date("2026-11-24T13:00:00Z") });
check("a send before the trade-by time keeps the trade", early.text.includes("1 trade worth trying before Mon Nov 30, 12:00 PM CT."));
check("playoffs tile leads with the range label", /Playoffs: (Favorite|In the hunt|Bubble|Long shot|No chance) \(/.test(pro.text));
check("one player per card: no other-piece line", !pro.text.includes("other piece worth moving"));
const cardVoices = pro.text.split("\n").filter((l) => /^  (Strategist|Moneyballer|Gambler) · /.test(l));
const lead = pro.text.match(/Offer (Old Receiver|Vet Back) to/)?.[1] ?? "?";
check("every analyst line names the card's player", cardVoices.length === 3 && cardVoices.every((l) => l.includes(lead)), cardVoices.join(" / "));
check("analyst lines cite the league record", cardVoices.some((l) => /At \d+-\d+/.test(l)));
const lostSeason = strategist({ teams: 12, title_pct: 0.001, playoff_pct: 0.005, title_delta: 0, value_kept_by_selling: 5, roster_retained_share: 0.99 }, { player: "X Y", record: "0-11" });
check("a lost season never calls the core young", !/young/.test(lostSeason.line) && lostSeason.line.includes("this season is over"), lostSeason.line);
check("refused: never claims a sale read, no recap headline", !refused.text.includes("no sale worth trying") && !/last week\./.test(refused.text), refused.text.split("\n").slice(3, 8).join(" / "));
check("refused: no double colon", !/: No read this week:/.test(refused.text));
check("all-closed hero never says 'in the rest'", !compose(FIXTURES.past_deadline_only).text.includes("in the rest"));
const weird = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: [{ ...FIXTURES.trades[0], leagueName: "Pushkin 100% Juice!" }, FIXTURES.trades[1]], resultsWeek: RESULTS_WEEK, nflWeek: 12, appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "PO Box 1, Chicago IL" });
check("lint skips user-chosen names ('Pushkin 100% Juice!')", weird.lint.length === 0, weird.lint.join(" | "));
const placeholder = composeWeeklyBrief({ ownerName: "Izzy", tier: "pro", leagues: FIXTURES.trades, resultsWeek: RESULTS_WEEK, nflWeek: 12, appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "(mailing address)" });
check("lint fails the address placeholder", placeholder.lint.some((l) => l.includes("placeholder")));
const closedWeek = buildLeagueWeek({
  rosters: ids.map((id) => ({ roster_id: id, manager: `Team ${id}`, is_me: id === ME, player_ids: [`p${id}`], starters: [`p${id}`] })),
  matchupsByWeek: matchups, resultsWeek: RESULTS_WEEK, playoffWeekStart: 15, playoffTeams: 6, bestBall: false, tradeOpen: false,
});
check("no for-you label where trading is closed", closedWeek.shifts.every((s) => s.role === null));
const openShifts = week().shifts;
check("shift why leads with the week's cause", openShifts.length === 0 || openShifts.every((s) => /^(Beat|Lost|Tied|Scored)/.test(s.why)), openShifts.map((s) => s.why).join(" / "));
check("no role legend: the for-you column explains itself", !pro.text.includes("For you: Seller:") && !/\bSeller\b/.test(pro.text));

console.log("\n── desk6: ask range, for-you actions, signed-out links ──");
const offers = [
  { player_id: "a", name: "Fair Guy", position: "WR", value: 50 },
  { player_id: "b", name: "Floor Guy", position: "TE", value: 45 },
  { player_id: "c", name: "Great Guy", position: "QB", value: 55 },
  { player_id: "d", name: "Same Pos", position: "RB", value: 50 },
  { player_id: "e", name: "Kicker", position: "K", value: 50 },
];
const ladder = buildAskLadder({ targetValue: 50, offers, excludePosition: "RB" });
check("ask ladder: fair is about even", ladder?.fair?.name === "Fair Guy", JSON.stringify(ladder));
check("ask ladder: floor sits under value", ladder?.floor?.name === "Floor Guy");
check("ask ladder: great is an overpay", ladder?.great?.name === "Great Guy");
check("ask ladder never offers the sold position or a kicker", ![ladder?.fair, ladder?.floor, ladder?.great].some((r) => r?.position === "RB" || r?.position === "K"));
const pair = buildAskLadder({ targetValue: 50, offers: [{ player_id: "m", name: "Main", position: "WR", value: 40 }, { player_id: "s", name: "Small", position: "TE", value: 24 }, { player_id: "t", name: "Tiny", position: "QB", value: 12 }], excludePosition: "RB" });
check("ask ladder builds a two-piece package when no single player fits", pair?.fair?.name === "Main" && pair.fair.plus?.name === "Small" && pair.fair.value === 52, JSON.stringify(pair));
check("two-piece package discounts the add-on (consolidation premium)", pair?.fair?.plus?.name !== "Tiny");
const aged = buildAskLadder({ targetValue: 50, soldAge: 25, excludePosition: "RB", offers: [
  { player_id: "o", name: "Old Vet", position: "TE", value: 50, age: 31 },
  { player_id: "st", name: "Their Starter", position: "WR", value: 50, age: 23, starter: true },
  { player_id: "y", name: "Young Bench", position: "WR", value: 49, age: 22 },
  { player_id: "y2", name: "Younger Bench", position: "WR", value: 51, age: 21 },
] });
check("ask ladder skips older players and the buyer's starters", aged?.fair?.name === "Younger Bench" && ![aged?.floor, aged?.great].some((r) => r?.name === "Old Vet" || r?.name === "Their Starter"), JSON.stringify(aged));
check("every rung sits within 15% of the sold value", [ladder?.fair, ladder?.floor, ladder?.great].every((r) => !r || (r.value >= 42.5 && r.value <= 57.5)));
check("ask ladder is null with nothing in band", buildAskLadder({ targetValue: 50, offers: [{ player_id: "x", name: "X", position: "WR", value: 10 }], excludePosition: "RB" }) === null);
const withPicks = buildAskLadder({ targetValue: 50, soldAge: 23, excludePosition: "TE", offers: [
  { player_id: "o", name: "Old Vet", position: "WR", value: 50, age: 29 },
  { player_id: "pick:2027:1:0", kind: "pick", name: "their 2027 1st", position: "PICK", value: 51, age: null },
  { player_id: "pick:2027:2:0", kind: "pick", name: "their 2027 2nd", position: "PICK", value: 30, age: null },
  { player_id: "pick:2028:1:0", kind: "pick", name: "their 2028 1st", position: "PICK", value: 44, age: null },
] });
check("ask ladder names the buyer's future picks when no young player fits", withPicks?.fair?.name === "their 2027 1st" && withPicks.floor?.name === "their 2028 1st", JSON.stringify(withPicks));
check("a pick is never filtered out by the sold player's age", !!withPicks?.fair && withPicks.fair.kind === "pick");
const named = compose(FIXTURES.trades);
check("every buyer a card names carries a concrete ask", /Ask Team \d+ for Young Piece \d+ \(TE\)/.test(named.text) && !/ask Team \d+ for draft picks/.test(named.text), named.text.slice(0, 0));
check("ask lead-in names picks when the rungs include picks, never 'All are bench players'", named.html.includes("Their bench players no older than him and their own draft picks") && !named.html.includes("All are bench players"));
check("a pick rung reads without a position tag", /Team \d+'s 2027 2nd is the least worth taking/.test(named.text) && !named.text.includes("(PICK)"));
const unpriced = verdict();
for (const c of unpriced.candidates) for (const b of c.buyers) b.ask = null;
check("no concrete ask from any buyer, no trade card", !/Open the offer/.test(compose([L("1", "Finders & Keepers", "dynasty", unpriced)]).text));
const simT = { teams: [{ roster_id: 1, wins: 7, losses: 4, ties: 0 }, { roster_id: 2, wins: 5, losses: 6, ties: 0 }] };
const r1 = { roster_id: 1, manager: "Me", is_me: true, player_ids: [], starters: [] };
const r2 = { roster_id: 2, manager: "Them", is_me: false, player_ids: [], starters: [] };
check("rival action names the games gap", shiftAction({ role: "rival", roster: r2, me: r1, sim: simT, hurt: null })?.text === "Rival: now 2 games back of you");
check("buyer action names the injured starter", shiftAction({ role: "buyer", roster: r2, me: r1, sim: simT, hurt: { name: "Bijan Robinson", position: "RB" } })?.text === "Needs a RB with Bijan Robinson out");
check("pro shift rows print a concrete for-you line, never a bare label", !/For you: (Seller|Buyer|Rival)\./.test(pro.text));
check("league links carry the username for signed-out readers", leagueHref("https://x.app", { sleeperUsername: "izzy dabomb" } as never, "123", "/trade") === "https://x.app/leagues/123/trade?username=izzy%20dabomb");


console.log("\n── shared decision items (email and /home read one list) ──");
const items = dated.items;
const trades = items.filter((i) => i.kind === "trade");
check("one trade item per card", trades.length === 1);
check("every trade sentence the item carries is in the email verbatim", trades.every((t) => t.kind === "trade" && [t.title, t.verdict, t.deadline_label!, ...t.voices.map((v) => v.line)].every((x) => dated.text.includes(x))));
check("trade item has three stat tiles and a deadline time", trades.every((t) => t.kind === "trade" && t.stats.length === 3 && !!t.deadline));
check("trade id uses the week ahead", trades.every((t) => t.id.startsWith("trade:2026w12:1:")), trades.map((t) => t.id).join());
check("one week row per league", items.filter((i) => i.kind === "week_row").length === FIXTURES.trades.length);
check("digest headline and subline are the email's hero", dated.text.includes(dated.digest.headline) && dated.text.includes(dated.digest.subline));
const shiftItems = items.filter((i) => i.kind === "shift");
check("at most 8 shift items are emailed; the rest are app-only", shiftItems.filter((i) => i.delivery.emailed).length <= 8);
check("item ids are unique", new Set(items.map((i) => i.id)).size === items.length);
const refusedRow = compose(FIXTURES.sim_refused).items.find((i) => i.kind === "week_row");
check("refused league row carries its reason", refusedRow?.kind === "week_row" && !!refusedRow.refused_reason && refusedRow.playoffs === null);
const tampered = items.map((i) => (i.kind === "trade" ? { ...i, verdict: "Push now!" } : i));
check("the item lint applies the copy rules", lintDecisionItems(tampered, []).some((l) => l.includes("exclamation")));

console.log("\n── /home design check fixes ──");
const card0 = dated.items.find((i) => i.kind === "trade");
const row0 = dated.items.find((i) => i.kind === "week_row" && i.league_id === card0?.league_id);
check("card playoffs tile and the league row read one number", card0?.kind === "trade" && row0?.kind === "week_row" && row0.playoffs != null && card0.stats[0].sub!.startsWith(fmtPct(row0.playoffs)), `${card0?.kind === "trade" ? card0.stats[0].sub : ""} vs ${row0?.kind === "week_row" ? row0.playoffs : ""}`);
check("the Moneyballer names the offseason drop, not a value", card0?.kind === "trade" && card0.voices.some((v) => v.voice === "moneyball" && /offseason drop/.test(v.line)) && !/keeps about \d+ value/.test(dated.text));
const offerHref = card0 ? decisionItemHref("https://dynastygeneral.app", card0.id) : "";
check("Open the offer links to the same item on /home", !!card0 && dated.text.includes(`Open the offer to`) && dated.text.includes(offerHref) && dated.html.includes(offerHref.replace(/&/g, "&amp;")), offerHref);
check("the email no longer sends the offer to the league trade page", !dated.text.includes("/trade?username") && !dated.html.includes("/trade?username"));
const oneClosed = compose([FIXTURES.past_deadline_only[0]]);
// One league is named, never counted ("Your 1 league", Isaiah 2026-12-15).
check("one closed league is named, not counted", oneClosed.text.includes(`${FIXTURES.past_deadline_only[0].leagueName.trim()} is past the trade deadline`) && !/All 1 league|Your 1 league/.test(oneClosed.text), oneClosed.text.split("\n").find((x) => /past the trade deadline/.test(x)));

console.log("\n── mailing address from any env var name ──");
const SAMPLE = "1 Sample Rd., Springfield, IL 62701";
check("our name wins", resolveMailingAddress({ EMAIL_MAILING_ADDRESS: SAMPLE, MAILING_ADDRESS: "2 Other St, Austin, TX 78701" })?.source === "EMAIL_MAILING_ADDRESS");
check("a common alternate is found", resolveMailingAddress({ MAILING_ADDRESS: SAMPLE })?.value === SAMPLE);
check("any *ADDRESS* var holding a postal address is found", resolveMailingAddress({ RESEND_FOOTER_ADDRESS: SAMPLE })?.source === "RESEND_FOOTER_ADDRESS");
check("an email address or URL is never taken as postal", resolveMailingAddress({ FROM_ADDRESS: "brief@dynastygeneral.app", SITE_ADDRESS: "https://dynastygeneral.app" }) === null);

console.log("\n── beta: no paywall in the email until the split is switched on ──");
check("split off: a free account renders the full brief", briefRenderTier("free", false) === "pro");
check("split on: tiers render as they are", briefRenderTier("free", true) === "free" && briefRenderTier("pro", true) === "pro");
check("brief_pro_split ships off", FLAGS.brief_pro_split.rollout[0] === 0);
const beta = compose(FIXTURES.trades, briefRenderTier("free", false));
check("beta brief has no /pricing link and no locked panel", !beta.html.includes("/pricing") && !beta.html.includes("Pro · The offer"));

console.log("\n── unsubscribe tokens ──");
const uid = "11111111-2222-3333-4444-555555555555";
const tok = unsubscribeToken(uid, "weekly_brief", "k1")!;
check("token verifies for its user", verifyUnsubscribeToken(uid, tok, "weekly_brief", "k1"));
check("token fails for another user", !verifyUnsubscribeToken("11111111-2222-3333-4444-555555555556", tok, "weekly_brief", "k1"));
check("token fails under another key", !verifyUnsubscribeToken(uid, tok, "weekly_brief", "k2"));
check("no key, no token", unsubscribeToken(uid, "weekly_brief", null) === null);

console.log("\n── send guard (auto-send unless held, 2026-12-01) ──");
const V = WEEKLY_BRIEF_TEMPLATE_VERSION;
const NOW = new Date("2026-12-08T13:00:00Z");
const DAY_BEFORE = new Date("2026-12-07T13:05:00Z");
const g = (o: Partial<Parameters<typeof resolveSendMode>[0]>) =>
  resolveSendMode({ templateVersion: V, previewTo: undefined, replyTo: "owner@dg.app", requestedMode: null, noticeSentAt: DAY_BEFORE, held: false, now: NOW, ...o });
check("notice went out a day ahead and nobody held: broadcast", g({}).mode === "broadcast");
check("held: nothing sends", g({ held: true }).mode === "held");
const noNotice = g({ noticeSentAt: null });
check("no preview notice: preview to the owner and the reply-to inbox, never a broadcast", noNotice.mode === "preview" && noNotice.to.join() === `${OWNER_PREVIEW_EMAIL},owner@dg.app` && noNotice.reason.startsWith("no_preview_notice"));
const tooSoon = g({ noticeSentAt: new Date(NOW.getTime() - (HOLD_LEAD_HOURS - 1) * 3_600_000) });
check(`notice under ${HOLD_LEAD_HOURS}h old: no broadcast yet`, tooSoon.mode === "preview" && tooSoon.reason.startsWith("preview_too_recent"));
check(`notice exactly ${HOLD_LEAD_HOURS}h old: broadcast`, g({ noticeSentAt: new Date(NOW.getTime() - HOLD_LEAD_HOURS * 3_600_000) }).mode === "broadcast");
check("explicit preview list wins over reply-to; the owner is always on it", (() => { const r = g({ noticeSentAt: null, previewTo: "A@x.com, b@y.com" }); return r.mode === "preview" && r.to.join() === `${OWNER_PREVIEW_EMAIL},a@x.com,b@y.com`; })());
check("?mode=preview forces preview even when clear to send", g({ requestedMode: "preview" }).mode === "preview");
// 2026-12-05: with EMAIL_PREVIEW_TO unset, previews went to the team reply-to
// inbox only, so the Hold button never reached Isaiah. The owner inbox needs no env var.
check("no env addresses at all: the preview still reaches the owner", (() => { const r = g({ noticeSentAt: null, replyTo: undefined }); return r.mode === "preview" && r.to.join() === OWNER_PREVIEW_EMAIL; })());
check("owner listed twice is one recipient", previewRecipients({ previewTo: `${OWNER_PREVIEW_EMAIL.toUpperCase()}, x@y.com`, replyTo: undefined }).join() === `${OWNER_PREVIEW_EMAIL},x@y.com`);
check("every preview sender reads previewRecipients, none builds its own list", ["src/lib/email/welcome-send.ts", "src/app/api/admin/welcome-preview/route.ts"].every((f) => { const t = readFileSync(join(process.cwd(), f), "utf8"); return t.includes("previewRecipients(") && !/parseEmailList\(process\.env\.EMAIL_PREVIEW_TO\)/.test(t); }));
check("the guard reads no approval env var", !/APPROVED_VERSION/.test(readFileSync(join(process.cwd(), "src/lib/email/send-guard.ts"), "utf8")));
check("force is ignored on broadcasts", !honorForce(true, "broadcast") && honorForce(true, "preview"));
check("a new version gets a new broadcast key (deliberate resend)", briefSendKind("wb_w12", "v1", "broadcast") !== briefSendKind("wb_w12", "v2", "broadcast"));
check("preview key never equals the broadcast key", briefSendKind("wb_w12", "v1", "preview") !== briefSendKind("wb_w12", "v1", "broadcast"));
check("send now a minute ago with no notice: broadcast", g({ noticeSentAt: null, sendNowAt: new Date(NOW.getTime() - 60_000) }).mode === "broadcast");
check("send now still loses to a hold", g({ held: true, sendNowAt: new Date(NOW.getTime() - 60_000) }).mode === "held");
check(`send now older than ${SEND_NOW_WINDOW_HOURS}h does not authorize a later send`, g({ noticeSentAt: null, sendNowAt: new Date(NOW.getTime() - (SEND_NOW_WINDOW_HOURS + 1) * 3_600_000) }).mode === "preview");
check("a Wednesday send now cannot pre-approve the next Tuesday (same slot date)", g({ noticeSentAt: null, sendNowAt: new Date("2026-12-02T23:00:00Z") }).mode === "preview");
check("?mode=preview beats send now", g({ requestedMode: "preview", sendNowAt: NOW }).mode === "preview");

console.log("\n── hold links and send slots ──");
{
  const prev = process.env.EMAIL_UNSUBSCRIBE_SECRET;
  process.env.EMAIL_UNSUBSCRIBE_SECRET = "hold-test-secret";
  const s = { email: "weekly-brief" as const, version: V, slot: "2026-12-08" };
  const link = holdUrl("https://dynastygeneral.app", uid, s)!;
  const t = new URL(link).searchParams.get("t")!;
  check("hold link points at the hold page", link.startsWith("https://dynastygeneral.app/api/email/hold?"));
  check("hold token verifies for its send", verifyHold(uid, s, t));
  check("hold token fails for another send date", !verifyHold(uid, { ...s, slot: "2026-12-15" }, t));
  check("hold token fails for another version", !verifyHold(uid, { ...s, version: "2026-12-07.desk19" }, t));
  check("hold token fails for another email", !verifyHold(uid, { ...s, email: "game-day" }, t));
  check("hold token is not the unsubscribe token", t !== unsubscribeToken(uid, "weekly_brief"));
  process.env.EMAIL_UNSUBSCRIBE_SECRET = prev;
  check("Monday preview and Tuesday send name the same brief slot", slotDate(BRIEF_CRON, new Date("2026-12-07T13:00:00Z")) === "2026-12-08" && slotDate(BRIEF_CRON, new Date("2026-12-08T20:00:00Z")) === "2026-12-08");
  check("Friday preview and Saturday send name the same game-day slot", slotDate(GAME_DAY_CRON, new Date("2026-12-11T16:00:00Z")) === "2026-12-12" && slotDate(GAME_DAY_CRON, new Date("2026-12-12T17:00:00Z")) === "2026-12-12");
  const gate = gateFromRows(s, [
    { kind: noticeKind(s), status: "sent", sent_at: "2026-12-07T13:02:00Z" },
    { kind: noticeKind(s), status: "failed", sent_at: "2026-12-07T13:01:00Z" },
    { kind: noticeKind({ ...s, version: "old" }), status: "sent", sent_at: "2026-12-01T13:00:00Z" },
  ]);
  check("gate counts only sent notices for this version", gate.noticeSentAt?.toISOString() === "2026-12-07T13:02:00.000Z" && !gate.held);
  // 2026-12-02: a notice row for the 2026-12-08 send hand-inserted on 2026-12-02 must not count as that send's preview.
  check("a notice dated days before its send is ignored", gateFromRows(s, [{ kind: noticeKind(s), status: "sent", sent_at: "2026-12-01T20:00:00Z" }]).noticeSentAt === null);
  check("Monday's real preview still counts", gateFromRows(s, [{ kind: noticeKind(s), status: "sent", sent_at: "2026-12-07T13:00:00Z" }]).noticeSentAt?.toISOString() === "2026-12-07T13:00:00.000Z");
  check("a 'live' slot (welcome) keeps any notice", gateFromRows({ ...s, slot: "live" }, [{ kind: noticeKind({ ...s, slot: "live" }), status: "sent", sent_at: "2026-11-01T00:00:00Z" }]).noticeSentAt != null);
  // #349 review: in Monday's notice run, a stale notice row for the preview recipient must not mark him done.
  const stale = [{ user_id: "isaiah", kind: noticeKind(s), status: "sent", sent_at: "2026-12-01T20:00:00Z" }];
  check("a stale notice for the preview recipient still lets the notice run send", !alreadySentIds(stale, { kind: noticeKind(s), notice: true, slot: s, force: false }).has("isaiah"));
  check("a fresh notice still dedupes the notice run", alreadySentIds([{ ...stale[0], sent_at: "2026-12-07T13:00:00Z" }], { kind: noticeKind(s), notice: true, slot: s, force: false }).has("isaiah"));
  check("broadcast dedupe is unchanged by notice timing", alreadySentIds([{ user_id: "u", kind: "weekly_brief_x", status: "sent", sent_at: "2026-11-01T00:00:00Z" }], { kind: "weekly_brief_x", notice: false, slot: s, force: false }).has("u"));
  check("both crons dedupe through alreadySentIds", ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"].every((f) => /alreadySentIds\(/.test(readFileSync(join(process.cwd(), f), "utf8"))));
  const sn = sendNowUrl("https://dynastygeneral.app", uid, s)!;
  const snT = new URL(sn).searchParams.get("t")!;
  check("send now link points at the send now page", sn.startsWith("https://dynastygeneral.app/api/email/send-now?"));
  check("send now token verifies for its send and not as a hold token", verifySendNow(uid, s, snT) && !verifyHold(uid, s, snT) && !verifySendNow(uid, s, t));
  check("gate reads the latest send now tap", gateFromRows(s, [{ kind: sendNowKind(s), status: "sent", sent_at: "2026-12-03T01:00:00Z" }, { kind: sendNowKind(s), status: "sent", sent_at: "2026-12-03T02:00:00Z" }]).sendNowAt?.toISOString() === "2026-12-03T02:00:00.000Z");
  const both = withHoldBanner("<body><p>hi</p></body>", "hi", { email: "weekly-brief", version: V, when: "x", holdUrl: link, sendNowUrl: sn });
  check("banner carries the Send now button when given", /Send now<\/a>/.test(both.html) && both.text.includes(sn) && !/background:/.test(both.html));
  check("both crons put Send now on notice runs", ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"].every((f) => /sendNowUrl: sendNow/.test(readFileSync(join(process.cwd(), f), "utf8"))));
  check("both crons pass the send now tap to the guard", ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"].every((f) => /sendNowAt: gate\.sendNowAt/.test(readFileSync(join(process.cwd(), f), "utf8"))));
  const snPage = readFileSync(join(process.cwd(), "src/app/api/email/send-now/route.ts"), "utf8");
  check("send now page only writes and sends on POST", /export async function GET[\s\S]*?\n\}/.exec(snPage)?.[0].includes("recordSendNow") === false && /export async function POST[\s\S]*recordSendNow/.test(snPage));
  check("send now refuses a version that is no longer deployed", /deployedVersion\(/.test(snPage) && /!== deployedVersion/.test(snPage));
  check("any hold row holds", gateFromRows(s, [{ kind: holdKind(s), status: "sent", sent_at: "2026-12-07T15:00:00Z" }]).held);
  check("send label reads in Central time", sendLabel("2026-12-08", 13) === "Tue Dec 8, 7:00 AM CT", sendLabel("2026-12-08", 13));
  const wrapped = withHoldBanner("<!doctype html><html><body style=\"x\"><p>hi</p></body></html>", "hi", { email: "weekly-brief", version: V, when: "Tue Dec 8, 7:00 AM CT", holdUrl: link });
  check("banner sits at the top of the body with the Hold button", /<body style="x">\s*<table[\s\S]*Hold this send[\s\S]*<p>hi<\/p>/.test(wrapped.html));
  check("banner colors survive Gmail (no background shorthand, bgcolor on the dark band and the button)", !/background:/.test(wrapped.html) && /bgcolor="#15181D"/.test(wrapped.html) && /bgcolor="#F2A93B"/.test(wrapped.html));
  check("text part carries the hold link first", wrapped.text.startsWith("PREVIEW.") && wrapped.text.includes(link));
  check("banner has no em dash", !wrapped.html.includes("\u2014") && !wrapped.text.includes("\u2014"));
  const page = readFileSync(join(process.cwd(), "src/app/api/email/hold/route.ts"), "utf8");
  check("hold page only writes on POST (mail scanners open links)", /export async function GET[\s\S]*?\n\}/.exec(page)?.[0].includes("setHold") === false && /export async function POST[\s\S]*setHold/.test(page));
}

console.log("\n── duplicate-sentence check and name suffixes (2026-12-02) ──");
{
  const split = (t: string) => t.split(new RegExp(`${SENTENCE_END.source}|\\n`)).map((x) => x.trim()).filter((x) => x.length > 40 && /[.?]$/.test(x));
  const preheaderAndHero = "2 claims worth making: add Anthony Richardson Sr. in Europa\n2 claims worth making: add Anthony Richardson Sr. in Europa, Kalif Raymond in 12 Man.";
  const parts = split(preheaderAndHero);
  check("a Sr. suffix does not end a sentence (the preheader and hero no longer read as a repeat)", new Set(parts).size === parts.length, JSON.stringify(parts));
  const real = "Marvin Harrison Jr. is the add worth making in Europa this week. Marvin Harrison Jr. is the add worth making in Europa this week.";
  const r = split(real);
  check("a real repeated sentence with a suffix is still caught", r.length === 2 && r[0] === r[1], JSON.stringify(r));
  const dots = split("Jalen McMillan is the lowest-value player on your 12 Man. bench (5 value points, IR). Jalen McMillan is the lowest-value player on your 777. bench (5 value points, IR).");
  check("a league name ending in a period stays inside its sentence (12 Man., 777.)", dots.length === 2 && dots[0] !== dots[1] && dots[0].includes("12 Man. bench"), JSON.stringify(dots));
}

console.log("\n── sender display name ──");
check("default From carries the brand name", briefFrom(undefined) === "Dynasty General <brief@dynastygeneral.app>", briefFrom(undefined));
check("bare EMAIL_FROM gets the brand name", briefFrom("alerts@dynastygeneral.app") === "Dynasty General <alerts@dynastygeneral.app>");
check("EMAIL_FROM with a display name is kept", briefFrom("DG Team <x@dynastygeneral.app>") === "DG Team <x@dynastygeneral.app>");
check("blank EMAIL_FROM falls back to the default", briefFrom("  ") === "Dynasty General <brief@dynastygeneral.app>");

console.log("\n── emailed trades stay as emailed in the app ──");
{
  const sentAt = new Date("2026-11-24T13:00:00Z");
  const rows = emailedTradeRows({ userId: "u1", items: dated.items, templateVersion: "v", sendMode: "broadcast", sentAt });
  const emailedTrade = dated.items.find((i) => i.kind === "trade");
  check("send saves each emailed trade with its deadline", rows.length === 1 && rows[0].item_id === emailedTrade?.id && rows[0].deadline === emailedTrade?.deadline);
  const saved = rows.map((r) => r.item as TradeItem);
  // Hours later the live rebuild names someone else (the Revolver420 case).
  const relabeled = dated.items.map((i) => (i.kind === "trade" ? { ...i, manager: "Someone Else", verdict: "different" } : i));
  const before = new Date(new Date(emailedTrade!.deadline!).getTime() - 3_600_000);
  const o = overlayEmailedTrades({ items: relabeled, digest: dated.digest, emailed: saved, now: before });
  const t = o.items.filter((i) => i.kind === "trade") as TradeItem[];
  check("app shows the emailed trade, word for word, before the deadline", t.length === 1 && t[0].verdict === (emailedTrade as TradeItem).verdict && !!t[0].emailed_at);
  check("same item id as the email link", t[0]?.id === emailedTrade?.id);
  const after = new Date(new Date(emailedTrade!.deadline!).getTime() + 60_000);
  const o2 = overlayEmailedTrades({ items: relabeled, digest: dated.digest, emailed: saved, now: after });
  check("after the trade-by time the live read takes over", (o2.items.find((i) => i.kind === "trade") as TradeItem | undefined)?.manager === "Someone Else");
  const noLive = dated.items.filter((i) => i.kind !== "trade");
  const o3 = overlayEmailedTrades({ items: noLive, digest: { ...dated.digest, headline: "No trades worth trying this week." }, emailed: saved, now: before });
  check("an emailed trade the live rebuild dropped still shows, and the headline counts it", o3.items.some((i) => i.kind === "trade") && o3.digest.headline.startsWith("1 trade worth trying"), o3.digest.headline);
  check("emailed trade replaces that league's 'no sale' call", !o3.items.some((i) => i.kind === "league_call" && i.league_id === emailedTrade?.league_id));
}
console.log("\n── buyer rows say something concrete or drop ──");
{
  const vague = shiftAction({ role: "buyer", roster: r2, me: r1, sim: simT, hurt: null });
  check("a contending buyer with no named need has no 'for you' line", vague === null);
  check("no row says 'likely to pay for help'", !/likely to pay for help/.test(compose(FIXTURES.trades).text + compose(FIXTURES.many_leagues).text));
}

console.log("\n── missing preview notice opens an incident ──");
{
  check("version date parses", versionDate("2026-11-30.desk18")?.toISOString().startsWith("2026-11-30") === true);
  const sun = new Date("2026-12-06T18:00:00Z"); // Sunday noon CT, 43h before the Tuesday brief
  const mon = new Date("2026-12-07T18:00:00Z"); // Monday noon CT, 19h before
  const tue = new Date("2026-12-08T13:00:00Z");
  const row = (now: Date, noticeSentAt: Date | null, held = false, nextSend: Date | null = tue, deployed = "2026-12-06.desk19") =>
    emailSendStatus({ now, rows: [{ email: "weekly-brief", deployed, slot: "2026-12-08", nextSend, noticeSentAt, held }] })[0];
  check("no notice by Monday noon: alert", row(mon, null).alert === true);
  check("notice sent: no alert", row(mon, new Date("2026-12-07T13:01:00Z")).alert === false);
  check("held: no alert (Isaiah chose it)", row(mon, null, true).alert === false);
  check("Sunday, before the notice is due: no alert", row(sun, null).alert === false);
  // Welcome (#444): the alert reads signups actually waiting, not the version's date prefix.
  const welcome = (now: Date, noticeSentAt: Date | null, waitingSince: Date | null, held = false) =>
    emailSendStatus({ now, rows: [{ email: "welcome", deployed: "2026-11-29.welcome6.fp", slot: "live", nextSend: null, noticeSentAt, held, waitingSince }] })[0];
  check("#444: a flag flip on a Nov 29 version, minutes old, nobody waiting: no alert", welcome(new Date("2026-12-06T01:37:00Z"), null, null).alert === false);
  check("welcome signup waiting 5h (inside the Hold window): no alert", welcome(new Date("2026-12-06T07:00:00Z"), null, new Date("2026-12-06T02:00:00Z")).alert === false);
  check("welcome signup waiting 25h: alert", welcome(new Date("2026-12-07T03:00:00Z"), new Date("2026-12-06T02:10:00Z"), new Date("2026-12-06T02:00:00Z")).alert === true);
  check("welcome held by Isaiah: no alert even with signups waiting", welcome(new Date("2026-12-08T03:00:00Z"), new Date("2026-12-06T02:10:00Z"), new Date("2026-12-06T02:00:00Z"), true).alert === false);
  check("welcome status reports when the oldest signup started waiting", welcome(new Date("2026-12-06T07:00:00Z"), null, new Date("2026-12-06T02:00:00Z")).waiting_since === "2026-12-06T02:00:00.000Z");
  const vercel = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as { crons: Array<{ path: string; schedule: string }> };
  const gd = vercel.crons.find((c) => c.path === "/api/cron/game-day")?.schedule ?? "";
  const [, hours, , , dow] = gd.split(" ");
  check("GAME_DAY_CRON matches the earliest vercel.json game-day hour", Number(hours.split(",")[0]) === GAME_DAY_CRON.hourUtc && Number(dow) === GAME_DAY_CRON.weekdayUtc, gd);
  check("next game-day send from Monday is Saturday 16:00 UTC (10 AM CT)", nextWeeklySend(GAME_DAY_CRON, mon).toISOString() === "2026-12-12T16:00:00.000Z");
  check("copy names the game-day send day from the cron", GAME_DAY_WEEKDAY === "Saturday");
  const notice = (p: string) => vercel.crons.find((c) => c.path === p)?.schedule;
  const routesForNotice = ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"].map((f) => readFileSync(join(process.cwd(), f), "utf8"));
  check("brief notice runs hourly the day before and the day of the send", notice("/api/cron/weekly-brief/notice") === `0 * * * ${(BRIEF_CRON.weekdayUtc + 6) % 7},${BRIEF_CRON.weekdayUtc}`);
  check("game-day notice runs hourly the day before and the day of the send", notice("/api/cron/game-day/notice") === `0 * * * ${(GAME_DAY_CRON.weekdayUtc + 6) % 7},${GAME_DAY_CRON.weekdayUtc}`);
  check("notice window opens 24h before the brief send", inNoticeWindow(BRIEF_CRON, new Date("2026-12-07T13:00:00Z")) && !inNoticeWindow(BRIEF_CRON, new Date("2026-12-07T12:00:00Z")));
  check("a late merge before the send still previews (Tue 01:00)", inNoticeWindow(BRIEF_CRON, new Date("2026-12-08T01:00:00Z")));
  check("no preview after the send time (it would describe a send already past)", !inNoticeWindow(BRIEF_CRON, new Date("2026-12-08T14:00:00Z")));
  check("no notice on Wednesday for next week's brief", !inNoticeWindow(BRIEF_CRON, new Date("2026-12-09T00:00:00Z")));
  check("both crons skip a notice outside the window", routesForNotice.every((r) => /notice && !inNoticeWindow\(/.test(r)));
  check("welcome notice runs hourly (a flag flip changes the version at any hour, #444)", notice("/api/cron/welcome-notice") === "0 * * * *");
  const watch0 = readFileSync(join(process.cwd(), "scripts/ops/incident-watch.mjs"), "utf8");
  const welcomeSend = readFileSync(join(process.cwd(), "src/lib/email/welcome-send.ts"), "utf8");
  const welcomeCron = readFileSync(join(process.cwd(), "src/app/api/cron/welcome-notice/route.ts"), "utf8");
  check("a held welcome marks the signup pending instead of dropping it", /guard\.mode === "preview"\) await markWelcomePending\(/.test(welcomeSend));
  check("marking pending never overwrites a sent welcome", /WELCOME_PENDING[\s\S]*?ignoreDuplicates: true/.test(welcomeSend));
  check("the hourly sweep enqueues every owed homepage signup since the welcome shipped", /owedLandingSignups\(u\.users, WELCOME_LAUNCHED_AT, adminList\)/.test(welcomeSend) && /for \(const id of owed\) await markWelcomePending\(/.test(welcomeSend));
  check("failed welcomes from before the catch-up are retried once, never every hour", /\.eq\("status", "failed"\)\s*\.lt\("sent_at", WELCOME_RETRY_FAILED_BEFORE\)/.test(welcomeSend));
  {
    const users = [
      { id: "today", email: "a@gmail.com", created_at: "2026-12-06T02:00:00Z", user_metadata: { signup_source: "landing_brief" } },
      { id: "dec2", email: "b@gmail.com", created_at: "2026-12-02T18:00:00Z", user_metadata: { signup_source: "landing_brief" } },
      { id: "nosource", email: "c@gmail.com", created_at: "2026-12-06T02:00:00Z", user_metadata: {} },
      { id: "prelaunch", email: "d@gmail.com", created_at: "2026-11-20T02:00:00Z", user_metadata: { signup_source: "landing_brief" } },
      { id: "testalias", email: "isaiah+dgtest@nextupleader.com", created_at: "2026-12-05T02:00:00Z", user_metadata: { signup_source: "landing_brief" } },
      { id: "admin", email: "isaiah@nextupleader.com", created_at: "2026-12-05T02:00:00Z", user_metadata: { signup_source: "landing_brief" } },
    ];
    const ids = owedLandingSignups(users, WELCOME_LAUNCHED_AT, ["isaiah@nextupleader.com"]);
    check("a Dec 2 signup that never got a welcome is owed one (coordinator 12-06)", ids.includes("dec2"), ids.join(","));
    check("owed: homepage signups since the welcome shipped, never pre-launch accounts or admin test aliases", ids.join(",") === "today,dec2,admin", ids.join(","));
  }
  check("the hourly welcome run sends waiting signups after the notice", /sendWelcomeNotice\(\);[\s\S]*sendPendingWelcomes\(\)/.test(welcomeCron));
  check("the watch expects a welcome-notice heartbeat every few hours", /"welcome-notice": 3\b/.test(watch0));
  check("no cron path uses a query string", vercel.crons.every((c) => !c.path.includes("?")));
  const watch = readFileSync(join(process.cwd(), "scripts/ops/incident-watch.mjs"), "utf8");
  check("the incident watch reads /api/ops/email-approvals and files alerts as red", /\/api\/ops\/email-approvals/.test(watch) && /email_approval"\) return "red"/.test(watch));
  const routes = ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts"].map((f) => readFileSync(join(process.cwd(), f), "utf8"));
  check("both crons log an unrequested preview-only run as an incident", routes.every((r) => r.includes('console.error("[email:preview-only]"')));
  check("both crons stop on a hold", routes.every((r) => /guard\.mode === "held"[\s\S]*?return NextResponse\.json/.test(r)));
  check("both crons put the Hold banner on notice runs", routes.every((r) => /withHoldBanner\(/.test(r) && /noticeKind\(slot\)/.test(r)));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
