/**
 * Stats steward characterization check: sample team labels across the real
 * leagues and print each beside the roster facts, for a separate judge to rate
 * sensible and specific (.claude/agents/stats-steward.md, weekly step 6).
 *
 *   npx tsx scripts/stats-steward-labels.ts [--snapshot <capture.json>] [--n 30] [--seed 20261222]
 *
 * Labels come from loadLeagueScout, the reader behind /my-league: the plan, the
 * build line and the angles. Offline, read-only. The sample is seeded and
 * spread evenly over the leagues.
 */

import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot, type RealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { planName } from "@/lib/strategy/posture/plan";
import { installSnapshotFetch } from "./lib/snapshot-replay";

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};

async function main() {
  const file = opt("--snapshot", "");
  const snap = file ? (JSON.parse(readFileSync(file, "utf8")) as RealLeagueSnapshot) : loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const { loadLeagueScout } = await import("@/lib/scout/league-scout");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  let s = Number(opt("--seed", "20261222"));
  const rand = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const byLeague: string[][] = [];
  for (const L of snap.leagues) {
    const r = await loadLeagueScout({ username: snap.user.username, leagueId: L.league.league_id, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, seasonStartDate: ns.season_start_date ?? null, now: new Date(snap.captured_at) });
    if (!r.ok || !r.scout) {
      console.error(`[stats-steward-labels] ${L.league.name}: no scout`);
      continue;
    }
    const scout = r.scout;
    const cards = scout.teams.map((t) => {
      const raw = L.rosters.find((x) => x.roster_id === t.rosterId) as { players?: string[]; settings?: Record<string, number> };
      const set = raw.settings ?? {};
      const players = (raw.players ?? [])
        .map((id) => snap.players[id] as { full_name?: string; position?: string; age?: number; injury_status?: string | null } | undefined)
        .filter((p) => p?.full_name && ["QB", "RB", "WR", "TE"].includes(p.position ?? ""));
      const roster = ["QB", "RB", "WR", "TE"].map((pos) => `${pos}: ${players.filter((p) => p!.position === pos).map((p) => `${p!.full_name} ${p!.age ?? "?"}${p!.injury_status ? ` (${p!.injury_status})` : ""}`).join(", ")}`);
      const b = t.build;
      return [
        `### ${scout.leagueName} (${scout.kind}, ${scout.totalTeams} teams), roster ${t.rosterId}${t.isMe ? ", the reader's own team" : ""}`,
        `FACT trades: ${scout.trade.open ? "open now" : `closed (${scout.trade.reason})${scout.trade.reopens ? `, reopen about ${scout.trade.reopens}; the page says the moves are for then` : ""}`}`,
        `LABEL plan: ${t.plan ? planName(t.plan) : "none (no multi-year plan in this format)"}`,
        `LABEL build: ${b?.nameLine ?? "none"}`,
        ...(t.planMeans ? [`LABEL what it means: ${t.planMeans}`] : []),
        ...(t.planSeason ? [`LABEL season note: ${t.planSeason}`] : []),
        ...t.angles.map((a) => `LABEL angle: ${a.text}`),
        `FACT record ${set.wins ?? 0}-${set.losses ?? 0}, roster value rank ${t.valueRank} of ${scout.totalTeams}`,
        ...(b ? [`FACT value-weighted age ${b.age.toFixed(1)}, top-3 share ${(b.topShare * 100).toFixed(0)}% of top 15; rooms ${Object.entries(b.rooms).map(([p, x]) => `${p} ${x.rank} of ${scout.totalTeams}`).join(", ")}`, `FACT most valuable: ${b.top.map((p) => `${p.name} ${p.position} ${p.age}`).join(", ")}`] : []),
        ...roster.map((x) => `FACT ${x}`),
      ].join("\n");
    });
    byLeague.push(cards.map((c) => ({ c, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.c));
  }
  const n = Number(opt("--n", "30"));
  const picked: string[] = [];
  for (let i = 0; picked.length < n && byLeague.some((l) => l[i]); i++) for (const l of byLeague) if (l[i] && picked.length < n) picked.push(l[i]);
  picked.forEach((c, i) => console.log(`${c.replace("###", `### ${i + 1}.`)}\n`));
}
main().then(() => process.exit(0), (e) => {
  console.error("[stats-steward-labels]", e instanceof Error ? `${e.message}\n${e.stack}` : e);
  process.exit(1);
});
