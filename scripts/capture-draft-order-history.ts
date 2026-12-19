/**
 * Capture the prior-season data the draft-order detector reads
 * (src/lib/players/draft-order-rule.ts, evals/draft-order-rule.test.ts).
 *
 *   npx tsx scripts/capture-draft-order-history.ts <sleeper_username> [more]
 *
 * Run after scripts/capture-real-leagues.ts (the weekly capture-snapshot
 * workflow does). For every league in the user's committed snapshot that
 * has a previous_league_id it walks back up to 3 seasons and stores, per
 * league on the chain: the league row, rosters (with settings.ppts), the
 * drafts, and the winners and losers brackets. Writes
 * evals/fixtures/real-leagues/draft-order-history/<username>.json.
 * Public Sleeper fields only, same privacy rule as the main snapshot.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SLEEPER = "https://api.sleeper.app/v1";
const BASE = join(process.cwd(), "evals/fixtures/real-leagues");
const MAX_STEPS = 3;

type Json = Record<string, unknown>;

async function get<T>(url: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "user-agent": "dynastygeneral-snapshot" } });
    if (res.ok) return (await res.json()) as T;
    if (attempt >= 3) throw new Error(`${res.status} ${url}`);
    await new Promise((r) => setTimeout(r, 500 * attempt));
  }
}

/** Rosters without player lists: the detector reads owners and settings only. */
function slimRoster(r: Json): Json {
  return { roster_id: r.roster_id, owner_id: r.owner_id ?? null, co_owners: r.co_owners ?? null, settings: r.settings ?? {} };
}

async function step(leagueId: string): Promise<Json> {
  const [league, rosters, drafts, winners, losers] = await Promise.all([
    get<Json>(`${SLEEPER}/league/${leagueId}`),
    get<Json[]>(`${SLEEPER}/league/${leagueId}/rosters`),
    get<Json[]>(`${SLEEPER}/league/${leagueId}/drafts`),
    get<Json[]>(`${SLEEPER}/league/${leagueId}/winners_bracket`).catch(() => []),
    get<Json[]>(`${SLEEPER}/league/${leagueId}/losers_bracket`).catch(() => []),
  ]);
  return {
    league_id: leagueId,
    league: { league_id: league.league_id, name: league.name, season: league.season, previous_league_id: league.previous_league_id ?? null, settings: { playoff_teams: (league.settings as Json | undefined)?.playoff_teams ?? null } },
    rosters: rosters.map(slimRoster),
    drafts: drafts.map((d) => ({ draft_id: d.draft_id, season: d.season, type: d.type, status: d.status, draft_order: d.draft_order ?? null, slot_to_roster_id: d.slot_to_roster_id ?? null })),
    winners_bracket: winners ?? [],
    losers_bracket: losers ?? [],
  };
}

async function main() {
  const usernames = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  if (usernames.length === 0) {
    console.error("Usage: npx tsx scripts/capture-draft-order-history.ts <sleeper_username> [more]");
    process.exit(1);
  }
  mkdirSync(join(BASE, "draft-order-history"), { recursive: true });
  for (const u of usernames) {
    const snap = JSON.parse(readFileSync(join(BASE, `${u.toLowerCase()}.json`), "utf8")) as { leagues: Array<{ league: Json }> };
    const steps = new Map<string, Json>();
    for (const l of snap.leagues) {
      let id = String(l.league.previous_league_id ?? "");
      // The prior season's own row, rosters and brackets; then the chain behind it.
      for (let i = 0; i < MAX_STEPS && id && id !== "null"; i++) {
        if (!steps.has(id)) steps.set(id, await step(id));
        id = String((steps.get(id) as Json).league && ((steps.get(id) as Json).league as Json).previous_league_id || "");
      }
    }
    const out = { schema_version: 1, captured_at: new Date().toISOString(), steps: [...steps.values()] };
    const file = join(BASE, "draft-order-history", `${u.toLowerCase()}.json`);
    writeFileSync(file, JSON.stringify(out) + "\n");
    console.log(`Wrote ${file} (${out.steps.length} prior seasons)`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exit(1);
});
