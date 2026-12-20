/**
 * "Win your offseason" (Isaiah 2026-12-14): the "Your offseason" card on the
 * league scout and the /offseason landing that sells it.
 *
 *   npx tsx --tsconfig tsconfig.json evals/offseason-scout.test.tsx
 *
 * Checks that:
 *   - the rules (offseason.ts) fire only on their facts: short teams are never
 *     on a selling plan, the buy half stands down for a selling plan, buys only
 *     fill a Middle or Light room, redraft gets no read;
 *   - on the committed real-league snapshot (izzydabomb) the card shows only in
 *     dynasty and keeper leagues past the trade deadline, and names the SAME
 *     veterans the Tuesday brief names for an eliminated team (one source:
 *     offseasonDrops);
 *   - the landing sample is produced by the real code (offseasonValueDecay +
 *     offseasonRead) with made-up names that no other sample uses;
 *   - the public copy matches its claims-register rows, and no line promises an
 *     offseason email (the crons stop after the regular season, issue #264).
 */

import * as React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { draftFirstLine, draftTop, offseasonRead, shortAt, type OffseasonTeam } from "../src/lib/scout/offseason";
import { projectedDraftSlots, slotLabel } from "../src/lib/players/future-picks";
import type { ScoutPiece, ScoutRoster } from "../src/lib/scout/angles";
import type { TeamBuild } from "../src/lib/strategy/build/bands";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Lvl = "elite" | "strong" | "middle" | "light";
function rooms(levels: Record<"QB" | "RB" | "WR" | "TE", [Lvl, number]>): Pick<TeamBuild, "rooms"> {
  const r = {} as TeamBuild["rooms"];
  for (const [p, [level, rank]] of Object.entries(levels)) (r as Record<string, unknown>)[p] = { level, rank, index: 1, share: 0.25 };
  return { rooms: r };
}
const piece = (name: string, pos: "QB" | "RB" | "WR" | "TE", value: number, extra: Partial<ScoutPiece> = {}): ScoutPiece => ({ name, pos, age: 30, value, pastPeak: true, available: true, ...extra });
const roster = (r: Partial<Record<"QB" | "RB" | "WR" | "TE", ScoutPiece[]>>): ScoutRoster => ({ rooms: { QB: [], RB: [], WR: [], TE: [], ...r }, starters: { QB: 1, RB: 2, WR: 3, TE: 1 } });

