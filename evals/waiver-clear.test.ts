/**
 * A player dropped inside waiver_clear_days is still on waivers after the weekly run (#849).
 *
 *   npx tsx --tsconfig tsconfig.json evals/waiver-clear.test.ts
 *
 * Why: after a league's waiver run the claim card read "Free agent: add now, before PIT kicks
 * off" for every claim, but a player dropped in the last `waiver_clear_days` (2 days in most of
 * izzydabomb's leagues) cannot be added until he clears, and a claim on him processes after his
 * game if he clears late. Real-league snapshot replay with one drop injected into the league's
 * transactions for the brief's claim add.
 */
import { loadOr39Snapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { onWaiversMap, waiverClearDays, clearDayLabel } from "../src/lib/sleeper/waiver-clear";
import { claimTiming, claimActionChip, type WaiverClaim } from "../src/lib/email/trade-desk/waivers";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const H = 3_600_000;
const tx = (id: string, created: number, kind: "drops" | "adds", status = "complete") => ({ transaction_id: `${id}-${created}`, type: "free_agent", status, roster_ids: [1], [kind]: { [id]: 1 }, created });

async function main() {
  console.log("1. The canonical");
  const now = new Date("2026-12-23T18:00:00Z");
  check("clear days read from settings", waiverClearDays({ waiver_clear_days: 2 }) === 2 && waiverClearDays({}) === null && waiverClearDays({ waiver_clear_days: 0 }) === null);
  const m = onWaiversMap({ transactions: [tx("a", now.getTime() - 24 * H, "drops"), tx("b", now.getTime() - 72 * H, "drops"), tx("c", now.getTime() - 10 * H, "drops"), tx("c", now.getTime() - 5 * H, "adds"), tx("d", now.getTime() - 1 * H, "drops", "failed")] as never, clearDays: 2, now });
  check("a drop 1 day ago is on waivers one more day", m.has("a") && Date.parse(m.get("a")!.at) === now.getTime() + 24 * H, JSON.stringify(m.get("a")));
  check("a drop 3 days ago has cleared", !m.has("b"));
  check("a player added back after his drop is not on waivers", !m.has("c"));
  check("a failed transaction is ignored", !m.has("d"));
  check("the label is a Central day, no clock time", m.get("a")?.label === clearDayLabel(new Date(now.getTime() + 24 * H)) && /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}$/.test(m.get("a")!.label), m.get("a")?.label);

  console.log("\n2. Timing and the chip");
  const base = { waiverDay: 2, runsLabel: "Waivers run Wed", faab: false, addNow: false, add: { id: "a", name: "Add Guy", team: "PIT", value: 10 } } as unknown as WaiverClaim;
  const afterRun = new Date("2026-12-24T18:00:00Z"); // Thu, after Wednesday's run
  const plain = claimTiming(base, afterRun);
  check("without a drop the run turns the claim into an add now", plain.addNow === true);
  const held = claimTiming({ ...base, onWaiversUntil: { at: "2026-12-25T13:00:00Z", label: "Fri Dec 25" } }, afterRun);
  check("dropped inside the clear period: still a claim after the run", held.addNow === false, String(held.addNow));
  check("the chip says when he clears", claimActionChip(held) === "On waivers until Fri Dec 25: claim him", claimActionChip(held) ?? "");
  const late = { ...held, addKickoff: { at: "2026-12-24T23:15:00Z", label: "Thu 5:15 PM CT" } };
  const lateStash = { ...late, add: { ...late.add, stash: true } };
  check("clears after his game: a rising player is claimed as a stash, and the chip says so with a verb", claimActionChip(lateStash) === "On waivers until Fri Dec 25, after his game: claim him as a stash", claimActionChip(lateStash) ?? "");
  check("clears after his game: a veteran is claimed for bench depth, never as a stash (#983)", claimActionChip(late) === "On waivers until Fri Dec 25, after his game: claim him for bench depth", claimActionChip(late) ?? "");
  check("FAAB keeps the clear day (never only 'Bid: your call')", claimActionChip({ ...held, faab: true }) === "On waivers until Fri Dec 25: bid on him", claimActionChip({ ...held, faab: true }) ?? "");
  check("FAAB late stash: bid verb with the clear day", claimActionChip({ ...lateStash, faab: true }) === "On waivers until Fri Dec 25, after his game: bid on him as a stash", claimActionChip({ ...lateStash, faab: true }) ?? "");
  check("once he has cleared, the claim is an add again", claimTiming({ ...base, onWaiversUntil: { at: "2026-12-24T13:00:00Z", label: "Thu Dec 24" } }, afterRun).addNow === true);

  console.log("\n3. The brief on the real-league snapshot");
  const snap = loadOr39Snapshot();
  const ns = snap.nfl_state as { season: string; week: number; season_type: string };
  const at = new Date(snap.captured_at);
  const log = console.log;
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const run = async (s: typeof snap) => {
    const restore = installSnapshotFetch(s, { sleeperWeeks: true });
    console.log = () => {};
    console.info = () => {};
    console.warn = () => {};
    try {
      return (await buildBriefLeagues({ username: "izzydabomb", season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "eval", now: at, lastCalls: [] })).leagues;
    } finally {
      console.log = log;
      restore();
    }
  };
  const before = await run(snap);
  const claim = before.flatMap((l) => l.waivers ?? []).find((c) => waiverClearDays(snap.leagues.find((e) => e.league.league_id === c.leagueId)?.league.settings as Record<string, unknown>));
  check("the snapshot has a claim in a league with a clear period", !!claim, before.flatMap((l) => (l.waivers ?? []).map((c) => c.add.name)).join(", "));
  if (!claim) return finish();
  check("no injected drop: no claim reads on waivers", before.every((l) => (l.waivers ?? []).every((c) => !c.onWaiversUntil)));
  const dropped = JSON.parse(JSON.stringify(snap)) as typeof snap;
  const entry = dropped.leagues.find((e) => e.league.league_id === claim.leagueId)! as unknown as { transactions: Record<string, unknown[]> };
  const kickoff = claim.addKickoff ? Date.parse(claim.addKickoff.at) : null;
  // Dropped one hour before the capture: he is on waivers for the league's clear period past it.
  entry.transactions = { [String(ns.week)]: [tx(claim.add.id, at.getTime() - H, "drops")], [String(ns.week - 1)]: [] };
  const after = await run(dropped);
  const lg = after.find((l) => l.leagueId === claim.leagueId);
  const same = (lg?.waivers ?? []).find((c) => c.add.id === claim.add.id);
  const days = waiverClearDays(snap.leagues.find((e) => e.league.league_id === claim.leagueId)!.league.settings as Record<string, unknown>)!;
  const clearsAt = at.getTime() - H + days * 24 * H;
  const lineupClaim = claim.reasonKind === "empty_slot" || (claim.reasonKind === "thin" && claim.startsThisWeek === true);
  if (kickoff != null && clearsAt > kickoff && lineupClaim) {
    check(`${claim.leagueName}: ${claim.add.name} clears after his game, so no lineup claim names him`, !same, same ? claimActionChip(same) ?? "kept" : "");
  } else {
    check(`${claim.leagueName}: the claim on ${claim.add.name} carries the clear day`, !!same?.onWaiversUntil, JSON.stringify(same?.onWaiversUntil));
    if (same) check(`${claim.leagueName}: after the run it is still a claim, never "add now"`, claimTiming(same, new Date(clearsAt - H)).addNow !== true);
  }
  check("other leagues' claims are unchanged", after.filter((l) => l.leagueId !== claim.leagueId).map((l) => (l.waivers ?? []).map((c) => c.add.id).join(",")).join("|") === before.filter((l) => l.leagueId !== claim.leagueId).map((l) => (l.waivers ?? []).map((c) => c.add.id).join(",")).join("|"));

  console.log("\n4. A lineup claim whose add clears after his game (real-league snapshot, the TE room emptied)");
  // The capture's claims are all stashes, so empty one of the reader's starting spots in a league still in
  // the title race: the brief then fills it with a free agent. That add dropped inside the clear period,
  // clearing after his game, must not be the claim: the brief names the next free agent or holds.
  const clearOf = (id: string) => waiverClearDays(snap.leagues.find((e) => e.league.league_id === id)?.league.settings as Record<string, unknown>) ?? 0;
  let replayed = false;
  for (const target of ["Imaginary Football", "777.", "Europa", "12 Man."]) {
    if (replayed) break;
    const s1 = JSON.parse(JSON.stringify(snap)) as typeof snap;
    const e1 = s1.leagues.find((e) => e.league.name.trim() === target);
    if (!e1) continue;
    const mine = (e1.rosters as { owner_id: string | null; co_owners?: string[] | null; starters?: string[]; players?: string[] }[]).find((r) => r.owner_id === s1.user.user_id || (r.co_owners ?? []).includes(s1.user.user_id));
    if (!mine?.starters?.length || !mine.players) continue;
    // Cut every TE from the reader's roster: the TE spot is then empty and the brief fills it from waivers.
    const pos = (id: string) => ((s1 as unknown as { players: Record<string, { position?: string }> }).players[id]?.position ?? "");
    const tes = new Set(mine.players.filter((id) => pos(id) === "TE"));
    if (!tes.size) continue;
    mine.players = mine.players.filter((id) => !tes.has(id));
    mine.starters = mine.starters.map((id) => (tes.has(id) ? "0" : id));
    const b1 = await run(s1);
    const lc = (b1.find((l) => l.leagueName.trim() === target)?.waivers ?? []).find((c) => c.reasonKind === "empty_slot" && c.addKickoff && Date.parse(c.addKickoff.at) - clearOf(c.leagueId) * 24 * H + H < at.getTime());
    if (!lc) continue;
    replayed = true;
    const s2 = JSON.parse(JSON.stringify(s1)) as typeof s1;
    const e2 = s2.leagues.find((e) => e.league.league_id === lc.leagueId)! as unknown as { transactions: Record<string, unknown[]> };
    const dropAt = Date.parse(lc.addKickoff!.at) - clearOf(lc.leagueId) * 24 * H + H;
    e2.transactions = { [String(ns.week)]: [tx(lc.add.id, dropAt, "drops")] };
    const l2 = (await run(s2)).find((l) => l.leagueId === lc.leagueId);
    check(`${target}: ${lc.add.name} fills the emptied TE spot before the drop is read`, lc.reasonKind === "empty_slot");
    check(`${target}: ${lc.add.name} clears after his game, so no claim names him`, !(l2?.waivers ?? []).some((c) => c.add.id === lc.add.id), (l2?.waivers ?? []).map((c) => c.add.name).join(", "));
    check(`${target}: the empty spot still gets another free agent or a checked hold`, (l2?.waivers ?? []).some((c) => c.reasonKind === "empty_slot") || (l2?.waiverHolds?.length ?? 0) > 0, (l2?.waivers ?? []).map((c) => `${c.add.name} ${c.reasonKind}`).join(", "));
    // Two late drops at the emptied position (design-qa on #956): the replacement clears after his game too, so
    // the brief re-runs until no lineup claim names a late-clearing player.
    const r2 = (l2?.waivers ?? []).find((c) => c.reasonKind === "empty_slot" && c.addKickoff);
    if (r2) {
      const s3 = JSON.parse(JSON.stringify(s1)) as typeof s1;
      const e3 = s3.leagues.find((e) => e.league.league_id === lc.leagueId)! as unknown as { transactions: Record<string, unknown[]> };
      const lateDrop = (k: { at: string }) => Date.parse(k.at) - clearOf(lc.leagueId) * 24 * H + H;
      e3.transactions = { [String(ns.week)]: [tx(lc.add.id, dropAt, "drops"), tx(r2.add.id, lateDrop(r2.addKickoff!), "drops")] };
      const l3 = (await run(s3)).find((l) => l.leagueId === lc.leagueId);
      const isLate = (c: WaiverClaim) => !!c.onWaiversUntil && !!c.addKickoff && Date.parse(c.onWaiversUntil.at) > Date.parse(c.addKickoff.at);
      const lineup = (c: WaiverClaim) => c.reasonKind === "empty_slot" || (c.reasonKind === "thin" && c.startsThisWeek === true);
      check(`${target}: with ${lc.add.name} and ${r2.add.name} both late, neither is named`, !(l3?.waivers ?? []).some((c) => c.add.id === lc.add.id || c.add.id === r2.add.id), (l3?.waivers ?? []).map((c) => c.add.name).join(", "));
      check(`${target}: no lineup claim clears after his game`, !(l3?.waivers ?? []).some((c) => lineup(c) && isLate(c)), (l3?.waivers ?? []).map((c) => `${c.add.name} ${c.reasonKind}`).join(", "));
    } else check(`${target}: a replacement lineup claim exists to test two late drops`, false, (l2?.waivers ?? []).map((c) => `${c.add.name} ${c.reasonKind}`).join(", "));
  }
  check("a league in the snapshot replays the late lineup case", replayed);
  finish();
}
function finish() {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  process.stderr.write(String(e instanceof Error ? e.stack : e) + "\n");
  process.exit(1);
});
