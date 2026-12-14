/**
 * #570: one player's offseason drop prints one number on the keep-or-sell
 * card, the league call line and the voices, all read from
 * `offseasonValueDecay` through `dropPointsWords`.
 *
 *   npx tsx --tsconfig tsconfig.json evals/keep-or-sell-drop-number.test.ts
 *
 * Real-league snapshot, every league with sell candidates (Dynasty Disasters:
 * Jordan Mason printed "under 3", "about 2" and "about 1" value points).
 */

import { loadRealLeagueSnapshot, listRealLeagueSnapshots } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
}

async function main() {
  const warn = console.warn;
  const error = console.error;
  console.warn = () => {};
  console.error = () => {};
  const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
  const { keepOrSellView } = await import("../src/lib/decisions/keep-or-sell-view");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { ContendOrSellCard } = await import("../src/components/league/contend-or-sell-card");
  const { dropPointsWords } = await import("../src/lib/strategy/verdict/decay");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const React = await import("react");

  let cards = 0;
  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const nfl = snap.nfl_state as { week: number; season: string; season_type: string; season_start_date?: string };
    if (nfl.season_type !== "regular") continue;
    const now = new Date(snap.captured_at);
    const restore = installSnapshotFetch(snap);
    try {
      const inputs = await loadWeekInputs({ username, season: nfl.season, week: nfl.week, seasonType: nfl.season_type, logTag: "drop570", withCharacter: true, now });
      const home = composeWeekDecisions({ inputs, ownerName: "x", tier: "pro", season: nfl.season, seasonStartDate: nfl.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
      for (const l of inputs.leagues) {
        const v = l.verdict;
        if (!v || v.candidates.length === 0) continue;
        const moves = leagueWeekMoves({ items: home.items, holds: home.holds, lineups: inputs.lineups, leagueId: l.leagueId });
        const call = moves.call ? (moves.call.kind === "trade" ? forLeaguePage(moves.call) : moves.call) : null;
        const view = keepOrSellView({ verdict: v, call, seasonStartDate: nfl.season_start_date ?? null });
        const text = renderToStaticMarkup(React.createElement(ContendOrSellCard, { verdict: v, view })).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
        const callText = call?.kind === "league_call" ? call.reason : "";
        const all = `${text} ${callText}`;
        cards++;
        const lead = v.candidates[0];
        const name = `${username} / ${l.leagueName.trim()} / ${lead.player.name}`;
        const leadWords = dropPointsWords(lead.decay.value_lost);
        const pkgWords = dropPointsWords(v.package.value_kept_by_selling);
        // Every "<N> value point(s) of offseason drop" or "gone by August" figure is the lead's or the package's.
        const figures = [...all.matchAll(/(under 1 value point|about [\d.]+ value points?) (?:of offseason drop|gone by August|kept)/g)].map((m) => m[1]);
        check(`${name}: every drop figure is the player's or the package's`, figures.every((f) => f === leadWords || f === pkgWords), `${figures.join(" | ")} vs ${leadWords} / ${pkgWords}`);
        check(`${name}: the league call line never prints a bar as the loss`, !/avoids under \d+ value points/.test(all), all.match(/avoids under[^.]*\./)?.[0]);
        // The player-level lines agree: call line, sell detail.
        const named = [...all.matchAll(new RegExp(`${lead.player.name}[^.]*?(under 1 value point|about [\\d.]+ value points?)`, "g"))].map((m) => m[1]);
        check(`${name}: lines naming ${lead.player.name} agree on his drop`, named.every((f) => f === leadWords || f === pkgWords), named.join(" | "));
        if (v.candidates.length > 1 && v.candidates[1].decay.value_lost >= 0.05) {
          check(`${name}: the package (${pkgWords}) reads differently from ${lead.player.name} alone (${leadWords})`, leadWords !== pkgWords, `${leadWords} vs ${pkgWords}`);
        }
        if (v.candidates.length === 1) {
          check(`${name}: one candidate, so the package equals his drop`, leadWords === pkgWords, `${leadWords} vs ${pkgWords}`);
        }
        const moneyball = view.voices.find((x) => x.voice === "moneyball")?.line ?? v.panel.voices.find((x) => x.voice === "moneyball")?.line ?? "";
        if (/offseason drop/.test(moneyball)) check(`${name}: the Moneyballer names who is sold`, /^Selling \S/.test(moneyball) && !/^Selling avoids/.test(moneyball), moneyball);
      }
    } finally {
      restore();
    }
  }
  // design-qa on #680: Mason alone and Mason plus Raymond both printed "about 2".
  check("dropPointsWords: 1.6 and 1.8 read distinctly", dropPointsWords(1.613) !== dropPointsWords(1.787), `${dropPointsWords(1.613)} / ${dropPointsWords(1.787)}`);
  check("dropPointsWords: one decimal under 10, whole from 10", dropPointsWords(1.613) === "about 1.6 value points" && dropPointsWords(12.4) === "about 12 value points" && dropPointsWords(1) === "about 1 value point" && dropPointsWords(0.4) === "under 1 value point");
  check("checked at least one keep-or-sell card with candidates", cards >= 1, String(cards));
  console.warn = warn;
  console.error = error;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
