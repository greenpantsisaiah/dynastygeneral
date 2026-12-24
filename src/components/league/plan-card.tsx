/**
 * "Your plan" card on the league page (Isaiah, 2026-12-05). Renders the
 * PlanCard the weekly brief also renders (plans.ts planCardFor), so the
 * words, ranks, verdict and hold date are the email's. Layer 1 (first phone
 * screen): the plan, what it means with this team's ranks, the verdict, the
 * one move or hold, two buttons. Folded below: how to move up, the facts,
 * all six plans. One column at 390px.
 */

import Link from "next/link";
import type { OtherPlansRead, PlanCard as PlanCardData } from "@/lib/strategy/posture/plan-card";
import { planLine } from "@/lib/strategy/posture/plan-card";
import { bottomThirdCount } from "@/lib/strategy/posture/rules";
import type { PlanRead } from "@/lib/strategy/posture/plan-read";
import { PLAN_ORDER, distanceLine, ordinal, pickRankWords, planMeans, planSourceLine, rankBar, type PlanStep } from "@/lib/strategy/posture/plan";
import { PlanFeedback } from "./plan-feedback";

const ACCENT = "#a78bfa";

function Bar({ label, rank, last, total, step }: { label: string; rank: number | null; last?: number | null; total: number; step: PlanStep | null }) {
  if (rank == null) return null;
  const b = rankBar(rank, total, step, last);
  const place = pickRankWords(rank, last, total, { of: true });
  return (
    <div className="mt-3">
      <div className="flex justify-between text-[13px]">
        <span className="text-muted">{label}</span>
        <b>
          {place}
        </b>
      </div>
      <div className="relative mt-2 h-2.5 rounded-full bg-surface-2" role="img" aria-label={`${label}: ${place}`}>
        <div className="absolute inset-y-0 left-0 rounded-l-full" style={{ width: `${b.thirdPct}%`, backgroundColor: "#2b1f45" }} />
        {b.tickPct != null && <div className="absolute -inset-y-1 border-l-2 border-dashed border-foreground" style={{ left: `${b.tickPct}%` }} />}
        <div className="absolute -top-[3px] h-4 w-4 -translate-x-1/2 rounded-full" style={{ left: `${b.mePct}%`, backgroundColor: ACCENT }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-2">
        <span>worst</span>
        <span>best</span>
      </div>
      <div className="text-xs text-muted">{step ? `Dashed line: ${distanceLine(step)}` : "No climb on this axis changes the plan."}</div>
    </div>
  );
}

export function PlanCardView({
  card,
  plan,
  leagueId,
  leagueName,
  kind,
  dot,
  coachHref,
  otherPlans,
}: {
  card: PlanCardData;
  plan: PlanRead;
  leagueId: string;
  leagueName: string;
  /** Dynasty or keeper: the kicker never calls a keeper league dynasty (design-qa #438). */
  kind: "dynasty" | "keeper" | "redraft" | "best_ball";
  /** The league's dot color in the brief (plans.ts planDots), so the email and the page match (OR9). */
  dot: string | null;
  coachHref: string;
  /** The "Your other plans" footer line, built by the page from each league's plan name. */
  otherPlans: OtherPlansRead | null;
}) {
  const facts: Array<[string, string]> = [];
  facts.push([
    "Future 1sts",
    `${plan.firsts}${plan.firstsThrough ? ` through ${plan.firstsThrough}` : ""}${plan.mostFirsts ? ", the most in the league" : plan.futureRank != null ? `, ${pickRankWords(plan.futureRank, plan.futureRankLast, plan.totalTeams, { of: true })} in future picks` : ""}`,
  ]);
  if (plan.ownNextFirst) facts.push([`Your ${plan.ownNextFirst.season} 1st`, plan.ownNextFirst.holder ? `held by ${plan.ownNextFirst.holder}` : "yours"]);
  if (plan.keep.length) facts.push(["Keep (the window)", plan.keep.map((p) => `${p.name}${p.age != null ? ` (${p.age})` : ""}`).join(", ")]);
  if (plan.strongest) facts.push(["Your best room", `${plan.strongest.position}, ${ordinal(plan.strongest.rank)} of ${plan.strongest.total}`]);

  const middle = plan.category === "balanced";
  return (
    <section id="plan" aria-label="Your plan" className="mt-6 scroll-mt-4 rounded-xl border bg-surface p-4" style={{ borderColor: ACCENT }}>
      <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
        {dot && <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: dot }} />}
        <span>
          Your plan · {leagueName} · {kind === "keeper" ? "keeper" : "dynasty"}
        </span>
      </div>
      <div className="mt-2">
        <span className="inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wider" style={{ backgroundColor: ACCENT, color: "#120a26" }}>
          {card.name}
        </span>
      </div>
      <p className="mt-2 text-[15px] leading-relaxed">
        {plan.seasonReason ? (
          <>
            <b style={{ color: ACCENT }}>{card.name}</b>{plan.seasonDecided ? ":" : " this season:"} {plan.seasonReason}.
          </>
        ) : (
          <>
            <b style={{ color: ACCENT }}>{planMeans(plan.category, { totalTeams: plan.totalTeams, picksLevel: plan.picksLevel }).split(" means ")[0]}</b> means {planMeans(plan.category, { totalTeams: plan.totalTeams, picksLevel: plan.picksLevel }).split(" means ")[1]}
          </>
        )}{" "}
        {card.ranks} {card.jobLine}
      </p>
      <p className="mt-1.5 text-sm text-muted">{card.lineupNote}</p>
      {card.verdict && (
        <div className="mt-3">
          <span className="inline-block rounded-full border border-muted-2 px-2.5 py-px text-xs font-semibold text-muted">{card.verdict.label}</span>
          {card.verdictLine && <p className="mt-1.5 text-sm">{card.verdictLine}</p>}
        </div>
      )}
      <div className="mt-3 rounded-lg bg-surface-2 px-3 py-2.5 text-sm">
        <b>{card.move.kind === "move" ? "Move." : "Hold."}</b> {card.move.text.replace(/^(Hold|Move): /, "").replace(/^./, (c) => c.toUpperCase())}
        {card.pickSlots && <> {card.pickSlots}</>}
        {card.rootLine && <> {card.rootLine}</>}
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <Link href={coachHref} className="inline-block rounded-lg bg-foreground px-3.5 py-2 text-sm font-semibold text-background">
          Walk me through my {card.name.toLowerCase()} plan
        </Link>
        <PlanFeedback leagueName={leagueName} planName={card.name} />
      </div>

      <details className="mt-4 border-t border-border-soft pt-3" open={false}>
        <summary className="cursor-pointer text-sm font-semibold">How you&apos;ll move up</summary>
        <Bar label="Roster value" rank={plan.valueRank} total={plan.totalTeams} step={plan.distance.value} />
        <Bar label="Future picks" rank={plan.futureRank} last={plan.futureRankLast} total={plan.totalTeams} step={plan.distance.picks} />
        <div className="mt-2 text-xs text-muted-2">Shaded: bottom {bottomThirdCount(plan.totalTeams)} of {plan.totalTeams}, the zone where both axes read Tank.</div>
        <dl className="mt-3 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="border-t border-border-soft py-1.5">
              <dt className="inline text-muted">{k} </dt>
              <dd className="inline">{v}</dd>
            </div>
          ))}
        </dl>
      </details>

      <details className="mt-3 border-t border-border-soft pt-3">
        <summary className="cursor-pointer text-sm font-semibold">All six plans</summary>
        <div className="mt-2 text-[13px]">
          {PLAN_ORDER.map((c) => (
            <div key={c} className={`border-t border-border-soft py-1.5 ${c === plan.category ? "bg-surface-2 pl-1.5" : ""}`}>
              <b style={{ color: ACCENT }}>{planLine(c, { totalTeams: plan.totalTeams }).split(":")[0]}</b>
              {/* A plan the season set contradicts its row's rank definition, so the row says why it is yours (design-qa on #776). */}
              {c === plan.category ? (plan.seasonReason ? (plan.seasonDecided ? " (you, season decided)" : " (you, set by this season)") : plan.picksLevel ? " (you, level in picks)" : " (you)") : ""}
              {planLine(c, { totalTeams: plan.totalTeams }).slice(planLine(c, { totalTeams: plan.totalTeams }).indexOf(":"))}
            </div>
          ))}
        </div>
      </details>

      <p className="mt-3 text-xs text-muted-2">
        {planSourceLine(plan.seasonReason, plan.seasonDecided, plan.picksLevel)}
        {middle ? " Middle has no verdict: there is no plan to be on or off." : ""}
        {otherPlans ? ` ${otherPlans.line}` : ""}
      </p>
      {otherPlans && otherPlans.groups.length > 0 ? (
        <details className="mt-1 text-xs text-muted-2" data-testid="other-plans-list">
          <summary className="cursor-pointer">Each league</summary>
          {otherPlans.groups.map((g) => (
            <div key={g.plan} className="mt-1">
              <b>{g.plan}</b>
              <ul className="ml-4 list-disc break-words">
                {g.leagues.map((n, i) => (
                  <li key={`${n}-${i}`}>{n}</li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      ) : null}
    </section>
  );
}
