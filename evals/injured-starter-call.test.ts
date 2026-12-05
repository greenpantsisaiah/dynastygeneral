/**
 * Injured-starter call (Isaiah, 2026-12-05, Dynasty Disasters week 13):
 * "Start LeQuint Allen Jr. for Tank Bigsby", but Sleeper showed Bigsby with a
 * projection, so he did not trust it. Live facts that morning: Bigsby on IR
 * (abdomen), 21-day window open, listed doubtful and expected to stay on IR;
 * Sleeper (RotoWire) still projected him for 2.43 PPR. The call is right; what
 * was missing was the reason beside it, and the fill was ranked by roster-season
 * points only (a back with no scored games on this roster sank to last).
 *
 *   npx tsx --tsconfig tsconfig.json evals/injured-starter-call.test.ts
 *
 * Runs on the committed real-league snapshot (captured 2026-12-04, Bigsby IR)
 * with the week-13 projections Sleeper served on 2026-12-05.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { parseNflSchedule } from "../src/lib/email/game-day/schedule";
import { buildLeagueLineup, type LeagueLineup } from "../src/lib/email/game-day/lineup";
import { agreeLine, lineupMoves, lineupVerdict, panelHeadline, strategistRead } from "../src/lib/email/game-day/panel";
import { composeGameDayEmail } from "../src/lib/email/game-day/email";
import { statusRecital } from "../src/lib/voice/tagline-rules";
import { weekProjectionReader } from "../src/lib/players/recent-production";
import type { SleeperMatchup, SleeperPlayer } from "../src/lib/sleeper/schemas";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `: ${detail}` : ""}`);
}

const BIGSBY = "9225";
const LEQUINT = "12544";
const HENRY = "13418";
const WASHINGTON = "13305";

// Sleeper week-13 PPR projections, 2026-12-05 (api.sleeper.com/projections/nfl/player/{id}). Washington: no entry.
// Padded past MIN_PROJECTED_ENTRIES the way a real week is (every rostered player is listed).
function week13(over: Record<string, number> = {}): Map<string, number> {
  const m = new Map<string, number>([[BIGSBY, 2.43], [LEQUINT, 1.61], [HENRY, 0.5], ["12485", 3.3], ["11597", 2.94], ["12503", 2.13]]);
  for (let i = 0; i < 300; i++) m.set(`pad-${i}`, 1);
  for (const [k, v] of Object.entries(over)) m.set(k, v);
  return m;
}

const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
const entry = snap.leagues.find((l) => l.league.name.trim() === "Dynasty Disasters")!;
const sched13 = parseNflSchedule(readFileSync(join(process.cwd(), "evals/fixtures/real-leagues/nflverse-games-2026.csv"), "utf8"), "2026", 13);
const players = new Map<string, SleeperPlayer>(Object.entries(snap.players) as unknown as Array<[string, SleeperPlayer]>);
const mbw: Record<number, SleeperMatchup[]> = {};
for (const [k, v] of Object.entries(entry.matchups)) mbw[Number(k)] = v as unknown as SleeperMatchup[];
const now = new Date("2026-12-05T16:00:00Z");

const run = (projected: Map<string, number> | null, pl = players) =>
  buildLeagueLineup({
    input: { league: entry.league as never, rosters: entry.rosters as never, users: entry.users as never, matchupsByWeek: mbw },
    sleeperUserId: snap.user.user_id, week: 13, schedule: sched13, players: pl, now,
    playoffWeekStart: 15, playoffTeams: 6, medianGame: false, seed: 7,
    projectedThisWeek: projected ? weekProjectionReader(projected) : null,
  }) as LeagueLineup;

console.log("Dynasty Disasters, week 13: Tank Bigsby on IR");
check("snapshot still has Bigsby on IR in the lineup", (players.get(BIGSBY) as { injury_status?: string })?.injury_status === "IR");
const l = run(week13());
const fix = l.fixes.find((f) => f.starter?.id === BIGSBY);
check("Bigsby comes out: a player on IR cannot play until activated", fix?.kind === "cant_play", JSON.stringify(fix?.kind));
check("the fill is the bench RB Sleeper projects highest (LeQuint Allen Jr., 1.6)", fix?.replacement?.id === LEQUINT, fix?.replacement?.name);
check("the fill carries this week's projection", fix?.replacement?.projected === 1.61, String(fix?.replacement?.projected));

const verdict = lineupVerdict(l);
check("the league line gives the reason beside the call", /start LeQuint Allen Jr\. for Tank Bigsby by [^.]+ CT \(he is on IR\)/.test(verdict), verdict);
check("the order box gives the reason beside the call", /Tank Bigsby in Dynasty Disasters by [^.]+ CT \(he is on IR\)/.test(agreeLine([l])), agreeLine([l]));
const strat = strategistRead([l]).lines.join(" ");
check("the Strategist explains Sleeper's projection for an IR player", strat.includes("Sleeper still projects him for 2.4, but he cannot play until PHI takes him off IR."), strat);
check("the Strategist prints the fill's projection, not his 1.1 a game", strat.includes("LeQuint Allen Jr. (projected 1.6 this week)"), strat);
const head = panelHeadline({ week: 13, leagues: [l], skipped: [] });
check("the headline names the move without the reason (it stays 3 lines)", /start (LeQuint )?Allen Jr\. for (Tank )?Bigsby/.test(head) && !head.includes("(he is"), head);
const em = composeGameDayEmail({ ownerName: "izzy", appUrl: "https://dynastygeneral.app", username: "izzydabomb", panel: { week: 13, leagues: [l], skipped: [] }, unsubscribeUrl: "https://x/u", mailingAddress: "1 Main St", sendDate: now, userNames: ["Dynasty Disasters"] });
check("no status roll call anywhere in the email", !statusRecital(em.text), statusRecital(em.text) ?? "");
check("/home row stays short (no reason in the row form)", lineupMoves(l, { row: true }).every((m) => !m.includes("(he is")));

console.log("projection ranks the fill (fails on season-rate-only ranking)");
// A bench RB with no scored game on this roster but projected 9.0 beats LeQuint's 1.1 a game.
const l2 = run(week13({ [HENRY]: 9 }));
const fix2 = l2.fixes.find((f) => f.starter?.id === BIGSBY);
check("Robert Henry Jr. projected 9.0 is the fill over LeQuint Allen Jr.", fix2?.replacement?.id === HENRY, fix2?.replacement?.name);

console.log("projections unknown: season rate decides, as before");
const l3 = run(null);
const fix3 = l3.fixes.find((f) => f.starter?.id === BIGSBY);
check("no projections: still a fill, and no projection text", !!fix3?.replacement && !strategistRead([l3]).lines.join(" ").includes("projected"));
check("an empty projections week is unknown, not zero", weekProjectionReader(new Map()) === null);
check(`a missing player in a loaded week projects 0 (Mike Washington Jr.)`, weekProjectionReader(week13())!(WASHINGTON) === 0);

console.log("activated: Sleeper flips the status, and the call goes away");
const activated = new Map(players);
activated.set(BIGSBY, { ...(players.get(BIGSBY) as object), injury_status: null, status: "Active" } as unknown as SleeperPlayer);
const l4 = run(week13(), activated);
check("Bigsby activated: no swap for him", !l4.fixes.some((f) => f.starter?.id === BIGSBY), JSON.stringify(l4.fixes.map((f) => f.starter?.name)));

console.log(failed ? `\n${failed} failed` : "\nall injured-starter checks passed");
process.exit(failed ? 1 : 0);
