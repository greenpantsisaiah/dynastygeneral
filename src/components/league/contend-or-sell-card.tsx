/**
 * Contend-or-sell card (in-season). Renders the canonical verdict from
 * buildContendOrSellVerdict; it computes nothing. Shown to everyone
 * (flag contend_or_sell_card promoted in #266).
 *
 * Layer 1: the headline stance and the odds line. Layer 2: the voice
 * scale and the sell package with buyers. Layer 3: provenance (model,
 * sims, the registered prediction types and their status).
 */

import type { ContendOrSellVerdict } from "@/lib/strategy/verdict/compose";
import { shortNamer } from "@/lib/players/short-name";
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { titleRankWords } from "@/lib/strategy/verdict/title-race";
import { formatShare, oddsPointsWords } from "@/lib/strategy/verdict/format-odds";
import { noBuyerHold } from "@/lib/strategy/verdict/buyers";
import { dropPointsWords } from "@/lib/strategy/verdict/decay";
import { STANCE_SCORE, type VoiceName } from "@/lib/strategy/verdict/voices";
import { keepOrSellView, type KeepOrSellView } from "@/lib/decisions/keep-or-sell-view";
import { countNoun } from "@/lib/voice/count-noun";
import { provenanceLines } from "@/lib/strategy/verdict/provenance";

const VOICE: Record<VoiceName, { label: string; dot: string; text: string }> = {
  // One cast everywhere (2026-11-26): the three analysts keep the same
  // name and color on the hub, in Coach and in the weekly email. Colors
  // sit off the red-sell / green-keep axis so a dot never reads as a stance.
  moneyball: { label: "Moneyballer", dot: "bg-blue-400", text: "text-blue-300" },
  strategist: { label: "Strategist", dot: "bg-violet-400", text: "text-violet-300" },
  gambler: { label: "Gambler", dot: "bg-amber-500", text: "text-amber-400" },
};

const MIN_VALUE_SAVED = 2;
/**
 * An average team's chance to win the league (1 in N), printed beside the
 * title chance it is the yardstick for, never beside the playoff chance
 * (issue #362: "Playoffs 50% · fair share 8%" read as 6 times a fair share).
 */
const avgTeam = (v: ContendOrSellVerdict) => `an average team has ${formatShare(v.league.fair_title_share)}`;

/**
 * `view` is the week's one call read onto this card (`keepOrSellView`, issue
 * #564): unless this week's call is a sell trade card, the card is a hold,
 * the same test the plan card below it uses, so the page never prints
 * "Lean sell" over "Hold. No sale clears the bar".
 */
