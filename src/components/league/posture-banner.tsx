/**
 * Posture Banner. Surfaces the engine's read of where this roster
 * sits on the multi-year contender arc: contender, win-now, balanced,
 * rebuilder, teardown, or tank.
 *
 * Goal: the user lands on the hub and sees their roster's posture in
 * 1.5 seconds, with the lens (defend window / preserve capital / etc.)
 * naming the decision frame for everything that follows on the page.
 *
 * Per founder direction 2026-05-16: dynasty is multi-year; current
 * surfaces treat every roster as a "this season" decision. This
 * banner makes the multi-year posture explicit at the top of the hub.
 */

import type { RosterPosture } from "@/lib/strategy/posture/types";
import { pickRankWords, planMeansFor, planName } from "@/lib/strategy/posture/plan";

const POSTURE_TONE: Record<
  RosterPosture["category"],
  { border: string; bg: string; labelTone: string }
> = {
  contender: {
    border: "border-success/60",
    bg: "bg-success/5",
    labelTone: "text-success",
  },
  win_now: {
    border: "border-success/40",
    bg: "bg-success/5",
    labelTone: "text-success",
  },
  balanced: {
    border: "border-border-strong",
    bg: "bg-surface",
    labelTone: "text-foreground",
  },
  rebuilder: {
    border: "border-accent/50",
    bg: "bg-accent/5",
    labelTone: "text-accent",
  },
  teardown: {
    border: "border-2 border-[color:#a78bfa]/70",
    bg: "bg-[color:#a78bfa]/5",
    labelTone: "text-[color:#a78bfa]",
  },
  tank: {
    border: "border-warning/50",
    bg: "bg-warning/5",
    labelTone: "text-warning",
  },
};

const LENS_COPY: Record<
  RosterPosture["recommended_lens"],
  { label: string; instruction: string }
> = {
  defend_window: {
    label: "Defend window",
    instruction:
      "Hold value, target proven win-now adds, avoid trading future capital for speculation. The window is open now.",
  },
  complete_contender: {
    label: "Complete the contender",
    instruction:
      "Identify the one or two pieces between you and contention. Convert mid-tier future picks into proven production.",
  },
  balance_both: {
    label: "Balance both lenses",
    instruction:
      "Neither the roster nor the picks lead this league. Pick one direction, contend now or hold for a later window; the engine surfaces both paths.",
  },
  patient_build: {
    label: planName("rebuilder"),
    instruction:
      "Accumulate young assets and picks. Trade aging starters for capital; pass on win-now veteran adds unless they're cherries.",
  },
  preserve_capital: {
    label: "Preserve capital",
    instruction:
      "Sell-off has banked future picks. Don't trade those picks for win-now production unless the deal beats the market by 20%+. Your war is in the future.",
  },
  collect_picks: {
    label: "Collect picks and young players",
    instruction:
      "Roster value and future picks both sit near the bottom of the league. Sell aging starters for picks and young players. Keep playing your best lineup every week.",
  },
};

/**
 * The lens once trades are closed (deadline passed or best ball). Every
 * open-window instruction above names a trade; after the deadline that is
 * advice the user cannot act on (design-qa #412: "Defend window: target
 * proven win-now adds" on 12 Man. after its deadline). Same rule as Coach's
 * trade-closed guard: no trade, partner or ask while the window is shut.
 */
export const LENS_CLOSED: Record<RosterPosture["recommended_lens"], string> = {
  defend_window: "Trades are closed for the season. Set the strongest lineup each week and use waivers to cover injuries; the window is open now.",
  complete_contender: "Trades are closed for the season. Cover gaps from waivers and set the strongest lineup; the missing pieces wait until trading reopens.",
  balance_both: "Trades are closed for the season. Neither the roster nor the picks lead this league; choose a direction before trading reopens.",
  patient_build: "Trades are closed for the season. Play the young players to learn what you have; selling aging starters waits until trading reopens.",
  preserve_capital: "Trades are closed for the season. The banked picks are safe until trading reopens; play the young players.",
  collect_picks: "Trades are closed for the season. Play the young players to learn what you have; selling aging starters for picks waits until trading reopens.",
};

export function PostureBanner({
  posture,
  longTerm = false,
  tradesOpen = true,
}: {
  posture: RosterPosture;
  /** False after the trade deadline or in best ball (`tradeWindow`). */
  tradesOpen?: boolean;
  /** In-season: the weekly call leads the page, so this reads as the
   * multi-year build, not this week's stance. */
  longTerm?: boolean;
}) {
  const tone = POSTURE_TONE[posture.category];
  const lens = tradesOpen
    ? LENS_COPY[posture.recommended_lens]
    : { ...LENS_COPY[posture.recommended_lens], instruction: LENS_CLOSED[posture.recommended_lens] };
  const confidencePct = Math.round(posture.confidence * 100);
  // The pick horizon, so "5 future R1s" reads as "through 2030", not as a
  // contradiction of "9 of 10" (design-qa #227).
  const throughSeason = Object.keys(posture.future_capital.by_season).sort().at(-1) ?? null;
  return (
    <section
      className={`mt-4 rounded-lg ${tone.border} ${tone.bg} px-5 py-4`}
      aria-label={longTerm ? "Long-term build" : "Roster posture"}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-2">
            {longTerm ? "Long-term build" : "Posture"}
          </span>
          <span
            className={`font-mono text-xs font-semibold tracking-[0.12em] ${tone.labelTone}`}
          >
            {planName(posture.category)}
          </span>
        </div>
        {posture.future_capital.league_rank != null && (
          <span
            className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2"
            title="Your league rank for total future-pick value, summed across the 5-year horizon and discounted by year + class strength."
          >
            future capital ·{" "}
            <span className="text-foreground">
              {posture.future_capital.league_rank_last
                ? pickRankWords(posture.future_capital.league_rank, posture.future_capital.league_rank_last, posture.future_capital.rank_total, { of: true })
                : `${posture.future_capital.league_rank} of ${posture.future_capital.rank_total}`}
            </span>
            {posture.future_capital.total_first_rounders > 0 && (
              <>
                {" · "}
                <span className="text-foreground">
                  {posture.future_capital.total_first_rounders}{" "}
                </span>
                future R1
                {posture.future_capital.total_first_rounders === 1 ? "" : "s"}
                {throughSeason && <> through {throughSeason}</>}
              </>
            )}
          </span>
        )}
      </div>

      <p className="mt-3 text-lg font-semibold leading-tight text-foreground">
        {posture.headline}
      </p>
      <p className="mt-1 text-xs leading-snug text-muted">{planMeansFor(posture)}</p>
      {longTerm && (
        <p className="mt-2 text-xs text-muted">
          The roster&apos;s multi-year shape, from player ages and future picks. This week&apos;s keep-or-sell call reads this season&apos;s results and sits at the top of the page.
        </p>
      )}

      {!(longTerm && posture.contender_window.peak_year == null) && (
        <p className="mt-1 text-xs leading-snug text-muted">
          {posture.contender_window.why}
        </p>
      )}

      {posture.signals.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-[11px] leading-snug text-muted-2">
          {posture.signals.map((s, i) => (
            <li key={i}>· {s}</li>
          ))}
        </ul>
      )}

      <div className="mt-3 border-t border-border-soft pt-2">
        <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          Recommended lens · {lens.label}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-foreground">
          {lens.instruction}
        </p>
      </div>
    </section>
  );
}
