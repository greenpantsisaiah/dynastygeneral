/**
 * Homepage sample of the game-day email (2026-11-29).
 *
 * Mirrors the real sections and wording in src/lib/email/game-day/
 * (games.ts: `renderForecastHtml`, `stakesLine`, `rematchLine`,
 * `renderRootHtml`): weekend forecast bars from 5,000 simulated seasons,
 * one row per game with the playoff swing and the revenge-game line, and
 * root for / root against across every lineup. League and manager names
 * are made up; players and numbers are illustrative. Odds print through the
 * email's own code (format-odds rounding, games.ts `stakesLine`), so the
 * sample can never show a "64%" the email would print as "65%"
 * (evals/marketing-samples.test.tsx).
 */

import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";
import { stakesLine } from "@/lib/email/game-day/games";
import type { WeekGame } from "@/lib/email/game-day/lineup";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", win: "#1F7A4D", loss: "#AE3823", mid: "#C08A1E" };
const LEAGUE = { a: "#C2410C", b: "#1D4ED8", c: "#047857" };

const FORECAST = [
  { league: "Couch GMs Dynasty", opp: "Taco Tuesday", p: 0.64, color: LEAGUE.a },
  { league: "Bar League Dynasty", opp: "Dad Bod Squad", p: 0.51, color: LEAGUE.b },
  { league: "Superflex Startup", opp: "Gridiron Gurus", p: 0.33, color: LEAGUE.c },
].map((r) => ({ ...r, pct: Math.round(printedPct(r.p) * 100), label: formatOdds(r.p, { style: "symbol" }) }));

/** The featured game, in the shape the email reads. */
const GAME = { win_pct: 0.64, playoff_now: 0.9, playoff_if_win: 0.95, playoff_if_loss: 0.8, myRecord: "8-4" } as WeekGame;

const barColor = (pct: number) => (pct >= 60 ? C.win : pct <= 40 ? C.loss : C.mid);

function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-mono text-[10px] uppercase tracking-[0.16em]" style={{ color: C.mute }}>
      {children}
    </div>
  );
}

function Dots({ n, color }: { n: number; color: string }) {
  return (
    <span className="inline-flex gap-1">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      ))}
    </span>
  );
}

export function SampleGameDay() {
  const expected = FORECAST.reduce((s, r) => s + r.p, 0);
  return (
    <div className="rounded-2xl p-3 shadow-2xl sm:p-4" style={{ background: "#F1ECE3" }}>
      <div className="flex items-center justify-between rounded-lg px-4 py-3" style={{ background: "#15181D" }}>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
          Dynasty General · Game day
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">Sample, shortened</span>
      </div>

      {/* Weekend forecast */}
      <div className="mt-3 rounded-lg p-4" style={{ background: C.card }}>
        <Kicker>Weekend forecast · chance to win</Kicker>
        <p className="mt-1.5 text-sm" style={{ color: C.ink2 }}>
          5,000 simulated seasons expect about <b style={{ color: C.ink }}>{expected.toFixed(1)} wins</b> from your {FORECAST.length} games.
        </p>
        <ul className="mt-2 flex flex-col gap-2">
          {FORECAST.map((r) => (
            <li key={r.league} className="grid grid-cols-[minmax(0,1fr)_38%_2.5rem] items-center gap-2">
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold leading-snug" style={{ color: r.color }}>{r.league}</span>
                <span className="block text-xs leading-snug" style={{ color: C.mute }}>vs {r.opp}</span>
              </span>
              <span className="h-3 rounded" style={{ background: "#EEE9DF" }}>
                <span className="block h-3 rounded" style={{ width: `${r.pct}%`, background: barColor(r.pct) }} />
              </span>
              <span className="text-right text-sm font-bold tabular-nums" style={{ color: C.ink }}>{r.label}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* One game */}
      <div className="mt-3 rounded-lg border-l-4 p-4" style={{ background: C.card, borderColor: LEAGUE.a }}>
        <div className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: LEAGUE.a }}>
          Couch GMs Dynasty <span style={{ color: C.mute }}>· Playoff favorite</span>
        </div>
        <div className="mt-1 text-[15px] font-semibold" style={{ color: C.ink }}>
          You <span style={{ color: C.mute }}>(8-4)</span> vs Taco Tuesday <span style={{ color: C.mute }}>(9-3)</span>
        </div>
        <p className="mt-1 text-sm leading-relaxed" style={{ color: C.ink2 }}>
          {stakesLine(GAME)} You average 131.4 points a week; they average 124.9.{" "}
          <b style={{ color: C.ink }}>Revenge game: they beat you 141.2 to 118.6 earlier this season.</b>
        </p>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: C.ink2 }}>
          <b style={{ color: C.ink }}>Lineup:</b>{" "}Start Jaylen Warren over Rachaad White at FLEX by 12:00 PM CT. Warren averages 14.8 points a game over 11 games to White&apos;s 9.6. White faces MIN, which has allowed the 3rd-fewest RB points in this league this season; Warren faces NYG, which has allowed the 2nd-most.
        </p>
      </div>

      {/* Root for / against */}
      <div className="mt-3 rounded-lg p-4" style={{ background: C.card }}>
        <Kicker>Root for, root against</Kicker>
        <div className="mt-2 border-l-4 pl-2 text-[13px] font-bold" style={{ borderColor: C.win, color: C.win }}>Root for</div>
        <ul className="mt-1 flex flex-col gap-1 text-sm" style={{ color: C.ink }}>
          <li className="flex items-center justify-between gap-2"><span>Ja&apos;Marr Chase <span style={{ color: C.mute }}>· CIN · 12:00 PM CT · For you in 3 leagues</span></span><Dots n={3} color={C.win} /></li>
          <li className="flex items-center justify-between gap-2"><span>Jalen Hurts <span style={{ color: C.mute }}>· PHI · 3:25 PM CT · For you in 2 leagues</span></span><Dots n={2} color={C.win} /></li>
        </ul>
        <div className="mt-3 border-l-4 pl-2 text-[13px] font-bold" style={{ borderColor: C.loss, color: C.loss }}>Root against</div>
        <ul className="mt-1 flex flex-col gap-1 text-sm" style={{ color: C.ink }}>
          <li className="flex items-center justify-between gap-2"><span>Bijan Robinson <span style={{ color: C.mute }}>· ATL · 12:00 PM CT · Against you in 2 leagues</span></span><Dots n={2} color={C.loss} /></li>
        </ul>
        <p className="mt-2 text-xs" style={{ color: C.mute }}>Games not yet started. One dot per league he starts in.</p>
      </div>
    </div>
  );
}
