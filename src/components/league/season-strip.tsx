/**
 * Season strip (in-season league hub header). The four facts a manager
 * checks first during the season: the week, the record and place, the
 * playoff and league-win chances, and whether trades are still open.
 *
 * Computes nothing. Odds come from the contend-or-sell verdict (the season
 * simulator canonical, `simulateSeason`), printed with the same `fmtPct`
 * the weekly email and /home use, so the three surfaces never disagree on
 * a number. The trade window comes from the `tradeWindow` canonical
 * carried on the verdict.
 */

import type { ContendOrSellVerdict } from "@/lib/strategy/verdict/compose";
import { fmtPct } from "@/lib/email/trade-desk/league-week";
import { BEFORE_GAMES, outOfTitleRace, playoffPath } from "@/lib/strategy/verdict/playoff-path";
import type { DeskPlayoff } from "@/lib/email/trade-desk/model";
import { clockNote, hasStarted, scoreLabel, type GameClock } from "@/lib/decisions/game-clock";
import { GAME_CHANCE_BASIS, formatShare } from "@/lib/strategy/verdict/format-odds";

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

export interface SeasonStripProps {
  week: number | null;
  standing: { rank: number; wins: number; losses: number; ties: number } | null;
  totalTeams: number | null;
  verdict: ContendOrSellVerdict | null;
  /** This week's call as one line (the league_call decision item /home
   * shows), when no trade card carries it. */
  call?: { title: string; label: string | null } | null;
  /** Fantasy playoff weeks: the bracket state the verdict stands down for (the brief's DeskPlayoff, one loader). */
  playoff?: DeskPlayoff | null;
  /** This game against the clock (`gameClockFor`): once it starts, the score or "In progress" replaces the pregame chance (#979). */
  clock?: GameClock | null;
  /** Anchor of the plan card on this page, linked when the team is out of the title race (#719). */
  planHref?: string | null;
}

export function SeasonStrip({ week, standing, totalTeams, verdict, call, playoff, clock, planHref }: SeasonStripProps) {
  const odds = verdict?.odds ?? null;
  const tw = verdict?.trade_window ?? null;

  let tradeLine: string | null = null;
  if (tw) {
    if (tw.open) {
      tradeLine =
        tw.deadline_week != null
          ? week != null && week >= tw.deadline_week
            ? `Trades close after this week (week ${tw.deadline_week})`
            : `Trades open through week ${tw.deadline_week}`
          : "Trades open all season";
    } else if (tw.reason === "best_ball") {
      tradeLine = "Best ball: no trades or lineup moves";
    } else if (tw.reason === "trades_off") {
      tradeLine = "Trades turned off in league settings";
    } else {
      tradeLine = `Trade deadline passed (week ${tw.deadline_week ?? "?"})`;
    }
  }

  const cells: Array<{ label: string; value: string; note?: string; wide?: boolean }> = [];
  if (standing) {
    const record = `${standing.wins}-${standing.losses}${standing.ties ? `-${standing.ties}` : ""}`;
    cells.push({
      label: "Record",
      value: record,
      note: totalTeams ? `${ordinal(standing.rank)} of ${totalTeams}` : undefined,
    });
  }
  if (odds) {
    cells.push({ label: "Playoffs", value: fmtPct(odds.playoff_pct) });
    cells.push({
      label: "Win the league",
      value: fmtPct(odds.title_pct),
      note: verdict ? `an average team has ${formatShare(verdict.league.fair_title_share)}` : undefined,
    });
  }
  const path = playoffPath(playoff, { clock });
  const started = !!path && !path.bye && hasStarted(clock);
  if (path) {
    cells.push({ label: path.bye ? "Bracket" : "This round", value: path.seed ?? (path.bye ? "Bye" : "In"), note: path.game });
    if (started && clock) cells.push({ label: "This game", value: scoreLabel(clock) ?? (clock.state === "final" ? "Played" : "In progress"), note: clock.score ? clockNote(clock) : undefined });
    if (path.gamePct) cells.push({ label: "This game", value: path.gamePct.replace(` to win this game ${GAME_CHANCE_BASIS}`, ""), note: `to win, ${GAME_CHANCE_BASIS}` });
    if (path.titlePct) cells.push({ label: "Win the league", value: path.titlePct.replace(" to win the title", ""), note: started ? `through the bracket, ${BEFORE_GAMES}` : "through the bracket" });
  }
  // Outside the title race (consolation game, eliminated, champion): the brief's line for the team (#719).
  const out = outOfTitleRace(playoff);
  if (out) cells.push({ label: "Title race", value: out.value, note: out.note, wide: true });
  if (tradeLine) cells.push({ label: "Trades", value: tw?.open ? "Open" : "Closed", note: tradeLine });

  if (cells.length === 0 && !call) return null;

  return (
    <section
      aria-label="Your season"
      className="mt-6 rounded-lg border border-border-soft bg-surface px-4 py-4 sm:px-5"
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
        {week != null ? `Week ${week} · ` : ""}Your season
      </div>
      {call && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p className="text-lg font-semibold leading-snug text-foreground">{call.title}</p>
          {call.label && (
            <span className="rounded-full border border-border-strong px-2.5 py-0.5 text-xs text-foreground">
              {call.label}
            </span>
          )}
        </div>
      )}
      {cells.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {cells.map((c) => (
            <div key={c.label} className={c.wide ? "col-span-2 min-w-0 sm:col-span-4" : "min-w-0"}>
              <dt className="text-xs text-muted">{c.label}</dt>
              <dd className="mt-0.5 font-mono text-xl text-foreground">{c.value}</dd>
              {c.note && <dd className="mt-0.5 text-xs text-muted">{c.note}</dd>}
            </div>
          ))}
        </dl>
      )}
      {out && out.value === "Out" && planHref && (
        <p className="mt-3 text-sm">
          <a href={planHref} className="font-semibold text-accent underline-offset-2 hover:underline">
            Your plan for next season
          </a>
        </p>
      )}
      {odds && verdict && (
        <p className="mt-3 text-xs text-muted-2">
          {`Chances from ${verdict.provenance.sims.toLocaleString("en-US")} simulated seasons of this league, rerun with this season's scores.`}
        </p>
      )}
    </section>
  );
}
