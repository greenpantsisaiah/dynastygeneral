/**
 * Rookie / inflection cards on the committed real-league snapshot
 * (issue #650: WR comparators on every position and preseason odds in week
 * 14; issue #253: "Day 3" on picks 53 to 100).
 *
 * Runs the production builder (`buildInflectionsFromSnapshot`) and the real
 * `InflectionPanel` over every league's rosters in the snapshot, at a
 * week-14 clock with season stats aggregated from the captured Sleeper
 * weeks (the snapshot holds weeks 10 to 14), and at a preseason clock. The
 * NFL overall pick is not in the snapshot (it lives in player_signals), so
 * NO pick is invented: cards render without a draft-slot line.
 *
 *   npx tsx --tsconfig tsconfig.json evals/inflection-real-league.test.tsx
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  listRealLeagueSnapshots,
  loadRealLeagueSnapshot,
} from "./fixtures/real-leagues/load";
import { buildInflectionsFromSnapshot } from "../src/lib/engine/inflection/from-snapshot";
import { ROOKIE_SOURCED } from "../src/lib/engine/inflection/comparators";
import { InflectionPanel } from "../src/components/league/inflection-panel";
import type { LeagueSnapshot } from "../src/lib/strategy/league-state/snapshot";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";
import type { PlayerSeasonStats } from "../src/lib/players/season-stats";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type WeekRow = { player_id: string; stats: Record<string, number | undefined> };
const weeks = JSON.parse(
  readFileSync(join(__dirname, "fixtures/real-leagues/sleeper-weeks-2026.json"), "utf8"),
) as { stats: Record<string, WeekRow[]> };

/** Season to date from the captured weeks (points and games only). */
function seasonStats(): Map<string, PlayerSeasonStats> {
  const out = new Map<string, PlayerSeasonStats>();
  for (const rows of Object.values(weeks.stats)) {
    for (const r of rows) {
      const cur = out.get(r.player_id) ?? {
        player_id: r.player_id,
        pts_ppr: 0, pts_half_ppr: 0, pts_std: 0, games_played: 0,
        carries: null, targets: null, receptions: null, rec_yards: null, rec_tds: null,
        air_yards: null, drops: null, rz_targets: null, off_snaps: null, team_off_snaps: null,
      } as PlayerSeasonStats;
      cur.pts_ppr = (cur.pts_ppr ?? 0) + (r.stats.pts_ppr ?? 0);
      cur.pts_half_ppr = (cur.pts_half_ppr ?? 0) + (r.stats.pts_half_ppr ?? 0);
      cur.pts_std = (cur.pts_std ?? 0) + (r.stats.pts_std ?? 0);
      cur.games_played = (cur.games_played ?? 0) + (r.stats.gp ?? 0);
      out.set(r.player_id, cur);
    }
  }
  return out;
}

const OTHER_POSITION_COMPS = (pos: string) =>
  new Set(
    Object.entries(ROOKIE_SOURCED)
      .filter(([p]) => p !== pos)
      .flatMap(([, rows]) => (rows ?? []).map((c) => c.player)),
  );

