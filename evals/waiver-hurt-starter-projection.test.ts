/**
 * Issue #805 (Thu Dec 17, playoff week 15): in 777. thomas798354's starting TE is hurt and the slot is
 * covered by Brevyn Spann-Ford, projected 1.1. Free agents Chig Okonkwo (9.3) and Kenyon Sadiq (4.9)
 * both clear the 2-point lineup edge (SWAP_GAP_PTS), yet no claim fired: a hurt starter routed to the
 * value-stash path, which never compared this week's projections, and the brief printed "No claim ...
 * 3.8 over your best TE", a line that names a lineup fix and declines it.
 *
 * Rule locked here (one `waiverClaims` path, so the brief, /home, the league page and Coach agree):
 * a hurt starter whose covering player is projected SWAP_GAP_PTS or more under a healthy free agent
 * gets a this-week claim for the free agent with the best projection, and the player the add replaces
 * in the lineup (the cover) may be the drop, so the edge is never printed and declined.
 *
 * On the committed real-league capture (week 15, Sleeper projections replayed), from thomas798354's
 * seat, plus synthetic cases (IR vs Out, open roster spot, no hurt starter, under the edge).
 *
 *   npx tsx --tsconfig tsconfig.json evals/waiver-hurt-starter-projection.test.ts
 */
