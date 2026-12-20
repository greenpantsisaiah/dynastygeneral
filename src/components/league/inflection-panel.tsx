/**
 * Inflection Bifurcation Panel. Surfaces the bimodal-outcome
 * framework on the league hub: roster players in aging cliff,
 * rookie debut, or post-major-injury return windows get a Story A
 * vs Story B presentation with signal scorecard and named historical
 * comparators.
 *
 * The mass-market thesis: most fantasy users don't watch enough
 * football to read these inflection signals themselves; the engine
 * does it for them. Per founder direction: this is the calibration
 * intelligence the product is built around. Visible everywhere it
 * fires.
 *
 * Per founder direction (2026-05-07): UI redesign is its own focused
 * phase. v1 is restrained, clearly labeled prototype.
 */

import { splitPcts } from "@/lib/engine/inflection/split-pct";
import type { InflectionContext } from "@/lib/engine/inflection";
import type { EvaluationOutput } from "@/lib/engine/evaluation";
import { isRubricPriorDriven } from "@/lib/engine/evaluation/wiring";
import {
  marketBase,
  visibleEvidence,
} from "@/lib/engine/evaluation/evidence-labels";

export function InflectionPanel({
  items,
  rubricByPlayerId = {},
}: {
  items: InflectionContext[];
  /**
   * Live rubric output per Sleeper player_id, surfaced as a Layer-3
   * "Rubric projection" footer on rookie-debut cards. Phase 3c wiring:
   * narrow, projection-only, honest about prior-driven cases. Never
   * touches the value scale. Map keys are the rooster-rookie ids the
   * hub computed evaluate() for.
   */
  rubricByPlayerId?: Record<string, EvaluationOutput>;
}) {
  if (items.length === 0) return null;

  // Flatten: each player can be in multiple windows. One row per
  // (player, window) so each gets its own bifurcation card.
  const rows = items.flatMap((ctx) =>
    ctx.resolutions.map((r) => ({
      player_id: ctx.player_id,
      player_name: ctx.player_name,
      position: ctx.position,
      resolution: r,
    })),
  );

  // One comparator block per position and window: a second card of the same
  // position points back to the first instead of reprinting the same facts
  // (design-qa on #679: the same block under all four WR cards).
  const comparatorOwner = new Map<string, string>();

  return (
    <section
      className="mt-6 overflow-hidden rounded-lg border border-border-soft bg-surface"
      aria-label="Inflection bifurcation panel"
    >
      <div className="flex items-baseline justify-between border-b border-border-soft px-5 py-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          Inflection windows on your roster
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          {rows.length} {rows.length === 1 ? "alert" : "alerts"}
        </span>
      </div>

      <div className="px-5 py-3 text-xs text-muted">
        Players below are in high-variance moments where the outcome
        distribution is bimodal. Single-point predictions are misleading here.
        Read the scorecard and decide which story matches THIS player.
        {rows.some((r) => r.resolution.season_decided || r.resolution.season_short)
          ? " A rookie whose season is decided, or who has too few games for a read, says so in words instead."
          : ""}
      </div>

      <ul>
        {rows.map((row, idx) => {
          const r = row.resolution;
          // A decided rookie season carries no odds (#797); it renders the in-season words only.
          const pa = r.p_story_a ?? 0.5;
          const pb = r.p_story_b ?? 0.5;
          const lean = pa >= pb ? "a" : "b";
          const leanLabel = lean === "a" ? r.story_a_label : r.story_b_label;
          const pcts = splitPcts(pa, pb);
          const leanPct = Math.max(pcts.a, pcts.b);
          const offPct = Math.min(pcts.a, pcts.b);
          const offLabel = lean === "a" ? r.story_b_label : r.story_a_label;
          const aComps = r.comparators
            .filter((c) => c.story === "a")
            .slice(0, 2);
          const bComps = r.comparators
            .filter((c) => c.story === "b")
            .slice(0, 2);
          // Rookies share a block only when their examples are the same (same
          // position, draft tier and lean).
          const compKey = `${row.position}:${r.window}:${r.comparators.map((c) => c.player).sort().join("|")}`;
          const compOwner = comparatorOwner.get(compKey);
          const showComps = r.window !== "rookie_debut" || compOwner == null;
          if (r.window === "rookie_debut" && compOwner == null && r.comparators.length > 0) {
            comparatorOwner.set(compKey, row.player_name);
          }
          return (
            <li
              key={`${row.player_id}-${r.window}-${idx}`}
              className="border-t border-border-soft px-5 py-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-lg font-semibold text-foreground">
                    {row.player_name}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
                    {row.position} · {r.window.replace(/_/g, " ")}
                  </span>
                </div>
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
                  {r.confidence_summary.text}
                </span>
              </div>

              {r.in_season_read ? (
                /* Regular season: lead with what the rookie has done. The
                   preseason odds are provenance, not current odds (#650). */
                <div className="mt-3 text-xs leading-snug text-foreground">
                  <p>
                    <strong>{r.in_season_read.line}</strong>
                    {r.in_season_read.rank_line
                      ? ` ${r.in_season_read.rank_line}.`
                      : ""}
                  </p>
                  {r.in_season_read.current_read ? (
                    <p className="mt-1 font-medium text-foreground">{r.in_season_read.current_read}</p>
                  ) : null}
                  <details className="mt-2 text-[11px] text-muted-2">
                    <summary className="cursor-pointer font-mono text-[9px] uppercase tracking-[0.16em]">
                      Preseason read
                    </summary>
                    <p className="mt-1">{r.in_season_read.preseason_read}</p>
                  </details>
                </div>
              ) : (
                <>
                  {/* Bifurcation bar */}
                  <div className="mt-3 flex gap-1 text-[10px]">
                    <div
                      className="flex min-h-7 min-w-0 items-center justify-center rounded-sm bg-success/20 px-1 text-center font-mono uppercase leading-tight tracking-[0.06em] text-success"
                      style={{ flex: pa, minWidth: "34%" }}
                    >
                      {pcts.a}% {r.story_a_label}
                    </div>
                    <div
                      className="flex min-h-7 min-w-0 items-center justify-center rounded-sm bg-danger/20 px-1 text-center font-mono uppercase leading-tight tracking-[0.06em] text-danger"
                      style={{ flex: pb, minWidth: "34%" }}
                    >
                      {pcts.b}% {r.story_b_label}
                    </div>
                  </div>

                  <div className="mt-3 text-xs leading-snug text-foreground">
                    Model leans <strong>{leanLabel}</strong> ({leanPct}%). Story
                    you'd be betting against: {offLabel} ({offPct}%).
                  </div>

                  {/* Honest framing: when the split rests on the prior more
                  than on live signals, say so plainly so the percentages
                  don't read as evidence-backed. */}
                  {r.confidence_summary.calibration_note ? (
                    <div
                      className={`mt-2 rounded-sm border px-2 py-1 text-[11px] leading-snug ${
                        r.confidence_summary.evidence_basis === "prior_driven"
                          ? "border-warning/40 bg-warning/10 text-warning"
                          : "border-border-soft bg-surface-2 text-muted"
                      }`}
                    >
                      {r.confidence_summary.calibration_note}
                    </div>
                  ) : null}
                </>
              )}

              {/* Scorecard */}
              <div className="mt-3">
                <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
                  Signal scorecard
                </div>
                <ul className="mt-1 space-y-1">
                  {r.signals
                    .filter(
                      (sig) =>
                        r.window !== "rookie_debut" ||
                        sig.direction !== "data_missing",
                    )
                    .map((s, i) => {
                      // A missing-data row has no verdict for THIS player, so
                      // the badge IS the status. Showing the intrinsic trust
                      // tier ([VALIDATED] / [PARTIAL]) next to "data missing"
                      // reads as a self-contradiction; collapse to one
                      // [data missing] badge and drop the redundant arrow.
                      // Live rows keep their tier badge + direction arrow.
                      const isMissing = s.direction === "data_missing";
                      let arrow: string | null;
                      let arrowColor = "";
                      if (s.direction === "story_a") {
                        arrow = "→ A";
                        arrowColor = "text-success";
                      } else if (s.direction === "story_b") {
                        arrow = "→ B";
                        arrowColor = "text-danger";
                      } else if (s.direction === "neutral") {
                        arrow = "neutral";
                        arrowColor = "text-muted-2";
                      } else {
                        arrow = null;
                      }
                      const confidenceColor =
                        s.confidence === "validated"
                          ? "text-foreground"
                          : s.confidence === "partial"
                            ? "text-muted"
                            : "text-muted-2";
                      return (
                        <li
                          key={i}
                          className={`text-xs leading-snug ${isMissing ? "opacity-70" : ""}`}
                        >
                          <span
                            className={`font-mono text-[9px] uppercase tracking-[0.16em] ${
                              isMissing ? "text-muted-2" : confidenceColor
                            }`}
                          >
                            [{isMissing ? "no data yet" : s.confidence}]
                          </span>{" "}
                          <span className="font-medium text-foreground">
                            {s.name}
                          </span>
                          {arrow ? (
                            <>
                              {" "}
                              <span
                                className={`font-mono text-[9px] uppercase tracking-[0.16em] ${arrowColor}`}
                              >
                                {arrow}
                              </span>
                            </>
                          ) : null}
                          {s.observation ? (
                            <span className="text-muted">
                              : {s.observation}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                </ul>
              </div>

              {/* Comparators */}
              {!showComps && r.comparators.length > 0 ? (
                <p className="mt-3 text-xs text-muted">
                  {`Examples for ${r.comparator_group ?? `rookie ${row.position}s`}: see ${compOwner} above.`}
                </p>
              ) : null}
              {showComps && aComps.length + bComps.length > 0 ? (
                <div className={`mt-3 grid ${aComps.length > 0 && bComps.length > 0 ? "grid-cols-2" : "grid-cols-1"} gap-3 text-xs`}>
                  {aComps.length > 0 ? (
                  <div>
                    <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-success">
                      {r.story_a_label}
                    </div>
                    <ul className="mt-1 space-y-0.5 text-muted">
                      {aComps.map((c, i) => (
                        <li key={i}>
                          <span className="text-foreground">
                            {c.player}
                            {c.year != null ? ` ${c.year}` : ""}
                          </span>
                          : {c.outcome_summary}
                        </li>
                      ))}
                    </ul>
                  </div>
                  ) : null}
                  {bComps.length > 0 ? (
                  <div>
                    <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-danger">
                      {r.story_b_label}
                    </div>
                    <ul className="mt-1 space-y-0.5 text-muted">
                      {bComps.map((c, i) => (
                        <li key={i}>
                          <span className="text-foreground">
                            {c.player}
                            {c.year != null ? ` ${c.year}` : ""}
                          </span>
                          : {c.outcome_summary}
                        </li>
                      ))}
                    </ul>
                  </div>
                  ) : null}
                </div>
              ) : null}

              {r.window === "rookie_debut" &&
              rubricByPlayerId[row.player_id] ? (
                <RubricProjection out={rubricByPlayerId[row.player_id]} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Layer-3 rubric-projection footer on rookie-debut cards (Phase 3c).
 * Shows evaluate()'s point estimate, variance band, and the top-3
 * evidence contributions. When the rubric is mostly prior-driven (few
 * signals are populated yet for the rubric to read), the footer wears
 * a warning-tone caveat in the same shape as the inflection
 * calibration_note. Honest about its own evidence; never reads as a
 * confident projection it isn't.
 */
export function RubricProjection({ out }: { out: EvaluationOutput }) {
  const priorDriven = isRubricPriorDriven(out);
  // Plain-words rows only (issue #194): the one label map names each
  // signal; unknown ids and zero rows are not printed.
  const top = visibleEvidence(out.evidence_stack, 3);
  // The rows adjust the rubric's own read, which starts from the market
  // price; the shown value blends that read back toward the market.
  const base = marketBase(out.evidence_stack);
  const lo = Math.round(out.variance_band.lo);
  const hi = Math.round(out.variance_band.hi);
  return (
    <div className="mt-3 rounded-md border border-border-soft bg-surface-2/40 px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted-2">
          Projected dynasty value
        </span>
      </div>
      <p className="mt-1 text-[12px] leading-snug text-foreground">
        <span className="font-mono font-semibold">
          {Math.round(out.point_estimate)}
        </span>{" "}
        of 100{" "}
        <span className="text-muted-2">
          (range {lo} to {hi}), on the trade-value scale this page uses.
        </span>
      </p>
      {priorDriven ? (
        <p className="mt-1 rounded-sm border border-warning/40 bg-warning/10 px-2 py-1 text-[11px] leading-snug text-warning">
          Mostly the market price: little player-specific data to read yet, so
          treat this as what the market pays for his spot, not a read on him.
        </p>
      ) : top.length > 0 ? (
        <>
          {base != null && (
            <p className="mt-1 text-[11px] leading-snug text-muted-2">
              Starts from the market price,{" "}
              <span className="font-mono text-foreground">
                {Math.round(base)} of 100
              </span>
              , then:
            </p>
          )}
          <ul className="mt-1 space-y-0.5 text-[11px] leading-snug text-muted-2">
            {top.map((e, i) => (
              <li key={i}>
                <span className="text-foreground">{e.label}</span>{" "}
                <span
                  className={`font-mono ${e.value >= 0 ? "text-success" : "text-danger"}`}
                >
                  {e.value >= 0 ? "+" : ""}
                  {e.value.toFixed(1)} pts
                </span>
              </li>
            ))}
          </ul>
          {base != null && (
            <p className="mt-1 text-[11px] leading-snug text-muted-2">
              The engine blends that read with the market price to get the{" "}
              {Math.round(out.point_estimate)} of 100 above.
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}
