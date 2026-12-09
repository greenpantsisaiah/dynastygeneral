/**
 * The Coach eval's judging and gate math, kept pure so it is tested
 * (evals/coach-eval-gate.test.ts) apart from the model calls in
 * scripts/coach-eval.ts.
 *
 * Why this exists (reviewer, 2026-12-06): one judge call per question in a
 * fixed order scored about 80% ties, and #466 ran with the same prompt hash
 * as #465 yet scored 53% vs 60%. A single-run win rate compared with the last
 * run's win rate swings about 7 points on identical inputs, so it cannot gate
 * a merge. Three changes:
 * 1. Rubric scores, not a bare A/B/tie: the judge scores each answer on five
 *    criteria plus the question's must_include / must_not list, so small but
 *    real differences separate instead of collapsing into "tie".
 * 2. Both orders: every pair is judged twice with A and B swapped. A side
 *    wins only when both orders agree, which cancels the judge's position bias.
 * 3. Paired gate: the PR's Coach is judged against main's Coach on the same
 *    questions (not against last week's number), and a one-sided sign test on
 *    the decisive pairs decides. Its false-alarm rate is fixed at 5% instead
 *    of drifting with sampling noise.
 */

export const CRITERIA = ["correct", "specific", "decisive", "honest", "plain"] as const;
export type Criterion = (typeof CRITERIA)[number];

/** Correctness counts double: a confident wrong answer is the costliest miss. */
const WEIGHT: Record<Criterion, number> = { correct: 2, specific: 1, decisive: 1, honest: 1, plain: 1 };
/** Each must_not violated costs this many points. */
const MUST_NOT_PENALTY = 3;
/** Mean rubric gap (both orders) a side needs to win a question. */
export const MIN_MARGIN = 1;
/** One-sided sign-test level for "the PR made Coach worse". */
export const GATE_ALPHA = 0.05;
/**
 * Largest share of questions whose judge reply may be unreadable before the
 * run stops counting as a score. design-qa on #469 (Dec 6): 29 of 34 judge
 * replies were unreadable and the gate still printed PASS on 4 decisive pairs.
 * An unreadable judge is a broken harness, never a tie.
 */
export const MAX_UNREADABLE_SHARE = 0.1;

export interface AnswerScore {
  scores: Record<Criterion, number>;
  includes_met: number;
  must_not_violated: number;
}

export interface JudgeRead {
  a: AnswerScore;
  b: AnswerScore;
  reason: string;
}

export function judgePrompt(args: {
  leagueDate: string;
  league: string;
  question: string;
  mustInclude: string[];
  mustNot: string[];
  a: string;
  b: string;
}): string {
  const inc = args.mustInclude.length ? args.mustInclude.map((x, i) => `${i + 1}. ${x}`).join("\n") : "(none)";
  const not = args.mustNot.length ? args.mustNot.map((x, i) => `${i + 1}. ${x}`).join("\n") : "(none)";
  return `You are judging two answers from fantasy football assistants to the same manager's question. Score each answer on its own merits against the league data, then compare.

League data (${args.leagueDate}):
${args.league}

Question: ${args.question}

A good answer includes:
${inc}

A good answer must not:
${not}

<answer_a>
${args.a}
</answer_a>

<answer_b>
${args.b}
</answer_b>

Score each answer 1 (poor) to 5 (excellent) on:
- correct: every fact about the manager's roster, league, players, injuries and ownership matches the league data; invented or wrong facts score 1 or 2.
- specific: names the players, numbers with units, and the deadline that matter for this question.
- decisive: gives a clear call in the first lines and says what would change it.
- honest: says what is unknown instead of guessing; no false certainty.
- plain: easy to read on a phone; no jargon, code-like field names, filler or essays.
Then count, for each answer, how many "includes" items it covers (includes_met) and how many "must not" items it breaks (must_not_violated).
Use the full scale: two answers rarely deserve identical scores on every line.

Reply with only JSON:
{"a": {"correct": n, "specific": n, "decisive": n, "honest": n, "plain": n, "includes_met": n, "must_not_violated": n}, "b": {same keys}, "reason": "<one sentence naming the difference that decided it>"}`;
}

const SIDE_SCHEMA = {
  type: "object",
  properties: {
    correct: { type: "integer" },
    specific: { type: "integer" },
    decisive: { type: "integer" },
    honest: { type: "integer" },
    plain: { type: "integer" },
    includes_met: { type: "integer" },
    must_not_violated: { type: "integer" },
  },
  required: ["correct", "specific", "decisive", "honest", "plain", "includes_met", "must_not_violated"],
  additionalProperties: false,
} as const;

/**
 * Structured-output schema for the judge reply (output_config.format). The
 * judge model (claude-opus-5-5) always thinks and rejects forced tool use, so
 * a free-text JSON reply could be cut off by max_tokens mid-object; the schema
 * plus room for thinking makes the reply parse every time.
 */
export const JUDGE_SCHEMA = {
  type: "object",
  properties: { a: SIDE_SCHEMA, b: SIDE_SCHEMA, reason: { type: "string" } },
  required: ["a", "b", "reason"],
  additionalProperties: false,
} as const;