export function ContendOrSellCard({ verdict, view: given }: { verdict: ContendOrSellVerdict; view?: KeepOrSellView }) {
  const v = verdict;
  const view = given ?? keepOrSellView({ verdict: v, call: null });
  // Trades closed (best ball, past the deadline): show the odds and why
  // there is no move, never sell advice the user cannot act on.
  if (!v.trade_window.open) {
    return (
      <section className="rounded-lg border border-border-strong bg-surface p-4">
        <p className="font-mono text-[11px] uppercase tracking-wider text-muted-2">
          Where you stand · hypothesis, not yet scored
        </p>
        <h3 className="mt-1 text-lg font-semibold">
          Win the league {fmtPct(v.odds.title_pct)}, {titleRankWords({ rank: v.league.rank_by_title_odds, tied: v.league.tied_by_title_odds ?? 0 })} of {v.league.teams} ({avgTeam(v)})
        </h3>
        <p className="text-sm text-muted">Playoffs {fmtPct(v.odds.playoff_pct)}.</p>
        <p className="mt-2 text-sm text-muted">{v.trade_window.label}</p>
      </section>
    );
  }
  const headline = view.label;
  // A sell candidate earns a line only if selling changes something: at
  // least 2 value points saved by August, half a point a week, or a
  // visible move in the chance to win the league. Bench filler that
  // changes nothing is left out (design-qa, PR #142).
  const worthListing = v.candidates.filter(
    (c) =>
      c.decay.value_lost >= MIN_VALUE_SAVED ||
      c.weekly_points_lost >= 0.5 ||
      Math.abs(c.title_delta) >= 0.005,
  );
  const consensus = v.panel.consensus ? "The voices agree" : "The voices disagree";
  return (
    <section className="rounded-lg border border-border-strong bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted-2">
            Keep going or sell · hypothesis, not yet scored
          </p>
          <h3 className="mt-1 text-lg font-semibold">
            {headline}: win the league {fmtPct(v.odds.title_pct)}, {titleRankWords({ rank: v.league.rank_by_title_odds, tied: v.league.tied_by_title_odds ?? 0 })} of {v.league.teams} ({avgTeam(v)})
          </h3>
          <p className="text-sm text-muted">
            Playoffs {fmtPct(v.odds.playoff_pct)} · {consensus}.
          </p>
          {view.condition && <p className="mt-1 text-sm text-foreground">{view.condition}</p>}
        </div>
      </div>

      {/* Scale: -2 sell to +2 push, one dot per voice. */}
      <div className="mt-4">
        <div className="relative h-2 rounded-full bg-surface-2">
          {view.voices.map((vr, i) => {
            const left = ((STANCE_SCORE[vr.stance] + 2) / 4) * 100;
            return (
              <span
                key={vr.voice}
                title={`${VOICE[vr.voice].label}: ${vr.stance_label}`}
                className={`absolute top-1/2 h-3 w-3 rounded-full border border-surface ${VOICE[vr.voice].dot}`}
                style={{ left: `${left}%`, transform: `translate(-50%, ${-50 + (i - 1) * 40}%)` }}
              />
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-muted-2">
          <span>{view.axis[0]}</span>
          <span>{view.axis[1]}</span>
        </div>
      </div>

      <ul className="mt-3 space-y-1.5 text-sm">
        {view.voices.map((vr) => (
          <li key={vr.voice}>
            <span className={`font-semibold ${VOICE[vr.voice].text}`}>
              {VOICE[vr.voice].label} · {vr.stance_label}.
            </span>{" "}
            <span className="text-muted">{vr.line}</span>
          </li>
        ))}
      </ul>

      {v.candidates.length > 0 && worthListing.length === 0 && (
        <p className="mt-4 border-t border-border-soft pt-3 text-sm text-muted">
          {v.panel.headline === "sell" || v.panel.headline === "lean_sell"
            ? "The odds say sell, but no sale here saves enough value by August, or moves your chance to win the league enough, to force a deal. Hold the roster into the offseason."
            : "No player here loses enough value by August, or moves your chance to win the league enough, to be worth selling."}
        </p>
      )}
      {worthListing.length > 0 && (
        <div className="mt-4 border-t border-border-soft pt-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted-2">
            If you sell · who loses value by August, who should buy
          </p>
          <ul className="mt-2 space-y-3 text-sm">
            {worthListing.map((c) => (
              <li key={c.player.player_id}>
                <p>
                  <span className="font-semibold">{c.player.name}</span>{" "}
                  <span className="text-muted-2">
                    {c.player.position}
                    {c.player.age != null ? ` · ${c.player.age}` : ""} · value {Math.round(c.player.value)}
                  </span>
                </p>
                <p className="text-muted">
                  Age curve expects {dropPointsWords(c.decay.value_lost)} gone by August.{" "}
                  {c.weekly_points_lost >= 0.05
                    ? `Selling him costs ${c.weekly_points_lost.toFixed(1)} pts per week`
                    : "Selling him costs your lineup almost nothing each week"}
                  {Math.abs(c.title_delta) < 0.005
                    ? " and barely moves your chance to win the league"
                    : ` and ${oddsPointsWords(c.title_delta)} of your chance to win the league${c.title_delta > 0 ? " (a gain: his replacement scores more)" : ""}`}
                  {/* A team still in the playoff race pays in playoff chance too (#196 round 2: 70% "In the hunt", -5 points unshown). */}
                  {Math.abs(c.playoff_delta) >= 0.005 ? `; your playoff chance ${c.playoff_delta < 0 ? "drops" : "rises"} ${oddsPointsWords(c.playoff_delta)}` : ""}
                  .
                </p>
                {c.buyers.length > 0 ? (
                  <p className="text-muted-2">
                    Buyers: {c.buyers.map((b) => `${b.label} (${b.reason})`).join("; ")}.
                  </p>
                ) : (
                  // No buyer is a hold with what would flip it, never a blank (#196 criterion 3).
                  <p className="text-muted-2">{noBuyerHold(c)}</p>
                )}
              </li>
            ))}
          </ul>
          {worthListing.length === v.candidates.length && v.candidates.length > 1 && (
          <p className="mt-2 text-xs text-muted-2">
            Selling {((nm) => v.candidates.map((c) => nm(c.player.name)).join(" and "))(shortNamer(v.candidates.map((c) => c.player.name), { suffix: false }))} together: chance to win the league {fmtPct(v.odds.title_pct)} to {fmtPct(v.package.title_pct_if_sold)},{" "}
            {dropPointsWords(v.package.value_kept_by_selling)} kept. Contender premium is unknown and priced
            at 0, so ask for market value, not more.
          </p>
          )}
        </div>
      )}

      <details className="mt-3 text-xs text-muted-2">
        <summary className="cursor-pointer">How this is computed</summary>
        <p className="mt-1">
          {v.provenance.sims.toLocaleString()}{" "}simulated seasons from this season&apos;s weekly scores. Each team&apos;s
          weekly mean is shrunk {v.provenance.shrink_games} games toward the league average of{" "}
          {v.provenance.league_mean.toFixed(1)} pts; weekly luck sd {v.provenance.weekly_sd.toFixed(1)} pts;{" "}
          {countNoun(v.provenance.weeks_remaining, "regular-season week")} left; {v.provenance.playoff_teams}-team bracket.{" "}
          {v.horizon === "this_season"
            ? "Redraft rosters reset after the season, so the call reads only this season's odds; no offseason value is counted."
            : "Value decay reads the position age curve."}{" "}
          Voices weigh the same numbers differently; the Moneyballer prices a title at{" "}
          {v.title_worth} value points.
        </p>
        {(() => {
          const lines = provenanceLines(v.provenance);
          return (
            <p className="mt-1">
              {lines.absences} {lines.gaps}
              {lines.predictions ? ` ${lines.predictions}` : ""}
            </p>
          );
        })()}
      </details>
    </section>
  );
}
