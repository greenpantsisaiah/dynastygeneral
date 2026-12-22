/**
 * Prediction registry (stats steward, reviewed like code).
 *
 * Every number the product shows a user is a prediction. Each prediction
 * TYPE is registered here before it ships: the theory and its sources, the
 * exact metric, when and how it resolves, the baseline it must beat, the
 * success bar (written BEFORE any data is seen), and a status on the ladder
 * hypothesis -> provisional -> validated -> retired.
 *
 * Rules:
 * - Only the stats steward changes `status`, and only with evidence in
 *   `status_evidence` (a lab note or ledger query). Never move a bar after
 *   seeing data: a new bar is a new `version`.
 * - Rows are logged to the `prediction_log` ledger (migration 0024), or to
 *   a CSV frozen by commit in docs/team/ledger/predictions until a job
 *   writes that type.
 * - Planned enforcement: the product may only show a number whose type is
 *   registered here (CI check requested from an engineer, modelled on the
 *   canonical-source lints in evals/anti-patterns.test.ts).
 *
 * Sources cite RESEARCH_CORPUS.md entries by name.
 */

export type PredictionStatus =
  | "hypothesis"
  | "provisional"
  | "validated"
  | "retired";

/** `rps`: ranked probability score, Brier for an ordered outcome such as a seed. */
export type ScoringRule = "brier" | "log_loss" | "rmse" | "rps" | "spearman" | "hit_rate";

export interface PredictionType {
  /** `<name>@v<N>`; a changed bar or metric is a new version. */
  id: string;
  title: string;
  /** Short reader words for a user surface ("title odds"). Never print `id` to a user (#194, #565). */
  label?: string;
  /** Why we expect this to be predictive, with corpus sources. */
  theory: string;
  sources: string[];
  /** Exact quantity predicted, with units and range. */
  metric: string;
  /** When a logged row resolves and what outcome it is scored against. */
  resolution_rule: string;
  /** The naive prediction logged at the same moment for comparison. */
  baseline: string;
  scoring: ScoringRule[];
  /** Pre-registered bar to move hypothesis -> provisional -> validated. */
  success_bar: { provisional: string; validated: string };
  /** How rows get into the ledger. */
  logging: Array<"shadow_weekly" | "surfaced_advice" | "cohort">;
  status: PredictionStatus;
  /** Date (YYYY-MM-DD) the success bar was written. Must predate any scored row. */
  bar_registered: string;
  /** Link to the lab note or query that justified the current status. Empty for hypothesis. */
  status_evidence: string;
  /** Known gaps, open questions, or why this type is not yet computable. */
  notes?: string;
}

