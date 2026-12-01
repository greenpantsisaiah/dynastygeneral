/**
 * Free-agent pickups lead the weekly brief (issue #307), on the committed
 * real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json evals/pickups.test.ts
 *
 * Isaiah, 2026-12-01: the Tuesday brief said "No trades worth trying" and never
 * looked at unrostered players, so he could not tell which of his players to
 * drop for rookie TEs Jack Endries and Sam Roush. This builds the real brief
 * leagues (the path the cron sends) and checks every claim and every drop
 * against the raw Sleeper rosters, then drives each branch (taxi, open spot,
 * K / DST gate) on the real Europa context.
 */

import { listRealLeagueSnapshots, loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}
type Raw = Record<string, unknown>;

async function main() {
  const origWarn = console.warn;
  const origError = console.error;
  const origLog = console.log;
  const { buildBriefLeagues, briefOwnerName, leagueKind } = await import("../src/lib/email/build-brief");
  const { composeWeeklyBrief } = await import("../src/lib/email/weekly-brief");
  const { buildLeaguePickups, PICKUP_MIN_GAIN, MAX_PICKUPS, MAX_PICKUPS_PER_LEAGUE } = await import("../src/lib/decisions/pickups");
  const { briefItemRows } = await import("../src/lib/decisions/emailed-calls");
  const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const { playerPosition } = await import("../src/lib/strategy/archetypes/schema");
  void briefItemRows;

  for (const username of listRealLeagueSnapshots()) {
    const snap = loadRealLeagueSnapshot(username, { allowStale: true });
    const restore = installSnapshotFetch(snap);
    const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
    const now = new Date(snap.captured_at);
    console.log(`\n${username}`);
    console.warn = () => {};
    console.error = () => {};
    console.log = () => {};
    const { leagues, resultsWeek } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now });
    const brief = composeWeeklyBrief({
      ownerName: briefOwnerName(snap.user.display_name, snap.user.username), sleeperUsername: snap.user.username,
      tier: "pro", leagues, resultsWeek, nflWeek: ns.week, seasonStartDate: ns.season_start_date, season: ns.season,
      appUrl: "https://dynastygeneral.app", unsubscribeUrl: "https://dynastygeneral.app/u", mailingAddress: "1 Sample Street (eval)",
      sendDate: now, preview: false,
    });
    console.warn = origWarn;
    console.error = origError;
    console.log = origLog;

    check("brief lint is clean", brief.lint.length === 0, brief.lint.join(" | "));
    check("no em dash in the html, text or subject", !/—/.test(brief.html + brief.text + brief.subject));
    check("the template version is desk19", (await import("../src/lib/email/weekly-brief")).WEEKLY_BRIEF_TEMPLATE_VERSION === "2026-12-01.desk19");

    let total = 0;
    for (const l of leagues) {
      const entry = snap.leagues.find((e) => e.league.league_id === l.leagueId)!;
      const name = l.leagueName;
      const rosters = entry.rosters as Raw[];
      const mine = rosters.find((r) => r.owner_id === snap.user.user_id)!;
      const rostered = new Set(rosters.flatMap((r) => [...((r.players as string[]) ?? []), ...((r.taxi as string[]) ?? []), ...((r.reserve as string[]) ?? [])]));
      const protectedIds = new Set([...((mine.starters as string[]) ?? []), ...((mine.taxi as string[]) ?? []), ...((mine.reserve as string[]) ?? [])]);
      const rp = (entry.league.roster_positions as string[]) ?? [];
      const hasK = rp.includes("K");
      const hasDst = rp.includes("DEF") || rp.includes("DST");
      const pk = l.pickups;
      check(`${name}: has a pickup read`, !!pk);
      if (!pk) continue;
      check(`${name}: names a claim or says what was checked`, pk.claims.length > 0 || pk.checked.trim().length > 0);
      check(`${name}: at most ${MAX_PICKUPS_PER_LEAGUE} claims`, pk.claims.length <= MAX_PICKUPS_PER_LEAGUE);
      const kind = leagueKind(entry.league as never);
      if (kind === "redraft" || kind === "best_ball") check(`${name}: ${kind} is not read and says why`, pk.status === "not_read" && pk.claims.length === 0 && pk.checked.length > 0);
      let taxiMoves = 0;
      let benchMoves = 0;
      for (const c of pk.claims) {
        total++;
        const pos = String((snap.players[c.claim.id] as Raw | undefined)?.position ?? c.claim.position);
        check(`${name}: ${c.claim.name} is unrostered in the league`, !rostered.has(c.claim.id));
        check(`${name}: ${c.claim.name} value beats the drop by ${PICKUP_MIN_GAIN}+ (or needs no drop)`, c.move === "drop" ? c.claim.value - c.drop!.value >= PICKUP_MIN_GAIN : c.claim.value >= PICKUP_MIN_GAIN);
        if (c.drop) {
          check(`${name}: drop ${c.drop.name} is on the roster`, ((mine.players as string[]) ?? []).includes(c.drop.id));
          check(`${name}: drop ${c.drop.name} is not a starter, IR or taxi player`, !protectedIds.has(c.drop.id));
        }
        if (pos === "K") check(`${name}: no kicker where the league has none`, hasK);
        if (pos === "DEF" || pos === "DST") check(`${name}: no defense where the league has none`, hasDst);
        if (c.move === "taxi") {
          taxiMoves++;
          check(`${name}: taxi claim ${c.claim.name} is a rookie`, (snap.players[c.claim.id] as Raw).years_exp === 0);
        }
        if (c.move === "open_spot") benchMoves++;
      }
      const slots = Number((entry.league.settings as Raw).taxi_slots ?? 0);
      check(`${name}: taxi claims fit the open taxi slots`, taxiMoves <= Math.max(0, slots - (((mine.taxi as string[]) ?? []).length)));
      void benchMoves;
      // Endries and Roush are rostered by other managers in The Final Countdown.
      if (name.startsWith("The Final Countdown")) {
        check(`${name}: Endries and Roush are never claimed here (rostered)`, !pk.claims.some((c) => ["13282", "13322"].includes(c.claim.id)));
        check(`${name}: both are rostered by others in the raw rosters`, ["13282", "13322"].every((id) => rostered.has(id)));
      }
    }
    // What the reader sees: first, with the cap, every league said once.
    check("the brief carries a pickups block before the trade cards", brief.html.indexOf("Free agents") > -1 && (brief.html.indexOf("Worth trying") === -1 || brief.html.indexOf("Free agents") < brief.html.indexOf("Worth trying")));
    check(`the email shows at most ${MAX_PICKUPS} claims`, (brief.text.match(/^ {2}.+: Claim /gm) ?? []).length <= MAX_PICKUPS);
    if (total > 0) {
      check("the headline leads with the free agents", /^\d+ free agents? worth claiming/.test(brief.digest.headline), brief.digest.headline);
      check("the subject leads with the free agents", /free agents? worth claiming/.test(brief.subject), brief.subject);
    }
    const found = leagues.reduce((n, l) => n + (l.pickups?.claims.length ?? 0), 0);
    check("claims cut by the cap are named, not dropped silently", found <= MAX_PICKUPS || /more claims? found in /.test(brief.text), `${found} found`);
    check("the headline is never a bare 'no trades' when claims exist", total === 0 || !/^No trades worth trying/.test(brief.digest.headline));

    // ---- Branches, on the real Europa context -------------------------------
    console.warn = () => {};
    console.error = () => {};
    console.log = () => {};
    const entry = snap.leagues.find((e) => e.league.name.trim() === "Europa")!;
    const id = entry.league.league_id;
    const [league, rosters, users] = await Promise.all([getLeague(id), getRosters(id), getLeagueUsers(id)]);
    const ds = await resolveDraftState(id, snap.user.user_id);
    const ctx = await buildLeagueContext({ league: league!, rosters, users, draftState: ds, mySleeperUserId: snap.user.user_id });
    const players = await resolvePlayers(ctx.snapshot.rosters.flatMap((r) => r.player_ids));
    console.warn = origWarn;
    console.error = origError;
    console.log = origLog;
    const mine = (entry.rosters as Raw[]).find((r) => r.owner_id === snap.user.user_id)!;
    const base = {
      leagueId: id, leagueName: "Europa", kind: "dynasty" as const,
      snapshot: ctx.snapshot, available: ctx.pricedPool.available,
      valuesById: { ...ctx.pricedPool.playerValuesById },
      roster: { starterIds: (mine.starters as string[]) ?? [] },
      rosterPositions: (entry.league.roster_positions as string[]) ?? [],
      playerOf: (pid: string) => {
        const p = players.get(pid) as Raw | undefined;
        if (!p) return null;
        return { name: String(p.full_name ?? pid), position: playerPosition(p as never), team: (p.team as string) ?? null, age: typeof p.age === "number" ? p.age : null };
      },
    };
    const rookie = ctx.pricedPool.available.find((p) => p.is_rookie && p.position === "TE");
    check("Europa pool has a rookie TE to test with", !!rookie);
    if (rookie) {
      // Taxi has an open slot in Europa (3 of 4 used): a rookie worth claiming needs no drop.
      const v1 = buildLeaguePickups({ ...base, valuesById: { ...base.valuesById, [rookie.id]: 60 } });
      const c = v1.claims.find((x) => x.claim.id === rookie.id);
      check("an open taxi slot makes a rookie claim a taxi move with no drop", c?.move === "taxi" && c.drop == null, c?.move);
      check("the taxi line says no drop is needed", !!c && /put him on taxi\. No drop needed\./.test(c.line), c?.line);
      // Taxi full: the same rookie needs a named drop.
      const full = { ...ctx.snapshot, rosters: ctx.snapshot.rosters.map((r) => (r.is_me ? { ...r, taxi_player_ids: [...(r.taxi_player_ids ?? []), "x1"] } : r)) };
      const v2 = buildLeaguePickups({ ...base, snapshot: full, valuesById: { ...base.valuesById, [rookie.id]: 60 } });
      const c2 = v2.claims.find((x) => x.claim.id === rookie.id);
      check("with taxi full the rookie claim names a drop", c2?.move === "drop" && !!c2.drop, c2?.move);
      check("the drop is below the claim and not a starter", !!c2?.drop && c2.drop.value < c2.claim.value && !(base.roster.starterIds as string[]).includes(c2.drop.id));
      // An open bench spot: no drop.
      const open = buildLeaguePickups({ ...base, snapshot: full, rosterPositions: [...base.rosterPositions, "BN"], valuesById: { ...base.valuesById, [rookie.id]: 60 } });
      check("an open bench spot needs no drop", open.claims.find((x) => x.claim.id === rookie.id)?.move === "open_spot");
      // Below the gain floor: no claim, and the league says what was checked.
      const none = buildLeaguePickups({ ...base, valuesById: Object.fromEntries(Object.keys(base.valuesById).map((k) => [k, k in base.valuesById && ctx.pricedPool.available.some((a) => a.id === k) ? 1 : base.valuesById[k]])) });
      check("a league with nothing worth claiming says what was checked", none.status === "none" && /checked the \d+ best unrostered players/.test(none.checked), none.checked);
      check("the checked line has no em dash and no zero value line", !/—|\b0 (value )?points?\b/.test(none.checked));
    }
    // K / DST never suggested where the league does not roster them.
    const fake = { ...ctx.pricedPool.available[0], id: "K-FAKE", name: "Fake Kicker", position: "K", is_rookie: false } as (typeof ctx.pricedPool.available)[number];
    const fakeD = { ...fake, id: "D-FAKE", name: "Fake Defense", position: "DST" } as typeof fake;
    const kv = buildLeaguePickups({ ...base, available: [fake, fakeD, ...base.available], valuesById: { ...base.valuesById, "K-FAKE": 90, "D-FAKE": 90 } });
    check("a kicker or defense is never claimed in a league without them", !kv.claims.some((c) => ["K", "DST"].includes(c.claim.position)));
    // A live draft has no free-agent pool.
    const live = { ...ctx.snapshot, draft: { ...ctx.snapshot.draft, status: "drafting" as const } };
    check("a live draft is not read", buildLeaguePickups({ ...base, snapshot: live }).status === "not_read");
    restore();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
