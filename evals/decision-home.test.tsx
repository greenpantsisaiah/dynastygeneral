/**
 * /home renders the shared decision items without rewording them: every
 * builder sentence appears verbatim, the focused item is opened, analyst
 * dots never overlap (one per analyst, always three), closed-window
 * leagues get no trade card, and the page carries no em dash, no "push",
 * no "title odds".
 * Run: npm run test:decision-home
 */

import { renderToStaticMarkup } from "react-dom/server";
import type { TeamTile } from "../src/lib/decisions/character";
import { ClosedNote, DecisionHome, TradeCard } from "../src/components/home/decision-feed";
import { readFileSync } from "node:fs";
import { BRIEF_CRON, nextBriefSend } from "../src/lib/email/brief-schedule";
import { closedTradeNote, emailedTradeIsOpen, loadEmailedTradeById } from "../src/lib/decisions/emailed";
import { claimItems, decisionItemId, type DecisionDigest, type DecisionItem, type TradeItem } from "../src/lib/decisions/items";
import type { TradeDeskModel } from "../src/lib/email/trade-desk/model";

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

const base = { season: "2026", week: 12, priority: 0, deadline: null, deadline_label: null, delivery: { emailed: true } };
const evansId = decisionItemId("trade", "2026", 12, "eu", "evans");
const henryId = decisionItemId("trade", "2026", 12, "12m", "henry");
const items: DecisionItem[] = [
  {
    ...base, id: evansId, kind: "trade", league_id: "eu", league_name: "Europa", priority: 10, direction: "sell",
    deadline_label: "Closes Thu Nov 26, 7:15 PM CT", kicker: "Worth trying · 1 of 2 · Europa",
    title: "Offer Mike Evans to gridirongoat, who just lost his WR1.", manager: "gridirongoat",
    stats: [{ label: "Playoffs", value: "In the hunt", sub: "70%, range 60 to 80 · 3rd of 12" }, { label: "Win the league", value: "15%", sub: "fair share is 10%" }, { label: "If you sell Evans", value: "−3 pts", sub: "to 12%" }],
    voices: [
      { voice: "strategist", stance: "sell", stance_label: "Sell now", line: "Evans turns 34 in August." },
      { voice: "moneyball", stance: "lean_sell", stance_label: "Lean sell", line: "Keeps about 9 value points." },
      { voice: "gambler", stance: "push", stance_label: "Keep going", line: "15% beats a fair share of 10%." },
    ],
    verdict: "2 of 3 lean sell, if the price is right.", if_it_doesnt_land: "tacoTuesday and dbo are also short a WR.",
    package_note: null, cta_label: "Open the offer to gridirongoat",
    offer: { send: ["Mike Evans"], receive: ["Jaylen Wright"], message: "Hey gridirongoat, you look light at WR for the stretch run. Would you do Jaylen Wright for Mike Evans? Open to talking it through." },
  },
  {
    ...base, id: henryId, kind: "trade", league_id: "12m", league_name: "12 Man", priority: 9, direction: "buy",
    deadline_label: "Closes Thu Nov 26, 7:15 PM CT", kicker: "Worth trying · 2 of 2 · 12 Man",
    title: "Ask pmac about Derrick Henry. He just fell to no chance.", manager: "pmac",
    stats: [{ label: "Playoffs", value: "Bubble" }, { label: "With Henry", value: "36%" }, { label: "His value by August", value: "~0" }],
    voices: [
      { voice: "gambler", stance: "push", stance_label: "Buy", line: "Pay a 2nd if you have to." },
      { voice: "moneyball", stance: "lean_push", stance_label: "Lean buy", line: "Good price up to a 3rd." },
      { voice: "strategist", stance: "lean_push", stance_label: "Lean buy", line: "Cap it at a 3rd." },
    ],
    verdict: "All 3 lean buy; they split on price.", if_it_doesnt_land: "If pmac wants more than a 2nd, walk away.",
    package_note: null, cta_label: "Open the offer to pmac",
  },
  { ...base, id: decisionItemId("week_row", "2026", 11, "eu", "row"), kind: "week_row", week: 11, league_id: "eu", league_name: "Europa", title: "Europa", format_record: "Dynasty · 7-4", result: "W 131-118", playoffs: 0.6836, playoffs_change: 8, recs: 1, refused_reason: null },
  { ...base, id: decisionItemId("week_row", "2026", 11, "bb", "row"), kind: "week_row", week: 11, league_id: "bb", league_name: "Smells like jabroni spirit", title: "x", format_record: "Best ball · 4th", result: "3rd in pts", playoffs: null, playoffs_change: null, recs: 0, refused_reason: null },
  { ...base, id: decisionItemId("week_row", "2026", 11, "dd", "row"), kind: "week_row", week: 11, league_id: "dd", league_name: "Dynasty Disasters", title: "x", format_record: "Dynasty · 0-11", result: "L 88-131", playoffs: null, playoffs_change: null, recs: 0, refused_reason: "Not enough scored weeks" },
  { ...base, id: decisionItemId("shift", "2026", 12, "12m", "pmac"), kind: "shift", league_id: "12m", league_name: "12 Man", title: "pmac", manager: "pmac", range_from: "bubble", range_to: "no_chance", cause: "Lost 3 straight; 35% to under 2%", for_you: "seller" },
  { ...base, id: decisionItemId("league_call", "2026", 12, "bb", "call"), kind: "league_call", league_id: "bb", league_name: "Smells like jabroni spirit", delivery: { emailed: false }, priority: 105, title: "Nothing to trade this week.", stance: null, stance_label: "Nothing to trade", context: "Playoffs 15% · Best ball · 5-6", reason: "Best ball league: no trades, waivers or lineup moves, so there is nothing to buy or sell.", voices: [] },
  { ...base, id: decisionItemId("league_call", "2026", 12, "im", "call"), kind: "league_call", league_id: "im", league_name: "Imaginary Football", delivery: { emailed: false }, priority: 209, title: "Keep your roster: no sale beats holding it.", stance: "push", stance_label: "Keep going", context: "Playoffs 90% · Redraft · 7-4", reason: "3 of 3 analysts lean keep; none would sell at today's prices.", voices: [{ voice: "gambler", stance: "push", stance_label: "Keep going", line: "At 7-4 you are a favorite." }] },
  { ...base, id: decisionItemId("trade", "2026", 12, "fc", "idea"), kind: "trade", league_id: "fc", league_name: "The Final Countdown", delivery: { emailed: false }, direction: "buy", kicker: "", title: "dbo is selling after the Josh Allen injury.", manager: "dbo", stats: [], voices: [], verdict: "", if_it_doesnt_land: "", package_note: null, cta_label: "Open" },
];
const digest: DecisionDigest = {
  kicker: "Tue Nov 24 · Week 11 is in · Week 12 ahead",
  headline: "2 trades worth trying before Thursday's deadline.",
  subline: "Your other 6 leagues need nothing from you this week.",
  week_summary: "4-3 last week. Your playoff chances rose in 4 leagues, fell in 2.",
  shifts_summary: "6 teams changed their season. 3 are now sellers.",
};
const hrefs = {
  offer: (i: { league_id: string | null }) => `/leagues/${i.league_id}?tab=trades`,
  coach: (i: { league_id: string | null }) => `/leagues/${i.league_id}?coach=1`,
  lineup: (id: string) => `/lineup/${id}?u=tester`,
  league: (id: string) => `/leagues/${id}`,
  item: (i: { id: string }) => `/home?item=${encodeURIComponent(i.id)}`,
  allLeagues: "/leagues",
};

