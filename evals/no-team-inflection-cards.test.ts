/**
 * A player on no NFL team never reads as one with an open job.
 *
 * The case (#1125, QA, 2026-12-23, live league page, The Final Countdown, topspotpro):
 * Le'Veon Moss, unsigned and without a game all season, read "On NA, no games
 * played this season", "No established RB ahead; clear path to volume" and
 * "45% Year-1 breakout" with three weeks left. An empty room was read as good
 * news, and with no team there was no played share, so every week counted as a
 * game he would play. The aging cards had the same empty room (Tyreek Hill,
 * Najee Harris: "No younger NFL RB is rostered in this league", a point for
 * keeping his job).
 *
 * Builds every card of every roster in every snapshot league, in week 16.
 *
 *   npx tsx --tsconfig tsconfig.json evals/no-team-inflection-cards.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import type { PlayerSeasonStats } from "../src/lib/players/season-stats";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const ROOM_ROWS = new Set(["Position-room saturation", "Successor on roster", "Ascending WR on roster"]);

/** The starting spots the startable line reads. */
function slotsOf(positions: string[]) {
  const count = (slot: string) => positions.filter((p) => p === slot).length;
  return { hard: { QB: count("QB"), RB: count("RB"), WR: count("WR"), TE: count("TE") }, superflex: count("SUPER_FLEX") };
}

async function main() {
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);
  const weeks = JSON.parse(
    readFileSync(join(__dirname, "fixtures/real-leagues/sleeper-weeks-2026.json"), "utf8"),
  ) as { stats: Record<string, Array<{ player_id: string; stats: Record<string, number> }>> };
  const stats = new Map<string, PlayerSeasonStats>();
  for (const r of Object.values(weeks.stats).flat()) {
    const c = stats.get(r.player_id) ?? ({ player_id: r.player_id, pts_ppr: 0, pts_half_ppr: 0, pts_std: 0, games_played: 0 } as unknown as PlayerSeasonStats);
    c.pts_ppr = (c.pts_ppr ?? 0) + (r.stats.pts_ppr ?? 0);
    c.pts_half_ppr = (c.pts_half_ppr ?? 0) + (r.stats.pts_half_ppr ?? 0);
    c.pts_std = (c.pts_std ?? 0) + (r.stats.pts_std ?? 0);
    c.games_played = (c.games_played ?? 0) + (r.stats.gp ?? 0);
    stats.set(r.player_id, c);
  }
  const real = new Map(Object.entries(snap.players).map(([id, p]) => [id, p as unknown as SleeperPlayer]));

  const cardsFor = async (playersMap: Map<string, SleeperPlayer>) => {
    const out: Array<{ league: string; id: string; card: Awaited<ReturnType<typeof buildInflectionsFromSnapshot>>[number] }> = [];
    for (const entry of snap.leagues) {
      const everyone = entry.rosters.flatMap((r) => (r.players as string[]) ?? []);
      const cards = await buildInflectionsFromSnapshot({
        snap: {
          season: "2026",
          scoring: ["PPR"],
          starter_slots: slotsOf((entry.league as { roster_positions?: string[] | null }).roster_positions ?? []),
          // An extra roster holding everyone, so one build covers the league.
          rosters: [...entry.rosters.map((r) => ({ is_me: false, player_ids: (r.players as string[]) ?? [] })), { is_me: true, player_ids: everyone }],
        } as unknown as LeagueSnapshot,
        playersMap,
        playerSignalsMap: new Map(),
        teamSignalsMap: new Map(),
        playerHealthMap: new Map(),
        currentSeasonStats: stats,
        seasonClock: { seasonType: "regular", week: 16 },
      });
      for (const card of cards) {
        const id = everyone.find((p) => (playersMap.get(p) as { full_name?: string } | undefined)?.full_name === card.player_name);
        if (id) out.push({ league: String(entry.league.name).trim(), id, card });
      }
    }
    return out;
  };

  console.log("1. Real rosters, week 16");
  const all = await cardsFor(real);
  const noTeam = all.filter((x) => !real.get(x.id)?.team);
  const names = new Set(noTeam.map((x) => x.card.player_name));
  check("the reported card and an aging card are on the snapshot", names.has("Le'Veon Moss") && names.has("Tyreek Hill"), [...names].join(", "));
  for (const { league, card } of noTeam) {
    for (const r of card.resolutions) {
      const rooms = r.signals.filter((s) => ROOM_ROWS.has(s.name));
      check(`${card.player_name} (${league}): the room says he has no team and points nowhere`, rooms.every((s) => s.direction === "data_missing" && /not on an NFL team/.test(s.observation ?? "")), rooms.map((s) => `${s.direction}: ${s.observation}`).join(" | "));
      if (r.window !== "rookie_debut") continue;
      const line = r.in_season_read?.line ?? "";
      check(`${card.player_name} (${league}): the card leads with no NFL team, with no odds and no breakout examples`, line === "Not on an NFL team, no games played this season." && r.p_story_a == null && r.comparators.length === 0 && !/Read now/.test(r.headline ?? ""), r.headline ?? undefined);
    }
  }
  check("no card prints a raw Sleeper status", all.every((x) => !/\bOn NA\b/.test(JSON.stringify(x.card))));

  console.log("2. Players with a team keep their room read");
  const rooms = all.filter((x) => real.get(x.id)?.team).flatMap((x) => x.card.resolutions.flatMap((r) => r.signals.filter((s) => ROOM_ROWS.has(s.name))));
  check("every one of them still has it", rooms.length > 0 && rooms.every((s) => s.direction !== "data_missing"), `${rooms.length} rows`);

  console.log("3. A rookie cut after he played keeps his games, with no odds");
  const cut = all.find((x) => real.get(x.id)?.team && x.card.resolutions.some((r) => r.window === "rookie_debut" && (r.in_season_read?.games_played ?? 0) >= 3 && r.p_story_a != null));
  if (!cut) throw new Error("no healthy rookie with 3 games on the snapshot");
  const after = await cardsFor(new Map(real).set(cut.id, { ...real.get(cut.id)!, team: null } as SleeperPlayer));
  // A league with too few captured games for a startable line prints no read.
  const cutReads = after
    .filter((c) => c.id === cut.id)
    .map((x) => ({ x, r: x.card.resolutions.find((w) => w.window === "rookie_debut")! }))
    .filter(({ r }) => r.in_season_read?.current_read);
  check("he has a read in two leagues or more", cutReads.length >= 2, String(cutReads.length));
  for (const { x, r } of cutReads) {
    const read = r.in_season_read?.current_read ?? "";
    check(`${x.card.player_name} (${x.league}), if cut: decided, and the reason is his team`, r.p_story_a == null && /^His season is decided \(not on an NFL team\): [\d.]+ points a game/.test(read), read);
  }
  restore();

  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
