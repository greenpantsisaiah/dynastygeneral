/**
 * Renders the league-page rookie / inflection cards from the committed
 * real-league snapshot (issues #650, #253). The snapshot holds Sleeper
 * weeks 10 to 14 only (no full-season totals, no snap counts, so no role
 * line) and no NFL draft picks (they live in player_signals): no pick is
 * invented, so cards render without a draft-slot line.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-rookie-cards.tsx <username> <league name fragment> <out.html> <css> [inseason|pre|ir|aging] [--manager=<sleeper name>] [--only=<player name>]
 * `aging` renders the roster's aging-cliff cards on the committed season stats instead.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import { installSnapshotFetch } from "./lib/snapshot-replay";
import { getCareerUsage, getSeasonStats } from "../src/lib/players/season-stats";
import { InflectionPanel } from "../src/components/league/inflection-panel";

async function main() {
  const [username, fragment, out, cssPath, mode = "inseason"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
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
  const manager = flag("manager");
  const owner = manager ? (entry.users as any[]).find((u) => u.display_name === manager)?.user_id : snap.user.user_id;
  if (!owner) throw new Error(`no manager ${manager} in ${entry.league.name}`);
  const playersMap = new Map(Object.entries(snap.players).map(([id, p]) => [id, p as any]));
  const rec = Number((entry.league as any).scoring_settings?.rec ?? 0);
  const slot = (name: string) => ((entry.league as any).roster_positions as string[]).filter((p) => p === name).length;
  const lsnap: any = {
    season: "2026",
    scoring: [rec >= 1 ? "PPR" : rec >= 0.4 ? "half-PPR" : "standard"],
    starter_slots: { hard: { QB: slot("QB"), RB: slot("RB"), WR: slot("WR"), TE: slot("TE") }, superflex: slot("SUPER_FLEX") },
    rosters: entry.rosters.map((r) => ({ is_me: r.owner_id === owner, player_ids: (r.players as string[]) ?? [] })),
  };
  const me = entry.rosters.find((r) => r.owner_id === owner)!;
  const picks = new Map<string, number>();
  let pm = playersMap;
  if (mode === "ir") {
    pm = new Map(playersMap);
    for (const id of (me.players as string[]) ?? []) {
      const pl: any = playersMap.get(id);
      if (pl?.years_exp === 0) pm.set(id, { ...pl, injury_status: "IR" });
    }
  }
  let usage = {};
  if (mode === "aging") {
    installSnapshotFetch(snap);
    usage = {
      prevSeasonStats: await getSeasonStats("2025"),
      prevPrevSeasonStats: await getSeasonStats("2024"),
      careerUsage: await getCareerUsage("2026"),
    };
  }
  const items = await buildInflectionsFromSnapshot({
    ...usage, snap: lsnap, playersMap: pm, playerSignalsMap: new Map(), teamSignalsMap: new Map(), playerHealthMap: new Map(),
    draftPickByPlayerId: picks, currentSeasonStats: mode === "inseason" ? stats : new Map(), seasonClock: mode === "pre" ? { seasonType: "pre", week: 1 } : { seasonType: "regular", week: Number((snap.nfl_state as any).week) },
  });
  const rookies = items
    .filter((c) => c.resolutions.some((r) => (mode === "aging" ? r.window.startsWith("aging_cliff_") : r.window === "rookie_debut")))
    .filter((c) => !flag("only") || c.player_name === flag("only"))
    .slice(0, 4);
  const css = readFileSync(cssPath, "utf8");
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${renderToStaticMarkup(<InflectionPanel items={rookies} />)}</main></body></html>`);
  console.log(rookies.map((c) => c.player_name + " " + c.position).join(", "));
}
main().catch((e) => { console.error(e); process.exit(1); });
