/**
 * League page parity: the league page names the same week moves as /home for
 * that league (lineup row, claims, then the trade or the call), and a
 * "Nothing to trade" call never leads when /home has a move for it.
 *
 *   npx tsx --tsconfig tsconfig.json evals/league-page-parity.test.ts
 *
 * Why (launch gate 2026-12-04, issue #298 class): the league page built its
 * week from a one-league model with no league week, so it only ever showed a
 * trade or a keep-or-sell call. On prod 6 of 8 of Isaiah's leagues led with
 * "Nothing to trade this week" while /home named lineup moves (LeQuint over
 * Bigsby in Dynasty Disasters, Monangai over Price in Finders Keepers, the
 * Caleb Douglas contingency in 12 Man.). Both pages now read
 * week-decisions.ts; this test runs both real paths on the committed
 * real-league snapshot, offline, and locks the page's render order.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot, listRealLeagueSnapshots } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

function callKey(c: { kind: string; title: string; manager?: string; week?: number | null } | null) {
  return c ? JSON.stringify({ kind: c.kind, title: c.title, manager: c.manager ?? null, week: c.week ?? null }) : "none";
}

async function main() {
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves, hasWeekMove, weekLeads } = await import("../src/lib/decisions/week-decisions");
  const { keepOrSellView } = await import("../src/lib/decisions/keep-or-sell-view");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { planCardFor } = await import("../src/lib/email/trade-desk/plans");
  const { ContendOrSellCard } = await import("../src/components/league/contend-or-sell-card");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = await import("react");
  const { formatShare } = await import("../src/lib/strategy/verdict/format-odds");
  let holdPairs = 0;
  let fairShareChecks = 0;
  let provenanceCards = 0;
  let absenceCards = 0;
  const { predictionLabel } = await import("../src/lib/predictions/registry");

  let leaguesChecked = 0;
  let movesSeen = 0;
  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
    if (nfl.season_type !== "regular") continue;
    const now = new Date(snap.captured_at);
    const restore = installSnapshotFetch(snap);
    try {
      const base = { username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, now };
      const compose = (inputs: Awaited<ReturnType<typeof loadWeekInputs>>) =>
        composeWeekDecisions({
          inputs,
          ownerName: "Parity",
          tier: "pro",
          season: nfl.season,
          seasonStartDate: nfl.season_start_date ?? null,
          now,
          emailedClaims: null,
          emailedTrades: [],
          lineups: inputs.lineups,
        });
      // /home: every league at once.
      const homeInputs = await loadWeekInputs({ ...base, logTag: "parity:home", withCharacter: true });
      const home = compose(homeInputs);
      check(`${username}: /home lineup panel loaded`, homeInputs.lineups != null);

      for (const entry of snap.leagues) {
        const leagueId = entry.league.league_id;
        const name = `${username} / ${entry.league.name.trim()}`;
        const homeMoves = leagueWeekMoves({ items: home.items, holds: home.holds, lineups: homeInputs.lineups, leagueId });
        // League page: this league only, through the same module.
        const pageInputs = await loadWeekInputs({ ...base, logTag: "parity:page", onlyLeagueId: leagueId });
        const page = compose(pageInputs);
        const pageMoves = leagueWeekMoves({ items: page.items, holds: page.holds, lineups: pageInputs.lineups, leagueId });
        leaguesChecked++;
        if (hasWeekMove(homeMoves)) movesSeen++;

        check(
          `${name}: same lineup row`,
          (homeMoves.lineup?.verdict ?? null) === (pageMoves.lineup?.verdict ?? null) && homeMoves.lineupWeek === pageMoves.lineupWeek,
          `home=${homeMoves.lineup?.verdict ?? "none"} page=${pageMoves.lineup?.verdict ?? "none"}`,
        );
        check(
          `${name}: same claims`,
          JSON.stringify(homeMoves.claims.map((c) => c.title)) === JSON.stringify(pageMoves.claims.map((c) => c.title)),
          `home=${homeMoves.claims.map((c) => c.title).join(" | ")} page=${pageMoves.claims.map((c) => c.title).join(" | ")}`,
        );
        check(
          `${name}: same waiver check lines`,
          JSON.stringify(homeMoves.holds.map((h) => h.line)) === JSON.stringify(pageMoves.holds.map((h) => h.line)),
        );
        check(`${name}: same trade or call`, callKey(homeMoves.call) === callKey(pageMoves.call), `home=${callKey(homeMoves.call)} page=${callKey(pageMoves.call)}`);
        // A hold says why (AI1): the call is never a bare "Nothing to trade" (launch gate 2026-12-04, Europa).
        if (pageMoves.call?.kind === "league_call") {
          check(`${name}: the call names why there is no trade`, !/^nothing to/i.test(pageMoves.call.title), pageMoves.call.title);
        }
        check(`${name}: the page leads with a move whenever /home has one`, hasWeekMove(homeMoves) === hasWeekMove(pageMoves));
        check(`${name}: same "no change needed" lineup verdict`, (homeMoves.lineupSet?.verdict ?? null) === (pageMoves.lineupSet?.verdict ?? null));
        // QA on #395 (The Final Countdown): a league with no move still says what
        // was checked: the lineup verdict and the waiver check, never a bare call.
        const bestBall = Number((entry.league.settings as Record<string, unknown> | null | undefined)?.best_ball) === 1;
        if (bestBall) {
          check(`${name}: best ball gets no lineup advice (OR10)`, !pageMoves.lineup && !pageMoves.lineupSet);
        } else if (!hasWeekMove(pageMoves) && pageInputs.lineups) {
          check(`${name}: no move, so the page shows the lineup verdict`, !!pageMoves.lineupSet?.verdict, "missing lineupSet");
          check(`${name}: no move, so the page shows the waiver check`, pageMoves.holds.length > 0, "missing checked-waivers line");
          // Europa, Dec 5: a hold week still led with "Nothing to trade this week."
          check(`${name}: a hold week leads with the hold, not the call line`, weekLeads(pageMoves));
        }
        const verdicts = [pageMoves.lineup?.verdict, pageMoves.lineupSet?.verdict].filter(Boolean).join(" ");
        check(`${name}: no "check the news" without a named move`, !/check the news/i.test(verdicts), verdicts);
        check(`${name}: claim kicker counts this league's claims`, pageMoves.claims.every((c) => { const m = c.kicker.match(/(\d+) of (\d+)/); return !m || Number(m[2]) === pageMoves.claims.length; }));
        check(`${name}: no "(Out) is out" wording`, !JSON.stringify(pageMoves.claims).includes(") is out"));
        // Issue #564 (Dynasty Disasters, Dec 8): the keep-or-sell card said "Lean
        // sell ... cash the chips" over a plan card that said "Hold. No sale clears
        // the bar." Both cards now read the week's one call, wired as the page wires them.
        const deskLeague = pageInputs.leagues.find((l) => l.leagueId === leagueId) ?? null;
        const verdict = deskLeague?.verdict ?? null;
        if (verdict) {
          const weekCall = pageMoves.call ? (pageMoves.call.kind === "trade" ? forLeaguePage(pageMoves.call) : pageMoves.call) : null;
          const view = keepOrSellView({ verdict, call: weekCall, seasonStartDate: nfl.season_start_date ?? null });
          const html = renderToStaticMarkup(React.createElement(ContendOrSellCard, { verdict, view }));
          const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
          const planSale =
            weekCall?.kind === "trade" && weekCall.direction === "sell" && verdict.candidates[0]
              ? { player: verdict.candidates[0].player.name, buyer: weekCall.manager }
              : null;
          const plan = deskLeague?.plan ? planCardFor(deskLeague, deskLeague.plan, nfl.season_start_date ?? null, planSale, false, { now }) : null;
          // Issue #362: an average team's 1-in-N share is the yardstick for the
          // title chance, so it prints beside "win the league", never on the
          // playoff line ("Playoffs 50% · fair share 8%" read as 6x a fair share).
          // Both card variants: trades open, and trades closed (best ball, past the deadline).
          const closedHtml = renderToStaticMarkup(
            React.createElement(ContendOrSellCard, { verdict: { ...verdict, trade_window: { ...verdict.trade_window, open: false } }, view }),
          );
          for (const [variant, h] of [["open", html], ["closed", closedHtml]] as const) {
            const lines = (h.match(/<(h3|p)[^>]*>[\s\S]*?<\/\1>/g) ?? []).map((l) => l.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " "));
            const share = `an average team has ${formatShare(verdict.league.fair_title_share)}`;
            const playoffLine = lines.find((l) => /Playoffs/.test(l)) ?? "";
            const titleLine = lines.find((l) => /win the league/i.test(l)) ?? "";
            fairShareChecks++;
            check(`${name}: ${variant} card never pairs a share with the playoff chance (#362)`, !/fair share|average team/i.test(playoffLine), playoffLine);
            check(`${name}: ${variant} card prints the average-team share beside the title chance (#362)`, titleLine.includes(share), titleLine);
          }
          // Issue #565: the "How this is computed" lines said "No injuries ... are
          // modeled yet" while the v2 sim already takes today's Out / IR starters
          // off their roster's mean, and printed ids like title_odds_delta@v2.
          // The closed-window card prints no provenance, so read it from the open card.
          const provText = renderToStaticMarkup(
            React.createElement(ContendOrSellCard, { verdict: { ...verdict, trade_window: { ...verdict.trade_window, open: true } }, view }),
          ).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
          provenanceCards++;
          if (verdict.provenance.known_absences > 0) absenceCards++;
          check(`${name}: provenance never says injuries are not modeled (#565)`, !/no injuries/i.test(provText) && /Not modeled yet: future injuries/.test(provText), provText.slice(-500));
          check(`${name}: provenance prints no prediction ids (#565)`, !/@v\d|_odds|_decay|_premium/.test(provText), provText.slice(-500));
          check(
            `${name}: provenance counts the known absences the sim used (#565)`,
            provText.includes(verdict.provenance.known_absences > 0 ? `(${verdict.provenance.known_absences} in this league right now)` : "(none in this league right now)"),
            `known_absences=${verdict.provenance.known_absences} ${provText.slice(-420)}`,
          );
          check(`${name}: every registered prediction on the card has reader words (#565)`, verdict.provenance.prediction_types.every((id) => predictionLabel(id) != null), verdict.provenance.prediction_types.join(", "));
          const sellsAsMove = /(^|\s)(Lean sell|Sell)\s*:|· (Sell|Lean sell)\.|Sell to contenders/.test(text);
          if (plan) {
            check(
              `${name}: keep-or-sell card and plan card agree on hold or move`,
              (plan.move.kind === "hold") === view.held,
              `plan=${plan.move.kind} card held=${view.held}`,
            );
          }
          if (view.held && verdict.trade_window.open) {
            holdPairs++;
            check(`${name}: a held keep-or-sell card never prints a sell order`, !sellsAsMove, text.slice(0, 400));
            check(`${name}: a held keep-or-sell card names what would flip it`, !!view.condition, view.label);
            const by = /Trades close (Mon|Tue|Wed|Thu|Fri|Sat|Sun) /.test(view.condition ?? "");
            check(`${name}: a held keep-or-sell card prints the trade clock`, by || verdict.trade_window.deadline_week == null, view.condition ?? "");
          }
        }
        // The class on /home and in the brief (#564 AC 3): a league call is a hold, so
        // neither its chip nor a voice reads as a sell order. Sell orders only ever
        // print on a trade card, which is the move the plan card names.
        for (const it of home.items) {
          if (it.kind !== "league_call" || it.league_id !== leagueId) continue;
          const labels = [it.stance_label, ...it.voices.map((x) => x.stance_label)];
          check(`${name}: /home's league call carries no sell order`, !labels.some((x) => /^(Sell|Sell now|Lean sell)$/.test(x)), labels.join(", "));
        }
        // Every league /home lists in its lineup card has a row on its page.
        if (homeInputs.lineups?.rows.some((r) => r.leagueId === leagueId)) {
          check(`${name}: /home's lineup row is on the league page`, pageMoves.lineup != null);
        }
      }
    } finally {
      restore();
    }
  }
  check(`checked at least one league`, leaguesChecked > 0);
  check(`the fixture renders at least one keep-or-sell card for the fair-share pairing (#362)`, fairShareChecks > 0, `${fairShareChecks}`);
  // #362 AC 2: every share in a component prints through formatShare, never an inline round.
  for (const f of ["contend-or-sell-card.tsx", "season-strip.tsx"]) {
    const src = readFileSync(join(__dirname, "..", "src", "components", "league", f), "utf8");
    check(`${f}: fair share prints through formatShare (#362)`, !/fair_title_share \* 100/.test(src) && !/fair share \{/.test(src));
  }
  check(`the fixture renders keep-or-sell provenance (#565)`, provenanceCards > 0, `${provenanceCards}`);
  check(`at least one card's sim carried a known absence (the fixture exercises #565)`, absenceCards > 0, `${absenceCards}`);
  check(`at least one held keep-or-sell card with trades open (the fixture exercises #564)`, holdPairs > 0, `${holdPairs}`);
  check(`at least one league has a move this week (the fixture exercises the lead rule)`, movesSeen > 0, `${movesSeen}`);

  // The page renders in one order: the moves section, then the call. The
  // season strip's call line and the "This week's call" card both stand
  // down when there is a move, so "Nothing to trade" never leads.
  const pageSrc = readFileSync(join(__dirname, "..", "src", "app", "leagues", "[leagueId]", "page.tsx"), "utf8");
  const movesAt = pageSrc.indexOf('aria-label="This week\'s moves"');
  const callAt = pageSrc.indexOf('aria-label="This week\'s call"');
  check("league page renders the moves section before the call", movesAt > 0 && callAt > movesAt);
  check("league page reads week-decisions (one build with /home)", /composeWeekDecisions\(/.test(pageSrc) && /leagueWeekMoves\(/.test(pageSrc));
  check("season strip call line stands down when there is a move or a hold", /showContendOrSellCard && !weekHasLead/.test(pageSrc) && /weekLeads\(weekMoves\)/.test(pageSrc));
  check("league page builds the keep-or-sell card from the week's call (#564)", /keepOrSellView\(\{ verdict: contendOrSell, call: weekCall/.test(pageSrc) && (pageSrc.match(/<ContendOrSellCard verdict=\{contendOrSell\} view=\{keepOrSell/g) ?? []).length === 2);
  check("the trade or call card stands down when the moves section carries it", /weekCall\.kind === "trade" \? !weekHasMove/.test(pageSrc));
  const homeSrc = readFileSync(join(__dirname, "..", "src", "app", "home", "page.tsx"), "utf8");
  check("/home reads week-decisions", /loadWeekInputs\(/.test(homeSrc) && /composeWeekDecisions\(/.test(homeSrc));
  check("/home builds no trade desk model of its own", !/buildTradeDeskModel\(|buildDecisionItems\(/.test(homeSrc));

  console.warn = origWarn;
  console.error = origError;
  console.log(`\nleague page parity: ${passed} passed, ${failed} failed (${leaguesChecked} leagues, ${movesSeen} with a move)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