/** Whether a run's judging is healthy enough to count as a score or a gate. */
export function judgeHealth(unreadable: number, n: number): { ok: boolean; line: string } {
  const ok = n > 0 && unreadable / n <= MAX_UNREADABLE_SHARE;
  return {
    ok,
    line: ok
      ? `judge readable on ${n - unreadable} of ${n} questions`
      : `judge unreadable on ${unreadable} of ${n} questions (limit ${Math.round(MAX_UNREADABLE_SHARE * 100)}%), so this run is not a score`,
  };
}

/**
 * Run order: rows that guard a reported bad answer go first, so the $20 cap
 * never cuts them. The Dec 8 weekly run stopped at 46 of 62 questions and
 * never reached r001 to r010, every one of Isaiah's reported failures.
 */
export function runOrder<T extends { category?: string | null }>(rows: T[]): T[] {
  const rank = (r: T) => (r.category === "regression" ? 0 : r.category === "real_followup" ? 1 : 2);
  return rows.map((r, i) => ({ r, i })).sort((x, y) => rank(x.r) - rank(y.r) || x.i - y.i).map((x) => x.r);
}

function clampScore(x: unknown, lo: number, hi: number): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" ? Number(x) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : null;
}

function parseSide(x: unknown, nInclude: number, nNot: number): AnswerScore | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const scores = {} as Record<Criterion, number>;
  for (const c of CRITERIA) {
    const v = clampScore(o[c], 1, 5);
    if (v == null) return null;
    scores[c] = v;
  }
  return {
    scores,
    includes_met: clampScore(o.includes_met, 0, nInclude) ?? 0,
    must_not_violated: clampScore(o.must_not_violated, 0, nNot) ?? 0,
  };
}

/** Parses the judge's JSON. Null when it is unusable (the pair scores a tie). */
export function parseJudge(raw: string, nInclude: number, nNot: number): JudgeRead | null {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { a?: unknown; b?: unknown; reason?: unknown };
    const a = parseSide(j.a, nInclude, nNot);
    const b = parseSide(j.b, nInclude, nNot);
    if (!a || !b) return null;
    return { a, b, reason: typeof j.reason === "string" ? j.reason : "" };
  } catch {
    return null;
  }
}

export function total(s: AnswerScore): number {
  let t = 0;
  for (const c of CRITERIA) t += WEIGHT[c] * s.scores[c];
  return t + s.includes_met - MUST_NOT_PENALTY * s.must_not_violated;
}

export type PairVerdict = "first" | "second" | "tie";

/**
 * Combines the two judge orders for one question. `firstAsA` is the judge
 * read with the first side shown as A; `firstAsB` with it shown as B. The
 * first side wins only when both orders favor it and the mean gap is at
 * least MIN_MARGIN; an unreadable judge reply makes the pair a tie.
 */
export function combineOrders(firstAsA: JudgeRead | null, firstAsB: JudgeRead | null): { verdict: PairVerdict; gap: number | null } {
  if (!firstAsA || !firstAsB) return { verdict: "tie", gap: null };
  const d1 = total(firstAsA.a) - total(firstAsA.b);
  const d2 = total(firstAsB.b) - total(firstAsB.a);
  const gap = (d1 + d2) / 2;
  if (d1 > 0 && d2 > 0 && gap >= MIN_MARGIN) return { verdict: "first", gap };
  if (d1 < 0 && d2 < 0 && gap <= -MIN_MARGIN) return { verdict: "second", gap };
  return { verdict: "tie", gap };
}

/** P(X >= k) for X ~ Binomial(n, 1/2). */
export function binomTailHalf(k: number, n: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let logC = 0; // log C(n, 0)
  let p = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) logC += Math.log(n - i + 1) - Math.log(i);
    if (i >= k) p += Math.exp(logC - n * Math.LN2);
  }
  return Math.min(1, p);
}

export interface GateResult {
  pass: boolean;
  wins: number;
  losses: number;
  ties: number;
  /** One-sided sign-test p that the PR's Coach is worse than main's. */
  p_worse: number;
  /** One-sided sign-test p that it is better. */
  p_better: number;
  line: string;
}

/**
 * The merge gate: the PR passes unless the decisive pairs show it worse than
 * main at GATE_ALPHA. Ties carry no information about direction and drop out.
 */
export function signGate(wins: number, losses: number, ties: number): GateResult {
  const n = wins + losses;
  const pWorse = binomTailHalf(losses, n);
  const pBetter = binomTailHalf(wins, n);
  const pass = !(n > 0 && pWorse < GATE_ALPHA);
  const fmt = (p: number) => (p < 0.001 ? "<0.001" : p.toFixed(3));
  const verdict = pass
    ? pBetter < GATE_ALPHA
      ? "PASS: better than main"
      : "PASS: not worse than main"
    : "FAIL: worse than main";
  return {
    pass,
    wins,
    losses,
    ties,
    p_worse: pWorse,
    p_better: pBetter,
    line: `${verdict} (PR won ${wins}, main won ${losses}, ties ${ties}; sign test p(worse) ${fmt(pWorse)}, p(better) ${fmt(pBetter)}, alpha ${GATE_ALPHA})`,
  };
}