export const PREDICTION_TYPES: PredictionType[] = [
  {
    id: "playoff_odds@v1",
    title: "P(playoffs): probability a team makes its league's playoffs this season",
    theory:
      "Season outcomes are points-for driven with large weekly variance. Simulating the remaining schedule from each roster's projected weekly points (mean and spread) should beat a standings-only read, because standings early in the season are mostly noise while roster strength is persistent.",
    sources: [
      "Brier 1950 (strictly proper scoring rule)",
      "DRatings, Log Loss vs. Brier Score",
      "FiveThirtyEight, How Well Did Our Sports Predictions Hold Up (public Brier benchmark range)",
    ],
    metric:
      "Probability in [0, 1] that the team holds a playoff seed at regular-season end, per league settings (playoff_teams, tiebreak by points-for).",
    resolution_rule:
      "Resolves the day after the league's final regular-season week (Sleeper settings.playoff_week_start - 1). Outcome 1 if the roster is seeded into the winners bracket, else 0.",
    baseline:
      "Standings-proportional: current win% rank mapped to playoff_teams / total_teams, with ties broken by points-for. Before week 1, the base rate playoff_teams / total_teams.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-seasons from at least 20 leagues, Brier lower than baseline with the paired bootstrap 90% CI of the difference excluding zero.",
      validated:
        "Over at least 600 resolved team-seasons across two seasons, Brier skill score vs baseline >= 0.05 with 95% CI excluding zero, AND reliability: every decile bin with n >= 30 within 10 percentage points of observed frequency.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "retired",
    bar_registered: "2026-11-23",
    status_evidence: "Superseded by playoff_odds@v2 on 2026-11-29 (PR #232, known-absence correction). No row was ever logged under v1: the prediction_log ledger did not exist yet.",
    notes:
      "Computed by simulateSeason (src/lib/strategy/verdict/season-sim.ts), registered in CANONICAL_SOURCES.md 'Season simulator'. Roster strength is this season's shrunk weekly average; a projection-based mean is a later version.",
  },
  {
    id: "playoff_odds@v2",
    title: "P(playoffs): probability a team makes its league's playoffs this season",
    label: "playoff odds",
    theory:
      "Season outcomes are points-for driven with large weekly variance. Simulating the remaining schedule from each roster's projected weekly points (mean and spread) should beat a standings-only read, because standings early in the season are mostly noise while roster strength is persistent.",
    sources: [
      "Brier 1950 (strictly proper scoring rule)",
      "DRatings, Log Loss vs. Brier Score",
      "FiveThirtyEight, How Well Did Our Sports Predictions Hold Up (public Brier benchmark range)",
    ],
    metric:
      "Probability in [0, 1] that the team holds a playoff seed at regular-season end, per league settings (playoff_teams, tiebreak by points-for).",
    resolution_rule:
      "Resolves the day after the league's final regular-season week (Sleeper settings.playoff_week_start - 1). Outcome 1 if the roster is seeded into the winners bracket, else 0.",
    baseline:
      "Standings-proportional: current win% rank mapped to playoff_teams / total_teams, with ties broken by points-for. Before week 1, the base rate playoff_teams / total_teams.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-seasons from at least 20 leagues, Brier lower than baseline with the paired bootstrap 90% CI of the difference excluding zero.",
      validated:
        "Over at least 600 resolved team-seasons across two seasons, Brier skill score vs baseline >= 0.05 with 95% CI excluding zero, AND reliability: every decile bin with n >= 30 within 10 percentage points of observed frequency.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-11-29",
    status_evidence: "",
    notes:
      "Model change from v1: before simulating, each starter Sleeper lists as Out, IR, PUP or suspended comes off his roster's weekly mean for the weeks he will miss (computeKnownAbsences in src/lib/strategy/verdict/from-sleeper.ts: start share x (started ppg minus the next healthy non-starter at his position)). Absence lengths are NFL rule floors (IR/PUP 4 games minus games already missed, Out and suspended 1) until a measured table ships as v3. Same metric, baseline and bars as v1, re-registered 2026-11-29 before any row was scored. Computed by simulateSeason (src/lib/strategy/verdict/season-sim.ts), registered in CANONICAL_SOURCES.md 'Season simulator'. Roster strength is this season's shrunk weekly average; a projection-based mean is a later version.",
  },
  {
    id: "title_odds@v1",
    title: "P(title): probability a team wins its league championship this season",
    theory:
      "Same simulator as playoff_odds, run through the playoff bracket. Title odds are concentrated in the top of the points distribution, so a roster-strength model should separate favorites better than standings.",
    sources: ["Brier 1950", "DRatings, Log Loss vs. Brier Score"],
    metric: "Probability in [0, 1] that the team wins the winners-bracket final.",
    resolution_rule:
      "Resolves the day after the league's championship week. Outcome 1 for the champion roster, else 0.",
    baseline:
      "Uniform over current playoff-position teams: 1 / playoff_teams for teams currently in a playoff seat, 0 otherwise. Before week 1, 1 / total_teams.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-seasons from at least 20 leagues, log loss lower than baseline with the paired bootstrap 90% CI of the difference excluding zero.",
      validated:
        "Over at least 600 resolved team-seasons across two seasons, log-loss skill vs baseline >= 0.03 with 95% CI excluding zero, and the summed predicted titles per league within 0.05 of 1.0 on every logged snapshot.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "retired",
    bar_registered: "2026-11-23",
    status_evidence: "Superseded by title_odds@v2 on 2026-11-29 (PR #232, known-absence correction). No row was ever logged under v1: the prediction_log ledger did not exist yet.",
    notes: "Rare-event outcome (1 per league per season): expect wide intervals; do not surface as a headline number before provisional.",
  },
  {
    id: "title_odds@v2",
    title: "P(title): probability a team wins its league championship this season",
    label: "title odds",
    theory:
      "Same simulator as playoff_odds, run through the playoff bracket. Title odds are concentrated in the top of the points distribution, so a roster-strength model should separate favorites better than standings.",
    sources: ["Brier 1950", "DRatings, Log Loss vs. Brier Score"],
    metric: "Probability in [0, 1] that the team wins the winners-bracket final.",
    resolution_rule:
      "Resolves the day after the league's championship week. Outcome 1 for the champion roster, else 0.",
    baseline:
      "Uniform over current playoff-position teams: 1 / playoff_teams for teams currently in a playoff seat, 0 otherwise. Before week 1, 1 / total_teams.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-seasons from at least 20 leagues, log loss lower than baseline with the paired bootstrap 90% CI of the difference excluding zero.",
      validated:
        "Over at least 600 resolved team-seasons across two seasons, log-loss skill vs baseline >= 0.03 with 95% CI excluding zero, and the summed predicted titles per league within 0.05 of 1.0 on every logged snapshot.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-11-29",
    status_evidence: "",
    notes: "Model change from v1: before simulating, each starter Sleeper lists as Out, IR, PUP or suspended comes off his roster's weekly mean for the weeks he will miss (computeKnownAbsences in src/lib/strategy/verdict/from-sleeper.ts: start share x (started ppg minus the next healthy non-starter at his position)). Absence lengths are NFL rule floors (IR/PUP 4 games minus games already missed, Out and suspended 1) until a measured table ships as v3. Same metric, baseline and bars as v1, re-registered 2026-11-29 before any row was scored. Rare-event outcome (1 per league per season): expect wide intervals; do not surface as a headline number before provisional.",
  },
  {
    id: "title_odds@v3",
    title: "P(title) in the bracket: probability a team wins its league championship, simulated from Sleeper's live playoff bracket",
    label: "title odds in the bracket",
    theory:
      "Once the fantasy playoffs start, the title is decided by a known bracket, not by standings. Simulating the remaining bracket matches (with byes, decided games and reseeding) from the same shrunk weekly means and pooled variance as v2 should be sharper and better calibrated than a season simulation that guesses the bracket.",
    sources: ["Brier 1950", "DRatings, Log Loss vs. Brier Score"],
    metric: "Probability in [0, 1] that the team wins the winners-bracket final, from simulateBracket over Sleeper's winners_bracket.",
    resolution_rule:
      "Resolves the day after the league's championship week. Outcome 1 for the champion roster, else 0.",
    baseline:
      "Uniform over teams still alive in the winners bracket: 1 / alive teams for each, 0 otherwise.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-weeks from at least 20 leagues, log loss lower than baseline with the paired bootstrap 90% CI of the difference excluding zero.",
      validated:
        "Over at least 600 resolved team-weeks across two seasons, log-loss skill vs baseline >= 0.03 with 95% CI excluding zero, and the summed predicted titles per league within 0.01 of 1.0 on every logged snapshot.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-12-09",
    status_evidence: "",
    notes: "In-bracket only: from playoff_week_start until the final, loadPlayoffOdds (src/lib/strategy/verdict/playoff-odds.ts). title_odds@v2 still owns the regular season. Same weekly model and known-absence correction as v2; the change is the bracket (byes, decided matches, reseeding by standings for leagues with playoff_seed_type 1, placement games off the title path). Issue #324. Rare-event outcome: expect wide intervals.",
  },
  {
    id: "seed_odds@v1",
    title: "Projected seed: probability of each playoff seed before the bracket is posted",
    label: "projected seed",
    theory:
      "Until playoff_week_start Sleeper posts no bracket, so a team has no seed or opponent line. The season simulator already orders every simulated regular season by wins, then points for, which is how Sleeper seeds. Counting those orders gives a seed distribution, and the same schedule and scoring information that made playoff_odds@v2 beat the standings should beat reading the standings as final.",
    sources: ["Brier 1950 (strictly proper scoring rule)", "Epstein 1969 (ranked probability score)"],
    metric:
      "For each team, a probability in [0, 1] for each outcome 1 to playoff_teams plus missed, summing to 1. To be computed by simulateSeason (src/lib/strategy/verdict/season-sim.ts), which does not return seeds yet.",
    resolution_rule:
      "Resolves the day Sleeper posts the league's winners bracket. Outcome is the team's seed by regular-season wins (a tie is half), then points for (bracketSeeds), or missed when the roster is not in the bracket.",
    baseline:
      "Standings as final: probability 1 on the seed today's standings give (bracketSeeds), or on missed.",
    scoring: ["rps"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-seasons from at least 20 leagues, ranked probability score lower than baseline with the paired bootstrap 90% CI of the difference, resampled by league, excluding zero.",
      validated:
        "Over at least 600 resolved team-seasons across two seasons, ranked probability skill vs baseline >= 0.05 with 95% CI, resampled by league, excluding zero.",
    },
    logging: ["shadow_weekly"],
    status: "hypothesis",
    bar_registered: "2026-12-22",
    status_evidence: "",
    notes:
      "Registered for #667 before any row exists. The 2026 brackets are already posted, so the first rows are the 2027 season's. Seeds within a league are not independent, so intervals resample leagues.",
  },
  {
    id: "bye_odds@v1",
    title: "P(first-round bye): probability a team gets a playoff bye before the bracket is posted",
    label: "bye odds",
    theory:
      "The bye goes to the top seeds, so it is seed_odds@v1 summed over the seeds that skip round 1. It is registered apart because it is the number a manager acts on and it has a yes or no outcome.",
    sources: ["Brier 1950 (strictly proper scoring rule)"],
    metric:
      "Probability in [0, 1] that the team skips round 1 of the winners bracket. Leagues whose bracket has no bye are out of scope. To be computed by simulateSeason, which does not return byes yet.",
    resolution_rule:
      "Resolves the day Sleeper posts the league's winners bracket. Outcome 1 if the roster is set in a round 2 match and in no round 1 match, else 0.",
    baseline: "Standings as final: 1 if today's standings (bracketSeeds) put the team in a bye seed, else 0.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 resolved team-seasons from at least 20 leagues, Brier lower than baseline with the paired bootstrap 90% CI of the difference, resampled by league, excluding zero.",
      validated:
        "Over at least 600 resolved team-seasons across two seasons, Brier skill vs baseline >= 0.05 with 95% CI, resampled by league, excluding zero, and every decile bin with n >= 30 within 10 percentage points of observed frequency.",
    },
    logging: ["shadow_weekly"],
    status: "hypothesis",
    bar_registered: "2026-12-22",
    status_evidence: "",
    notes: "Registered for #667 before any row exists; first rows are the 2027 season's.",
  },
  {
    id: "title_odds_delta@v1",
    title: "Delta title odds: change in P(title) a proposed move (trade, add, lineup) causes",
    theory:
      "Contend-or-sell advice is a claim that a move shifts title odds. The delta is the title_odds simulator run on the roster with and without the move.",
    sources: ["Brier 1950"],
    metric:
      "Signed difference in percentage points: P(title | move) minus P(title | no move), at the moment of advice.",
    resolution_rule:
      "Not directly observable (the counterfactual roster never plays). Scored as a cohort: each surfaced delta logs both P(title) values; when the season resolves, the ACTED branch is scored as a title_odds row, and cohorts of moves with predicted delta above +X are compared to matched non-acting teams.",
    baseline: "Zero: the move does not change title odds.",
    scoring: ["brier"],
    success_bar: {
      provisional:
        "title_odds@v1 has reached provisional (the delta is only as good as the simulator).",
      validated:
        "title_odds@v1 validated AND, over at least 100 acted moves with predicted delta >= +3 points, realized title rate of acting teams exceeds matched non-acting teams with 90% CI excluding zero.",
    },
    logging: ["surfaced_advice", "cohort"],
    status: "retired",
    bar_registered: "2026-11-23",
    status_evidence: "Superseded by title_odds_delta@v2 on 2026-11-29 (PR #232, known-absence correction). No row was ever logged under v1: the prediction_log ledger did not exist yet.",
    notes: "Gated on title_odds@v1. Never show a delta without the two underlying probabilities on tap.",
  },
  {
    id: "title_odds_delta@v2",
    title: "Delta title odds: change in P(title) a proposed move (trade, add, lineup) causes",
    label: "title change if sold",
    theory:
      "Contend-or-sell advice is a claim that a move shifts title odds. The delta is the title_odds simulator run on the roster with and without the move.",
    sources: ["Brier 1950"],
    metric:
      "Signed difference in percentage points: P(title | move) minus P(title | no move), at the moment of advice.",
    resolution_rule:
      "Not directly observable (the counterfactual roster never plays). Scored as a cohort: each surfaced delta logs both P(title) values; when the season resolves, the ACTED branch is scored as a title_odds row, and cohorts of moves with predicted delta above +X are compared to matched non-acting teams.",
    baseline: "Zero: the move does not change title odds.",
    scoring: ["brier"],
    success_bar: {
      provisional:
        "title_odds@v2 has reached provisional (the delta is only as good as the simulator).",
      validated:
        "title_odds@v2 validated AND, over at least 100 acted moves with predicted delta >= +3 points, realized title rate of acting teams exceeds matched non-acting teams with 90% CI excluding zero.",
    },
    logging: ["surfaced_advice", "cohort"],
    status: "hypothesis",
    bar_registered: "2026-11-29",
    status_evidence: "",
    notes: "Gated on title_odds@v2 (v1 gated on title_odds@v1, superseded 2026-11-29). Never show a delta without the two underlying probabilities on tap.",
  },
  {
    id: "value_decay@v1",
    title: "Value decay D: expected change in a player's market value over the next 4 weeks",
    theory:
      "Contend-or-sell trades trade future value for present points. Age-curve research (RESEARCH_CORPUS age section) says older players at the shoulder of their position curve lose market value faster; ageRetention (src/lib/players/age-curve.ts) is the canonical curve. Market value is close to a random walk, so the bar is beating no-change.",
    sources: [
      "RESEARCH_CORPUS.md age-curve section (Apex peak-age series, Northwestern 2020 RB)",
      "De Bondt and Thaler 1985 (overreaction and mean reversion)",
      "negative-results.md (prior signals failed to beat the market)",
    ],
    metric:
      "Predicted change in FantasyCalc normalized value (0 to 100 scale) from the log date to log date + 28 days, for the top 400 players by value.",
    resolution_rule:
      "Resolves 28 days after logging against the FantasyCalc snapshot nearest that date (within 3 days, else the row is voided, not scored).",
    baseline: "No change (random walk): predicted delta 0.",
    scoring: ["rmse", "spearman"],
    success_bar: {
      provisional:
        "Over at least 8 weekly cohorts x 400 players, RMSE lower than no-change with paired bootstrap 90% CI excluding zero, AND Spearman(predicted, realized) > 0 with 90% CI excluding zero.",
      validated:
        "Over at least 26 weekly cohorts spanning an offseason, RMSE reduction >= 3% vs no-change with 95% CI excluding zero.",
    },
    logging: ["shadow_weekly"],
    status: "hypothesis",
    bar_registered: "2026-11-23",
    status_evidence: "",
    notes:
      "Expect this to be hard: every Phase B ranking signal failed to beat the market (MODEL_LIVE_PLAN value-pipe deviation). Logging it is still cheap and the honest outcome either way.",
  },
  {
    id: "offseason_value_decay@v1",
    title: "Offseason value decay: share of a player's market value gone by the August keeper deadline if held",
    label: "offseason value drop",
    theory:
      "Selling before the offseason is only right if held value actually shrinks. The canonical age curve (ageRetention, src/lib/players/age-curve.ts) predicts the retained share as ageRetention(age + 0.75) / ageRetention(age). The market already prices age, so this may double count; that is the hypothesis under test.",
    sources: [
      "RESEARCH_CORPUS.md age-curve section (Apex peak-age series, Northwestern 2020 RB)",
      "negative-results.md (prior signals failed to beat the market)",
    ],
    metric:
      "Predicted ratio in (0, 1.5) of FantasyCalc normalized value on August 20 of next year to value on the log date, for every rostered player with value >= 10.",
    resolution_rule:
      "Resolves on the FantasyCalc snapshot nearest August 20 following the log date (within 5 days, else voided). Players who retire or are cut score as ratio 0.",
    baseline: "No change: predicted ratio 1.0 for every player.",
    scoring: ["rmse", "spearman"],
    success_bar: {
      provisional:
        "Over at least 1,000 resolved player rows from at least 2 weekly cohorts, RMSE lower than no-change with paired bootstrap 90% CI excluding zero.",
      validated:
        "Over two offseasons, RMSE reduction >= 5% vs no-change with 95% CI excluding zero, and Spearman(predicted, realized) > 0.2.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "retired",
    bar_registered: "2026-11-24",
    status_evidence: "Superseded by offseason_value_decay@v2 on 2026-12-20 (#908, horizon from the log date to August 20 instead of a fixed 0.75 years). No row was ever logged under v1: no shadow job writes this type yet.",
    notes:
      "Computed by offseasonValueDecay (src/lib/strategy/verdict/decay.ts). Drives the 'value kept by selling' side of the contend-or-sell rule; until provisional, copy must say 'expected by the age curve', not 'will lose'.",
  },
  {
    id: "offseason_value_decay@v2",
    title: "Offseason value decay: share of a player's market value gone by the August keeper deadline if held",
    label: "offseason value drop",
    theory:
      "Selling before the offseason is only right if held value actually shrinks. The canonical age curve (ageRetention, src/lib/players/age-curve.ts) predicts the retained share as ageRetention(age + t) / ageRetention(age), where t is the years from the log date to the next August 20 (offseasonYears, src/lib/strategy/verdict/decay.ts). The market already prices age, so this may double count; that is the hypothesis under test.",
    sources: [
      "RESEARCH_CORPUS.md age-curve section (Apex peak-age series, Northwestern 2020 RB)",
      "negative-results.md (prior signals failed to beat the market)",
    ],
    metric:
      "Predicted ratio in (0, 1.5) of FantasyCalc normalized value on the next August 20 after the log date to value on the log date, for every rostered player with value >= 10.",
    resolution_rule:
      "Resolves on the FantasyCalc snapshot nearest August 20 following the log date (within 5 days, else voided). Players who retire or are cut score as ratio 0.",
    baseline: "No change: predicted ratio 1.0 for every player.",
    scoring: ["rmse", "spearman"],
    success_bar: {
      provisional:
        "Over at least 1,000 resolved player rows from at least 2 weekly cohorts, RMSE lower than no-change with paired bootstrap 90% CI excluding zero.",
      validated:
        "Over two offseasons, RMSE reduction >= 5% vs no-change with 95% CI excluding zero, and Spearman(predicted, realized) > 0.2.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-12-20",
    status_evidence: "",
    notes:
      "Supersedes v1 (#908): the age curve now runs over the same gap the metric scores, log date to the next August 20, instead of a fixed 0.75 years, which overstated every drop more as the offseason went on (about 0.6 years in late December, 0.25 in May). Computed by offseasonValueDecay (src/lib/strategy/verdict/decay.ts). Drives the 'value kept by selling' side of the contend-or-sell rule; until provisional, copy must say 'expected by the age curve', not 'will lose'.",
  },
  {
    id: "matchup_win_odds@v1",
    title: "P(win this week): probability a team wins its head-to-head game this week",
    theory:
      "Weekly fantasy scores are a team-strength mean plus large game-to-game noise. A shrunk season average with the pooled within-team spread should separate favorites better than a coin flip and better than records, which mix strength with schedule luck. Printed to users today as the Game Day Gambler line ('55% to win').",
    sources: ["Brier 1950 (strictly proper scoring rule)", "DRatings, Log Loss vs. Brier Score"],
    metric:
      "Probability in [0, 1] that the roster outscores its scheduled opponent in the given regular-season week (ties count half). Computed by simulateSeason week_one.win_pct (src/lib/strategy/verdict/season-sim.ts), known absences included.",
    resolution_rule:
      "Resolves the day after the week's Monday games, once Sleeper matchup points are final. Outcome 1 for a win, 0 for a loss, 0.5 for a tie.",
    baseline: "Coin flip: 0.5 for every game. Secondary: Log5 on smoothed win% to date ((W + 1) / (G + 2)).",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 400 prospectively logged games from at least 8 leagues, Brier lower than the coin flip with the paired bootstrap 90% CI of the difference excluding zero, AND favorite-side bins with n >= 50 within 8 percentage points of observed frequency.",
      validated:
        "Over at least 1,500 prospectively logged games across two seasons, Brier skill vs coin flip >= 0.03 with 95% CI excluding zero, and every favorite-side decile bin with n >= 50 within 5 percentage points.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-12-01",
    status_evidence: "",
    notes:
      "Registered 2026-12-01 AFTER a walk-forward look at weeks 4 to 11 on the real-league snapshot (lab note 2026-12-01: Brier 0.243 vs coin 0.250, 90% CI of the difference [-0.020, +0.006], overconfident in the 60-70% bin). That look is why the bar includes calibration, and it does not count toward any bar: only rows logged before kickoff from week 13 on are scored. Until provisional, copy should not present the number as more than a lean.",
  },
  {
    id: "matchup_win_odds@v2",
    title: "P(win this playoff game): probability a team wins its next title-path game in the fantasy playoffs",
    theory:
      "Same weekly model as matchup_win_odds@v1 (shrunk team mean, pooled within-team spread, known absences), read off Sleeper's live winners bracket instead of the regular-season schedule. A playoff game is a head-to-head game like any other, so the shrunk mean should beat a coin flip by the same mechanism; the bracket only decides who the opponent is (byes, reseeding).",
    sources: ["Brier 1950 (strictly proper scoring rule)", "DRatings, Log Loss vs. Brier Score"],
    metric:
      "Probability in [0, 1] that the roster wins its next undecided title-path bracket game, given the game is played: simulateBracket game.win_pct (src/lib/strategy/verdict/bracket-sim.ts) via loadPlayoffOdds / teamPlayoffOdds (src/lib/strategy/verdict/playoff-odds.ts). Printed only when the opponent is set (not on a bye). Placement and consolation games are not in scope.",
    resolution_rule:
      "Resolves the day after the round's last Monday game, once Sleeper matchup points are final. Outcome 1 if the roster advances from that bracket match, 0 if not (a two-week final resolves on its summed points, as Sleeper scores it).",
    baseline: "Coin flip: 0.5 for every game. Secondary: the higher seed at matchup_win_odds@v1's Log5 on smoothed win% to date.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Pooled with matchup_win_odds@v1 rows from the same weekly model: over at least 400 prospectively logged games from at least 8 leagues, Brier lower than the coin flip with the paired bootstrap 90% CI of the difference excluding zero, AND favorite-side bins with n >= 50 within 8 percentage points of observed frequency; the playoff rows alone must not show Brier above the coin flip.",
      validated:
        "Over at least 1,500 prospectively logged games across two seasons (pooled with v1), Brier skill vs coin flip >= 0.03 with 95% CI excluding zero, and every favorite-side decile bin with n >= 50 within 5 percentage points.",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-12-12",
    status_evidence: "",
    notes:
      "Registered 2026-12-12 before any row is scored, at the stats steward's request on PR #584 (the weekly brief prints it as 'N% to win this game' on a bracket row). Playoff games are few per league (at most 3 per team per season), so they are pooled with v1 for the bars; a v1-only result does not move this type on its own. Until provisional, copy should not present the number as more than a lean, same as v1.",
  },
  {
    id: "matchup_win_odds@v3",
    title: "P(win this playoff game) from this week's two lineups as set",
    theory:
      "matchup_win_odds@v2 reads each team's season scoring mean, so a starter projected for 0 points this week (on a bye, ruled out, a stale lineup) moves nothing. Summing Sleeper's projections over the lineups actually set, a 0-projected starter replaced by his best bench fit at the same position, should track this week's game better than the season mean when the two disagree. The start/sit backtest (#467, #914) found Sleeper's projection the best per-player number we have; recency, usage and matchup terms on top only added noise.",
    sources: ["Brier 1950 (strictly proper scoring rule)", "scripts/backtest-start-sit.ts (PR #467, PR #914)"],
    metric:
      "Probability in [0, 1] that the roster outscores its title-path opponent this week: normCdf((mine.expected - theirs.expected) / (weekly_sd * sqrt 2)), lineupGameRead (src/lib/strategy/verdict/lineup-game.ts), weekly_sd from scoreModel. Read at the Game Day send (Saturday). Title-path games with projections only.",
    resolution_rule:
      "Same as matchup_win_odds@v2: the day after the round's last Monday game, outcome 1 if the roster advances from that bracket match, 0 if not.",
    baseline: "matchup_win_odds@v2 on the same game (the printed number). Secondary: coin flip.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 200 prospectively logged games (pooled with regular-season rows once the read covers them) in which v3 and v2 differ by at least 10 percentage points, Brier lower than matchup_win_odds@v2 on the same games with the paired bootstrap 90% CI of the difference excluding zero, AND favorite-side bins with n >= 50 within 8 percentage points of observed frequency. Until then the number is not printed; surfaces print the v2 chance labelled 'by season strength' and name the opponent's 0-projected starters as facts.",
      validated:
        "Over at least 800 prospectively logged games across two seasons, Brier skill vs matchup_win_odds@v2 >= 0.01 with 95% CI excluding zero, and every favorite-side decile bin with n >= 50 within 5 percentage points.",
    },
    logging: ["shadow_weekly"],
    status: "hypothesis",
    bar_registered: "2026-12-20",
    status_evidence: "",
    notes:
      "Registered 2026-12-20 for #861 slice 3 (OR39), before any row is scored; the stats steward may tighten the bar before the first row. Shadow only: computed on every title-path Game Day lineup (WeekGame.playoff.lineups) and never printed. Playoff games are few, so a bar will likely need regular-season rows too; extending the read to regular-season games is the stats steward's call when the bar is set.",
  },
  {
    id: "contender_premium@v1",
    title: "Contender premium: extra value a contending team should pay for present points",
    label: "contender premium (unknown, priced at 0)",
    theory:
      "A team near the title line gains more title probability per point than a rebuilding team, so it should rationally pay above market for win-now pieces. We have no estimate yet.",
    sources: [],
    metric:
      "Value points (0 to 100 scale) above market a contender should pay per +1 point of title_odds. LABELLED 0 AND UNKNOWN: the product uses 0 until title_odds_delta@v1 is provisional.",
    resolution_rule:
      "Not resolvable until title_odds_delta@v1 has data; then estimated from realized title-odds gains per value point traded.",
    baseline: "0 (no premium; pay market).",
    scoring: ["rmse"],
    success_bar: {
      provisional: "title_odds_delta@v1 provisional and a nonzero premium estimate with 90% CI excluding zero.",
      validated: "title_odds_delta@v1 validated and the premium estimate stable (CI overlap) across two seasons.",
    },
    logging: ["cohort"],
    status: "hypothesis",
    bar_registered: "2026-11-23",
    status_evidence: "",
    notes: "Any copy that implies a contender should overpay is an unsupported claim until this leaves hypothesis.",
  },
  {
    id: "rookie_breakout_odds@v1",
    title: "Rookie Year-1 breakout: probability a rostered rookie finishes his first season at a starter's output in his league",
    label: "Year-1 breakout odds",
    theory:
      "Before he plays, draft capital and the depth chart carry most of the signal (hit rates step down by round; a crowded room caps early volume). Once he plays, his own rate is the better evidence, shrunk toward the position mean by the start/sit model's normal-normal prior so a few games do not read as a breakout. The card blends the two, moving toward production as games accrue.",
    sources: [
      "Massey-Thaler 2013 (The Loser's Curse, Mgmt Sci 59(7))",
      "Football Outsiders rookie hit-rate tables",
      "scripts/backtest-start-sit.ts (PPG_PRIOR shrinkage, PR #467)",
    ],
    metric:
      "Probability in [0, 1] that the rookie's points a game over his Year-1 regular season (league reception scoring, at least 3 games) is at or above the startable line at his position in that league: the points a game of the (teams x realistic starters)th best rostered player (leagueStartableLines). Preseason: blendPrior over draft capital and room. In season: productionSplit, the same probability: the preseason number sets a normal prior on his true rate (sd / sqrt(k) from PPG_PRIOR, centered so P(rate >= line) is the preseason number), his games update it, and the games he is expected to play in the rest of the season (weeks left times his share of his team's games so far) are drawn from it, with the banked games fixed. Under 3 expected games for the season reads the floor.",
    resolution_rule:
      "Resolves the day after the NFL regular season ends. Outcome 1 if his season points a game (3+ games) is at or above that league's startable line at his position on that day, else 0 (fewer than 3 games is 0).",
    baseline:
      "Draft-round base rate: the share of rookies at his position and draft tier (1st round, Day 2, Day 3 and undrafted) in the cohort who cleared the line.",
    scoring: ["brier", "log_loss"],
    success_bar: {
      provisional:
        "Over at least 300 resolved rookie-league rows from at least 3 seasons, Brier lower than the draft-round baseline with the paired bootstrap 90% CI of the difference excluding zero, separately for the preseason read and the week-10 read.",
      validated:
        "Provisional criteria hold out of sample on a later season, and the calibration slope in [0.8, 1.2].",
    },
    logging: ["shadow_weekly", "surfaced_advice"],
    status: "hypothesis",
    bar_registered: "2026-12-15",
    status_evidence: "",
    notes:
      "The prior spread uses PPG_PRIOR (fit on starters in PPR) for sd and k; its means are not used. Games left ignore byes and new injuries (slightly generous). Ledger rows are not written yet (prediction_log migration pending).",
  },
];

