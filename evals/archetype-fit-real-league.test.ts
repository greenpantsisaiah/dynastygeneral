/**
 * Team build labels must be TRUE and must say something about THIS team.
 *
 *   npx tsx --tsconfig tsconfig.json evals/archetype-fit-real-league.test.ts
 *
 * Bug 2026-12-05 (Isaiah, Dec 4 real-league snapshot): the league page's
 * Team Identity named all 7 of his teams "QB Volume Replacement" at 100%
 * ("Anchor went down..."), though only some of them had a hurt QB. Three
 * causes, one class ("a label whose defining claim nothing checks"):
 *   1. QB Volume Replacement's fit signals were "owns 2 QBs" + "4 games
 *      played": true of nearly every roster after week 4. No injury check.
 *   2. "top N at position" read Sleeper's GLOBAL search_rank, so "no
 *      top-6 TE" passed for everyone and fixed body counts ("6+ WRs")
 *      passed on every 30-man dynasty roster. 5 to 6 builds tied at 100%.
 *   3. The tie fell to catalog order (QB archetypes first).
 * The fix: `required` gates on each archetype's own claim, position ranks
 * (`positionalSearchRanks`), league-relative counts (`user_league_rank`),
 * an injury signal (`user_top_player_unavailable`), a tie-break toward the
 * rarer build, and an identity readout that never names a build most of
 * the league shares. This test fails on the original case and on the class.
 */

