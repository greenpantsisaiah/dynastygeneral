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
import { loadPlayoffWeekSnapshot, loadRegularSeasonSnapshot } from "./fixtures/real-leagues/load";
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
  const snap = loadPlayoffWeekSnapshot(); // the Dec 15 brief and its Mayfield claim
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

    console.log("\n1. #752: the emailed Baker Mayfield claim is not a move on /home; the league's own hold says why");
    const a = compose(leagues, [baker]);
    check("no claim item adds Baker Mayfield", !a.items.some((i) => i.kind === "claim" && i.claim.add.name === "Baker Mayfield"));
    const h1 = a.holds.find((h) => h.leagueId === imag.leagueId && h.changedFrom === "add Baker Mayfield, drop Raheim Sanders");
    check("a hold says the brief said add Baker Mayfield, drop Raheim Sanders", !!h1, a.holds.filter((h) => h.leagueId === imag.leagueId));
    check("that hold is today's own waiver line (it carries the fact checked)", !!h1 && (imag.waiverHolds ?? []).some((w) => w.line === h1.line), h1?.line);
    check("no line says only that the check no longer makes one", !a.holds.some((h) => /no longer makes one/.test(h.line)));
    check("one hold per changed claim (no second empty line for the league)", a.holds.filter((h) => h.leagueId === imag.leagueId && h.changedFrom).length === 1);

    console.log("\n2. A league with no hold of its own: the stale claim gets a line that names the position, the league and the add");
    const noHold = leagues.map((l) => (l.leagueId === imag.leagueId ? { ...l, waiverHolds: [] } : l));
    const b = compose(noHold, [baker]);
    check("no claim item adds Baker Mayfield", !b.items.some((i) => i.kind === "claim" && i.claim.add.name === "Baker Mayfield"));
    const h2 = b.holds.find((h) => h.leagueId === imag.leagueId && h.changedFrom === "add Baker Mayfield, drop Raheim Sanders");
    check("a hold carries what the brief said", !!h2, b.holds.filter((h) => h.leagueId === imag.leagueId));
    check("the hold line names the position, league and add", !!h2 && /QB/.test(h2.line) && h2.line.includes(imag.leagueName.trim()) && h2.line.includes("Baker Mayfield"), h2?.line);
    const busy = composeWeekDecisions({
      inputs: { leagues: noHold, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now,
      emailedClaims: { sentAt: "2026-12-15T13:00:00Z", claims: [baker] }, emailedTrades: [],
      lineups: { rows: [{ leagueId: imag.leagueId }] } as never,
    });
    check("the hold shows even when the league has a lineup move", busy.holds.some((h) => h.leagueId === imag.leagueId && h.changedFrom === "add Baker Mayfield, drop Raheim Sanders"));

    console.log("\n2b. /home renders the hold while lineups lead the page (no trade card)");
    const { loadWeekInputs } = await import("../src/lib/decisions/week-decisions");
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { DecisionHome } = await import("../src/components/home/decision-feed");
    console.log = () => {};
    const inputs = await loadWeekInputs({ username: "izzydabomb", season: ns.season, week: ns.week, seasonType: ns.season_type, now, logTag: "eval" });
    console.log = log;
    check("the lineup desk loads", !!inputs.lineups);
    const home = composeWeekDecisions({
      inputs, ownerName: "izzydabomb", tier: "pro", season: ns.season, now,
      emailedClaims: { sentAt: "2026-12-15T13:00:00Z", claims: [baker] }, emailedTrades: [], lineups: inputs.lineups,
    });
    const tradeNote = { leagueId: imag.leagueId, leagueName: imag.leagueName, line: "That trade is off: X is no longer on your roster.", changedFrom: "trade X to Y for Z", coachHref: "/c", kicker: "Emailed trade" };
    const hrefs = { offer: () => "/o", coach: () => "/c", lineup: () => "/l", league: () => "/g", item: () => "/i", allLeagues: "/leagues" };
    const html = renderToStaticMarkup(
      React.createElement(DecisionHome as never, {
        digest: home.digest, items: home.items, focusId: null, hrefs, lineups: inputs.lineups,
        holds: [...home.holds.map((h) => ({ leagueId: h.leagueId, leagueName: h.leagueName, line: h.line, changedFrom: h.changedFrom ?? null, coachHref: "/c" })), tradeNote],
      }),
    ).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    check("no trade card: lineups lead", !home.items.some((i) => i.kind === "trade"));
    check("the page says the brief said add Baker Mayfield", html.includes("Updated since the brief, which said add Baker Mayfield, drop Raheim Sanders."));
    check("the emailed-trade card renders with its kicker and line", html.includes("Emailed trade · Imaginary Football") && html.includes(tradeNote.line));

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
    check("no note while it can still be made", owned.tradeNotes.length === 0);
    check("emailedTradeOff reads open", emailedTradeOff(t, lg) === null);

    const moved = leagues.map((l) => (l.leagueId === t.league_id ? { ...l, myPlayerIds: (l.myPlayerIds ?? []).filter((id) => id !== leadId) } : l));
    const m = compose(moved);
    check(`${lead} traded away: the emailed trade is dropped`, !m.items.some((i) => i.kind === "trade" && i.id === t.id && "emailed_at" in i));
    check("the league's live read renders instead", m.items.some((i) => i.league_id === t.league_id && (i.kind === "trade" || i.kind === "league_call")));
    check("today's read in that league carries no email chip", m.items.filter((i) => i.league_id === t.league_id && (i.kind === "trade" || i.kind === "league_call")).every((i) => !i.delivery.emailed && !("emailed_at" in i)));
    const n1 = m.tradeNotes.find((n) => n.leagueId === t.league_id);
    check("a note carries its league (the card kicker) and the fact", !!n1 && n1.line.startsWith(`That trade is off: ${lead} is no longer on your roster.`) && n1.leagueName === t.league_name!.trim(), n1?.line);
    check("the note says what the brief said", !!n1 && n1.changedFrom.startsWith(`trade ${lead} to ${t.manager}`), n1?.changedFrom);
    const { leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
    check("the league page gets the same note", leagueWeekMoves({ items: m.items, holds: m.holds, tradeNotes: m.tradeNotes, lineups: null, leagueId: t.league_id! }).tradeNotes.length === 1);

    const rung = (t.ask!.fair ?? t.ask!.great ?? t.ask!.floor)!;
    if (rung.kind !== "pick" && !rung.player_id.startsWith("pick:")) {
      const gone = leagues.map((l) =>
        l.leagueId === t.league_id ? { ...l, playersByManager: { ...l.playersByManager, [t.manager]: (l.playersByManager?.[t.manager] ?? []).filter((id) => id !== rung.player_id) } } : l,
      );
      const g = compose(gone);
      check(`${rung.name} left ${t.manager}: the emailed trade is dropped`, !g.items.some((i) => i.kind === "trade" && i.id === t.id && "emailed_at" in i));
      const n2 = g.tradeNotes.find((n) => n.leagueId === t.league_id);
      check("the note names the buyer side", !!n2 && n2.line.includes(`${rung.name} is no longer on ${t.manager}'s roster.`), n2?.line);
      const liveSame = g.items.find((i): i is TradeItem => i.kind === "trade" && i.league_id === t.league_id);
      if (liveSame?.manager === t.manager) check("same buyer today: the note points to today's ask", !!n2 && n2.line.includes(`has today's ask to ${t.manager}`), n2?.line);
    }

    const after = new Date(new Date(t.deadline!).getTime() + 60_000);
    const past = composeWeekDecisions({ inputs: { leagues: moved, resultsWeek }, ownerName: "izzydabomb", tier: "pro", season: ns.season, now: after, emailedClaims: null, emailedTrades: saved });
    check("past the trade-by time nothing changes: no note", past.tradeNotes.length === 0, past.tradeNotes);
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
