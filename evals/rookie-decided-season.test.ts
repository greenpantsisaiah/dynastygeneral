/**
 * A rookie whose season is decided reads in words, and his NFL room reads the
 * same in every league (issue #797).
 *
 * The case (customer council nightly run, 2026-12-17): Jadarian Price (SEA RB,
 * IR in week 15, 6.8 PPR points a game over 7 games) read "95% Year-1
 * breakout" with Saquon Barkley's 2,028-yard season as the example in 777.
 * (startable line 6.7) and "5%" in Finders Keepers (line 6.9). The same card
 * said "2 established RBs" on the team in one league and "1" in the other.
 *
 * Causes:
 *   1. `productionSplit` (rookie-season.ts) held a decided season (no games
 *      left) inside 5..95, so a 0.1-point gap to one league's line printed as
 *      near-certain odds either way. Fix: a decided season says where it ends
 *      against the line, with the gap (`seasonDecidedRead`), and shows no
 *      breakout-or-bust examples.
 *   2. The room (`same_team_same_position`) was built from the players this
 *      fantasy league rosters. Fix: Sleeper's NFL depth charts
 *      (`nflRoomContext`, players/cache.ts), one read for every league.
 *
 * Real data: the Coach prompt for every izzydabomb league on the committed
 * real-league snapshot (the same cards the league page renders).
 *
 *   npx tsx --tsconfig tsconfig.json evals/rookie-decided-season.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { productionSplit, seasonDecidedRead } from "../src/lib/engine/inflection/rookie-season";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Signal = { name: string; observation: string };
type Resolution = {
  window: string;
  p_story_a: number | null;
  p_story_b?: number | null;
  season_decided?: boolean;
  league_chat_framing?: string;
  signals: (Signal & { direction?: string })[];
  comparators: unknown[];
  headline?: string;
  in_season_read?: { games_played: number; current_read: string | null } | null;
};
type Card = { player_name: string; player_id?: string; position: string; resolutions: Resolution[] };

async function main() {
  console.log("1. A decided season is a fact, not odds");
  const over = productionSplit({ games_played: 7, ppg: 6.8, line_ppg: 6.7, games_left: 0 }, "RB", 0.35);
  const under = productionSplit({ games_played: 7, ppg: 6.8, line_ppg: 6.9, games_left: 0 }, "RB", 0.35);
  check("no games left marks the season decided (over and under the line)", !!over?.decided && !!under?.decided);
  const live = productionSplit({ games_played: 7, ppg: 6.8, line_ppg: 6.9, games_left: 4 }, "RB", 0.35);
  check("games left keep the live odds", live?.decided === false);
  const w = seasonDecidedRead({ gamesPlayed: 7, ppg: 6.8, line: 6.7, lineSlots: 48, position: "RB", why: "On IR" });
  check("the words name the season, the gap, the line and the verdict", w === "His season is decided (on IR, no games left): 6.8 points a game, 0.1 over this league's startable line of 6.7 (the 48th best rostered RB), so a startable rookie season here.", w);
  const u = seasonDecidedRead({ gamesPlayed: 7, ppg: 6.8, line: 6.9, lineSlots: 48, position: "RB", why: "On IR" });
  check("under the line reads under, not a startable season", /6\.8 points a game, 0\.1 under this league's startable line of 6\.9 \(the 48th best rostered RB\), so not a startable rookie season here\.$/.test(u), u);
  const healthy = seasonDecidedRead({ gamesPlayed: 2, ppg: 1.1, line: 6.9, lineSlots: 48, position: "WR", why: null, gamesLeft: 1 });
  check("a healthy rookie who cannot reach 3 games is not told his season is over", healthy === "His season is decided: 2 games played, and too few weeks left to reach the 3 games a read on his season needs.", healthy);
  const few = seasonDecidedRead({ gamesPlayed: 2, ppg: 4, line: 6.9, lineSlots: 48, position: "RB", why: "On IR" });
  check("fewer than 3 games says so", few === "His season is decided (on IR): 2 games played, and too few weeks left to reach the 3 games a read on his season needs.", few);

  console.log("2. Real cards on the snapshot");
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  const rookies: Array<{ league: string; card: Card; r: Resolution }> = [];
  for (const { league } of snap.leagues) {
    console.error = () => {};
    console.warn = () => {};
    const built = await buildCoachPrompt({
      leagueId: league.league_id,
      username: "izzydabomb",
      message: "Which of my players are at a turning point?",
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
    }).finally(() => Object.assign(console, quiet));
    if (!built.ok) continue;
    for (const card of (built.contextPayload as { inflections?: Card[] }).inflections ?? []) {
      for (const r of card.resolutions) if (r.window === "rookie_debut" && r.in_season_read) rookies.push({ league: league.name.trim(), card, r });
    }
  }
  const price = rookies.filter((x) => x.card.player_name === "Jadarian Price");
  check("Jadarian Price (the reported case) has a card on the snapshot", price.length >= 1, String(price.length));
  for (const x of price) {
    const cr = x.r.in_season_read?.current_read ?? "";
    check(`Price (${x.league}): the card says his season is decided, in words`, /^His season is decided \(on IR, no games left\): 6\.8 points a game, [\d.]+ (over|under) this league's startable line .*, so (not )?a startable rookie season here\.$/.test(cr), cr);
    check(`Price (${x.league}): no breakout odds and no breakout examples`, !/%/.test(cr) && !/Read now/.test(x.r.headline ?? "") && !/What would change the read/.test(x.r.league_chat_framing ?? "") && x.r.comparators.length === 0, `${x.r.headline} comps=${x.r.comparators.length}`);
  }

  // Coach reads the same card: no odds and no arrow on a decided season (design-qa on #801).
  const prodDirs = new Set<string>();
  for (const x of price) {
    check(`Price (${x.league}): Coach's card carries no breakout odds`, x.r.p_story_a == null && x.r.p_story_b == null && x.r.season_decided === true, `p_a=${x.r.p_story_a} p_b=${x.r.p_story_b}`);
    const row = x.r.signals.find((s) => s.name === "This season's production");
    prodDirs.add(row?.direction ?? "missing");
  }
  check("Price: the production row is neutral in every league", prodDirs.size === 1 && prodDirs.has("neutral"), [...prodDirs].join(","));
  const decided = rookies.filter((x) => x.r.season_decided);
  check("every decided rookie card on the snapshot carries no odds", decided.every((x) => x.r.p_story_a == null && x.r.p_story_b == null && !/Read now|\d+% Year-1 breakout/.test((x.r.headline ?? "").replace(/Preseason read:.*$/, "")) && !/regular season is over/.test(x.r.in_season_read?.current_read ?? "")), decided.map((x) => `${x.card.player_name}:${x.r.p_story_a}:${x.r.headline}`).join(" ;; "));

  // Every rookie with a card in two leagues reads the same NFL room.
  const roomOf = (r: Resolution) => r.signals.find((s) => s.name === "Position-room saturation")?.observation ?? "";
  const byPlayer = new Map<string, Set<string>>();
  for (const x of rookies) {
    const room = roomOf(x.r).replace(/^Plays \d+% of snaps in his games/, "");
    const set = byPlayer.get(x.card.player_name) ?? new Set();
    set.add(room.match(/\d+ established|[Nn]o established/)?.[0] ?? room);
    byPlayer.set(x.card.player_name, set);
  }
  const multi = [...byPlayer.entries()].filter(([n]) => rookies.filter((x) => x.card.player_name === n).length >= 2);
  check("rookies with cards in 2+ leagues are on the snapshot", multi.length > 0, String(multi.length));
  for (const [n, set] of multi) check(`${n}: one NFL room count in every league`, set.size === 1, [...set].join(" | "));

  // The count is Sleeper's depth chart: established players AHEAD of him who
  // can play (not IR / PUP / Out / Inactive), design-qa on #933.
  type P0 = { team?: string | null; position?: string; years_exp?: number; depth_chart_order?: number | null; full_name?: string; injury_status?: string | null; status?: string | null };
  const P = (snap as unknown as { players: Record<string, P0> }).players;
  const OUT = new Set(["Out", "IR", "PUP", "Suspended", "COV", "NA"]);
  const aheadOf = (name: string): number | null => {
    const me = Object.values(P).find((p) => p.full_name === name);
    if (!me?.team || me.depth_chart_order == null) return null;
    return Object.values(P).filter(
      (p) => p.team === me.team && p.position === me.position && p.full_name !== name && p.depth_chart_order != null && p.depth_chart_order < me.depth_chart_order! && (p.years_exp ?? 0) >= 1 && !(p.injury_status && OUT.has(p.injury_status)) && p.status !== "Inactive",
    ).length;
  };
  const countIn = (obs: string): number | null => {
    if (/[Nn]o established/.test(obs)) return 0;
    const m = obs.match(/(\d+) established/);
    return m ? Number(m[1]) : null;
  };
  const expected: Record<string, number> = { "Elijah Sarratt": 2, "Seth McGowan": 1, "Kaytron Allen": 2, "Gregory Desrosiers": 2 };
  for (const [name, n] of Object.entries(expected)) {
    const cards = rookies.filter((x) => x.card.player_name === name);
    check(`${name}: on the snapshot`, cards.length > 0);
    for (const x of cards) check(`${name} (${x.league}): the room counts ${n} established ahead of him`, countIn(roomOf(x.r)) === n && aheadOf(name) === n, roomOf(x.r));
  }
  for (const x of rookies) {
    const a = aheadOf(x.card.player_name);
    if (a != null) check(`${x.card.player_name} (${x.league}): room count equals the healthy players ahead on the chart`, countIn(roomOf(x.r)) === a, `${roomOf(x.r)} vs ${a}`);
  }
  for (const name of ["Carnell Tate", "Caleb Douglas"]) {
    const cards = rookies.filter((x) => x.card.player_name === name);
    check(`${name} (first on his chart): the job is his`, cards.length > 0 && cards.every((x) => /no established WR ahead; the job is his/.test(roomOf(x.r))), cards.map((x) => roomOf(x.r)).join(" | "));
  }
  const sarratt = rookies.filter((x) => x.card.player_name === "Elijah Sarratt");
  check("Sarratt (2 games, 3 weeks left) is not called decided, and says what he needs", sarratt.length > 0 && sarratt.every((x) => !x.r.season_decided && !/decided/.test(x.r.in_season_read?.current_read ?? "") && /needs 1 more in the \d+ weeks left/.test(x.r.in_season_read?.current_read ?? "") && x.r.p_story_a == null), sarratt.map((x) => x.r.in_season_read?.current_read).join(" | "));

  // design-qa round 2 on #933: a short card never says the games are out of reach, and says "no games" once.
  const short = rookies.filter((x) => (x.r as { season_short?: boolean }).season_short);
  const text = (x: (typeof rookies)[number]) => [x.r.headline, x.r.in_season_read?.current_read, ...x.r.signals.map((s) => s.observation)].join(" | ");
  check("no short card says the 3 games cannot be reached", short.length > 0 && short.every((x) => !/cannot reach|too few weeks left/i.test(text(x))), short.filter((x) => /cannot reach|too few weeks left/i.test(text(x))).map((x) => x.card.player_name).join(","));
  for (const name of ["Ty Simpson", "Adam Randall"]) {
    const cards = short.filter((x) => x.card.player_name === name);
    check(`${name} (0 games, weeks left): short, "He needs 3 games", no "cannot reach"`, cards.length > 0 && cards.every((x) => /^He needs 3 games in the \d+ weeks left/.test(x.r.in_season_read?.current_read ?? "") && !/cannot reach/.test(text(x))), cards.map((x) => x.r.in_season_read?.current_read).join(" | "));
  }
  check("no card says no games played twice", rookies.every((x) => (text(x).match(/no games played/gi) ?? []).length <= 1), rookies.filter((x) => (text(x).match(/no games played/gi) ?? []).length > 1).map((x) => x.card.player_name).join(","));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