import { loadRealLeagueSnapshot, listRealLeagueSnapshots } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};

  const { ARCHETYPES } = await import("../src/lib/strategy/archetypes");
  const { scoreFit } = await import("../src/lib/strategy/ranking/fit");
  const { rankArchetypes } = await import("../src/lib/strategy/ranking/rank");
  const { analyzeTeamIdentity, MAX_LEAGUE_SHARE, claimedStrongRooms } = await import("../src/lib/strategy/team-identity/analyze");
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  type Snap = import("../src/lib/strategy/league-state/snapshot").LeagueSnapshot;

  const PLAN_WORDS = /\b(tank|tanking|contend\w*|rebuild\w*|win[- ]now|teardown|tear[- ]down|patient|middle|push)\b/i;

  // ── 1. Catalog rule: every build gates on its own claim ─────────────
  console.log("1. every archetype declares a required gate");
  for (const a of ARCHETYPES) {
    check(`${a.id} has a required fit signal`, a.fit_signals.some((s) => s.required));
    // A build is a roster style, not a plan. The plan (Contender, Win-now
    // push, Middle, Patient build, Teardown, Tank) comes only from posture
    // (classifyRosterPosture); a build named with a plan word puts two
    // contradicting reads side by side ("Middle" plan, "Productive Tank"
    // build on Finders Keepers, 2026-12-05).
    check(
      `${a.id} name "${a.name}" carries no plan word`,
      !PLAN_WORDS.test(a.name),
    );
  }
  const volume = ARCHETYPES.find((a) => a.id === "qb-volume-replacement")!;
  check(
    "qb-volume-replacement requires its QB to be unavailable",
    volume.fit_signals.some((s) => s.kind === "user_top_player_unavailable" && s.required),
  );

  const asMe = (snap: Snap, rosterId: number): Snap => ({
    ...snap,
    my_roster_id: rosterId,
    rosters: snap.rosters.map((r) => ({ ...r, is_me: r.roster_id === rosterId })),
  });

  for (const username of listRealLeagueSnapshots()) {
    const fixture = loadRealLeagueSnapshot(username, { allowStale: true });
    const restore = installSnapshotFetch(fixture);
    const players = fixture.players as Record<string, { full_name?: string; position?: string }>;
    const nameOf = (id: string) => {
      const p = players[id];
      return p ? { name: p.full_name ?? id, position: p.position ?? null } : null;
    };
    const labels: Array<{ league: string; name: string }> = [];
    try {
      for (const entry of fixture.leagues) {
        const leagueId = entry.league.league_id;
        const leagueName = entry.league.name.trim();
        console.log(`\n${username} / ${leagueName}`);
        const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
        const draftState = await resolveDraftState(leagueId, fixture.user.user_id);
        const ctx = await buildLeagueContext({ league: league!, rosters, users, draftState, mySleeperUserId: fixture.user.user_id });
        const snap = ctx.snapshot;
        const valueMap = new Map(Object.entries(ctx.pricedPool.playerValuesById).map(([id, v]) => [id, { value: v }]));

        // ── 2. Position ranks are per position, not the global rank ─────
        const me = snap.rosters.find((r) => r.is_me)!;
        const allRanks = snap.rosters.flatMap((r) => r.position_ranks.TE);
        check(
          "TE position ranks start at the NFL's TE1, not a global rank",
          allRanks.length === 0 || Math.min(...allRanks) <= 3,
          `best rostered TE rank ${allRanks.length ? Math.min(...allRanks) : "none"}`,
        );

        // ── 3. Every roster in the league: labels are true and distinct ─
        let volumeWrong = 0;
        let commonLabel = 0;
        const commonDetail: string[] = [];
        const roomClash: string[] = [];
        for (const r of snap.rosters) {
          const view = asMe(snap, r.roster_id);
          const fit = scoreFit(volume, view, r);
          if (fit.drift_score > 0 && !r.top_unavailable?.QB) volumeWrong++;
          const ranked = rankArchetypes(view);
          const identity = analyzeTeamIdentity({ snap: view, rankedArchetypes: ranked, inflections: null, playerValueMap: valueMap, playerNameLookup: nameOf });
          const named = ranked.find((x) => x.archetype.name === identity?.build.primary_name);
          if (named && (named.league_share ?? 0) > MAX_LEAGUE_SHARE) {
            commonLabel++;
            commonDetail.push(`${r.owner_name}: ${named.archetype.name} ${(named.league_share ?? 0).toFixed(2)}`);
          }
          // One rank source per card: a named build never claims the room the
          // same card says to address next, or a bottom-half room (design QA
          // on #430: The Final Countdown "TE Premium Anchor" over "Address
          // next: TE, rank 9/12").
          if (identity) {
            for (const name of [identity.build.primary_name, identity.build.secondary_name]) {
              const a = ranked.find((x) => x.archetype.name === name);
              if (!a) continue;
              for (const pos of claimedStrongRooms(a)) {
                const weakest = identity.position_room.weakest?.position;
                if (pos === weakest) roomClash.push(`${r.owner_name}: ${name} claims ${pos}, the address-next room`);
              }
            }
          }
          if (r.is_me) {
            check(
              `${leagueName}: a built roster gets a build read, not "Forming" (which hides the panel)`,
              r.player_ids.length < 7 || (identity != null && identity.build.primary_name !== "Forming"),
              identity?.build.primary_name,
            );
          }
          if (r.is_me && identity) labels.push({ league: leagueName, name: identity.build.primary_name });
          if (r.is_me) {
            check("identity built without inflections reports no risk read (unknown, not zero)", identity?.risk === null);
            if (identity?.build.primary_name === volume.name) {
              check(`${leagueName}: "${volume.name}" only with the top QB out`, !!me.top_unavailable?.QB);
            }
          }
        }
        check(
          `no named build claims the room its own card says to address next`,
          roomClash.length === 0,
          roomClash.join("; ") || undefined,
        );
        check(`no roster fits QB Volume Replacement without its best QB unavailable`, volumeWrong === 0, `${volumeWrong} wrong`);
        check(
          `no roster is named a build most of the league also fits`,
          commonLabel === 0,
          commonDetail.join("; ") || undefined,
        );
      }
    } finally {
      restore();
    }

    // ── 4. Isaiah's exact report: one label on every team ─────────────
    if (labels.length > 1) {
      const distinct = new Set(labels.map((l) => l.name));
      check(
        `${username}: build labels differ across teams (were all "QB Volume Replacement")`,
        distinct.size > 1,
        labels.map((l) => `${l.league}: ${l.name}`).join("; "),
      );
      check(
        `${username}: no single label covers most teams`,
        [...distinct].every((n) => labels.filter((l) => l.name === n).length <= Math.ceil(labels.length / 2)),
      );
    }
  }

  console.warn = origWarn;
  console.error = origError;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
