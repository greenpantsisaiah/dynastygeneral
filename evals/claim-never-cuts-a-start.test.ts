/**
 * A claim never cuts a player the lineup card starts (#1036).
 *
 * Finders Keepers (izzydabomb), Christmas Day 2026, /home: "Start Chris Rodriguez Jr. for Zach Charbonnet (out)"
 * above "Add Nicholas Singleton, drop Chris Rodriguez Jr." Both true alone: he is projected near zero, and once
 * Tank Bigsby has kicked off he is the only back left. Followed together they leave the RB spot empty.
 *
 * Real data: the committed capture (week 16), Isaiah's seat, every league, at clocks through the week.
 *
 *   npx tsx --tsconfig tsconfig.json evals/claim-never-cuts-a-start.test.ts
 */
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import type { WaiverClaim } from "../src/lib/email/trade-desk/waivers";

(globalThis as { React?: unknown }).React = React;

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail !== undefined ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

const THURSDAY = "2026-12-24T14:00:00Z"; // 8 AM CT: Bigsby is still the fix
const FRIDAY = "2026-12-25T18:30:00Z"; // 12:30 PM CT: Bigsby has played, Rodriguez is the fix
const SUNDAY = "2026-12-27T15:00:00Z"; // 9 AM CT: the RB spot has locked

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { claimsBesideStarts } = await import("../src/lib/decisions/emailed-claims");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { benchStarts } = await import("../src/lib/email/game-day/panel");

  const { HoldCard } = await import("../src/components/home/decision-feed");

  const base = loadRealLeagueSnapshot("izzydabomb");
  const nfl = base.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const username = "izzydabomb";

  const at = async (iso: string) => {
    const now = new Date(iso);
    const restore = installSnapshotFetch(base, { sleeperWeeks: true });
    console.log = () => {};
    try {
      const [inputs, res] = await Promise.all([
        loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now, logTag: "claim-starts" }),
        loadLineupPanel({ username, season: nfl.season, week: nfl.week, now, logTag: "claim-starts" }),
      ]);
      if ("error" in res) throw new Error(res.error);
      const compose = (emailed: WaiverClaim[] | null = null) =>
        composeWeekDecisions({
          inputs, ownerName: "T", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now,
          emailedClaims: emailed && ({ season: nfl.season, week: nfl.week, sentAt: "2026-12-22T14:00:00Z", claims: emailed } as unknown as Parameters<typeof composeWeekDecisions>[0]["emailedClaims"]),
          emailedTrades: [], lineups: inputs.lineups,
        });
      return { now, inputs, compose, panel: res.panel, userNames: res.userNames };
    } finally {
      console.log = log;
      restore();
    }
  };
  const [thu, fri, sun] = [await at(THURSDAY), await at(FRIDAY), await at(SUNDAY)];
  const claimsOf = (r: ReturnType<typeof fri.compose>) => r.items.flatMap((i) => (i.kind === "claim" ? [i.claim] : []));

  console.log("\n1. No claim on the page cuts a bench player the lineup card starts");
  for (const [label, s] of [["Thursday", thu], ["Friday", fri], ["Sunday", sun]] as const) {
    const bad = claimsOf(s.compose()).filter((c) => [c.drop, ...(c.extraDrops ?? [])].some((d) => d && s.inputs.lineups?.benchStarts?.[c.leagueId]?.includes(d.id)));
    check(`${label}: every league's claim leaves the lineup card's starters alone`, bad.length === 0, bad.map((c) => `${c.leagueName}: add ${c.add.name}, drop ${c.drop?.name}`));
  }

  console.log("\n2. Finders Keepers: the same claim, before and after Rodriguez becomes the fix");
  const singleton = claimsOf(thu.compose()).find((c) => c.add.name === "Nicholas Singleton");
  check("Thursday the claim shows (Bigsby is the fix, so Rodriguez can go)", singleton?.drop?.name === "Chris Rodriguez Jr.", singleton?.drop?.name);
  if (!singleton) return;
  const id = singleton.leagueId;
  check("Friday the lineup card starts Rodriguez", !!fri.inputs.lineups?.first?.startsWith("Start Chris Rodriguez Jr."), fri.inputs.lineups?.first);
  const friday = fri.compose();
  const hold = friday.holds.find((h) => h.leagueId === id && h.add.name === "Nicholas Singleton");
  check("Friday the claim is gone", !claimsOf(friday).some((c) => c.leagueId === id));
  check("Friday one line says why", !!hold?.line.includes("adding Nicholas Singleton would cut Chris Rodriguez Jr., and this week's lineup needs him."), hold?.line);
  check("a claim nobody emailed carries no \"the brief said\" line", !!hold && !hold.changedFrom);
  const others = claimsOf(friday).map((c) => c.leagueId).sort();
  check("claims in the other leagues stay", JSON.stringify(others) === JSON.stringify(claimsOf(thu.compose()).map((c) => c.leagueId).filter((x) => x !== id).sort()), others);

  console.log("\n3. A claim the brief emailed says what changed");
  const emailedHold = claimsBesideStarts([singleton], fri.inputs.lineups?.benchStarts ?? {}, new Set([`${id}:${singleton.add.id}`])).holds[0];
  check("the hold names the emailed claim", emailedHold?.changedFrom === "add Nicholas Singleton, drop Chris Rodriguez Jr.", emailedHold?.changedFrom);

  const card = renderToStaticMarkup(createElement(HoldCard, { leagueName: singleton.leagueName, line: emailedHold.line, changedFrom: emailedHold.changedFrom ?? null, coachHref: "/x" }));
  check("the card ends that line on one period", card.includes("drop Chris Rodriguez Jr.<") && !card.includes("Jr.."), card);

  console.log("\n4. The rule reads every drop, and leaves a replaced starter alone");
  const two = { ...singleton, drop: { id: "x", name: "X", value: 1 }, extraDrops: [singleton.drop!] };
  check("a second drop counts too", claimsBesideStarts([two], { [id]: [singleton.drop!.id] }).kept.length === 0);
  const starter = fri.panel.leagues.find((l) => l.leagueId === id)?.startersAtSend?.find((s) => s.id);
  const upgrade = { ...singleton, drop: { id: starter?.id ?? "", name: "Starter", value: 1 }, extraDrops: [] };
  check("an upgrade that cuts the starter it replaces stays", !!starter?.id && claimsBesideStarts([upgrade], fri.inputs.lineups?.benchStarts ?? {}).kept.length === 1);

  console.log("\n5. The Game Day email follows the same rule");
  const mail = (s: typeof fri) =>
    composeGameDayEmail({ claims: [singleton], ownerName: "T", panel: s.panel, appUrl: "https://www.dynastygeneral.app", username, userNames: s.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: s.now, preview: true });
  check("the panel and the desk name the same bench starts", s2(fri.panel.leagues.map((l) => [l.leagueId, benchStarts(l)])) === s2(Object.entries(fri.inputs.lineups?.benchStarts ?? {})));
  check("it lists the claim while the drop can go", mail(thu).text.includes("Nicholas Singleton"));
  const friMail = mail(fri);
  check("it does not list it once he starts", !friMail.text.includes("Nicholas Singleton") && !friMail.html.includes("Nicholas Singleton"));
}
const s2 = (rows: Array<[string, string[]] | (string | string[])[]>) => JSON.stringify([...rows].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  process.stdout.write(err instanceof Error ? `${err.stack}\n` : String(err));
  process.exit(1);
});
