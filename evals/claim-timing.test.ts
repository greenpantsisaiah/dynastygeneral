/**
 * Issue #796: a claim card read after this week's waiver run still said
 * "Waivers run Wed / Bid: your call". On Thursday of week 15, 12 Man. (FAAB,
 * waivers clear Wednesday) told Isaiah to bid on Mason Rudolph for an empty
 * QB spot; that bid would process next Wednesday, after the games.
 *
 * The rule (claimTiming in src/lib/email/trade-desk/waivers.ts): the claim week
 * starts Tuesday, Chicago time. Before the league's waiver run the claim is a
 * waiver bid; once the run is over it is a free-agent add now, no bid. Daily
 * or unknown waivers keep the claim as it is. After the run the chip carries
 * the add's own clock ("Free agent: add now, before ARI kicks off Sun 3:05 PM
 * CT", design-qa on #800, AI7), and once his game has kicked off the claim is
 * past its window: no surface shows it. Every surface prints the label and
 * chip from the one claim (email, /home, the league page).
 *
 * On the committed real-league snapshot (Dec 15 capture, week 15): every real
 * league's waiver settings through the clock, then the brief built Tuesday and
 * /home composed at the Tuesday send and on Thursday. The Dec 15 capture's one
 * live claim is in a daily-waiver league (Dynasty Disasters), so that league
 * is given 12 Man.'s weekly Wednesday FAAB settings to replay the reported card
 * end to end (the 12 Man. Rudolph claim came after the capture).
 *
 *   npx tsx --tsconfig tsconfig.json evals/claim-timing.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type WaiverClaim = import("../src/lib/email/trade-desk/waivers").WaiverClaim;

// Chicago is UTC-6 in December.
const TUE_SEND = new Date("2026-12-15T13:00:00Z"); // Tue 7:00 AM CT
const WED_EARLY = new Date("2026-12-16T10:00:00Z"); // Wed 4:00 AM CT
const WED_LATE = new Date("2026-12-16T18:00:00Z"); // Wed 12:00 PM CT
const THU = new Date("2026-12-17T15:00:00Z"); // Thu 9:00 AM CT
const SUN = new Date("2026-12-20T16:00:00Z"); // Sun 10:00 AM CT
const MON = new Date("2026-12-21T20:00:00Z"); // Mon 2:00 PM CT

async function unit() {
  const { claimTiming, claimActionChip, waiverRuns, waiverDayOf, openClaims } = await import("../src/lib/email/trade-desk/waivers");
  console.log("\n1. The claim clock");
  const r = waiverRuns({ waiver_type: 2, waiver_day_of_week: 2 });
  const wed = { runsLabel: r.label, faab: r.faab, waiverDay: r.day } as Pick<WaiverClaim, "runsLabel" | "faab" | "waiverDay" | "addNow">;
  const t = (now: Date) => claimTiming(wed, now);
  check("Tuesday send: a Wednesday FAAB league reads a bid", t(TUE_SEND).runsLabel === "Waivers run Wed" && claimActionChip(t(TUE_SEND)) === "Bid: your call", t(TUE_SEND));
  check("Wednesday before the run: still a bid", claimActionChip(t(WED_EARLY)) === "Bid: your call", t(WED_EARLY));
  for (const [name, now] of [["Wednesday noon", WED_LATE], ["Thursday", THU], ["Sunday", SUN], ["Monday", MON]] as const) {
    const x = t(now);
    check(`${name}: the run is over, an add now`, x.runsLabel === "Waivers ran Wed" && x.addNow === true && !x.faab && claimActionChip(x) === "Free agent: add now", x);
  }
  const tue = waiverRuns({ waiver_type: 0, waiver_day_of_week: 1 });
  const tueClaim = claimTiming({ runsLabel: tue.label, faab: tue.faab, waiverDay: tue.day }, TUE_SEND);
  check("a Tuesday-run league reads add now at the Tuesday send", tueClaim.runsLabel === "Waivers ran Tue" && tueClaim.addNow === true, tueClaim);
  const daily = waiverRuns({ waiver_type: 2, daily_waivers: 1 });
  const dailyClaim = claimTiming({ runsLabel: daily.label, faab: daily.faab, waiverDay: daily.day }, THU);
  check("daily waivers keep their label and bid", dailyClaim.runsLabel === "Waivers run daily" && claimActionChip(dailyClaim) === "Bid: your call", dailyClaim);
  check("a claim saved before #796 reads its day from the label", waiverDayOf({ runsLabel: "Waivers run Wed" }) === 2 && claimTiming({ runsLabel: "Waivers run Wed", faab: true }, THU).addNow === true);
  check("claimTiming is idempotent", JSON.stringify(claimTiming(t(THU), THU)) === JSON.stringify(t(THU)));
  check("no clock keeps the claim as it is", claimTiming(wed, null) === wed);

  console.log("\n1b. The add's own clock (design-qa on #800)");
  const pit = { at: "2026-12-20T18:00:00.000Z", label: "Sun 12:00 PM CT" };
  const rudolph = { ...wed, add: { id: "r", name: "Mason Rudolph", team: "PIT", value: 10 }, addKickoff: pit } as Parameters<typeof claimTiming>[0];
  const thuR = claimTiming(rudolph, THU);
  check("Thursday: the chip names the add's kickoff", claimActionChip(thuR) === "Free agent: add now, before PIT kicks off Sun 12:00 PM CT" && !thuR.locked, claimActionChip(thuR));
  check("Tuesday: still a bid, no kickoff on the chip", claimActionChip(claimTiming(rudolph, TUE_SEND)) === "Bid: your call");
  check("Sunday 10 AM CT, before PIT kicks off: still add now", claimTiming(rudolph, SUN).locked !== true);
  const sunR = claimTiming(rudolph, new Date("2026-12-20T18:30:00Z"));
  check("Sunday after PIT kicks off: the claim is locked (not shown)", sunR.locked === true && openClaims([sunR]).length === 0, sunR);
  check("Monday: locked, never add now", claimTiming(rudolph, MON).locked === true && openClaims([claimTiming(rudolph, MON)]).length === 0);
  const saved = { ...wed, add: { id: "r", name: "Mason Rudolph", team: "PIT", value: 10 } } as Parameters<typeof claimTiming>[0];
  const filled = claimTiming(saved, THU, { kickoffOf: (t) => (t === "PIT" ? pit : null) });
  check("a claim saved without a kickoff reads it from the schedule", filled.addKickoff?.label === "Sun 12:00 PM CT" && /before PIT kicks off/.test(claimActionChip(filled) ?? ""), filled);
  check("no schedule read: add now with no guessed clock", claimActionChip(claimTiming(saved, THU)) === "Free agent: add now");
}

async function realLeagues() {
  const log = console.log;
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const { claimTiming, claimActionChip, waiverRuns } = await import("../src/lib/email/trade-desk/waivers");
  console.log("\n2. Every real league's waiver settings, read on Thursday");
  const weekly = snap.leagues.filter((l) => Number((l.league.settings as Record<string, unknown>).daily_waivers) !== 1);
  check("the snapshot has weekly-waiver leagues", weekly.length >= 5);
  for (const l of snap.leagues) {
    const r = waiverRuns(l.league.settings as Record<string, unknown>);
    const x = claimTiming({ runsLabel: r.label, faab: r.faab, waiverDay: r.day }, THU);
    const isDaily = Number((l.league.settings as Record<string, unknown>).daily_waivers) === 1;
    check(
      `${l.league.name.trim()}: ${isDaily ? "daily waivers keep their label" : "Thursday is after this week's run: no bid"}`,
      isDaily ? x.runsLabel === "Waivers run daily" : x.addNow === true && claimActionChip(x) === "Free agent: add now" && /^Waivers ran /.test(x.runsLabel ?? ""),
      x,
    );
  }
  const man = snap.leagues.find((l) => l.league.name.startsWith("12 Man"))!;
  const dd = snap.leagues.find((l) => l.league.name.startsWith("Dynasty Disasters"))!;
  const ms = man.league.settings as Record<string, unknown>;
  Object.assign(dd.league.settings as Record<string, unknown>, { daily_waivers: ms.daily_waivers, waiver_day_of_week: ms.waiver_day_of_week, waiver_type: ms.waiver_type });
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { buildTradeDeskModel } = await import("../src/lib/email/trade-desk/model");
    const { renderDeskText } = await import("../src/lib/email/trade-desk/render");
    const { composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ClaimCard } = await import("../src/components/home/decision-feed");
    console.log = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({
      username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: TUE_SEND, lastCalls: [],
    });
    console.log = log;

    console.log("\n3. The Tuesday brief: claims are bids before the run");
    const model = buildTradeDeskModel({ ownerName: "izzydabomb", tier: "pro", resultsWeek, leagues, now: TUE_SEND });
    const emailed = model.claims ?? [];
    check("the brief sends at least one claim", emailed.length > 0);
    const wedFaab = emailed.filter((c) => c.waiverDay === 2 && /Waivers run Wed/.test(c.runsLabel ?? ""));
    check("a Wednesday-run league's claim reads Waivers run Wed at the send", wedFaab.length > 0, emailed.map((c) => [c.leagueName, c.runsLabel]));
    const emailText = renderDeskText({ model, appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "x", sendDate: TUE_SEND, season: ns.season });
    check("the Tuesday email kicker reads Waivers run Wed · Bid: your call", wedFaab.every((c) => !c.faab || emailText.includes(`${c.leagueName} · Waivers run Wed · Bid: your call`)), emailText.split("\n").filter((l) => /WORTH CLAIMING/.test(l)));

    console.log("\n4. /home and the league page on Thursday: the same claims are adds now");
    const render = (now: Date) => {
      const r = composeWeekDecisions({
        inputs: { leagues, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now,
        emailedClaims: { sentAt: TUE_SEND.toISOString(), claims: emailed }, emailedTrades: [],
      });
      const items = r.items.filter((i) => i.kind === "claim");
      const html = items
        .map((item) => renderToStaticMarkup(React.createElement(ClaimCard as never, { item, focused: false, coachHref: "/c" })))
        .join("")
        .replace(/&#x27;/g, "'")
        .replace(/&amp;/g, "&");
      return { items, html };
    };
    const tue = render(TUE_SEND);
    check("Tuesday: claim cards still say Bid: your call for FAAB leagues", /Bid: your call/.test(tue.html), tue.html.slice(0, 300));
    const thu = render(THU);
    const wedLeagues = new Set(wedFaab.map((c) => c.leagueId));
    const thuWed = thu.items.filter((i) => i.kind === "claim" && wedLeagues.has(i.league_id));
    check("Thursday: the Wednesday-run claims still show", thuWed.length > 0, thu.items.map((i) => i.league_name));
    for (const i of thuWed) {
      if (i.kind !== "claim") continue;
      const k = i.claim.addKickoff;
      check(
        `${i.league_name?.trim()} (${i.claim.add.name}): Waivers ran Wed, add now before his kickoff`,
        i.runs_label === "Waivers ran Wed" && !!k && i.action_label === `Free agent: add now, before ${i.claim.add.team} kicks off ${k.label}` && !i.faab,
        { runs: i.runs_label, action: i.action_label },
      );
    }
    check("Thursday: no claim card tells a Wednesday league to bid", !thuWed.some((i) => i.kind === "claim" && i.action_label === "Bid: your call") && !/Waivers run Wed/.test(thu.html), thu.html.slice(0, 400));
    check("Thursday: the no-bid-amount note is gone when every claim is an add now", thuWed.length !== thu.items.length || !/No bid amount yet/.test(thu.html));

    console.log("\n5. After the add's kickoff: the claim is gone, never add now");
    const kicks = thuWed.map((i) => (i.kind === "claim" ? i.claim.addKickoff : null));
    check("every Wednesday-run claim carries its add's kickoff from the schedule", kicks.every((k) => !!k), kicks);
    const last = Math.max(...kicks.map((k) => Date.parse(k?.at ?? "")));
    const after = new Date(last + 60_000);
    for (const [name, now] of [["after the last add's kickoff", after], ["Monday", MON]] as const) {
      const r = render(now);
      const left = r.items.filter((i) => i.kind === "claim" && wedLeagues.has(i.league_id));
      check(`${name}: no Wednesday-run claim card shows`, left.length === 0 && !/add now/.test(r.html), left.map((i) => i.kind === "claim" && i.action_label));
      const res = composeWeekDecisions({
        inputs: { leagues, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now,
        emailedClaims: { sentAt: TUE_SEND.toISOString(), claims: emailed }, emailedTrades: [],
      });
      const holds = res.holds ?? [];
      for (const id of wedLeagues) {
        const h = holds.find((x) => x.leagueId === id && /is locked since .* kicked off .*The next brief checks waivers again/.test(x.line));
        check(`${name}: the league whose emailed claim locked gets one hold line saying so (OR35)`, !!h && !!h.changedFrom, holds.filter((x) => x.leagueId === id));
      }
    }
    const savedOld = emailed.map(({ addKickoff: _k, ...c }) => c);
    const { fetchNflSchedule } = await import("../src/lib/email/game-day/schedule");
    const schedule = await fetchNflSchedule(ns.season, resultsWeek + 1);
    check("the week ahead's schedule replays", !!schedule && schedule.byTeam.size > 0);
    const old = composeWeekDecisions({
      inputs: { leagues, resultsWeek, schedule }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now: THU,
      emailedClaims: { sentAt: TUE_SEND.toISOString(), claims: savedOld }, emailedTrades: [],
    }).items.filter((i) => i.kind === "claim" && wedLeagues.has(i.league_id));
    check("a claim saved before the kickoff field reads it from /home's schedule", old.length > 0 && old.every((i) => i.kind === "claim" && /^Free agent: add now, before [A-Z]+ kicks off \w{3} \d{1,2}:\d{2} [AP]M CT$/.test(i.action_label ?? "")), old.map((i) => i.kind === "claim" && i.action_label));
    const emailThu = renderDeskText({ model: buildTradeDeskModel({ ownerName: "izzydabomb", tier: "pro", resultsWeek, leagues, now: THU }), appUrl: "https://www.dynastygeneral.app", unsubscribeUrl: "https://x/u", mailingAddress: "x", sendDate: THU, season: ns.season });
    check("a brief built Thursday prints the add's kickoff on the kicker", wedFaab.every((c) => emailThu.includes(`${c.leagueName} · Waivers ran Wed · Free agent: add now, before ${c.add.team} kicks off`)), emailThu.split("\n").filter((l) => /WORTH CLAIMING/.test(l)));
  } finally {
    restore?.();
    console.log = log;
  }
}

async function main() {
  await unit();
  await realLeagues();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
