/**
 * /home re-checks every emailed item against today's rules (OR35; #752, #727).
 *
 * #752: the Week 15 brief told izzydabomb "add Baker Mayfield, drop Raheim
 * Sanders" in Imaginary Football; today's rules (#750) no longer make that
 * claim, yet /home pinned emailed claims until the next brief. #727: an
 * emailed trade stayed on /home after a player in it changed hands.
 *
 * Claims run on the committed real-league snapshot (Dec 15 capture, week 15);
 * trades on the pinned week-14 snapshot with trade windows held open (the
 * same replay as emailed-trade-real-league.test.ts), because every real
 * window has closed by week 15.
 *
 *   npx tsx --tsconfig tsconfig.json evals/emailed-items-recheck.test.ts
 */
import { loadRealLeagueSnapshot, loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type WaiverClaim = import("../src/lib/email/trade-desk/waivers").WaiverClaim;
type DeskLeague = import("../src/lib/email/trade-desk/model").DeskLeague;
type TradeItem = import("../src/lib/decisions/items").TradeItem;

async function claims() {
  const log = console.log;
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  try {
    const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
    const { composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
    const now = new Date("2026-12-15T18:00:00Z");
    console.log = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({
      username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now, lastCalls: [],
    });
    console.log = log;
    const compose = (ls: DeskLeague[], emailed: WaiverClaim[]) =>
      composeWeekDecisions({
        inputs: { leagues: ls, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now,
        emailedClaims: emailed.length ? { sentAt: "2026-12-15T13:00:00Z", claims: emailed } : null, emailedTrades: [],
      });
    const P = snap.players as Record<string, { full_name?: string; position?: string; team?: string | null }>;
    const imag = leagues.find((l) => l.leagueName.startsWith("Imaginary"))!;
    check("Imaginary Football waiver check ran", imag.waiversChecked === true);

    // The claim the Week 15 brief actually sent (QA sweep, Dec 15).
    const idOf = (name: string) => Object.entries(P).find(([, p]) => p.full_name === name)?.[0] ?? "";
    const baker: WaiverClaim = {
      leagueId: imag.leagueId, leagueName: imag.leagueName, position: "QB",
      add: { id: idOf("Baker Mayfield"), name: "Baker Mayfield", team: "TB", value: 30 },
      drop: { id: idOf("Raheim Sanders"), name: "Raheim Sanders", value: 7, position: "RB" },
      reason: "None of your QBs rank among the league's starting QBs by value (your best is Bryce Young).",
      reasonKind: "thin", gain: 23, waiverRun: null,
    } as unknown as WaiverClaim;

    console.log("\n1. #752: the emailed Baker Mayfield claim is not a move on /home");
    const a = compose(leagues, [baker]);
    check("no claim item adds Baker Mayfield", !a.items.some((i) => i.kind === "claim" && i.claim.add.name === "Baker Mayfield"));
    const h1 = a.holds.find((h) => h.leagueId === imag.leagueId && /Baker Mayfield/.test(h.changedFrom ?? ""));
    check("a hold says the brief said add Baker Mayfield, drop Raheim Sanders", h1?.changedFrom === "add Baker Mayfield, drop Raheim Sanders", h1);

    console.log("\n2. Same claim with no live hold naming the add (the class, not the instance): today's check still drops it");
    const noHold = leagues.map((l) => (l.leagueId === imag.leagueId ? { ...l, waiverHolds: (l.waiverHolds ?? []).filter((h) => h.add.id !== baker.add.id) } : l));
    const b = compose(noHold, [baker]);
    check("no claim item adds Baker Mayfield", !b.items.some((i) => i.kind === "claim" && i.claim.add.name === "Baker Mayfield"));
    const h2 = b.holds.find((h) => h.leagueId === imag.leagueId && h.changedFrom === "add Baker Mayfield, drop Raheim Sanders");
    check("a hold carries what the brief said", !!h2, b.holds.filter((h) => h.leagueId === imag.leagueId));
    check("the hold line names the position and league", !!h2 && /QB/.test(h2.line) && h2.line.includes(imag.leagueName), h2?.line);
    check("the hold shows even when the league has another move", !!h2);

    console.log("\n3. A claim today's check still makes stays pinned as emailed");
    const liveClaim = leagues.flatMap((l) => l.waivers ?? [])[0];
    check("the snapshot has at least one live claim", !!liveClaim);
    if (liveClaim) {
      const c = compose(leagues, [liveClaim]);
      check(`${liveClaim.leagueName}: ${liveClaim.add.name} still shows`, c.items.some((i) => i.kind === "claim" && i.claim.add.id === liveClaim.add.id && i.league_id === liveClaim.leagueId));
    }

    console.log("\n4. A failed live waiver check keeps the email's claim");
    const unchecked = noHold.map((l) => (l.leagueId === imag.leagueId ? { ...l, waiversChecked: false } : l));
    const d = compose(unchecked, [baker]);
    check("Baker Mayfield stays pinned when today's check did not run", d.items.some((i) => i.kind === "claim" && i.claim.add.name === "Baker Mayfield"));
  } finally {
    restore?.();
    console.log = log;
  }
}

async function trades() {
  const log = console.log;
  const snap = loadRegularSeasonSnapshot();
  for (const l of snap.leagues) {
    const st = l.league.settings as Record<string, unknown> | undefined;
    if (st && st.type === 2 && st.best_ball !== 1) st.trade_deadline = 18;
  }
  const restore = installSnapshotFetch(snap);
  try {
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    const { buildBriefLeagues, briefOwnerName } = await import("../src/lib/email/build-brief");
    const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
    const { emailedTradeRows, emailedTradeOff } = await import("../src/lib/decisions/emailed");
    const { composeWeekDecisions } = await import("../src/lib/decisions/week-decisions");
    console.log = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({ username: snap.user.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const brief = composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username,
      tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)",
      sendDate: now, preview: true,
    });
    console.log = log;
    const saved = emailedTradeRows({ userId: "u", items: brief.items, templateVersion: "eval", sendMode: "preview", sentAt: now }).map((r) => r.item as TradeItem);
    console.log(`\n5. #727: emailed trades re-check today's rosters (${saved.length} emailed)`);
    const t = saved.find((x) => x.deadline && x.ask && (x.ask.fair ?? x.ask.great ?? x.ask.floor));
    check("the replay emails a trade with a named ask", !!t);
    if (!t) return;
    const at = new Date(new Date(t.deadline!).getTime() - 60_000);
    const compose = (ls: DeskLeague[]) =>
      composeWeekDecisions({ inputs: { leagues: ls, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now: at, emailedClaims: null, emailedTrades: saved });
    const lg = leagues.find((l) => l.leagueId === t.league_id)!;
    const leadId = t.id.split(":").pop()!;
    const lead = t.offer?.send?.[0] ?? "";
    check("buyer roster is known by the item's manager label", !!lg.playersByManager?.[t.manager], Object.keys(lg.playersByManager ?? {}));

    const owned = compose(leagues);
    check(`${t.league_name}: owned on both sides, the emailed trade pins`, owned.items.some((i) => i.kind === "trade" && i.id === t.id && "emailed_at" in i));
    check("emailedTradeOff reads open", emailedTradeOff(t, lg) === null);

    const moved = leagues.map((l) => (l.leagueId === t.league_id ? { ...l, myPlayerIds: (l.myPlayerIds ?? []).filter((id) => id !== leadId) } : l));
    const m = compose(moved);
    check(`${lead} traded away: the emailed trade is dropped`, !m.items.some((i) => i.kind === "trade" && i.id === t.id && "emailed_at" in i));
    check("the league's live read renders instead", m.items.some((i) => i.league_id === t.league_id && (i.kind === "trade" || i.kind === "league_call")));
    check("the subline says the trade is off and why", m.digest.subline.includes(`The emailed trade for ${lead} is off: ${lead} is no longer on your roster.`), m.digest.subline);

    const rung = (t.ask!.fair ?? t.ask!.great ?? t.ask!.floor)!;
    if (rung.kind !== "pick" && !rung.player_id.startsWith("pick:")) {
      const gone = leagues.map((l) =>
        l.leagueId === t.league_id ? { ...l, playersByManager: { ...l.playersByManager, [t.manager]: (l.playersByManager?.[t.manager] ?? []).filter((id) => id !== rung.player_id) } } : l,
      );
      const g = compose(gone);
      check(`${rung.name} left ${t.manager}: the emailed trade is dropped`, !g.items.some((i) => i.kind === "trade" && i.id === t.id && "emailed_at" in i));
      check("the subline names the buyer side", g.digest.subline.includes(`${rung.name} is no longer on ${t.manager}'s roster.`), g.digest.subline);
    }

    const after = new Date(new Date(t.deadline!).getTime() + 60_000);
    const past = composeWeekDecisions({ inputs: { leagues: moved, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now: after, emailedClaims: null, emailedTrades: saved });
    check("past the trade-by time nothing changes: no off line", !past.digest.subline.includes("is off"), past.digest.subline);
  } finally {
    restore?.();
    console.log = log;
  }
}

async function main() {
  console.warn = () => {};
  console.error = () => {};
  await claims();
  await trades();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