async function main() {
  console.log("1. The rules, on hand-built teams");
  const me: OffseasonTeam = { rosterId: 1, label: "You", plan: "contender", build: rooms({ QB: ["strong", 2], RB: ["middle", 6], WR: ["light", 11], TE: ["elite", 1] }), roster: null };
  const opps: OffseasonTeam[] = [
    { rosterId: 2, label: "A", plan: "win_now", build: rooms({ QB: ["middle", 5], RB: ["light", 10], WR: ["strong", 3], TE: ["middle", 6] }), roster: null },
    { rosterId: 3, label: "B", plan: "tank", build: rooms({ QB: ["light", 12], RB: ["light", 12], WR: ["middle", 6], TE: ["light", 11] }), roster: roster({ WR: [piece("Old Wide", "WR", 30)], TE: [piece("Old End", "TE", 40)] }) },
    { rosterId: 4, label: "C", plan: "balanced", build: rooms({ QB: ["middle", 7], RB: ["middle", 8], WR: ["light", 12], TE: ["strong", 2] }), roster: null },
    { rosterId: 5, label: "D", plan: "rebuilder", build: rooms({ QB: ["strong", 3], RB: ["strong", 2], WR: ["light", 9], TE: ["middle", 5] }), roster: roster({ RB: [piece("Old Back", "RB", 50)], QB: [piece("Old Arm", "QB", 60)] }) },
  ];
  const short = shortAt("RB", opps, 12);
  check("short teams: lowest room rank first, sellers left out", short.map((t) => t.label).join(",") === "A,C", short.map((t) => t.label).join(","));
  check("a short line says room, rank and plan", short[0].text === "A: RB Light, 10th of 12, Win-now push", short[0].text);
  const read = offseasonRead({ kind: "dynasty", trade: { open: false, reopens: "Mon Jan 4" }, me, opponents: opps, drops: [{ name: "Vet Back", position: "RB", age: 29, value: 30, lost: 5.4 }], totalTeams: 12, minLost: 3 })!;
  check("sell line gives the loss with its base", read.sells[0].line === "the age curve expects about 5 of his 30 value points gone by August", read.sells[0].line);
  check("when names the reopen date", read.when === "when trades reopen (about Mon Jan 4)");
  // Old Arm (QB, your Strong room) and Old End (TE, your Elite room) never show; most valuable first.
  check("buys come only from sellers, only for Middle or Light rooms", read.buys.map((b) => b.player).join(",") === "Old Back,Old Wide", read.buys.map((b) => b.player).join(","));
  check("a buy line names plan, player and his value", read.buys[1]?.text === "B, Tank: Old Wide (WR, 30), 30 value points.", read.buys[1]?.text);
  check("your room prints once per buy group", read.buyGroups.map((g) => g.room).join(" | ") === "Your RB room is Middle, 6th of 12. | Your WR room is Light, 11th of 12.", read.buyGroups.map((g) => g.room).join(" | "));
  check("the buy half says why it shows (your plan)", read.buyWhy?.startsWith("Your plan reads Contender, so a veteran can still help.") === true, read.buyWhy ?? "");
  {
    const two = offseasonRead({ kind: "dynasty", trade: { open: false, reopens: "Mon Jan 4" }, me, opponents: opps, drops: [{ name: "Vet Back", position: "RB", age: 29, value: 30, lost: 5.4 }, { name: "Vet Two", position: "RB", age: 30, value: 20, lost: 4.1 }], totalTeams: 12, minLost: 3 })!;
    check("two veterans at one position share one short line", two.sellGroups.length === 1 && two.sellGroups[0].sells.length === 2 && (two.sellGroups[0].short ?? "").startsWith("Most short at RB: A"), JSON.stringify(two.sellGroups.map((g) => g.short)));
  }
  const seller = offseasonRead({ kind: "dynasty", trade: { open: false, reopens: null }, me: { ...me, plan: "teardown" }, opponents: opps, drops: [], totalTeams: 12, minLost: 3 })!;
  check("a selling plan gets no buy half", seller.buyHalf === false && seller.buys.length === 0);
  check("no drops reads as a hold with its bar", seller.hold === "No veteran on your roster is set to lose 3 or more value points (of 100) by August, so hold the core and check again when trades reopen after the league's last game.", seller.hold ?? "");
  check("redraft and best ball get no read", offseasonRead({ kind: "redraft", trade: { open: true }, me, opponents: opps, drops: [], totalTeams: 12, minLost: 3 }) === null && offseasonRead({ kind: "best_ball", trade: { open: true }, me, opponents: opps, drops: [], totalTeams: 12, minLost: 3 }) === null);

  {
    const rs = [
      { roster_id: 1, wins: 8, losses: 6, ties: 0, label: "Me", isMe: true },
      { roster_id: 2, wins: 2, losses: 12, ties: 0, label: "Two", isMe: false },
      { roster_id: 3, wins: 3, losses: 11, ties: 0, label: "Three", isMe: false },
      { roster_id: 4, wins: 3, losses: 11, ties: 0, label: "Four", isMe: false },
      { roster_id: 5, wins: 12, losses: 2, ties: 0, label: "Five", isMe: false },
    ];
    const d = draftTop({ rosters: rs, tradedPicks: [{ season: "2027", round: 1, original_owner: 2, current_owner: 3 }, { season: "2027", round: 1, original_owner: 4, current_owner: 1 }, { season: "2026", round: 1, original_owner: 5, current_owner: 3 }], season: "2026", rounds: 4, limit: 3 })!;
    check("draft: next season's picks, worst record first", d.season === "2027" && d.firsts.map((f) => f.fromRosterId).join(",") === "2,3,4", d.firsts.map((f) => f.fromRosterId).join(","));
    check("draft: a traded 1st shows its holder, this season's trades ignored", d.firsts[0].holder === "Three" && d.firsts[2].holder === "You");
    check("draft: level records share a range", d.firsts[1].slot === "1.02 or 1.03" && d.firsts[2].slot === "1.02 or 1.03", d.firsts[1].slot);
    check("draft: two of the top picks in one hand is called out", d.concentration === "Three holds 2 of the top 3.", d.concentration ?? "");
    check("draft line: plural name takes a bare apostrophe", draftFirstLine({ fromRosterId: 2, holderRosterId: 3, holderIsMe: false, from: "Draft Day Dreamers", holder: "Three" }) === "Three holds Draft Day Dreamers' 1st");
    check("draft line: a Team (handle) label takes \"the 1st of\"", draftFirstLine({ fromRosterId: 2, holderRosterId: 3, holderIsMe: false, from: "TheDoofaknights (Strawhatdoofy)", holder: "Three" }) === "Three holds the 1st of TheDoofaknights (Strawhatdoofy)");
    check("draft line: your own pick", draftFirstLine({ fromRosterId: 1, holderRosterId: 1, holderIsMe: true, from: "You", holder: "You" }) === "You hold your own 1st");
    check("draft line: their own pick", draftFirstLine({ fromRosterId: 3, holderRosterId: 3, holderIsMe: false, from: "Three", holder: "Three" }) === "Three holds their own 1st");
    {
      // Three level records straddle the cut (slots 2 to 4, limit 3): all three show, so no slot is guessed.
      const lv = [...rs.slice(0, 4), { roster_id: 6, wins: 3, losses: 11, ties: 0, label: "Six", isMe: false }, rs[4]];
      const t = draftTop({ rosters: lv, tradedPicks: [{ season: "2027", round: 1, original_owner: 6, current_owner: 3 }], season: "2026", rounds: 4, limit: 3 })!;
      check("draft: a level group at the cut is kept whole", t.firsts.map((f) => f.fromRosterId).join(",") === "2,3,4,6" && t.firsts.every((f, i) => i === 0 || f.slot === "1.02 to 1.04"), t.firsts.map((f) => `${f.fromRosterId}:${f.slot}`).join(","));
      check("draft: concentration counts the whole list", t.concentration === "Three holds 2 of the top 4.", t.concentration ?? "");
    }
    check("draft: no games played, no projection", draftTop({ rosters: rs.map((r) => ({ ...r, wins: 0, losses: 0 })), tradedPicks: [], season: "2026", rounds: 4 }) === null);
  }

  console.log("2. The real-league snapshot (izzydabomb)");
  const snap = loadRealLeagueSnapshot("izzydabomb");
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const errors: string[] = [];
  console.warn = () => {};
  console.error = (...a: unknown[]) => errors.push(a.map(String).join(" ").slice(0, 200));
  console.log = () => {};
  const { loadLeagueScout } = await import("../src/lib/scout/league-scout");
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { OffseasonCard } = await import("../src/components/scout/league-scout-view");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const base = { username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now };
  const first = await loadLeagueScout(base);
  const scouts = [];
  if (first.ok) {
    for (const l of first.leagues) {
      const r = await loadLeagueScout({ ...base, leagueId: l.leagueId });
      if (r.ok && r.scout) scouts.push(r.scout);
    }
  }
  const brief = await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval-offseason", now });
  const { getRosters } = await import("../src/lib/sleeper");
  const recordsBy = new Map<string, Array<{ roster_id: number; wins: number; losses: number; ties: number; max_points: number | null }>>();
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  for (const s of scouts) {
    const raw = await getRosters(s.leagueId);
    recordsBy.set(s.leagueId, raw.map((r) => ({
      roster_id: r.roster_id,
      wins: num(r.settings?.wins),
      losses: num(r.settings?.losses),
      ties: num(r.settings?.ties),
      // #786: a league whose rookie draft went by max points projects its slots that way.
      max_points: typeof r.settings?.ppts === "number" ? r.settings.ppts + num(r.settings?.ppts_decimal) / 100 : null,
    })));
  }
  const snap0 = (id: string) => recordsBy.get(id) ?? [];
  console.warn = quiet.warn;
  console.error = quiet.error;
  console.log = quiet.log;

  check("no [league-scout:offseason] errors", !errors.some((e) => e.includes("[league-scout:offseason")), errors.filter((e) => e.includes("offseason")).join(" | "));
  for (const s of scouts) {
    const planKind = s.kind === "dynasty" || s.kind === "keeper";
    const past = s.trade.open === false && s.trade.reason === "deadline_passed";
    check(`${s.leagueName}: card exactly where it belongs (${s.kind}, ${s.trade.open ? "open" : s.trade.reason})`, (s.offseason != null) === (planKind && past));
    if (!s.offseason) continue;
    const o = s.offseason;
    const me = s.teams.find((t) => t.isMe)!;
    // One source with the brief: the eliminated read names the same veterans.
    const b = brief.leagues.find((l) => l.leagueId === s.leagueId);
    const elim = b?.playoff?.eliminated;
    if (elim) check(`${s.leagueName}: sells are the brief's offseasonDrops`, elim.drops.map((d) => d.name).join(",") === o.sells.map((x) => x.name).join(","), `${elim.drops.map((d) => d.name)} vs ${o.sells.map((x) => x.name)}`);
    check(`${s.leagueName}: either sells or the hold line`, (o.sells.length > 0) !== (o.hold != null));
    const byId = new Map(s.teams.map((t) => [t.rosterId, t]));
    check(`${s.leagueName}: short teams are opponents not on a selling plan`, o.sells.every((x) => x.short.every((t) => {
      const team = byId.get(t.rosterId);
      return !!team && !team.isMe && !["rebuilder", "teardown", "tank"].includes(team.plan ?? "");
    })));
    check(`${s.leagueName}: buy half only when your plan buys or is Middle`, o.buyHalf === !["rebuilder", "teardown", "tank"].includes(me.plan ?? ""));
    check(`${s.leagueName}: every buy is from a selling team into your Middle or Light room`, o.buys.every((x) => {
      const team = byId.get(x.rosterId);
      return !!team && ["rebuilder", "teardown", "tank"].includes(team.plan ?? "") && !!me.build && ["middle", "light"].includes(me.build.rooms[x.pos].level);
    }));
    check(`${s.leagueName}: when says trades reopen`, o.when.startsWith("when trades reopen"));
    if (o.draft) {
      const slots = projectedDraftSlots(snap0(s.leagueId), o.draft.basis);
      check(`${s.leagueName}: draft slots are projectedDraftSlots`, !!slots && o.draft.firsts.every((f) => slotLabel(slots.get(f.fromRosterId)!) === f.slot));
      check(`${s.leagueName}: draft lists the best projected slots in order`, o.draft.firsts.every((f, i, a) => i === 0 || a[i - 1].lo <= f.lo));
      // A group of level records at the cut is kept whole (QA 2026-12-17: 12 Man. listed two of three 7-7 teams as "1.04 to 1.06"
      // and said "Winston675 holds 2 of the top 5" when his 7-7 pick could land 1.06). Every listed range ends inside the list.
      check(`${s.leagueName}: no level group is cut in half (every listed range ends inside the list)`, Math.max(...o.draft.firsts.map((x) => x.hi)) <= o.draft.firsts.length, o.draft.firsts.map((x) => x.slot).join(" | "));
      check(`${s.leagueName}: every listed 1st has one holder in the league`, o.draft.firsts.every((f) => byId.has(f.holderRosterId)));
    }
  }
  const withCard = scouts.filter((s) => s.offseason);
  check("the card shows in his past-deadline dynasty leagues (not empty in practice)", withCard.length >= 3, String(withCard.length));
  check("the draft section fills in his leagues", withCard.every((s) => s.offseason!.draft && s.offseason!.draft.firsts.length >= 5));
  check("some league names a veteran to sell", withCard.some((s) => s.offseason!.sells.length > 0));
  const html = withCard.map((s) => renderToStaticMarkup(<OffseasonCard read={s.offseason!} />)).join("");
  check("no engine ids on the card", !/\b(rebuilder|win_now|teardown|balanced|buyHalf)\b/.test(html.replace(/id="[^"]*"/g, "")));
  check("no em dashes on the card", !html.includes("\u2014"));
  // design-qa on #659: no sentence repeats inside a card (the angle check in league-scout.test.tsx, per card).
  for (const s of withCard) {
    const text = renderToStaticMarkup(<OffseasonCard read={s.offseason!} />).replace(/<\/(p|li|h3)>/g, "\n").replace(/<[^>]+>/g, "").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&");
    const sentences = text.split(/\n|(?<=\.)\s+(?=[A-Z])/).map((x) => x.trim()).filter((x) => x.length > 12);
    const dup = sentences.filter((x, i) => sentences.indexOf(x) !== i);
    check(`${s.leagueName}: no sentence repeats on the offseason card`, dup.length === 0, dup.join(" | "));
    check(`${s.leagueName}: no possessive hung on a parenthesis`, !/\)'s?\b/.test(text), text.match(/[^.]*\)'s?[^.]*/)?.[0] ?? "");
  }

  console.log("3. The landing sample");
  const { sampleOffseasonRead, SampleOffseason, SAMPLE_OFFSEASON_LEAGUE } = await import("../src/components/landing/sample-offseason");
  const sr = sampleOffseasonRead();
  check("sample names two veterans to sell", sr.sells.length === 2, String(sr.sells.length));
  check("sample shows the buy half with a seller's veteran", sr.buyHalf && sr.buys.length >= 1);
  const sampleHtml = renderToStaticMarkup(<SampleOffseason />);
  check("sample is labeled made-up", sampleHtml.includes("made-up dynasty league") && sampleHtml.includes(SAMPLE_OFFSEASON_LEAGUE));
  // The homepage and founder page show the sample only in post (trades open); /offseason renders
  // in any phase and keeps the closed window (claims steward on #909).
  check("the closed sample (/offseason) waits for trades to reopen", /when trades reopen after the league/.test(sampleHtml) && !/while trades are open/.test(sampleHtml));
  const openHtml = renderToStaticMarkup(<SampleOffseason tradesOpen />);
  check("the open sample says trades are open, never that they reopen", /while trades are open/.test(openHtml) && !/when trades reopen/.test(openHtml));
  check("the open sample is the real read with trades open", sampleOffseasonRead(new Date(), { tradesOpen: true }).sells.length === sr.sells.length);
  check("the homepage hero and the founder visual pass trades open", readFileSync("src/components/landing/hero.tsx", "utf8").includes("<SampleOffseason tradesOpen />") && readFileSync("src/components/landing/founder-story.tsx", "utf8").includes("<SampleOffseason tradesOpen />"));
  {
    const src = readFileSync("src/components/landing/sample-offseason.tsx", "utf8");
    const names = [...src.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]).filter((n) => n !== "You");
    const { PLAN_CARD_NAMES } = await import("../src/lib/landing/founder-story");
    const others = ["src/components/landing/sample-game-day.tsx", "src/components/landing/sample-week-results.tsx", "src/components/landing/sample-teams.tsx"].map((f) => readFileSync(f, "utf8")).join("\n");
    const clash = [SAMPLE_OFFSEASON_LEAGUE, ...names].filter((n) => others.includes(`"${n}"`) || (PLAN_CARD_NAMES.teams as readonly string[]).includes(n) || PLAN_CARD_NAMES.league === n);
    check("sample names appear in no other sample", clash.length === 0, clash.join(", "));
  }
  check("no em dashes in the sample", !sampleHtml.includes("—"));

  console.log("4. Copy and wiring");
  const copy = await import("../src/lib/landing/offseason-copy");
  const reg = readFileSync("docs/team/claims-register.md", "utf8");
  const row = (id: string) => reg.split("\n").find((l) => l.startsWith(`| ${id} |`)) ?? "";
  check("C-062 is the landing headline and subhead", row("C-062").includes(`${copy.OFFSEASON_HEADLINE} ${copy.OFFSEASON_SUBHEAD}`));
  check("C-063 names the card titles", [copy.OFFSEASON_HEADING, copy.OFFSEASON_SELL_TITLE, copy.OFFSEASON_BUY_TITLE].every((t) => row("C-063").includes(t)));
  check("C-063 carries the sample label verbatim", row("C-063").includes(copy.OFFSEASON_SAMPLE_LABEL));
  check("C-064 carries every ad line verbatim", copy.OFFSEASON_ADS.every((a) => row("C-064").includes(a.headline) && row("C-064").includes(a.primary)));
  const allCopy = [copy.OFFSEASON_HEADLINE, copy.OFFSEASON_SUBHEAD, copy.OFFSEASON_TICKER, ...copy.OFFSEASON_ADS.flatMap((a) => [a.headline, a.primary])].join(" ");
  check("no copy promises an offseason email (issue #264)", !/\bemail|brief|every week|weekly\b/i.test(allCopy));
  check("no literal year or week in the copy", !/\b20[2-3]\d\b|\bWeek \d/.test(allCopy));
  check("ad URLs land on /offseason with the campaign tags", copy.OFFSEASON_ADS.every((a) => copy.offseasonAdUrl(a.content) === `https://www.dynastygeneral.app/offseason?utm_source=meta&utm_medium=paid&utm_campaign=offseason-1&utm_content=${a.content}`));
  const landing = readFileSync("src/app/offseason/page.tsx", "utf8");
  check("the landing opens the result at the offseason card", landing.includes('hash="offseason"') && readFileSync("src/components/scout/scout-username-form.tsx", "utf8").includes("#${hash}"));
  check("the landing shows the sample under the form", landing.indexOf("<ScoutUsernameForm") < landing.indexOf("<SampleOffseason />"));
  const resultPage = readFileSync("src/app/my-league/[username]/page.tsx", "utf8");
  check("the result page renders the card right after your team", resultPage.indexOf("<TeamScoutCard") < resultPage.indexOf("<OffseasonCard") && resultPage.indexOf("<OffseasonCard") < resultPage.indexOf("<BuildMap"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
