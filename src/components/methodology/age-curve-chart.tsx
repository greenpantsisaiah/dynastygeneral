/**
 * Per-position age-curve charts for /methodology. Every point is the
 * engine's own canonical, `ageRetention(position, age)`, and the shaded
 * peak shelf is `agePeakBand(position)` (src/lib/players/age-curve.ts,
 * CANONICAL_SOURCES "Age effect"). Nothing is typed here, so the chart
 * moves when the curve does (#765: the chart used to draw hand-typed
 * steps from a retired lane curve).
 */
import { ageRetention, agePeakBand, type SkillPosition } from "@/lib/players/age-curve";

export type AgePoint = { age: number; mult: number };

export type PositionCurve = {
  position: SkillPosition;
  peak: [number, number];
  points: AgePoint[];
};

export const AGE_MIN = 20;
export const AGE_MAX = 36;
const POSITIONS: SkillPosition[] = ["RB", "WR", "TE", "QB"];

/** The plotted curves: one point per year of age, each read from ageRetention. */
export function ageCurves(): PositionCurve[] {
  return POSITIONS.map((position) => {
    const points: AgePoint[] = [];
    for (let age = AGE_MIN; age <= AGE_MAX; age++) points.push({ age, mult: ageRetention(position, age) });
    return { position, peak: agePeakBand(position), points };
  });
}

/** "RB at 29: 59% of peak production" for the line a reader can check against a player card. */
function readout(position: SkillPosition, age: number): string {
  return `${position} at ${age}: ${Math.round(ageRetention(position, age) * 100)}% of peak production`;
}

const CHART_W = 220;
const CHART_H = 110;
const PAD_X = 24;
const PAD_Y_TOP = 10;
const PAD_Y_BOTTOM = 18;

function ageToX(age: number): number {
  return PAD_X + ((age - AGE_MIN) / (AGE_MAX - AGE_MIN)) * (CHART_W - PAD_X * 2);
}

function multToY(mult: number): number {
  const h = CHART_H - PAD_Y_TOP - PAD_Y_BOTTOM;
  return PAD_Y_TOP + (1 - mult) * h;
}

export function AgeCurveChart() {
  return (
    <div className="rounded-lg border border-border-soft bg-surface px-5 py-6">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
        Age curves, per position
      </div>
      <p className="mt-1 text-sm text-muted">
        The line is the engine's age curve: the share of peak production
        a player keeps at each age, 20 to 36. The shaded region is the
        peak, where the curve reads 100%. Outside it the curve falls
        off smoothly, with no cliff at a birthday.
      </p>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        {ageCurves().map((c) => (
          <PositionPanel key={c.position} curve={c} />
        ))}
      </div>
      <p className="mt-5 text-xs leading-relaxed text-muted">
        Two reads from the curve: {readout("RB", 28)};{" "}
        {readout("RB", 29)}. The RB, WR and TE peak windows follow the
        Apex per-position peak-age series; the RB drop from 28 to 29 is
        calibrated to Northwestern Sports Analytics (2020), which measured
        about a quarter of PPR points a game. The QB line is the base
        curve; elite quarterbacks age more slowly, so a quarterback&apos;s
        value also reads his tier.
      </p>
    </div>
  );
}

function PositionPanel({ curve }: { curve: PositionCurve }) {
  const peakX1 = ageToX(curve.peak[0]);
  const peakX2 = ageToX(curve.peak[1]);
  const pathD = curve.points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${ageToX(p.age).toFixed(1)} ${multToY(p.mult).toFixed(1)}`)
    .join(" ");

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-semibold text-foreground">
          {curve.position}
        </div>
        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent">
          peak {curve.peak[0]} to {curve.peak[1]}
        </div>
      </div>
      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        className="mt-2 w-full"
        role="img"
        aria-label={`${curve.position} age curve. Peak ${curve.peak[0]} to ${curve.peak[1]}. ${readout(curve.position, curve.peak[1] + 3)}.`}
      >
        <rect
          x={peakX1}
          y={multToY(1)}
          width={peakX2 - peakX1}
          height={CHART_H - PAD_Y_BOTTOM - multToY(1)}
          fill="var(--accent)"
          fillOpacity={0.1}
        />
        <line
          x1={PAD_X}
          x2={CHART_W - PAD_X}
          y1={CHART_H - PAD_Y_BOTTOM}
          y2={CHART_H - PAD_Y_BOTTOM}
          stroke="var(--border-soft)"
          strokeWidth={0.5}
        />
        <path
          d={pathD}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={1.5}
        />
        {curve.points
          .filter((p) => p.age % 4 === 0 || p.age === AGE_MIN || p.age === AGE_MAX)
          .map((p) => (
            <text
              key={p.age}
              x={ageToX(p.age)}
              y={CHART_H - 4}
              fontSize={10}
              textAnchor="middle"
              fill="var(--muted-2)"
              fontFamily="ui-monospace, monospace"
            >
              {p.age}
            </text>
          ))}
        <text
          x={PAD_X - 3}
          y={multToY(1) + 3}
          textAnchor="end"
          fontSize={10}
          fill="var(--muted-2)"
          fontFamily="ui-monospace, monospace"
        >
          100%
        </text>
        <text
          x={PAD_X - 3}
          y={multToY(0)}
          textAnchor="end"
          fontSize={10}
          fill="var(--muted-2)"
          fontFamily="ui-monospace, monospace"
        >
          0%
        </text>
      </svg>
    </div>
  );
}
