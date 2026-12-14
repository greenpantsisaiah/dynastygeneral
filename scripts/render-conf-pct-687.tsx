/**
 * Renders the league-page pieces that used to print an unregistered
 * confidence percent (issue #687) from the committed real-league snapshot:
 * the rookie "Projected dynasty value" block, the opponent characterization
 * cards and the team identity build line.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-conf-pct-687.tsx <username> <out.html> [--css=path]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { evaluateForPlayer } = await import("../src/lib/engine/evaluation/wiring");
  const { RubricProjection } = await import("../src/components/league/inflection-panel");
  const { OpponentCharacterizations } = await import("../src/components/league/opponent-characterizations");
  const { buildOpponentCharacterizations } = await import("../src/lib/strategy/opponents/characterize");
  const players = snap.players as Record<string, { full_name?: string; position?: string; age?: number; years_exp?: number; search_rank?: number }>;
  const parts: string[] = [];
  let rookie = false;
  let opp = false;
  for (const entry of snap.leagues) {
    const leagueId = entry.league.league_id;
    const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
    const draftState = await resolveDraftState(leagueId, snap.user.user_id);
    const ctx = await buildLeagueContext({ league, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
    const me = ctx.snapshot.rosters.find((r) => r.is_me);
    if (!me) continue;
    const name = entry.league.name.trim();
    const blocks: string[] = [];
    if (!rookie) {
      for (const id of me.player_ids) {
        const p = players[id] ?? {};
        const v = ctx.pricedPool.valueMap.get(id);
        if (!v || p.years_exp !== 0) continue;
        const ev = evaluateForPlayer({ player_signals: null, team_signals: null, ktc_value: v.value, adp: null, search_rank: typeof p.search_rank === "number" ? p.search_rank : null, position: v.position, age: typeof p.age === "number" ? p.age : null, years_exp: 0 });
        if (!ev) continue;
        blocks.push(`<div class="mt-4"><div class="text-sm font-semibold">${p.full_name ?? id} (${v.position}), ${name}</div>${renderToStaticMarkup(<RubricProjection out={ev} />)}</div>`);
        rookie = true;
        break;
      }
    }
    if (!opp) {
      const items = await buildOpponentCharacterizations(ctx.snapshot);
      blocks.push(`<div class="mt-6">${renderToStaticMarkup(<OpponentCharacterizations items={items.slice(0, 4)} />)}</div>`);
      opp = true;
    }
    if (blocks.length) parts.push(`<h2 class="mt-8 font-semibold">${name}</h2>${blocks.join("")}`);
    if (rookie && opp) break;
  }
  console.log(`rookie ${rookie}, opponents ${opp}`);
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  writeFileSync(out, `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${parts.join("")}</main></body></html>`);
}
main().catch((e) => { console.error(e); process.exit(1); });