const html = renderToStaticMarkup(<DecisionHome digest={digest} items={items} focusId={henryId} hrefs={hrefs} />);
const plain = renderToStaticMarkup(<DecisionHome digest={digest} items={items} focusId={null} hrefs={hrefs} />);
const out = process.env.HOME_RENDER_OUT;
if (out) require("node:fs").writeFileSync(out, html);

console.log("\n1. Wording comes from the builder");
for (const s of [digest.headline, digest.subline, digest.week_summary!, digest.shifts_summary!, "Offer Mike Evans to gridirongoat, who just lost his WR1.", "2 of 3 lean sell, if the price is right.", "Lost 3 straight; 35% to under 2%"]) {
  check(`renders verbatim: ${s.slice(0, 40)}`, html.includes(s.replace(/'/g, "&#x27;")));
}

console.log("\n2. Focus and order");
const detailsTags = html.match(/<details[^>]*>/g) ?? [];
check("focused item (from the email link) is opened", detailsTags.some((t) => t.includes(`id="${henryId}"`) && t.includes(" open")));
check("other trade is closed when another is focused", detailsTags.some((t) => t.includes(`id="${evansId}"`) && !t.includes(" open")));
check("with no focus, the first trade is opened", (plain.match(/<details[^>]*>/g) ?? []).some((t) => t.includes(`id="${evansId}"`) && t.includes(" open")));
check("feed is ordered by priority", html.indexOf(evansId) < html.indexOf(henryId));
check("item below the email bar lands in 'Only in the app'", html.includes("Only in the app") && html.includes("dbo is selling"));
check("not-emailed item is not in the Needs you feed", (html.match(/<details[^>]*id="trade:/g) ?? []).length === 2);

console.log("\n2b. Every league says what to do (Isaiah 2026-11-26)");
check("league calls render after the trades, highest priority first", html.indexOf(evansId) < html.indexOf("Keep your roster: no sale beats holding it.") && html.indexOf("Keep your roster: no sale beats holding it.") < html.indexOf("Nothing to trade this week."));
check("a league call carries its reason", html.includes("none would sell at today&#x27;s prices"));
check("a league call links into its league", html.includes('href="/leagues/im"'));
check("week table links to all leagues", html.includes('href="/leagues"') && html.includes("All my leagues"));
check("a week row with no recs shows the call's stance, linked to the call card", html.includes(`href="#${decisionItemId("league_call", "2026", 12, "bb", "call")}"`));

console.log("\n2c. Do-nothing calls fold into one quiet list (Isaiah 2026-11-28)");
const quietStart = html.indexOf("No trade move this week");
check("quiet list exists", quietStart > 0);
check("'Keep your roster' (not actionable) sits in the quiet list, not as a card", quietStart > 0 && html.indexOf("Keep your roster: no sale beats holding it.") > quietStart);
check("quiet rows keep their item id so email links land", html.includes(`<details id="${decisionItemId("league_call", "2026", 12, "im", "call")}"`));
const playId = decisionItemId("league_call", "2026", 12, "rd", "call");
const withPlay: DecisionItem[] = [
  ...items,
  { ...base, id: playId, kind: "league_call", league_id: "rd", league_name: "777.", delivery: { emailed: false }, priority: 298, title: "Play to win this season.", stance: "push", stance_label: "Keep going", context: "Playoffs 98% · Redraft · 6-5", reason: "Redraft rosters reset after the season, so a sale banks nothing.", voices: [], actionable: true },
];
const playHtml = renderToStaticMarkup(<DecisionHome digest={digest} items={withPlay} focusId={null} hrefs={hrefs} />);
const playCard = playHtml.indexOf(`<article id="${playId}"`);
check("an actionable call renders as a full card", playCard > 0);
check("the actionable card comes before the quiet list", playCard > 0 && playCard < playHtml.indexOf("No trade move this week in your other leagues"));

console.log("\n2d. Lineups lead the page when no trade is worth trying");
const desk = {
  week: 12,
  countWhen: "today" as const,
  headline: "2 lineup fixes before Sun 12:00 PM. 777. is the game that moves your season.",
  sub: "Your three analysts read all 7 lineups as they stand now. They agree on the holes and split on what matters most.",
  reads: [
    { voice: "strategist" as const, name: "The Strategist", letter: "S", title: "Fill the hole first", lines: ["Parker Washington is Out and still in your 777. lineup."], source: "From Sleeper injury status." },
    { voice: "moneyball" as const, name: "The Moneyballer", letter: "M", title: "1 slot leaves points on the bench", lines: ["In Europa, X sits at 14.0."], source: "Points per game." },
    { voice: "gambler" as const, name: "The Gambler", letter: "G", title: "Play for 777.", lines: ["777. is the game that moves your season."], source: "From 5,000 simulated seasons." },
  ],
  agree: "All 3 agree on benching Parker Washington in 777.",
  actions: [{ leagueId: "rd", leagueName: "777.", verb: "Fix" as const, when: "locks Sun 12:00 PM" }],
  hasFix: true,
  skipped: null,
  count: 2,
  first: "Put Dominic Zvada in your empty K in 777. by 12:00 PM CT.",
  rows: [
    { leagueId: "rd", leagueName: "777.", verb: "Fix" as const, when: "locks Sun 12:00 PM", verdict: "Make 1 change: put Dominic Zvada in your empty K." },
    { leagueId: "eu", leagueName: "Europa", verb: "Fix" as const, when: "locks Sun 3:25 PM", verdict: "Make 1 change: start X over Y." },
    { leagueId: "dd", leagueName: "Dynasty Disasters", verb: "Check" as const, when: "check inactives before kickoff", verdict: "No change yet, pending news." },
  ],
  settled: "No changes needed: 12 Man. and The Final Countdown.",
};
const noTrades = items.filter((i) => i.kind !== "trade");
const lHtml = renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={desk} />);
// Isaiah 2026-12-01: an 8-line lineup headline was overwhelming. /home leads with the count, the first move under it.
check("lineup count becomes the page headline", lHtml.includes(">2 lineup decisions today.<"));
// Ad funnel audit 2026-12-05: "25 lineup decisions today" on a Friday when the first move locked Sunday.
const weekHtml = renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={{ ...desk, countWhen: "this week" }} />);
check("a first move that locks later in the week says this week", weekHtml.includes(">2 lineup decisions this week.<") && !weekHtml.includes("decisions today."));
check("the first move sits right under it", lHtml.includes("First: Put Dominic Zvada in your empty K in 777. by 12:00 PM CT."));
const escH = digest.headline.replace(/'/g, "&#x27;");
check("one row per league that needs a look, with its verdict", lHtml.includes("Make 1 change: start X over Y.") && lHtml.includes("No change yet, pending news."));
check("only the first fix is the filled button (2026-12-01: every button was orange)", (lHtml.match(/bg-accent px-4 font-semibold/g) ?? []).length === 1);
check("every other league is named as needing no changes (design-qa #319)", lHtml.includes("No changes needed: 12 Man. and The Final Countdown."));
{
  const none = renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={null} />);
  check("#lineups exists with no lineup read, so the email button never lands on nothing (design-qa #319)", none.includes('id="lineups"') && none.includes("No lineup read yet this week"));
}
check("the analysts' read is folded under one tap", /<details[^>]*>\s*<summary[^>]*>Why: the three analysts on this week<\/summary>/.test(lHtml));
check("lineup card sits above the league calls", lHtml.indexOf('id="lineups"') > 0 && lHtml.indexOf('id="lineups"') < lHtml.indexOf("No trade move this week"));
check("all three analysts read the lineups", (lHtml.match(/title="(Strategist|Moneyballer|Gambler): /g) ?? []).length >= 3 || ["Strategist", "Moneyballer", "Gambler"].every((n) => lHtml.includes(n)));
check("each action opens that league's lineup page, never a raw Sleeper link (2026-11-29)", lHtml.includes('href="/lineup/rd?u=tester"') && lHtml.includes("Fix 777. →") && !/href="https:\/\/sleeper\.com/.test(lHtml));
const tHtml = renderToStaticMarkup(<DecisionHome digest={digest} items={items} focusId={null} hrefs={hrefs} lineups={desk} />);
check("with trade cards, the trade headline still leads", tHtml.includes(`>${escH}<`) && tHtml.indexOf(evansId) < tHtml.indexOf('id="lineups"'));
const teams: TeamTile[] = [
  {
    leagueId: "12m",
    leagueName: "12 Man",
    chip: "Rebuilder",
    note: "Patient build. War year projects 2028.",
    playoff: { pct: 0.7, label: "70%" },
    title: { pct: 0.01, label: "<2%" },
    best: { position: "QB", rank: 5, total: 12 },
    thinnest: { position: "RB", rank: 10, total: 12 },
    rival: { manager: "Willfredson", record: "9-2", myRecord: "7-4", titleLabel: "35%", myTitleLabel: "<2%", titlePct: 0.35, myTitlePct: 0.01, gamesBack: 2, favorite: false, race: "trail" },
    order: 0.01,
  },
];
const cHtml = renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={desk} teams={teams} />);
check("your teams render before the lineups and decisions", cHtml.indexOf("Patient build. War year projects 2028.") > 0 && cHtml.indexOf("Patient build") < cHtml.indexOf('id="lineups"'));
check("each team links to its league and shows its rival", cHtml.includes('href="/leagues/12m"') && cHtml.includes("Willfredson") && cHtml.includes("2 GB"));
const many = Array.from({ length: 5 }, (_, i) => ({ ...teams[0], leagueId: `l${i}`, leagueName: `League ${i}` }));
const mHtml = renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={desk} teams={many} />);
check("more than 3 teams: the rest fold under one tap, none dropped", mHtml.includes("Show 2 more teams") && mHtml.includes("League 4") && mHtml.indexOf("League 2") < mHtml.indexOf("Show 2 more teams"));
check("rival bars share the odds meters' 0-100% scale", cHtml.includes("width:35%") && cHtml.includes("width:3%"));
check("favorite label is about title odds, not record", renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={desk} teams={[{ ...teams[0], rival: { ...teams[0].rival!, favorite: true, race: "lead" } }]} />).includes("Title favorite · top threat"));
check("level title race is not the favorite", (() => { const h = renderToStaticMarkup(<DecisionHome digest={digest} items={noTrades} focusId={null} hrefs={hrefs} lineups={desk} teams={[{ ...teams[0], rival: { ...teams[0].rival!, favorite: false, race: "level" } }]} />); return h.includes("level title race") && !h.includes("Title favorite"); })());
check("tile leads with the odds numbers", cHtml.includes("70%") && cHtml.includes("Playoffs") && cHtml.includes("Win it all"));
check("room meters: one dot per team, rank shown", cHtml.includes("5th/12") && cHtml.includes("10th/12") && (cHtml.match(/rounded-full bg-border-strong/g) ?? []).length >= 22);
check("no em dash with lineups", !lHtml.includes("\u2014"));

console.log("\n2e. The email's claims show on /home (Isaiah 2026-12-01: the headline named claims the page never showed)");
{
  const claimModel = {
    aheadWeek: 13,
    claims: [
      { leagueId: "12m", leagueName: "12 Man.", position: "TE", add: { id: "p1", name: "Joe Dulcich", team: "MIA", value: 18 }, drop: { id: "p2", name: "Adam Randall", value: 5 }, dropWhy: "Adam Randall is Out this week.", dropAlt: null, reason: "Both your TEs are Out this week.", reasonKind: "thin", gain: 13, runsLabel: "Waivers run Wednesday", faab: false },
    ],
  } as unknown as TradeDeskModel;
  const cs = claimItems(claimModel, "2026");
  check("one claim item per emailed claim, marked emailed", cs.length === 1 && cs[0].kind === "claim" && cs[0].delivery.emailed);
  check("claim item keeps the email's title", cs[0].title === "Add Joe Dulcich, drop Adam Randall.");
  const h = renderToStaticMarkup(<DecisionHome digest={digest} items={[...noTrades, ...cs]} focusId={cs[0].id} hrefs={hrefs} lineups={desk} />);
  check("claim card renders with its id so the email link lands", h.includes(`id="${cs[0].id}"`) && h.includes("Add Joe Dulcich, drop Adam Randall."));
  check("claim card carries the reason and the waiver day", h.includes("Both your TEs are Out this week.") && h.includes("Waivers run Wednesday"));
  check("claim button opens Coach on that league", h.includes('href="/leagues/12m?coach=1"') && h.includes("Talk the drop through with Coach"));
  check("claims sit before the league calls", h.indexOf(cs[0].id) < h.indexOf("No trade move this week"));
}

console.log("\n3. Analysts");
const dots = (html.match(/title="(Strategist|Moneyballer|Gambler): /g) ?? []).length;
check("every trade shows all three analysts on the scale", dots === 6, String(dots));
check("buy scale reads Pass ... Buy", html.includes(">Pass<") && html.includes(">Buy<"));
check("sell scale reads Sell now ... Keep going", html.includes(">Sell now<") && html.includes(">Keep going<"));

console.log("\n4. Leagues table");
check("week table rounds playoff % with the email's fmtPct (0.6836 -> 70%, never 68%)", html.includes("70%") && !html.includes("68%"));
check("refused sim shows its reason, not a number", html.includes("Not enough scored weeks"));
check("rec chip links to that league's card", html.includes(`href="#${evansId}"`));
const bbRow = html.slice(html.indexOf(`id="${decisionItemId("week_row", "2026", 11, "bb", "row")}"`)).split("</li>")[0];
check("best ball row has no playoff percent", bbRow.includes("jabroni") && !/\d+%/.test(bbRow));

console.log("\n5. Voice");
check("no em dash", !html.includes("—"));
check("no 'push' in copy", !/\bpush\b/i.test(html.replace(/stance[^"]*"/g, "")));
check("no 'title odds'", !/title odds/i.test(html));
check("no exclamation points in copy", !/>[^<]*![^<]*</.test(html));

{
  const h = renderToStaticMarkup(<TradeCard item={items[0] as TradeItem} open={true} focused={false} offerHref="/x" coachHref="/c" />);
  check("trade card shows the message to send with a copy button", h.includes("Message to gridirongoat") && h.includes("Would you do Jaylen Wright for Mike Evans?") && h.includes("Copy message"));
  check("trade card explains the reply step", h.includes("change it to their counter"));
}

console.log("\n6. Email links that no longer match a card (follow-ups to #271)");
{
  const t = items[0] as TradeItem;
  const now = new Date("2026-11-27T12:00:00Z");
  const past = { ...t, deadline: "2026-11-26T17:30:00Z", deadline_label: "Trade before Thu Nov 26, 11:30 AM CT" };
  const future = { ...t, deadline: "2026-12-03T17:30:00Z", deadline_label: "Trade before Thu Dec 3, 11:30 AM CT" };
  check("open vs closed follows the trade-by time", !emailedTradeIsOpen(past, now) && emailedTradeIsOpen(future, now) && !emailedTradeIsOpen({ ...t, deadline: null }, now));
  const n = closedTradeNote(past, now, 1);
  check("closed note names the league, the time, the buyer and the next brief day", n.headline === "The Europa trade from your email is off." && n.line.includes("Thu Nov 26, 11:30 AM CT") && n.line.includes(`don't send the offer to ${t.manager}`) && n.line.includes("The next brief, Tue Dec 1, reprices it.") && !n.line.includes(t.title) && ((n.headline + n.line).match(/\boff\b/g) ?? []).length === 1);
  check("closed note matches a live trade count of 1", n.line.endsWith("The 1 trade worth trying this week is below."));
  check("closed note with no live trades says so", closedTradeNote(past, now, 0).line.endsWith("Nothing else is worth trading this week; your league calls are below."));
  check("closed note pluralizes live trades", closedTradeNote(past, now, 2).line.endsWith("The 2 trades worth trying this week are below."));
  check("signed-out closed note carries no live count", closedTradeNote(past, now, null).line.endsWith("reprices it."));
  const dropped = closedTradeNote(future, now, 1);
  check("a trade this week's read dropped says so, not 'passed'", !dropped.line.includes("has passed") && dropped.line.includes("no longer recommends it"));
  const unknown = closedTradeNote(null, now, 1);
  check("an unknown link does not claim the read dropped it, and matches the live count", !unknown.line.includes("no longer recommends") && !unknown.line.includes("no offer to send") && unknown.line.includes("The 1 trade worth trying this week is below."));
  check("an unknown link with no live trades", closedTradeNote(null, now, 0).line.includes("Nothing is worth trading this week"));
  for (const x of [n, dropped, unknown]) check(`closed note voice: ${x.headline.slice(0, 30)}`, !/[!\u2014]|\bpush\b|title odds/i.test(x.headline + x.line));
  check("next brief is the next Tuesday 7 AM CT", nextBriefSend(new Date("2026-11-27T12:00:00Z")).toISOString() === "2026-12-01T13:00:00.000Z" && nextBriefSend(new Date("2026-12-01T12:59:00Z")).toISOString() === "2026-12-01T13:00:00.000Z" && nextBriefSend(new Date("2026-12-01T13:00:00Z")).toISOString() === "2026-12-08T13:00:00.000Z");
  const cron = (JSON.parse(readFileSync("vercel.json", "utf8")).crons as Array<{ path: string; schedule: string }>).find((c) => c.path === "/api/cron/weekly-brief")!.schedule.split(" ");
  check("brief schedule matches vercel.json", Number(cron[1].split("-")[0]) === BRIEF_CRON.hourUtc && Number(cron[4]) === BRIEF_CRON.weekdayUtc, cron.join(" "));
  const relabeled = renderToStaticMarkup(<TradeCard item={t} open focused emailOnly offerHref="/login" offerLabel="Sign in to open the offer" coachHref="/login" />);
  check("a button that lands on sign-in says so", relabeled.includes("Sign in to open the offer") && !relabeled.includes(t.cta_label) && !relabeled.includes("Opens this"));
  const withNote = renderToStaticMarkup(<DecisionHome digest={digest} items={items} focusId="trade:2026w12:eu:gone" closedNote={n} hrefs={hrefs} />);
  check("/home renders the closed note when the linked trade is gone", withNote.includes('id="email-trade-closed"') && withNote.includes(n.headline));
  check("no closed note when the link matches a card", !html.includes("email-trade-closed"));
  const eo = renderToStaticMarkup(<TradeCard item={{ ...t, package_note: "Selling both keeps about 7 value points." }} open focused emailOnly offerHref="/x" coachHref="/login" />);
  check("signed-out email view shows only what the email carried", eo.includes(t.title) && eo.includes(t.cta_label) && !eo.includes("Copy message") && !eo.includes("Talk it through with Coach") && !eo.includes("Selling both keeps"));
  check("closed note component renders headline and line", renderToStaticMarkup(<ClosedNote note={n} />).includes(n.line.replace(/'/g, "&#x27;")));
}

void (async () => {
  const rows = [{ item: items[0], user_id: "u1" }];
  let seen: Record<string, string> = {};
  const db = {
    from: () => ({
      select: () => ({
        eq: (c: string, v: string) => {
          seen = { [c]: v };
          return { order: () => ({ limit: async () => ({ data: v === evansId ? rows : [], error: null }) }) };
        },
      }),
    }),
  };
  const hit = await loadEmailedTradeById(db, evansId);
  check("lookup by item id returns the saved card and its owner", hit?.item.id === evansId && hit.userId === "u1" && seen.item_id === evansId);
  check("lookup misses return null", (await loadEmailedTradeById(db, "trade:2026w12:eu:none")) === null);
  check("non-trade ids are never looked up", (await loadEmailedTradeById(db, "lineup:2026w12:eu:x")) === null);
  const broken = { from: () => { throw new Error("no table"); } };
  check("a failed query is null, not a crash", (await loadEmailedTradeById(broken, evansId)) === null);
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