const ID_RE = /^[a-z][a-z0-9_]*@v[1-9][0-9]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Returns a list of rule violations; empty means the registry is well formed. */
export function validatePredictionRegistry(types: PredictionType[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const t of types) {
    if (!ID_RE.test(t.id)) errors.push(`${t.id}: id must look like name@vN`);
    if (seen.has(t.id)) errors.push(`${t.id}: duplicate id`);
    seen.add(t.id);
    for (const k of ["title", "theory", "metric", "resolution_rule", "baseline"] as const) {
      if (!t[k] || t[k].trim().length < 10) errors.push(`${t.id}: ${k} missing or too short`);
    }
    if (t.scoring.length === 0) errors.push(`${t.id}: no scoring rule`);
    if (!t.success_bar.provisional || !t.success_bar.validated)
      errors.push(`${t.id}: success bar must state both provisional and validated`);
    if (t.logging.length === 0) errors.push(`${t.id}: no logging path`);
    if (!DATE_RE.test(t.bar_registered)) errors.push(`${t.id}: bar_registered must be YYYY-MM-DD`);
    if (t.status !== "hypothesis" && t.status_evidence.trim() === "")
      errors.push(`${t.id}: status ${t.status} requires status_evidence`);
    if (t.status !== "hypothesis" && t.sources.length === 0)
      errors.push(`${t.id}: status ${t.status} requires at least one source`);
  }
  return errors;
}

/** Reader words for a registered type, or null when it has no label (hide it, never print the id). */
export function predictionLabel(id: string): string | null {
  return PREDICTION_TYPES.find((t) => t.id === id)?.label ?? null;
}

export function predictionType(id: string): PredictionType | undefined {
  return PREDICTION_TYPES.find((t) => t.id === id);
}
