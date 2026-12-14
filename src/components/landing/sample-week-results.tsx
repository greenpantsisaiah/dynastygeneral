/**
 * Sample of the Tuesday brief's week table (2026-12-10, scout email ask).
 *
 * Mirrors `weekHtml` in src/lib/email/trade-desk/render.ts: one row per
 * league with the result of the week that just finished, the record, and the
 * playoff chance now with the change since last Tuesday (`playoffDelta`,
 * the same rounding the email prints; a move of BIG_MOVE_PTS or more pops as
 * a filled pill). Claim C-011. League names are the homepage game-day
 * sample's made-up leagues (same three leagues, the Tuesday after), so the
 * two samples read as one person's week; last week's opponents are other
 * made-up managers, so no manager reads as two teams. No week number in copy (marketing
 * dates rule).
 */

import { formatOdds } from "@/lib/strategy/verdict/format-odds";
import { BIG_MOVE_PTS } from "@/lib/email/trade-desk/render";
import { playoffDelta } from "@/lib/email/trade-desk/model";
import type { LeagueWeek } from "@/lib/email/trade-desk/league-week";

const C = { card: "#FFFFFF", ink: "#15181D", ink2: "#46505E", mute: "#8A919C", rule: "#E6E0D4", win: "#1F7A4D", loss: "#AE3823" };

type Row = { league: string; kind: string; won: boolean; my: number; opp: number; oppName: string; record: string; now: number; before: number };

export const SAMPLE_WEEK_ROWS: Row[] = [
  { league: "Couch GMs Dynasty", kind: "Dynasty", won: true, my: 131.9, opp: 118.0, oppName: "Gravy Train", record: "8-4", now: 0.9, before: 0.76 },
  { league: "Bar League Dynasty", kind: "Dynasty", won: false, my: 102.6, opp: 110.3, oppName: "Monday Night Misery", record: "6-6", now: 0.46, before: 0.63 },
  { league: "Superflex Startup", kind: "Dynasty", won: true, my: 140.2, opp: 99.8, oppName: "Lucky Bounce", record: "5-7", now: 0.24, before: 0.17 },
];

const delta = (r: Row) => playoffDelta({ playoff_now: r.now, playoff_before: r.before } as LeagueWeek) ?? 0;

function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-mono text-[10px] uppercase tracking-[0.16em]" style={{ color: C.mute }}>
      {children}
    </div>
  );
}

export function SampleWeekResults() {
  const swing = [...SAMPLE_WEEK_ROWS].sort((a, b) => Math.abs(delta(b)) - Math.abs(delta(a)))[0];
  return (
    <div className="rounded-2xl p-3 shadow-xl sm:p-4" style={{ background: "#F1ECE3" }}>
      <div className="flex items-center justify-between rounded-lg px-4 py-3" style={{ background: "#15181D" }}>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Dynasty General · Tuesday</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">Sample, shortened</span>
      </div>
      <div className="mt-3 rounded-lg p-4" style={{ background: C.card }}>
        <Kicker>Last week across your {SAMPLE_WEEK_ROWS.length} leagues</Kicker>
        <table className="mt-2 w-full border-collapse text-left">
          <thead>
            <tr>
              <th className="pb-1.5 font-normal"><Kicker>League</Kicker></th>
              <th className="pb-1.5 pr-2 font-normal"><Kicker>Last week</Kicker></th>
              <th className="pb-1.5 text-right font-normal"><Kicker>Playoffs</Kicker></th>
            </tr>
          </thead>
          <tbody>
            {SAMPLE_WEEK_ROWS.map((r) => {
              const d = delta(r);
              const big = Math.abs(d) >= BIG_MOVE_PTS;
              const tone = d > 0 ? C.win : C.loss;
              return (
                <tr key={r.league} style={{ borderTop: `1px solid ${C.rule}` }}>
                  <td className="py-2.5 pr-2 align-top">
                    <div className="text-[13px] font-semibold leading-tight" style={{ color: C.ink }}>{r.league}</div>
                    <div className="whitespace-nowrap text-[11px]" style={{ color: C.mute }}>{r.kind} · {r.record}</div>
                  </td>
                  <td className="py-2.5 pr-2 align-top text-[13px] tabular-nums" style={{ color: C.ink2 }}>
                    <span className="whitespace-nowrap">
                    <span className="font-semibold" style={{ color: r.won ? C.win : C.loss }}>{r.won ? "W" : "L"}</span>{" "}
                    {r.won ? <><b style={{ color: C.ink }}>{r.my.toFixed(1)}</b>-{r.opp.toFixed(1)}</> : <>{r.my.toFixed(1)}-<b style={{ color: C.ink }}>{r.opp.toFixed(1)}</b></>}
                    </span>
                    <div className="text-[11px] leading-tight" style={{ color: C.mute }}>vs {r.oppName}</div>
                  </td>
                  <td className="whitespace-nowrap py-2.5 text-right align-top">
                    <span className="font-bold tabular-nums" style={{ color: C.ink, fontSize: big ? 17 : 15 }}>{formatOdds(r.now)}</span>
                    {d !== 0 && (
                      big ? (
                        <span className="ml-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold text-white" style={{ background: tone }}>{d > 0 ? "+" : "−"}{Math.abs(d)}</span>
                      ) : (
                        <span className="ml-1 text-[11px] font-semibold" style={{ color: tone }}>{d > 0 ? "+" : "−"}{Math.abs(d)}</span>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-[13px]" style={{ color: C.mute }}>
          The biggest swing: {swing.league}, where your playoff chance went from {formatOdds(swing.before)} to {formatOdds(swing.now)}.
        </p>
      </div>
    </div>
  );
}
