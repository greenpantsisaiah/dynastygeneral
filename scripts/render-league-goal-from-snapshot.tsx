/**
 * Renders the league page's plan card, the league goal control and the week
 * region for one league (default Europa) from the committed real-league
 * snapshot, offline, in the league page's order, with the league_goal_control
 * flag treated as on. The full LeagueHub server component needs Supabase auth
 * and live Sleeper, so this composes the same real parts the page composes
 * (planCardFor -> PlanCardView, loadDraftOrderRule -> goalConsequenceLine ->
 * LeagueGoalControl, leagueWeekMoves) and leaves out the rest of the page.
 *
 * Usage: npx tsx scripts/render-league-goal-from-snapshot.tsx <username> <out.html> [--css=path] [--league=Europa]
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;
import { loadRegularSeasonSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

async function main() {
  const [username, out] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const want = arg("league") ?? "Europa";
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap);
  const { buildBriefLeagues } = await import("../src/lib/email/build-brief");
  const { planCardFor, planDots } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const { LeagueGoalControl } = await import("../src/components/league/league-goal-control");
  const { goalConsequenceLine } = await import("../src/lib/goals/league-goal");
  const { loadDraftOrderRule } = await import("../src/lib/players/draft-order-rule");
  const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { lineupPagePath } = await import("../src/lib/email/game-day/links");
  const { TradeCard, LeagueCallCard, ClaimCard, LineupRowCard, HoldCard } = await import("../src/components/home/decision-feed");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const { leagues } = await buildBriefLeagues({ username, season: ns.season, nflWeek: ns.week, seasonType: ns.season_type, logTag: "render-league-goal", now });
  const l = leagues.find((x) => x.leagueName.startsWith(want));
  if (!l || !l.plan) throw new Error(`no plan league named ${want}`);
  const dots = planDots(leagues);
  const card = planCardFor(l, l.plan, ns.season_start_date ?? null, null, false, { now });
  const rule = await loadDraftOrderRule({ leagueId: l.leagueId }).catch(() => null);
  const name = l.leagueName.trim();

  const inputs = await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "render-league-goal", now });
  const composed = composeWeekDecisions({ inputs, ownerName: "", tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
  const m = leagueWeekMoves({ items: composed.items, holds: composed.holds, lineups: inputs.lineups, leagueId: l.leagueId });
  const call = m.call ? (m.call.kind === "trade" ? forLeaguePage(m.call) : m.call) : null;

  const body = renderToStaticMarkup(
    <>
      <h1 className="text-xl font-semibold">{name}</h1>
      <p className="mb-4 font-mono text-xs text-muted-2">{`${username} · week ${ns.week} · week region, plan card, goal control (rest of the page not rendered)`}</p>
      <section className="mt-6 flex flex-col gap-4">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">This week</h2>
        {(m.lineup ?? m.lineupSet) && m.lineupWeek != null && <LineupRowCard row={(m.lineup ?? m.lineupSet)!} week={m.lineupWeek} href={lineupPagePath(l.leagueId, username)} />}
        {m.claims.map((c) => <ClaimCard key={c.id} item={c} focused={false} coachHref="#" />)}
        {m.holds.map((h, i) => <HoldCard key={i} leagueName={h.leagueName} line={h.line} changedFrom={h.changedFrom ?? null} coachHref="#" />)}
        {call?.kind === "trade" && <TradeCard item={call} open={false} focused={false} offerHref="#" coachHref="#" />}
        {call && call.kind !== "trade" && <LeagueCallCard item={call} focused={false} leagueHref={null} />}
      </section>
      <PlanCardView card={card} plan={l.plan} leagueId={l.leagueId} leagueName={name} kind={l.kind === "keeper" ? "keeper" : "dynasty"} dot={dots.get(l.leagueId) ?? null} coachHref="#" otherPlans={null} />
      <LeagueGoalControl leagueId={l.leagueId} leagueName={name} initial="not_set" consequence={goalConsequenceLine(rule, name, true)} />
    </>,
  );
  const css = arg("css") ? readFileSync(arg("css")!, "utf8") : "";
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`);
  console.log(`rendered ${name}; rule=${rule ? `${rule.rule}/${rule.basis}` : "load failed"}; line: ${goalConsequenceLine(rule, name, true)}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
