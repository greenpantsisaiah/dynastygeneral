/**
 * "Your season plan" on a redraft or best ball league page (Isaiah,
 * 2026-12-15). Renders the SeasonPlanCard the weekly brief also renders
 * (season-plan.ts buildSeasonPlan), so the page and the email say one thing:
 * the plan, where the team stands in the title race, what the format means
 * for every move, the best and thinnest room, and the one move or hold.
 */

import Link from "next/link";
import type { SeasonPlanCard } from "@/lib/strategy/posture/season-plan";

const ACCENT = "#a78bfa";

export function SeasonPlanCardView({
  card,
  leagueName,
  kind,
  coachHref,
}: {
  card: SeasonPlanCard;
  leagueName: string;
  kind: "redraft" | "best_ball";
  coachHref: string;
}) {
  return (
    <section id="plan" aria-label="Your season plan" className="mt-6 scroll-mt-4 rounded-xl border bg-surface p-4" style={{ borderColor: ACCENT }}>
      <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
        Your season plan · {leagueName} · {kind === "best_ball" ? "best ball" : "redraft"}
      </div>
      <div className="mt-2">
        <span className="inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wider" style={{ backgroundColor: ACCENT, color: "#120a26" }}>
          {card.name}
        </span>
      </div>
      {card.standing && <p className="mt-2 text-[15px] font-semibold leading-relaxed">{card.standing}</p>}
      <p className="mt-1.5 text-sm text-muted">{card.means}</p>
      {card.rooms && <p className="mt-1.5 text-sm text-muted">{card.rooms}</p>}
      <div className="mt-3 rounded-lg bg-surface-2 px-3 py-2.5 text-sm">
        <b>{card.move.kind === "move" ? "Move." : "Hold."}</b> {card.move.text.replace(/^(Hold|Move): /, "").replace(/^./, (c) => c.toUpperCase())}
      </div>
      <div className="mt-3">
        <Link href={coachHref} className="inline-block rounded-lg bg-foreground px-3.5 py-2 text-sm font-semibold text-background">
          Ask Coach about this plan
        </Link>
      </div>
    </section>
  );
}
