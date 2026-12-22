/**
 * Backtest comparison chart: one row per prediction horizon, every source's
 * Spearman score. Reads the same published rows as /scoreboard through
 * `readScoreboard`, so the two pages cannot print different numbers for one
 * cell (typed values here read 0.393 for 2022 while /scoreboard read 0.4415).
 */

import { backtestMargins, dedupeNewest, readScoreboard } from "@/lib/scoreboard/rows";

type ModelKey = "dg" | "ktc" | "fp_ecr" | "fp_adp";

const ROW_LABELS: Record<ModelKey, { label: string; tone: string }> = {
  dg: { label: "Dynasty General v1", tone: "bg-accent" },
  fp_ecr: { label: "FantasyPros ECR", tone: "bg-muted-2" },
  fp_adp: { label: "FantasyPros ADP", tone: "bg-muted-2" },
  ktc: { label: "KeepTradeCut", tone: "bg-muted-2" },
};

const MODEL_VERSION: Record<ModelKey, string> = {
  dg: "dynasty_general_v0_signals@1qb",
  fp_ecr: "fantasypros_ecr@1qb",
  fp_adp: "fantasypros_adp@1qb",
  ktc: "ktc@1qb",
};
const MODELS = Object.keys(MODEL_VERSION) as ModelKey[];
const PLACE = ["1st", "2nd", "3rd", "4th"];
const YEARS = [2024, 2023, 2022];

function horizons(rows: ReturnType<typeof readScoreboard>) {
  const cells = dedupeNewest(rows).filter((r) => r.loss_function.startsWith("dynasty_v0_") && r.format === "1qb");
  return YEARS.map((year) => {
    const values: Partial<Record<ModelKey, number>> = {};
    let window = "";
    for (const m of MODELS) {
      const row = cells.find((r) => r.model_version === MODEL_VERSION[m] && Number(r.prediction_year) === year);
      if (row) {
        values[m] = Number(row.spearman);
        window = row.years_in_window;
      }
    }
    const dg = values.dg ?? 0;
    const above = MODELS.filter((m) => (values[m] ?? 0) > dg).length;
    return { horizon: `${window}-year cumulative`, year: `predicted ${year}`, values, place: PLACE[above] };
  });
}

const MAX_X = 0.6;

export function SpearmanChart() {
  const rows = readScoreboard();
  const margins = backtestMargins(rows, YEARS);
  return (
    <div className="rounded-lg border border-border-soft bg-surface px-5 py-6">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
        Backtest, by horizon
      </div>
      <p className="mt-1 text-sm text-muted">
        Spearman rank correlation between each source's preseason
        ranking and actual cumulative fantasy points scored over the
        post-prediction window. Higher is better. Top-100 dynasty pool.
      </p>

      <div className="mt-5 space-y-5">
        {horizons(rows).map((row) => (
          <div key={row.horizon}>
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-foreground">
                  {row.horizon}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
                  {row.year}
                </div>
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent">
                {`We placed ${row.place} of 4`}
              </div>
            </div>
            <div className="mt-2 space-y-1">
              {MODELS.map((m) => {
                const v = row.values[m];
                if (v == null) return null;
                const pct = (v / MAX_X) * 100;
                const isDg = m === "dg";
                return (
                  <div key={m} className="flex items-center gap-2 text-xs">
                    <div
                      className={`w-[156px] shrink-0 font-mono uppercase ${
                        isDg ? "text-accent" : "text-muted-2"
                      }`}
                    >
                      {ROW_LABELS[m].label}
                    </div>
                    <div className="flex-1 overflow-hidden rounded-sm bg-surface-2">
                      <div
                        className={`h-3 ${
                          isDg ? "bg-accent" : "bg-muted-2/40"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div
                      className={`min-w-[44px] text-right font-mono ${
                        isDg ? "text-foreground" : "text-muted-2"
                      }`}
                    >
                      {v.toFixed(3)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <p className="mt-6 text-xs leading-relaxed text-muted">
        Each score carries a 95% margin of ±{margins.cellMin.toFixed(2)} to ±
        {margins.cellMax.toFixed(2)} (62 to 91 players per cell), wider than
        almost every gap above, so read this as a record, not a ranking of
        sources. Every cell and the method are on the scoreboard.
      </p>
    </div>
  );
}
