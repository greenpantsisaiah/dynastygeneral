/**
 * Renders the league-page rookie / inflection cards from the committed
 * real-league snapshot (issues #650, #253): week 14 with season stats from
 * the captured Sleeper weeks, NFL picks 33 to 100 for the rookies (the NFL
 * pick lives in player_signals, not in the snapshot).
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-rookie-cards.tsx <username> <league name fragment> <out.html> <css>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import { InflectionPanel } from "../src/components/league/inflection-panel";

async function main() {
  const [username, fragment, out, cssPath] = process.argv.slice(2);
  const snap = loadRealLeagueSnapshot(username);
  const weeks = JSON.parse(readFileSync(join(__dirname, "../evals/fixtures/real-leagues/sleeper-weeks-2026.json"), "utf8"));
  const stats = new Map<string, any>();
  for (const rows of Object.values(weeks.stats) as any[][]) {
    for (const r of rows) {
      const c = stats.get(r.player_id) ?? { player_id: r.player_id, pts_ppr: 0, pts_half_ppr: 0, pts_std: 0, games_played: 0 };
      c.pts_ppr += r.stats.pts_ppr ?? 0; c.pts_half_ppr += r.stats.pts_half_ppr ?? 0; c.pts_std += r.stats.pts_std ?? 0; c.games_played += r.stats.gp ?? 0;
      stats.set(r.player_id, c);
    }
  }
  const entry = snap.leagues.find((l) => String(l.league.name).includes(fragment))!;
  const playersMap = new Map(Object.entries(snap.players).map(([id, p]) => [id, p as any]));
  const rec = Number((entry.league as any).scoring_settings?.rec ?? 0);
  const lsnap: any = {
    season: "2026",
    scoring: [rec >= 1 ? "PPR" : rec >= 0.4 ? "half-PPR" : "standard"],
    rosters: entry.rosters.map((r) => ({ is_me: r.owner_id === snap.user.user_id, player_ids: (r.players as string[]) ?? [] })),
  };
  const me = entry.rosters.find((r) => r.owner_id === snap.user.user_id)!;
  const picks = new Map<string, number>();
  let i = 0;
  for (const id of (me.players as string[]) ?? []) if ((playersMap.get(id) as any)?.years_exp === 0) picks.set(id, 33 + ((i++ * 7) % 68));
  const items = await buildInflectionsFromSnapshot({
    snap: lsnap, playersMap, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map(),
    draftPickByPlayerId: picks, currentSeasonStats: stats, seasonClock: { seasonType: "regular", week: 14 },
  });
  const rookies = items.filter((c) => c.resolutions.some((r) => r.window === "rookie_debut")).slice(0, 4);
  const css = readFileSync(cssPath, "utf8");
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${renderToStaticMarkup(<InflectionPanel items={rookies} />)}</main></body></html>`);
  console.log(rookies.map((c) => c.player_name + " " + c.position).join(", "));
}
main().catch((e) => { console.error(e); process.exit(1); });
