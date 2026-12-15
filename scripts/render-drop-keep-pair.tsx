/**
 * QA render for issue #477: the /home hold line that KEEPS Jalen McMillan
 * (Europa, a value stash) and the claim that DROPS him (12 Man., an empty QB
 * spot), from the real rosters in the committed snapshot, with one set of
 * projections (McMillan 7.2 a week, everyone else 10). Shows both cards
 * printing the same number under the one rule.
 *
 *   npx tsx scripts/render-drop-keep-pair.tsx <outDir> [--css=path]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { waiverClaims, type ClaimHold, type WaiverPlayerFact } from "../src/lib/email/trade-desk/waivers";
import { claimDrop, claimTitle } from "../src/lib/email/trade-desk/render";
import { projectedReader } from "../src/lib/players/recent-production";
import { playerPosition } from "../src/lib/strategy/archetypes/schema";
import { isRosterOwnedBy } from "../src/lib/sleeper/roster-identity";
import { DecisionHome } from "../src/components/home/decision-feed";

void React;
const outDir = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "render-out";
const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
const snap = loadRealLeagueSnapshot("izzydabomb") as unknown as {
  user: { user_id: string };
  players: Record<string, { full_name?: string; team?: string | null; injury_status?: string | null; years_exp?: number; age?: number; depth_chart_order?: number | null; position?: string; fantasy_positions?: string[] }>;
  leagues: Array<{ league: { name: string; league_id: string }; rosters: Array<{ roster_id: number; owner_id: string | null; co_owners?: string[] | null; players: string[] | null; reserve?: string[] | null; taxi?: string[] | null }> }>;
};
const byName = (n: string) => Object.keys(snap.players).find((id) => snap.players[id].full_name === n)!;
const MCMILLAN = byName("Jalen McMillan");
const holds: ClaimHold[] = [];
const lines: string[] = [];
for (const [name, out, adds] of [
  ["Europa", [byName("Colston Loveland")], [byName("Pat Freiermuth")]],
  ["12 Man", [byName("Michael Penix Jr.")], [byName("Mason Rudolph")]],
] as const) {
  const L = snap.leagues.find((l) => l.league.name.startsWith(name))!;
  const me = L.rosters.find((r) => isRosterOwnedBy(r, snap.user.user_id))!;
  const reserve = me.reserve ?? [];
  const taxi = me.taxi ?? [];
  // 12 Man. as on Dec 7: Rudolph still on waivers, McMillan on the bench, Randall's spot refilled so McMillan is the cheapest bench player.
  const gone = new Set(name === "12 Man" ? ["Adam Randall", "Mason Rudolph"] : []);
  const myIds = [...(me.players ?? []).filter((id) => !gone.has(snap.players[id]?.full_name ?? "")), ...(name === "12 Man" && !(me.players ?? []).includes(MCMILLAN) ? [MCMILLAN] : [])];
  const fact = (id: string): WaiverPlayerFact | undefined => {
    const p = snap.players[id];
    if (!p) return undefined;
    const injury = (out as readonly string[]).includes(id) ? "Out" : id === MCMILLAN ? null : (p.injury_status ?? null);
    return { id, name: p.full_name ?? id, position: playerPosition(p as never), team: p.team ?? "PIT", injury, status: "Active", depthOrder: p.depth_chart_order ?? null, yearsExp: p.years_exp ?? null, age: p.age ?? null };
  };
  const value: Record<string, number> = { [MCMILLAN]: 6, [byName("Mason Rudolph")]: 10, [byName("Pat Freiermuth")]: 12 };
  const w = new Map<string, number>();
  for (const id of myIds) w.set(id, 10);
  w.set(MCMILLAN, 7.2);
  const claims = waiverClaims({
    leagueId: L.league.league_id, leagueName: L.league.name, settings: { waiver_type: 2 },
    myPlayerIds: myIds, reserveIds: reserve, taxiIds: taxi, starterReqs: { QB: 2, RB: 2, WR: 3, TE: 1 }, startable: { QB: 2, RB: 2, WR: 3, TE: 1 },
    available: adds.map((id) => ({ ...fact(id)!, injury: null })), facts: fact, valueOf: (id) => value[id] ?? 25,
    rosterSpots: myIds.filter((id) => !reserve.includes(id) && !taxi.includes(id)).length, projectedOf: projectedReader([w, w]),
    onHold: (h) => holds.push(h),
  });
  for (const c of claims) lines.push(`${c.leagueName}: ${claimTitle(c)} ${claimDrop(c)}`);
}
holds.forEach((h) => lines.push(h.line));
const css = cssPath ? readFileSync(cssPath, "utf8") : "";
const body = renderToStaticMarkup(
  <DecisionHome
    digest={{ headline: "", lines: [] } as never}
    items={[]}
    focusId={null}
    hrefs={{ offer: () => "#", coach: () => "#", lineup: () => "#", league: () => "#", item: () => "#", allLeagues: "#" } as never}
    holds={holds.map((h) => ({ ...h, coachHref: "#" }))}
  />,
);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "home_holds.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`);
writeFileSync(join(outDir, "lines.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