async function run() {
  const names = listRealLeagueSnapshots();
  check("a real-league snapshot is committed", names.length > 0);
  const stats = seasonStats();
  let rookieCards = 0;
  let positionsSeen = new Set<string>();

  for (const name of names) {
    const snap = loadRealLeagueSnapshot(name);
    const playersMap = new Map<string, SleeperPlayer>(
      Object.entries(snap.players).map(([id, p]) => [id, p as unknown as SleeperPlayer]),
    );
    const week14 = { seasonType: "regular", week: 14 };
    for (const entry of snap.leagues) {
      const label = String(entry.league.name).trim();
      const me = entry.rosters.find((r) => r.owner_id === snap.user.user_id);
      if (!me) continue;
      const rec = Number((entry.league as { scoring_settings?: { rec?: number } }).scoring_settings?.rec ?? 0);
      const lsnap = {
        season: "2026",
        scoring: [rec >= 1 ? "PPR" : rec >= 0.4 ? "half-PPR" : "standard"],
        rosters: entry.rosters.map((r) => ({
          is_me: r.owner_id === snap.user.user_id,
          player_ids: (r.players as string[]) ?? [],
        })),
      } as unknown as LeagueSnapshot;

      const picks = new Map<string, number>();
      const common = {
        snap: lsnap,
        playersMap,
        playerSignalsMap: new Map(),
        teamSignalsMap: new Map(),
        playerHealthMap: new Map(),
        draftPickByPlayerId: picks,
      };
      const inSeason = await buildInflectionsFromSnapshot({
        ...common,
        currentSeasonStats: stats,
        seasonClock: week14,
      });
      const rookies = inSeason.filter((c) => c.resolutions.some((r) => r.window === "rookie_debut"));
      const html = renderToStaticMarkup(<InflectionPanel items={rookies} />);

      for (const ctx of rookies) {
        const res = ctx.resolutions.find((r) => r.window === "rookie_debut")!;
        rookieCards++;
        positionsSeen.add(ctx.position);
        const own = new Set((ROOKIE_SOURCED[ctx.position] ?? []).map((c) => c.player));
        const foreign = OTHER_POSITION_COMPS(ctx.position);
        check(
          `${label}: ${ctx.player_name} (${ctx.position}) comparators are all ${ctx.position}`,
          res.comparators.every((c) => own.has(c.player) && !foreign.has(c.player)),
          res.comparators.map((c) => c.player).join(", "),
        );
        check(
          `${label}: ${ctx.player_name} leads with the earned line in week 14`,
          res.in_season_read != null && res.in_season_read.line.length > 0,
          res.in_season_read?.line,
        );
        const dc = res.signals.find((x) => x.name === "Draft capital");
        check(
          `${label}: ${ctx.player_name} has no invented draft slot`,
          dc == null || dc.direction === "data_missing",
          dc?.observation ?? "none",
        );
        const hiddenOk = !/data missing/.test(res.confidence_summary.text);
        check(`${label}: ${ctx.player_name} header counts only visible rows`, hiddenOk, res.confidence_summary.text);
        const visible = res.signals.filter((x) => x.direction !== "data_missing").length;
        check(
          `${label}: ${ctx.player_name} header denominator equals visible rows`,
          res.confidence_summary.text.startsWith(`${res.confidence_summary.validated_count} of ${visible} live signals`),
          `${visible} visible`,
        );
      }
      // One comparator block per position: no comparator line prints twice on the panel.
      for (const comp of Object.values(ROOKIE_SOURCED).flatMap((r) => r ?? [])) {
        const n = html.split(`${comp.player} ${comp.year}</span>`).length - 1;
        check(`${label}: comparator ${comp.player} ${comp.year} prints at most once`, n <= 1, String(n));
      }
      // Rookies with the same examples (position, draft tier, lean) share one
      // block; the rest of that group point to it.
      const byPos = new Map<string, { n: number; lists: Set<string> }>();
      for (const c of rookies) {
        const r = c.resolutions.find((x) => x.window === "rookie_debut");
        if (!r || r.comparators.length === 0) continue;
        const e = byPos.get(c.position) ?? { n: 0, lists: new Set<string>() };
        e.n++;
        e.lists.add(r.comparators.map((x) => x.player).sort().join("|"));
        byPos.set(c.position, e);
      }
      for (const [pos, { n, lists }] of byPos) {
        if (n < 2) continue;
        const pointers = (html.match(new RegExp(`Examples for (1st-round|Day 2|Day 3 and undrafted) rookie ${pos}s: see `, "g")) ?? []).length;
        check(`${label}: ${n} rookie ${pos}s with ${lists.size} distinct example lists, ${n - lists.size} point to a block`, pointers === n - lists.size, String(pointers));
      }
      check(`${label}: week-14 rookie cards print no preseason odds bar`, !/Model leans|% Year-1 breakout<|% Slow start/.test(html.replace(/<details.*?<\/details>/gs, "")));
      check(`${label}: no "no data yet" or "queued for" on a rookie card`, !/no data yet|queued for|V1 PROTOTYPE|[a-z]+_[a-z_]+rate/i.test(html.replace(/<details.*?<\/details>/gs, "")));
      check(`${label}: no Justin Jefferson comparator on a non-WR card`, rookies.every((c) => c.position === "WR" || !/Justin Jefferson/.test(JSON.stringify(c.resolutions))));

      // Preseason: the odds are the read, as before.
      const pre = await buildInflectionsFromSnapshot({
        ...common,
        currentSeasonStats: new Map(),
        seasonClock: { seasonType: "pre", week: 1 },
      });
      check(
        `${label}: preseason rookie cards keep the odds`,
        pre.every((c) => c.resolutions.every((r) => r.window !== "rookie_debut" || r.in_season_read == null)),
      );
      const preRookies = pre.filter((c) => c.resolutions.some((r) => r.window === "rookie_debut"));
      const preHtml = renderToStaticMarkup(<InflectionPanel items={preRookies} />);
      for (const m of preHtml.matchAll(/(\d+)% Year-1 breakout<[^]*?(\d+)% Slow start/g)) {
        check(`${label}: preseason split adds to 100`, Number(m[1]) + Number(m[2]) === 100, `${m[1]} + ${m[2]}`);
      }
      for (const c of preRookies) {
        for (const r of c.resolutions.filter((x) => x.window === "rookie_debut")) {
          const t = r.in_season_read?.preseason_read;
          check(`${label}: ${c.player_name} preseason cards print no hidden-row count`, !/data missing/.test(r.confidence_summary.text) && t == null);
        }
      }
      // A rookie on IR with no games: the card says so and stays honest.
      const irId = (me.players as string[]).find((id) => playersMap.get(id)?.years_exp === 0);
      if (irId) {
        const irMap = new Map(playersMap);
        irMap.set(irId, { ...(playersMap.get(irId) as object), injury_status: "IR" } as unknown as SleeperPlayer);
        const irCards = await buildInflectionsFromSnapshot({
          ...common,
          playersMap: irMap,
          currentSeasonStats: new Map(),
          seasonClock: week14,
        });
        const c = irCards.find((x) => x.player_id === irId);
        const r = c?.resolutions.find((x) => x.window === "rookie_debut");
        check(`${label}: IR rookie with no games says he is on IR`, r?.in_season_read?.line === "On IR, no games played this season.", r?.in_season_read?.line);
        const irHtml = renderToStaticMarkup(<InflectionPanel items={c ? [c] : []} />);
        check(`${label}: IR rookie card prints "On IR"`, irHtml.includes("On IR, no games played this season."));
      }
    }
  }

  // Issue #718: aging-cliff workload and target trends on the real rosters
  // the customer seats read (Justice Hill, The Final Countdown; Jakobi
  // Meyers, Smells like jabroni spirit), with the two prior seasons the
  // cards printed. The fixture holds no prior-season snaps, so no role data
  // is invented: the card must claim no lead role.
  console.log("\n── #718 aging-cliff trends on real rosters ──");
  {
    const snap = loadRealLeagueSnapshot(names.includes("izzydabomb") ? "izzydabomb" : names[0]);
    const playersMap = new Map<string, SleeperPlayer>(
      Object.entries(snap.players).map(([id, p]) => [id, p as unknown as SleeperPlayer]),
    );
    const prior = (id: string, carries: number | null, targets: number | null): PlayerSeasonStats =>
      ({
        player_id: id, pts_ppr: null, pts_half_ppr: null, pts_std: null, games_played: 17,
        carries, targets, receptions: null, rec_yards: null, rec_tds: null,
        air_yards: null, drops: null, rz_targets: null, off_snaps: null, team_off_snaps: null,
      }) as PlayerSeasonStats;
    const cases = [
      { name: "Justice Hill", prevPrev: prior("", 47, null), prev: prior("", 18, null), window: "aging_cliff_rb", signal: "Workload trend", want: "Carries 47 to 18, down 62%." },
      { name: "Jakobi Meyers", prevPrev: prior("", null, 129), prev: prior("", null, 110), window: "aging_cliff_wr", signal: "Target trend", want: "Targets 129 to 110, down 15%." },
    ];
    for (const c of cases) {
      const id = Object.entries(snap.players).find(([, p]) => (p as { full_name?: string }).full_name === c.name)?.[0];
      const entry = id ? snap.leagues.find((e) => e.rosters.some((r) => ((r.players as string[]) ?? []).includes(id))) : undefined;
      check(`${c.name} is on a roster in the real-league snapshot`, id != null && entry != null);
      if (!id || !entry) continue;
      const lsnap = {
        season: "2026",
        scoring: ["PPR"],
        rosters: entry.rosters.map((r) => ({
          is_me: ((r.players as string[]) ?? []).includes(id),
          player_ids: (r.players as string[]) ?? [],
        })),
      } as unknown as LeagueSnapshot;
      const cards = await buildInflectionsFromSnapshot({
        snap: lsnap,
        playersMap,
        playerSignalsMap: new Map(),
        teamSignalsMap: new Map(),
        playerHealthMap: new Map(),
        prevSeasonStats: new Map([[id, { ...c.prev, player_id: id }]]),
        prevPrevSeasonStats: new Map([[id, { ...c.prevPrev, player_id: id }]]),
      });
      const card = cards.find((x) => x.player_id === id);
      const res = card?.resolutions.find((r) => r.window === c.window);
      const sig = res?.signals.find((x) => x.name === c.signal);
      check(`${c.name}: ${c.signal} says what was measured and by how much`, sig?.observation === c.want, sig?.observation);
      check(`${c.name}: a drop past the band reads as the cliff story, not neutral`, sig?.direction === "story_b", sig?.direction);
      const html = card ? renderToStaticMarkup(<InflectionPanel items={[card]} />) : "";
      check(`${c.name}: card prints no "Stable" trend and no "target share"`, html.length > 0 && !/Stable (workload|target)|target share \(/i.test(html));
      if (c.window === "aging_cliff_rb") {
        check(`${c.name}: no role data, so no "continued lead role" story`, res?.story_a_label === "Keeps his role" && !/Continued lead role/.test(html), res?.story_a_label);
        check(`${c.name}: no comparator header over an empty list`, !html.includes(">Keeps his role</div><ul class=\"mt-1 space-y-0.5 text-muted\"></ul>"));
        check(`${c.name}: chat text has no double period and no "(s)"`, !/\.\.|\.\)|\(s\)/.test(res?.league_chat_framing ?? ""), res?.league_chat_framing);
        check(`${c.name}: nothing on a "Keeps his role" card claims a lead role`, !/lead role|retains|behind him|Rushing title/i.test(html + (res?.league_chat_framing ?? "")));
      }
      if (c.window === "aging_cliff_wr") {
        // Issue #722: these rows carry no team, so there is no WR-room rank,
        // and a receiver without a WR1 rank is not offered WR1 production.
        check(`${c.name}: no WR1 rank, so no "Continued WR1 production" story`, res?.story_a_label === "Keeps his role" && !/WR1/.test(html + (res?.league_chat_framing ?? "")), res?.story_a_label);
        check(`${c.name}: only cliff-side comparators under "Keeps his role"`, (res?.comparators ?? []).every((x) => x.story === "b"));
      }
    }
  }

  check("the snapshot has rookie cards", rookieCards > 0, String(rookieCards));
  check("QB, RB, WR and TE rookies are all covered", ["QB", "RB", "WR", "TE"].every((p) => positionsSeen.has(p)), [...positionsSeen].join(","));
  console.log(`\n${passed} passed · ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
