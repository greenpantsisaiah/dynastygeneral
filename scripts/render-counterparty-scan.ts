/**
 * Render the Coach counterparty scan (opponents[i].record / injured_now)
 * for one named opponent from the committed real-league snapshot.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/render-counterparty-scan.ts \
 *     <sleeper_username> "<league name prefix>" <opponent display_name>
 *
 * Uses the same canonical helpers the Coach route calls
 * (src/lib/coach/counterparty-scan.ts). Values are raw FantasyCalc dynasty
 * values for the league's format (the snapshot's per-format capture), not
 * the route's 0-100 normalization; the ordering is identical.
 */

import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import {
  counterpartyRecord,
  injuredNow,
  normalizeInjuryStatus,
  standingsRanks,
  type CounterpartyPlayer,
} from "../src/lib/coach/counterparty-scan";
import { isRosterOwnedBy } from "../src/lib/sleeper/roster-identity";

type FcEntry = {
  player: { sleeperId?: string | null };
  value: number;
  overallRank: number;
  positionRank: number;
};

function main() {
  const [username, leaguePrefix, opponentName] = process.argv.slice(2);
  if (!username || !leaguePrefix || !opponentName) {
    console.error('usage: render-counterparty-scan.ts <username> "<league prefix>" <opponent>');
    process.exit(2);
  }
  const snap = loadRealLeagueSnapshot(username);
  const entry = snap.leagues.find((l) => String(l.league.name).startsWith(leaguePrefix));
  if (!entry) throw new Error(`No league starting with "${leaguePrefix}" in the ${username} snapshot`);

  const positions = (entry.league.roster_positions as string[]) ?? [];
  const numQbs = positions.includes("SUPER_FLEX") || positions.filter((p) => p === "QB").length > 1 ? 2 : 1;
  const rec = Number((entry.league.scoring_settings as Record<string, number>)?.rec ?? 1);
  const fc = (snap.fantasycalc[`${numQbs}:${rec}`] ?? []) as FcEntry[];
  const valueBySleeper = new Map<string, FcEntry>();
  for (const e of fc) if (e.player.sleeperId) valueBySleeper.set(String(e.player.sleeperId), e);

  const user = entry.users.find(
    (u) => String(u.display_name).toLowerCase() === opponentName.toLowerCase(),
  );
  if (!user) throw new Error(`No manager "${opponentName}" in ${entry.league.name}`);
  const teamName = (user.metadata as Record<string, unknown> | null)?.team_name ?? null;

  const rows = entry.rosters.map((r) => {
    const s = (r.settings ?? {}) as Record<string, number>;
    return { roster_id: Number(r.roster_id), wins: s.wins ?? 0, losses: s.losses ?? 0, ties: s.ties ?? 0 };
  });
  const ranks = standingsRanks(rows);
  const roster = entry.rosters.find((r) =>
    isRosterOwnedBy(r as Parameters<typeof isRosterOwnedBy>[0], String(user.user_id)),
  );
  if (!roster) throw new Error(`No roster for ${opponentName}`);

  const named: CounterpartyPlayer[] = ((roster.players as string[] | null) ?? [])
    .map((pid) => {
      const p = snap.players[pid] ?? {};
      const v = valueBySleeper.get(pid);
      return {
        name: String(p.full_name ?? pid),
        pos: (p.position as string) ?? null,
        team: (p.team as string) ?? null,
        age: typeof p.age === "number" ? p.age : null,
        value: v ? v.value : null,
        position_rank: v ? v.positionRank : null,
        overall_rank: v ? v.overallRank : null,
        injury_status: normalizeInjuryStatus(p.injury_status as string | null | undefined),
      };
    })
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  const row = rows.find((r) => r.roster_id === Number(roster.roster_id))!;
  const out = {
    league: entry.league.name,
    captured_at: snap.captured_at,
    owner: opponentName,
    team_name: teamName,
    record: counterpartyRecord(row, ranks, rows.length),
    injured_now: injuredNow(named).map((p) => ({
      name: p.name,
      pos: p.pos,
      age: p.age,
      value: p.value,
      injury_status: p.injury_status,
    })),
    other_injury_tags: named
      .filter((p) => p.injury_status && !injuredNow([p]).length)
      .map((p) => `${p.name} (${p.pos}, ${p.injury_status}, value ${p.value ?? "n/a"})`),
    top_of_roster: named.slice(0, 8).map((p) => `${p.name} ${p.pos} ${p.value ?? "n/a"}${p.injury_status ? ` [${p.injury_status}]` : ""}`),
  };
  console.log(JSON.stringify(out, null, 2));
}

main();
