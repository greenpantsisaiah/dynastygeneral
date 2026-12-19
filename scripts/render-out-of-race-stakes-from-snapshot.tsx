/**
 * Renders one league's week region (lineup row, claims, holds), plan card and
 * goal control from the committed real-league snapshot, offline, with the
 * out-of-race stakes (OR38, flag league_goal_control) ON or OFF, in the league
 * page's order. Same composition as render-league-goal-from-snapshot.tsx.
 *
 * Usage: npx tsx scripts/render-out-of-race-stakes-from-snapshot.tsx <username> <out.html> --league=Europa --rule=reverse|points|winner|unknown|none --goal=not_set|finish_high|... [--off] [--css=path]
 *   --rule: a SYNTHETIC draft-order rule result (the history fixture is not on main yet); "none" = the loader's real answer (unconfirmed on the snapshot).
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
  const off = process.argv.includes("--off");
  const want = arg("league") ?? "Europa";
  const goal = (arg("goal") ?? "not_set") as "not_set" | "finish_high" | "doesnt_matter" | "avoid_last" | "finish_last";
  const ruleKey = arg("rule") ?? "none";
  const snap = loadRegularSeasonSnapshot();
  installSnapshotFetch(snap);
  const origErr = console.error;
  const { planCardFor, planDots } = await import("../src/lib/email/trade-desk/plans");
  const { PlanCardView } = await import("../src/components/league/plan-card");
  const { SeasonPlanCardView } = await import("../src/components/league/season-plan-card");
  const { LeagueGoalControl } = await import("../src/components/league/league-goal-control");
  const { goalConsequenceLine } = await import("../src/lib/goals/league-goal");
  const { loadDraftOrderRule } = await import("../src/lib/players/draft-order-rule");
  const { loadWeekInputs, composeWeekDecisions, leagueWeekMoves } = await import("../src/lib/decisions/week-decisions");
  const { forLeaguePage } = await import("../src/lib/decisions/league-decision");
  const { lineupPagePath } = await import("../src/lib/email/game-day/links");
  const { TradeCard, LeagueCallCard, ClaimCard, LineupRowCard, HoldCard } = await import("../src/components/home/decision-feed");
  const { buildSeasonPlan, seasonPlanHold } = await import("../src/lib/strategy/posture/season-plan");
  const ns = snap.nfl_state as { season: string; week: number; season_type: string; season_start_date?: string };
  const now = new Date(snap.captured_at);
  const rules: Record<string, unknown> = {
    reverse: { rule: "reverse_record", basis: "detected", season: String(Number(ns.season) - 1) },
    points: { rule: "max_points", basis: "detected", season: String(Number(ns.season) - 1) },
    winner: { rule: "toilet_bowl", basis: "detected", season: String(Number(ns.season) - 1), toilet_bowl_order: "winner_first" },
    unknown: { rule: "unknown", basis: "no_history" },
  };
  console.error = () => {};
  const ruleOf = ruleKey === "none" ? undefined : async () => rules[ruleKey] as never;
  const stakes = off ? undefined : { enabled: true, goalByLeague: {} as Record<string, never>, ruleOf };
  // The goal is per league id: resolve it after we know the league.
  const first = await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "render-stakes", now, withCharacter: true });
  const lg = first.leagues.find((x) => x.leagueName.startsWith(want));
  if (!lg) throw new Error(`no league named ${want}`);
  const inputs = off ? first : await loadWeekInputs({ username, season: ns.season, week: ns.week, seasonType: ns.season_type, logTag: "render-stakes", now, withCharacter: true, stakes: { ...stakes!, goalByLeague: { [lg.leagueId]: goal } } });
  console.error = origErr;
  const l = inputs.leagues.find((x) => x.leagueId === lg.leagueId)!;
  const name = l.leagueName.trim();
  const composed = composeWeekDecisions({ inputs, ownerName: "", tier: "pro", season: ns.season, seasonStartDate: ns.season_start_date ?? null, now, emailedClaims: null, emailedTrades: [], lineups: inputs.lineups });
  const m = leagueWeekMoves({ items: composed.items, holds: composed.holds, lineups: inputs.lineups, leagueId: l.leagueId });
  const call = m.call ? (m.call.kind === "trade" ? forLeaguePage(m.call) : m.call) : null;
  const dots = planDots(inputs.leagues);
  const card = l.plan ? planCardFor(l, l.plan, ns.season_start_date ?? null, null, false, { now }) : null;
  const rule = ruleKey === "none" ? await loadDraftOrderRule({ leagueId: l.leagueId }).catch(() => null) : (rules[ruleKey] as never);
  const seasonCard = !l.plan && (l.kind === "redraft" || l.kind === "best_ball") ? buildSeasonPlan(l, { claim: null, hold: seasonPlanHold(l), named: false }) : null;

  const body = renderToStaticMarkup(
    <>
      <h1 className="text-xl font-semibold">{name}</h1>
      <p className="mb-4 font-mono text-xs text-muted-2">{`${username} · week ${ns.week} · ${off ? "flag OFF (today)" : `flag ON · rule ${ruleKey}${ruleKey === "none" ? " (loader: unconfirmed)" : " (synthetic)"} · goal ${goal}`}`}</p>
      <section className="mt-6 flex flex-col gap-4">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-2">This week</h2>
        {(m.lineup ?? m.lineupSet) && m.lineupWeek != null && <LineupRowCard row={(m.lineup ?? m.lineupSet)!} week={m.lineupWeek} href={lineupPagePath(l.leagueId, username)} />}
        {m.claims.map((c) => <ClaimCard key={c.id} item={c} focused={false} coachHref="#" />)}
        {m.holds.map((h, i) => <HoldCard key={i} leagueName={h.leagueName} line={h.line} changedFrom={h.changedFrom ?? null} coachHref="#" />)}
        {call?.kind === "trade" && <TradeCard item={call} open={false} focused={false} offerHref="#" coachHref="#" />}
        {call && call.kind !== "trade" && <LeagueCallCard item={call} focused={false} leagueHref={null} />}
      </section>
      {card && l.plan && <PlanCardView card={card} plan={l.plan} leagueId={l.leagueId} leagueName={name} kind={l.kind === "keeper" ? "keeper" : "dynasty"} dot={dots.get(l.leagueId) ?? null} coachHref="#" otherPlans={null} />}
      {seasonCard && <SeasonPlanCardView card={seasonCard} leagueName={name} kind={l.kind === "best_ball" ? "best_ball" : "redraft"} />}
      {!off && l.stakes?.active && !l.stakes.inRace && <LeagueGoalControl leagueId={l.leagueId} leagueName={name} initial={goal === "not_set" ? "not_set" : goal} consequence={goalConsequenceLine(rule, name, true)} />}
    </>,
  );
  const css = arg("css") ? readFileSync(arg("css")!, "utf8") : "";
  writeFileSync(out, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground pb-16"><main class="mx-auto max-w-3xl p-4">${body}</main></body></html>`);
  console.log(`${name} [${l.kind}] stakes=${l.stakes?.stakes} lineup=${l.stakes?.lineup} line: ${l.stakes?.line ?? "(none)"}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
