/**
 * QA sweep, Thu Dec 17 (6:47 PM CT): Finders Keepers (keeper, izzydabomb 3-11, out of the
 * playoffs, a consolation bye in week 15 and a consolation game in week 16) read "Worth claiming:
 * Add Jameis Winston, drop Tyjae Spears ... a QB spot in your lineup is empty, and an empty spot
 * scores 0". No game left counts toward a title, so the empty spot costs nothing, and the claim
 * trades 7 value points for 2 in a keeper league.
 *
 * Rule locked here, on the committed real-league capture (week 15, Sleeper's projections and
 * brackets replayed): in a week that does not count (a bracket bye, out of the bracket, a
 * consolation or placement game) an empty starting spot is not a lineup hole. No claim is an
 * empty-slot claim, none says an empty spot "scores 0", and none costs more value than it adds.
 *
 *   npx tsx --tsconfig tsconfig.json evals/idle-week-claims.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { playoffStatus } from "../src/lib/sleeper/playoff-status";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type Bracket = Parameters<typeof playoffStatus>[0]["winners"];

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const uid = (snap.user as { user_id: string }).user_id;
  // Production on Dec 17 read "Only 1 healthy QB for 2 starting spots": since the Dec 15 capture
  // Sleeper lists Patrick Mahomes Out, leaving Marcus Mariota. Replay that one status change.
  const players = snap.players as Record<string, { injury_status?: string | null }>;
  if (players["4046"]) players["4046"] = { ...players["4046"], injury_status: "Out" };
  // Which leagues' week does not count for this seat, read from the captured brackets.
  const idle = new Set<string>();
  for (const l of snap.leagues as unknown as { league: { league_id: string; settings: Record<string, unknown> }; rosters: { roster_id: number; owner_id: string | null; co_owners?: string[] | null }[]; winners_bracket?: Bracket; losers_bracket?: Bracket }[]) {
    const start = Number(l.league.settings.playoff_week_start ?? 0);
    if (!start || ns.week < start) continue;
    const me = l.rosters.find((r) => r.owner_id === uid || (r.co_owners ?? []).includes(uid));
    if (!me) continue;
    const st = playoffStatus({ playoffWeekStart: start, roundType: Number(l.league.settings.playoff_round_type ?? 0), rosterId: me.roster_id, winners: l.winners_bracket ?? [], losers: l.losers_bracket ?? [], week: ns.week });
    if (st.kind !== "alive" && st.kind !== "unknown") idle.add(l.league.league_id);
  }
  check("Finders Keepers' week 15 does not count for izzydabomb (the fixture holds the case)", idle.has("1344495382889000960"), [...idle]);

  const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  let leagues: Awaited<ReturnType<typeof buildBriefLeagues>>["leagues"] = [];
  try {
    console.log = () => {};
    ({ leagues } = await buildBriefLeagues({
      username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
      now: new Date("2026-12-15T15:00:00Z"), lastCalls: [],
    }));
  } finally {
    console.log = log;
    (restore as unknown as (() => void) | undefined)?.();
  }

  console.log("\n1. A week that does not count has no lineup-hole claim");
  for (const l of leagues) {
    if (!idle.has(l.leagueId)) continue;
    for (const c of l.waivers ?? []) {
      const where = `${l.leagueName.trim()}: add ${c.add.name}`;
      check(`${where} is not an empty-slot claim`, c.reasonKind !== "empty_slot", c.reason);
      check(`${where} never says an empty spot scores 0`, !/scores 0/.test(`${c.reason} ${c.dropWhy ?? ""}`), c.dropWhy);
      check(`${where} adds more value than it drops`, !c.drop || c.add.value > (c.drop.value ?? 0), c);
    }
  }
  const fk = leagues.find((l) => l.leagueId === "1344495382889000960");
  check("Finders Keepers: no claim cuts Tyjae Spears to fill a QB spot that plays no counting game", !(fk?.waivers ?? []).some((c) => c.position === "QB" && c.drop?.name === "Tyjae Spears"), fk?.waivers);

  console.log("\n2. A week that counts still gets its empty-slot claims");
  const counting = leagues.filter((l) => !idle.has(l.leagueId));
  check("at least one counting league was checked", counting.some((l) => l.waiversChecked), counting.map((l) => l.leagueName));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(err);
  process.exit(1);
});