import { readFileSync } from "node:fs";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail !== undefined && !ok ? ` (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

type Seat = { seat: string; uid: string };
const THOMAS: Seat = { seat: "thomas798354", uid: "1265314664598736896" };

async function main() {
  const log = console.log;
  console.warn = () => {};
  console.error = () => {};
  // The Dec 15 week-15 cases this file names (incident #854: the live refresh moved past them).
  const snap = loadPlayoffWeekSnapshot();
  const own = { ...snap.user };
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { waiverClaims, SWAP_GAP_PTS } = await import("../src/lib/email/trade-desk/waivers").then(async (m) => ({
    ...m,
    SWAP_GAP_PTS: (await import("../src/lib/email/game-day/lineup")).SWAP_GAP_PTS,
  }));

  const brief = async (s: Seat | null) => {
    (snap as { user: typeof own }).user = s ? { user_id: s.uid, username: s.seat, display_name: s.seat } : own;
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      console.log = () => {};
      const { leagues } = await buildBriefLeagues({
        username: s?.seat ?? own.username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval",
        now: new Date("2026-12-15T15:00:00Z"), lastCalls: [],
      });
      return leagues;
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
      (snap as { user: typeof own }).user = own;
    }
  };

  console.log("\n1. 777. from thomas798354's seat: the hurt TE gets a this-week claim");
  const lg = (await brief(THOMAS)).find((l) => l.leagueName.trim().startsWith("777"));
  check("777. is in thomas798354's brief", !!lg);
  const te = (lg?.waivers ?? []).find((c) => c.position === "TE");
  check("a TE claim fires", !!te, (lg?.waivers ?? []).map((c) => `${c.position} ${c.add.name}`));
  check("the add is Chig Okonkwo, the free agent Sleeper projects highest (9.3)", te?.add.name === "Chig Okonkwo", te?.add.name);
  check("it is a lineup fix this week, not a stash", te?.reasonKind === "thin" && te?.startsThisWeek === true, [te?.reasonKind, te?.startsThisWeek]);
  check("the reason prints both projections: Okonkwo 9.3 over Spann-Ford 1.1", /Chig Okonkwo is expected to score 9\.3 points this week, 8\.2 over your best TE, Brevyn Spann-Ford \(1\.1\).*both are Sleeper's projections \(Chig Okonkwo 9\.3, Brevyn Spann-Ford 1\.1\)/.test(te?.reason ?? ""), te?.reason);
  check("the reason names the hurt TEs (Jake Ferguson and Darren Waller, the set starter)", /Jake Ferguson/.test(te?.reason ?? "") && /Darren Waller/.test(te?.reason ?? ""), te?.reason);
  const starters777 = new Set(snap.leagues.find((x: { league: { name: string } }) => String(x.league.name).trim().startsWith("777"))?.rosters.flatMap((r) => (r.owner_id === THOMAS.uid ? ((r.starters as string[] | undefined) ?? []) : [])) ?? []);
  check("the drop is no other starter this week (Spann-Ford, the cover Okonkwo benches, may go)", !!te && (te.drop == null || te.drop.name === "Brevyn Spann-Ford" || !starters777.has(te.drop.id)), te?.drop);
  // Spann-Ford sits on the bench in the lineup thomas798354 set (Darren Waller, Out, holds the TE spot and
  // Game Day replaces Waller), so the drop line words the spot by Sleeper's projection (reviewer on #812).
  check("Spann-Ford is not a set starter in this snapshot", !!te?.drop && !starters777.has(te.drop.id), [...starters777]);
  check("the drop line names him as a bench player Okonkwo passes by the engine's expected points", /Brevyn Spann-Ford \(2 value points\) is your lowest-value bench player, and Chig Okonkwo passes him at TE by the engine's expected points, so cutting him costs this week's lineup nothing\./.test(te?.dropWhy ?? ""), te?.dropWhy);
  check('the drop line parses in one read: "passes him", no "ahead of by", no league name mid-sentence', /passes him/.test(te?.dropWhy ?? "") && !/ahead of by/.test(te?.dropWhy ?? "") && !/777\. bench/.test(te?.dropWhy ?? ""), te?.dropWhy);
  check('the drop line never says "in your lineup" for a player who is not a set starter', !(te?.drop && !starters777.has(te.drop.id) && /in your lineup/.test(te?.dropWhy ?? "")), te?.dropWhy);
  console.log(`    claim: ${te?.reason} Drop: ${te?.drop?.name ?? "none"} (${te?.drop?.value ?? "-"}). ${te?.dropWhy ?? ""}`);
  const holds = (lg?.waiverHolds ?? []).map((h) => h.line);
  check('no "No claim ... over your best TE" line in 777.', !holds.some((l) => /No claim/.test(l) && /over your best TE/.test(l)), holds);

  console.log("\n1b. Game Day on the Saturday send clock names the same free agent for the same hole");
  {
    (snap as { user: typeof own }).user = { user_id: THOMAS.uid, username: THOMAS.seat, display_name: THOMAS.seat };
    const restore = installSnapshotFetch(snap, { sleeperWeeks: true });
    try {
      const { parseNflSchedule } = await import("../src/lib/email/game-day/schedule");
      const { loadLineupPanel } = await import("../src/lib/email/game-day/load");
      const schedule = parseNflSchedule(readFileSync("evals/fixtures/real-leagues/nflverse-games-2026.csv", "utf8"), ns.season, ns.week);
      const now = new Date(snap.captured_at);
      while (now.getUTCDay() !== 6) now.setUTCDate(now.getUTCDate() + 1);
      now.setUTCHours(16, 0, 0, 0);
      console.log = () => {};
      const res = await loadLineupPanel({ username: THOMAS.seat, season: ns.season, week: ns.week, now, schedule, logTag: "eval" });
      console.log = log;
      const gd = "panel" in res ? res.panel.leagues.find((l) => l.leagueName.trim().startsWith("777")) : undefined;
      const fix = gd?.fixes?.find((f) => f.slot === "TE");
      check("Game Day's TE fix names Chig Okonkwo, the brief's claim", fix?.freeAgent?.name === "Chig Okonkwo" && fix?.freeAgent?.name === te?.add.name, fix?.freeAgent?.name);
    } finally {
      console.log = log;
      (restore as unknown as (() => void) | undefined)?.();
      (snap as { user: typeof own }).user = own;
    }
  }

  console.log("\n2. izzydabomb's own leagues: no hurt-starter stash prints an edge it declines");
  for (const l of await brief(null)) {
    for (const h of l.waiverHolds ?? []) {
      const m = h.line.match(/is expected to score [\d.]+ points this week, ([\d.]+) over your (?:\d+\w\w-)?best \w+,/);
      const declined = !!m && Number(m[1]) >= SWAP_GAP_PTS ;
      check(`${l.leagueName.trim()}: no hold names a ${SWAP_GAP_PTS}-point lineup edge and declines it`, !declined, h.line);
    }
  }

  console.log("\n3. Synthetic: hurt starter, full bench of this week's starters, and under the edge");
  const F = (id: string, name: string, position: "TE" | "WR", injury: string | null = null) => ({ id, name, position, team: "AAA", injury, status: "Active" });
  const facts = new Map(
    [F("t1", "Hurt TE", "TE", "IR"), F("t2", "Cover TE", "TE"), F("w1", "WR One", "WR"), F("w2", "WR Two", "WR"), F("w3", "WR Bench", "WR"), F("fa", "Free TE", "TE")].map((f) => [f.id, f]),
  );
  // hurt: "ir" (TE1 on IR), "out" (TE1 Out, off IR), or "none" (no TE1 on the roster: the cover is the starter).
  const run = (o: { faPts: number; wrNeed: number; spots?: number | null; hurt?: "ir" | "out" | "none"; coverTaxi?: boolean }) => {
    const out: string[] = [];
    const hurt = o.hurt ?? "ir";
    const pts: Record<string, number> = { t1: 0, t2: 1, w1: 15, w2: 12, w3: 8, fa: o.faPts };
    const ids = [...(hurt === "none" ? [] : ["t1"]), "t2", "w1", "w2", "w3"];
    const claims = waiverClaims({
      leagueId: "L", leagueName: "Lg", settings: {}, myPlayerIds: ids, reserveIds: hurt === "ir" ? ["t1"] : [], taxiIds: o.coverTaxi ? ["t2"] : [],
      starterReqs: { TE: 1, WR: o.wrNeed }, startable: { TE: 1, WR: o.wrNeed }, available: [facts.get("fa")!],
      facts: (id) => facts.get(id), valueOf: (id) => ({ t1: 40, t2: 6, w1: 50, w2: 30, w3: 10, fa: 8 })[id],
      projectedOf: (id) => ({ of: 2, weeks: (pts[id] ?? 0) > 0 ? 2 : 0, perWeek: pts[id] ?? 0, next: pts[id] ?? 0 }),
      onHold: (h) => out.push(h.line),
      lineupIds: ["t2", "w1", "w2", ...(o.wrNeed > 2 ? ["w3"] : [])],
      rosterSpots: o.spots ?? null,
    });
    return { claims, holds: out };
  };
  const names = (r: ReturnType<typeof run>) => r.claims.map((c) => `+${c.add.name} -${c.drop?.name ?? "none"} ${c.reasonKind}`);
  const fix = run({ faPts: 9, wrNeed: 2 });
  check("TE1 on IR, covered by a 1-point player, free agent at 9: a lineup claim", fix.claims.length === 1 && fix.claims[0].add.name === "Free TE" && fix.claims[0].reasonKind === "thin" && fix.claims[0].startsThisWeek === true, names(fix));
  check("its drop is the cover the add replaces (lowest value), never a WR in this week's lineup", fix.claims[0]?.drop?.name === "Cover TE", names(fix));
  check('a cover the user set to start reads "replaces in your lineup"', /Cover TE \(6 value points\) is the player Free TE replaces in your lineup/.test(fix.claims[0]?.dropWhy ?? ""), fix.claims[0]?.dropWhy);
  {
    // Same roster, but the user left the cover on the bench (the hurt TE still holds the spot, as in 777.).
    const benchCover = waiverClaims({
      leagueId: "L", leagueName: "Lg", settings: {}, myPlayerIds: ["t1", "t2", "w1", "w2", "w3"], reserveIds: [], taxiIds: [],
      starterReqs: { TE: 1, WR: 2 }, startable: { TE: 1, WR: 2 }, available: [facts.get("fa")!],
      facts: (id) => (id === "t1" ? { ...facts.get("t1")!, injury: "Out" } : facts.get(id)), valueOf: (id) => ({ t1: 40, t2: 6, w1: 50, w2: 30, w3: 10, fa: 8 })[id],
      projectedOf: (id) => { const pts = ({ t1: 0, t2: 1, w1: 15, w2: 12, w3: 8, fa: 9 } as Record<string, number>)[id] ?? 0; return { of: 2, weeks: pts > 0 ? 2 : 0, perWeek: pts, next: pts }; },
      lineupIds: ["t1", "w1", "w2"],
    });
    const why = benchCover[0]?.dropWhy ?? "";
    check('a benched cover never reads "in your lineup"; it reads as a bench player by the engine\'s expected points', benchCover[0]?.drop?.name === "Cover TE" && !/in your lineup/.test(why) && /is your lowest-value bench player, and Free TE passes him at TE/.test(why) && !/ahead of by/.test(why) && /by the engine's expected points/.test(why), why);
  }
  const full = run({ faPts: 9, wrNeed: 3 });
  check("every WR starts this week: still a claim, and the drop is the benched cover", full.claims.length === 1 && full.claims[0].drop?.name === "Cover TE", names(full));
  const out = run({ faPts: 9, wrNeed: 3, hurt: "out" });
  check("TE1 Out but off IR: he is never the drop for the claim that covers his slot", out.claims.length === 1 && out.claims[0].drop?.name !== "Hurt TE", names(out));
  const healthyCover = run({ faPts: 9, wrNeed: 2, hurt: "none" });
  check("no hurt starter: unchanged, a projection claim with the same reason wording", healthyCover.claims.length === 1 && /^Free TE is expected to score 9\.0 points this week, 8\.0 over your best TE/.test(healthyCover.claims[0].reason), [names(healthyCover), healthyCover.claims[0]?.reason]);
  const under = run({ faPts: 2.5, wrNeed: 2 });
  check("free agent under the edge: no lineup claim (the value-stash rules decide)", !under.claims.some((c) => c.startsThisWeek), names(under));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error = (...a: unknown[]) => process.stderr.write(a.join(" ") + "\n");
  console.error(err);
  process.exit(1);
});
