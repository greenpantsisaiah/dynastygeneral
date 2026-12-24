/**
 * A claim never cuts a player the lineup card starts (#1036).
 *
 * Finders Keepers (izzydabomb), Christmas Day 2026, /home: "Start Chris Rodriguez Jr. for Zach Charbonnet (out)"
 * above "Add Nicholas Singleton, drop Chris Rodriguez Jr." Both true alone: he is projected near zero, and once
 * Tank Bigsby has kicked off he is the only back left. Followed together they leave the RB spot empty.
 *
 * Once he is in the lineup the claim stays gone (design-qa on #1129).
 *
 * Real data: the committed capture (week 16), Isaiah's seat, every league, at clocks through the week.
 *
 *   npx tsx --tsconfig tsconfig.json evals/claim-never-cuts-a-start.test.ts
 */
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import type { RealLeagueSnapshot } from "./fixtures/real-leagues/load";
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

const CHARBONNET = "9753";
const RODRIGUEZ = "10219";
const THURSDAY = "2026-12-24T14:00:00Z"; // 8 AM CT: Bigsby is still the fix
const FRIDAY = "2026-12-25T18:30:00Z"; // 12:30 PM CT: Bigsby has played, Rodriguez is the fix
const SATURDAY = "2026-12-26T16:00:00Z"; // 10 AM CT: Game Day goes out
const SUNDAY = "2026-12-27T15:00:00Z"; // 9 AM CT: the RB spot has locked

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
  const { claimsAroundLineup } = await import("../src/lib/decisions/emailed-claims");
  const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
  const { composeGameDayEmail } = await import("../src/lib/email/game-day/email");
  const { lineupKeeps } = await import("../src/lib/email/game-day/panel");

  const { holdAsk } = await import("../src/lib/email/trade-desk/render");
  const { HoldCard } = await import("../src/components/home/decision-feed");

  const base = loadRealLeagueSnapshot("izzydabomb");
  const nfl = base.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
  const username = "izzydabomb";

  const at = async (iso: string, snap: RealLeagueSnapshot = base) => {
    const now = new Date(iso);
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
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
  // The same capture after the manager does what Friday's card says: Rodriguez in Charbonnet's slot.
  const followed = structuredClone(base);
  {
    const lg = followed.leagues.find((l) => String(l.league.name).startsWith("Finders Keepers"))!;
    const me = lg.rosters.find((r) => r.owner_id === (base.user as { user_id: string }).user_id)! as { roster_id: number; starters: string[] };
    const week = (lg.matchups as unknown as Record<string, Array<{ roster_id: number; starters: string[] }>>)[String(nfl.week)];
    for (const x of [me, week.find((m) => m.roster_id === me.roster_id)!]) x.starters = x.starters.map((id) => (id === CHARBONNET ? RODRIGUEZ : id));
  }
  const [thu, fri, sun, friDone, satDone] = [await at(THURSDAY), await at(FRIDAY), await at(SUNDAY), await at(FRIDAY, followed), await at(SATURDAY, followed)];
  const claimsOf = (r: ReturnType<typeof fri.compose>) => r.items.flatMap((i) => (i.kind === "claim" ? [i.claim] : []));

  console.log("\n1. No stash claim on the page cuts a player this week's lineup plays");
  for (const [label, s] of [["Thursday", thu], ["Friday", fri], ["Sunday", sun], ["Friday, start made", friDone], ["Saturday, start made", satDone]] as const) {
    const bad = claimsOf(s.compose()).filter((c) => !c.startsThisWeek && [c.drop, ...(c.extraDrops ?? [])].some((d) => d && [...(s.inputs.lineups?.keeps?.[c.leagueId]?.starts ?? []), ...(s.inputs.lineups?.keeps?.[c.leagueId]?.set ?? [])].includes(d.id)));
    check(`${label}: every league's claim leaves the lineup alone`, bad.length === 0, bad.map((c) => `${c.leagueName}: add ${c.add.name}, drop ${c.drop?.name}`));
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
  const others = claimsOf(friday).map((c) => c.leagueId);
  const thuOthers = claimsOf(thu.compose()).map((c) => c.leagueId).filter((x) => x !== id);
  check("claims in the other leagues stay", thuOthers.length > 0 && thuOthers.every((x) => others.includes(x)), others);
  check("the next league's claim takes the open place under the cap", others.length === claimsOf(thu.compose()).length, others);

  for (const [label, s] of [["Friday", friDone], ["Saturday", satDone]] as const) {
    check(`${label}, once he is in the lineup: set, and still protected`, !!s.inputs.lineups?.keeps?.[id]?.set.includes(RODRIGUEZ));
    const r = s.compose();
    check(`${label}, once he is in the lineup: the claim stays gone and the line stays`, !claimsOf(r).some((c) => c.leagueId === id) && r.holds.some((h) => h.leagueId === id && h.keep?.id === RODRIGUEZ), r.holds.map((h) => h.line));
  }
  check("the Coach ask ends his name on one period", !!hold && holdAsk(hold, { from: "app" }).includes("keep Chris Rodriguez Jr. Is"), hold && holdAsk(hold, { from: "app" }));

  console.log("\n3. A claim the brief emailed says what changed");
  const emailedHold = claimsAroundLineup([singleton], fri.inputs.lineups?.keeps ?? {}, new Set([`${id}:${singleton.add.id}`])).holds[0];
  check("the hold names the emailed claim", emailedHold?.changedFrom === "add Nicholas Singleton, drop Chris Rodriguez Jr.", emailedHold?.changedFrom);

  const card = renderToStaticMarkup(createElement(HoldCard, { leagueName: singleton.leagueName, line: emailedHold.line, changedFrom: emailedHold.changedFrom ?? null, coachHref: "/x" }));
  check("the card ends that line on one period", card.includes("drop Chris Rodriguez Jr.<") && !card.includes("Jr.."), card);

  console.log("\n4. The rule reads every drop, and leaves a replaced starter alone");
  const two = { ...singleton, drop: { id: "x", name: "X", value: 1 }, extraDrops: [singleton.drop!] };
  const only = (starts: string[], set: string[]) => ({ [id]: { starts, set } });
  const cutId = singleton.drop!.id;
  check("a second drop counts too", claimsAroundLineup([two], only([cutId], [])).kept.length === 0);
  const upgrade: WaiverClaim = { ...singleton, startsThisWeek: true, drop: { ...singleton.drop!, position: singleton.position } };
  check("an add that starts this week may cut the set starter at his position", claimsAroundLineup([upgrade], only([], [cutId])).kept.length === 1);
  check("but never a player the card is moving in", claimsAroundLineup([upgrade], only([cutId], [])).kept.length === 0);
  check("nor a set starter at another position", claimsAroundLineup([{ ...upgrade, drop: { ...upgrade.drop!, position: "WR" } }], only([], [cutId])).kept.length === 0);
  check("a starter who can't play may go", !fri.inputs.lineups?.keeps?.[id]?.set.includes(CHARBONNET) && !thu.inputs.lineups?.keeps?.[id]?.set.includes(CHARBONNET));

  console.log("\n5. The Game Day email follows the same rule");
  const mail = (s: typeof fri) =>
    composeGameDayEmail({ claims: [singleton], ownerName: "T", panel: s.panel, appUrl: "https://www.dynastygeneral.app", username, userNames: s.userNames, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: s.now, preview: true });
  check("the panel and the desk name the same protected players", s2(fri.panel.leagues.map((l) => [l.leagueId, lineupKeeps(l)] as [string, unknown])) === s2(Object.entries(fri.inputs.lineups?.keeps ?? {})));
  check("it lists the claim while the drop can go", mail(thu).text.includes("Nicholas Singleton"));
  const friMail = mail(fri);
  check("it does not list it once he starts", !friMail.text.includes("Nicholas Singleton") && !friMail.html.includes("Nicholas Singleton"));
  const satMail = mail(satDone);
  check("Saturday's email does not list it after the start is made", !satMail.text.includes("Nicholas Singleton") && !satMail.html.includes("Nicholas Singleton"));
}
const s2 = (rows: Array<[string, unknown]>) => JSON.stringify([...rows].sort((a, b) => a[0].localeCompare(b[0])));

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  process.stdout.write(err instanceof Error ? `${err.stack}\n` : String(err));
  process.exit(1);
});
