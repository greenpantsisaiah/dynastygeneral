/**
 * Renders the league page's three trade gates (header buttons, the team card's
 * room label, Coach quick prompts) for every league of a committed real-league
 * snapshot that is in its fantasy playoffs, before and after PR #811.
 * "Before" is the old gate (the contend-or-sell verdict stands down in the
 * playoffs, so every gate read "trades open"); "after" is the canonical
 * `tradeWindow`. Header and prompt markup mirror page.tsx and coach-chat.tsx.
 *
 * Usage: npx tsx --tsconfig tsconfig.json scripts/render-trade-gates-from-snapshot.tsx <username> <outDir> [--css=path] [--only=League name] [--as=display name]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function main() {
  const [username, outDir] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const cssPath = process.argv.find((a) => a.startsWith("--css="))?.split("=")[1];
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
  // --as=<Sleeper display name>: view the league as that manager (the QA seat), not the snapshot owner.
  const as = process.argv.find((a) => a.startsWith("--as="))?.slice(5);
  const snap = loadRealLeagueSnapshot(username, { allowStale: true });
  installSnapshotFetch(snap);
  const week = Number((snap.nfl_state as { week?: number }).week);
  const { getLeague, getRosters, getLeagueUsers, getWinnersBracket, getLosersBracket } = await import("../src/lib/sleeper/client");
  const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
  const { buildLeagueContext } = await import("../src/lib/engine/league-context");
  const { resolvePlayers } = await import("../src/lib/players/cache");
  const { playerPosition } = await import("../src/lib/strategy/archetypes/schema");
  const { myBuild } = await import("../src/lib/strategy/build/classify");
  const { analyzeTeamIdentity } = await import("../src/lib/strategy/team-identity/analyze");
  const { TeamIdentityPanel } = await import("../src/components/league/team-identity-panel");
  const { tradeWindow } = await import("../src/lib/strategy/verdict/trade-window");
  const { buildFormatRulesFromSnapshot } = await import("../src/lib/engine/llm-contract");
  const { seasonQuickPrompts } = await import("../src/lib/coach/season-prompts");
  const { leagueKind } = await import("../src/lib/email/build-brief");
  const { playoffStatus } = await import("../src/lib/sleeper/playoff-status");
  const { calcStanding } = await import("../src/lib/strategy/standings");
  const css = cssPath ? readFileSync(cssPath, "utf8") : "";
  mkdirSync(outDir, { recursive: true });
  const btn = "rounded-md border border-border-strong bg-surface px-3 py-2 font-mono text-xs uppercase tracking-[0.14em] text-foreground";
  let n = 0;
  for (const entry of snap.leagues) {
    const name = entry.league.name.trim();
    if (only && !only.includes(name)) continue;
    const leagueId = entry.league.league_id;
    const [league, rosters, users] = await Promise.all([getLeague(leagueId), getRosters(leagueId), getLeagueUsers(leagueId)]);
    const s = (league!.settings ?? {}) as Record<string, unknown>;
    const playoffStart = typeof s.playoff_week_start === "number" ? s.playoff_week_start : null;
    if (playoffStart == null || week < playoffStart) continue;
    const draftState = await resolveDraftState(leagueId, snap.user.user_id);
    const viewer = as ? users.find((u) => u.display_name === as)?.user_id : snap.user.user_id;
    if (!viewer) continue;
    const ctx = await buildLeagueContext({ league: league!, rosters, users, draftState, mySleeperUserId: viewer });
    const open = tradeWindow(buildFormatRulesFromSnapshot(ctx.snapshot), week).open;
    const me = ctx.snapshot.rosters.find((r) => r.is_me);
    if (!me) continue;
    const ids = [...new Set(ctx.snapshot.rosters.flatMap((r) => r.player_ids ?? []))];
    const players = await resolvePlayers(ids);
    const nameOf = (id: string) => { const p = players.get(id); return p ? p.full_name ?? ([p.first_name, p.last_name].filter(Boolean).join(" ") || id) : id; };
    const build = myBuild({
      snap: ctx.snapshot,
      valueOf: (id) => ctx.pricedPool.playerValuesById[id],
      playerOf: (id) => { const p = players.get(id); return p ? { name: nameOf(id), position: playerPosition(p), age: typeof p.age === "number" ? p.age : null } : null; },
    });
    const ident = analyzeTeamIdentity({
      snap: ctx.snapshot,
      rankedArchetypes: ctx.ranked,
      inflections: [],
      playerValueMap: new Map(Object.entries(ctx.pricedPool.playerValuesById).map(([id, value]) => [id, { value }])),
      playerNameLookup: (id) => ({ name: nameOf(id), position: players.get(id)?.position ?? null }),
      playerAges: new Map(ids.map((id) => [id, typeof players.get(id)?.age === "number" ? (players.get(id)!.age as number) : null])),
      build,
    });
    const [winners, losers] = await Promise.all([getWinnersBracket(leagueId), getLosersBracket(leagueId)]);
    const bracket = playoffStatus({ week, playoffWeekStart: playoffStart, roundType: Number(s.playoff_round_type ?? 0), rosterId: me.roster_id, winners: winners ?? [], losers: losers ?? [] }).kind;
    const st = calcStanding(rosters, me.roster_id);
    const teamLine = `${esc(String(me.team_name ?? me.owner_name ?? "Your team"))} · ${st?.rank ?? "?"}/${rosters.length} · ${st ? `${st.wins}-${st.losses}` : ""}`;
    const kind = leagueKind(league!);
    for (const [label, gate] of [["before", true], ["after", open]] as const) {
      const header = `<header class="mb-4"><p class="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-2">League · week ${week} · trades ${gate ? "open" : "closed"} by this gate</p><h1 class="text-2xl font-semibold">${esc(name)}</h1><p class="text-sm text-muted">${teamLine} · Scout my portfolio →</p>${gate ? `<div class="mt-3 flex gap-2"><a class="${btn}">Check an offer</a><a class="${btn}">Find a trade</a></div>` : ""}</header>`;
      const card = ident ? renderToStaticMarkup(<TeamIdentityPanel data={ident} movesClosed={!gate} />) : "";
      const prompts = seasonQuickPrompts({ kind, tradeOpen: gate, bracket });
      const coach = `<section class="mt-6 rounded-lg border border-border-soft bg-surface p-3"><p class="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-2">Try a quick prompt</p><div class="space-y-2">${prompts.map((p) => `<button class="w-full rounded-md border border-border-soft bg-surface-2 px-3 py-2 text-left text-xs text-foreground">${esc(p)}</button>`).join("")}</div></section>`;
      const html = `<!doctype html><html class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${header}${card}${coach}</main></body></html>`;
      const slug = name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "league";
      writeFileSync(join(outDir, `${label}-${slug}.html`), html);
    }
    n++;
    console.log(`${name}: week ${week}, trades ${open ? "open" : "closed"}, bracket ${bracket}, kind ${kind}`);
  }
  console.log(`${n} leagues`);
}
main().catch((e) => { console.error(e); process.exit(1); });
