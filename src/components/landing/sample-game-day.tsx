/**
 * Homepage sample of the Sunday game-day email (2026-11-29).
 *
 * Mirrors the real sections, in the real order, of the option A email
 * (gameday15, PR #431; src/lib/email/game-day/email.ts): weekend forecast
 * bars from 5,000 simulated seasons (games.ts `renderForecastHtml`), one
 * "Your moves" panel with Lineups, Waivers and Trades (moves.ts
 * `renderMovesHtml`), then root for / root against (`renderRootHtml`).
 * The per-game cards and the revenge-game line were cut from the email, so
 * they are not shown here. League and manager names are made up; players
 * and numbers are illustrative. Odds print through the email's own
 * format-odds rounding, so the sample can never show a "64%" the email
 * would print as "65%" (evals/marketing-samples.test.tsx).
 */

import { formatOdds, printedPct } from "@/lib/strategy/verdict/format-odds";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", win: "#1F7A4D", loss: "#AE3823", mid: "#C08A1E" };
const LEAGUE = { a: "#C2410C", b: "#1D4ED8", c: "#047857" };

const FORECAST = [
  { league: "Couch GMs Dynasty", opp: "Taco Tuesday", p: 0.64, color: LEAGUE.a },
  { league: "Bar League Dynasty", opp: "Dad Bod Squad", p: 0.51, color: LEAGUE.b },
  { league: "Superflex Startup", opp: "Gridiron Gurus", p: 0.33, color: LEAGUE.c },
].map((r) => ({ ...r, pct: Math.round(printedPct(r.p) * 100), label: formatOdds(r.p, { style: "symbol" }) }));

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

function PartHead({ n, title, summary }: { n: number; title: string; summary: string }) {
  return (
    <div className={n === 1 ? "mt-3" : "mt-4 border-t-2 pt-3"} style={{ borderColor: C.rule }}>
      <span className="text-[16px] font-bold" style={{ color: C.ink }}>{n}. {title}</span>{" "}
      <span className="text-sm" style={{ color: C.ink2 }}>{summary}</span>
    </div>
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
                <span className="block truncate text-[13px] font-semibold" style={{ color: r.color }}>{r.league}</span>
                <span className="block truncate text-xs" style={{ color: C.mute }}>vs {r.opp}</span>
              </span>
              <span className="h-3 rounded" style={{ background: "#EEE9DF" }}>
                <span className="block h-3 rounded" style={{ width: `${r.pct}%`, background: barColor(r.pct) }} />
              </span>
              <span className="text-right text-sm font-bold tabular-nums" style={{ color: C.ink }}>{r.label}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Your moves: Lineups, Waivers, Trades (moves.ts renderMovesHtml) */}
      <div className="mt-3 rounded-lg p-4" style={{ background: C.card }}>
        <Kicker>Your moves</Kicker>
        <p className="mt-1.5 text-sm" style={{ color: C.ink2 }}>Lineups, waivers and trades, in that order, every week.</p>

        <PartHead n={1} title="Lineups" summary="1 move now, 1 check at 11:30 AM CT" />
        <div className="mt-2 flex gap-2 border-b pb-2.5" style={{ borderColor: C.rule }}>
          <span className="text-sm font-bold" style={{ color: C.mid }}>1</span>
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-[0.04em]" style={{ color: LEAGUE.a }}>
              Couch GMs Dynasty <span className="font-mono font-normal" style={{ color: C.mute }}>· by 12:00 PM CT</span>
            </div>
            <div className="mt-0.5 text-[15px] font-semibold" style={{ color: C.ink }}>Start Jaylen Warren over Rachaad White at FLEX</div>
            <div className="mt-0.5 text-[13px]" style={{ color: C.ink2 }}>Warren averages 14.8 points a game over 11 games to White&apos;s 9.6.</div>
            <span className="mt-2 inline-block rounded-md px-2.5 py-1.5 text-xs font-bold text-white" style={{ background: C.ink }}>Fix Couch GMs lineup &rarr;</span>
          </div>
        </div>
        <div className="mt-2.5 text-[13px] font-bold" style={{ color: C.ink }}>
          Inactives check, 11:30 AM CT <span className="font-normal" style={{ color: C.ink2 }}>· act only if a player is ruled out</span>
        </div>
        <div className="mt-1 grid grid-cols-[40%_minmax(0,1fr)] gap-2 border-b py-1.5 text-sm" style={{ borderColor: C.rule, color: C.ink }}>
          <span className="font-semibold">&#9744; Mark Andrews</span>
          <span><span className="text-[11px] font-bold uppercase" style={{ color: LEAGUE.c }}>Superflex Startup</span> Start Brenton Strange</span>
        </div>
        <p className="mt-2.5 text-[13px]" style={{ color: C.ink2 }}>
          <b style={{ color: C.ink }}>No changes needed.</b> Bar League Dynasty: already optimal.
        </p>

        <PartHead n={2} title="Waivers" summary="1 claim from this week's brief is still open" />
        <div className="mt-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.04em]" style={{ color: LEAGUE.b }}>Bar League Dynasty</div>
          <div className="mt-0.5 text-[15px] font-semibold" style={{ color: C.ink }}>Add Tyler Allgeier, drop Kendre Miller</div>
          <div className="mt-0.5 text-[13px]" style={{ color: C.ink2 }}>Only 1 healthy RB for 2 starting spots: Chuba Hubbard is Out.</div>
        </div>

        <PartHead n={3} title="Trades" summary="closed in every league" />
        <p className="mt-1.5 text-[13px]" style={{ color: C.ink2 }}>Every league is past its trade deadline.</p>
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
