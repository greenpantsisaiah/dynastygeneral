import { analyst, type AnalystKey } from "@/components/landing/analysts";
import { sampleYears } from "@/lib/landing/sample-time";
import { fmtPct, playoffRange, RANGE_LABEL } from "@/lib/email/trade-desk/league-week";
import { STANCE_LABEL, STANCE_STOP, VOICE_NAME, sellLeaningCount, type TradeCard } from "@/lib/email/trade-desk/model";
import { avgTeamLine, ordinal, sellEffect } from "@/lib/email/trade-desk/render";
import { convene, type VoiceFacts, type VoiceName } from "@/lib/strategy/verdict/voices";

/**
 * A labeled SAMPLE of the weekly brief's trade card. Made-up league and
 * numbers, but every number and analyst line is produced by the brief's
 * own code (voices.ts `convene`, render.ts tiles, format-odds rounding),
 * so the sample can only show what the real card can print. 2026-12-04:
 * the hand-written sample printed "12%" (the brief rounds odds to 5) and a
 * Strategist "Sell now" at title odds above an average team's, a pairing
 * the engine never produces; evals/marketing-samples.test.tsx locks this.
 */

export const SAMPLE_TRADE_FACTS: VoiceFacts = {
  teams: 8,
  title_pct: 0.1,
  playoff_pct: 0.45,
  title_delta: -0.05,
  value_kept_by_selling: 9,
  roster_retained_share: 0.88,
};
export const SAMPLE_TRADE_CONTEXT = { player: "your WR1", record: "6-6" };
/** Where this team ranks by title odds in the made-up league. */
const TITLE_RANK = 5;

export const SAMPLE_TRADE_PANEL = convene(SAMPLE_TRADE_FACTS, undefined, SAMPLE_TRADE_CONTEXT);

const STANCES = (Object.keys(STANCE_STOP) as (keyof typeof STANCE_STOP)[]).sort(
  (a, b) => STANCE_STOP[a] - STANCE_STOP[b],
);
const VOICE_KEY: Record<VoiceName, AnalystKey> = {
  moneyball: "moneyballer",
  strategist: "strategist",
  gambler: "gambler",
};
/** The brief lists the analysts in this order. */
const ORDER: VoiceName[] = ["strategist", "moneyball", "gambler"];

/** The fields `sellEffect` / `avgTeamLine` read, shaped as the real card. */
const CARD = {
  lead: {
    title_delta: SAMPLE_TRADE_FACTS.title_delta,
    title_pct_if_sold: SAMPLE_TRADE_FACTS.title_pct + SAMPLE_TRADE_FACTS.title_delta,
    decay: { value_lost: SAMPLE_TRADE_FACTS.value_kept_by_selling },
  },
} as unknown as TradeCard;
const VERDICT = {
  league: { fair_title_share: 1 / SAMPLE_TRADE_FACTS.teams },
} as unknown as TradeCard["verdict"];

export function SampleTradeCard() {
  const y = sampleYears(new Date());
  const f = SAMPLE_TRADE_FACTS;
  const eff = sellEffect(CARD);
  const placement = new Map(SAMPLE_TRADE_PANEL.voices.map((v) => [v.voice, STANCE_STOP[v.stance]]));
  const keeper = SAMPLE_TRADE_PANEL.voices.find((v) => v.stance === "push" || v.stance === "lean_push");
  const keepNote = keeper ? ` The ${VOICE_NAME[keeper.voice]} would keep him anyway.` : "";
  const lines = ORDER.map((name) => SAMPLE_TRADE_PANEL.voices.find((v) => v.voice === name)!);
  return (
    <div className="rounded-lg border border-border-soft bg-surface px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
          Sample · Worth trying · 1 of 2
        </div>
        <span className="rounded-full border border-border-strong px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
          Trade before Thursday, 7:15 PM CT
        </span>
      </div>
      <p className="mt-3 text-lg font-semibold leading-snug text-foreground">
        Offer your 30-year-old WR1 to Dad Bod Squad, who is short a starting WR.
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <Tile
          label="Playoffs"
          value={RANGE_LABEL[playoffRange(f.playoff_pct)]}
          note={`${fmtPct(f.playoff_pct)} · ${ordinal(TITLE_RANK)} of ${f.teams} by odds`}
        />
        <Tile label="Win the league" value={fmtPct(f.title_pct)} note={avgTeamLine(VERDICT)} />
        <Tile label="If you sell him" value={eff.big.replace("&minus;", "\u2212")} note={eff.sub} />
      </div>

      <div className="mt-5">
        <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
          Where the three analysts land
        </div>
        <div className="mt-2 grid grid-cols-5 gap-1 text-center">
          {STANCES.map((label, col) => {
            const here = ORDER.filter((v) => placement.get(v) === col).map((v) => VOICE_KEY[v]);
            return (
              <div key={label} className="flex flex-col items-center gap-1">
                <div className="flex min-h-[44px] flex-col items-center justify-end gap-1">
                  {here.map((k) => (
                    <Dot key={k} k={k} />
                  ))}
                </div>
                <div className="h-px w-full bg-border-strong" />
                <span className="text-[10px] leading-tight text-muted-2">{STANCE_LABEL[label]}</span>
              </div>
            );
          })}
        </div>
        <ul className="mt-4 space-y-2.5">
          {lines.map((l) => {
            const k = VOICE_KEY[l.voice];
            const a = analyst(k);
            return (
              <li key={k} className="flex gap-2.5 text-sm leading-snug">
                <Dot k={k} />
                <span className="text-muted">
                  <span className="font-semibold text-foreground">
                    {a.name.replace("The ", "")} · {STANCE_LABEL[l.stance]}.
                  </span>{" "}
                  {l.line}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-4 rounded-md border border-border-strong bg-surface-2 px-3 py-3 text-sm">
        <span className="font-semibold text-foreground">
          {sellLeaningCount(SAMPLE_TRADE_PANEL)} of 3 lean sell, if the price is right.
        </span>{" "}
        <span className="text-muted">
          {`Ask Dad Bod Squad for a young RB off their bench plus their ${y.nextDraft} 2nd, about even by the engine's trade values. Their ${y.nextDraft} 1st would be a great return. If nobody pays full value, keeping him is a fine outcome.${keepNote}`}
        </span>
      </div>

      <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-2">
        Illustrative numbers · real briefs use 5,000 simulated seasons of your
        league
      </p>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-md border border-border-soft bg-surface-2 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-[0.1em] text-muted-2">{label}</div>
      <div className="mt-0.5 text-xl font-semibold text-foreground">{value}</div>
      <div className="text-[11px] text-muted-2">{note}</div>
    </div>
  );
}

function Dot({ k }: { k: AnalystKey }) {
  const a = analyst(k);
  return (
    <span
      aria-label={a.name}
      title={a.name}
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
      style={{ backgroundColor: a.color }}
    >
      {a.initial}
    </span>
  );
}
