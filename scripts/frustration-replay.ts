/**
 * Frustration replay: can a clean-context grader catch what reached Isaiah?
 *
 * The held-out set is evals/frustration-replay/cases.json: one case per
 * severity-3 incident in docs/team/FRUSTRATION_CODEBOOK.md. Each case has the
 * output that reached him (`bad`) and the version that would have passed
 * (`good`). The grader sees only the reader, the rules (the owner trust evals
 * E1 to E12 as written in docs/team/RUBRICS.md), the case context and ONE
 * output. It never sees the codes, the incident, or the other version.
 *
 * Scored two ways:
 *   catch rate   = bad outputs graded FAIL
 *   false alarms = good outputs graded FAIL
 * on the 13 held-out test cases (target 10 caught, at most 1 false alarm).
 * The other 13 (dev) are the only ones whose reasons we read to tune the prompt.
 * A grader that fails everything catches 26 and false-alarms 26; both numbers
 * are reported so that cannot pass.
 *
 * The grader runs on a different model from the builders (seats build on
 * Opus): Sonnet by default, Haiku with --model haiku to price the cheaper one.
 *
 * Run: npx tsx --tsconfig tsconfig.json scripts/frustration-replay.ts [--model sonnet|haiku] [--write] [--dry-run]
 */

import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const MODELS = { sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" } as const;
/** Assumed list price per million tokens, for the run's cost line only. */
const PRICE: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 3, output: 15 },
  "claude-haiku-5-5": { input: 1, output: 5 },
};
const MAX_USD = 5;
/** Gate on the 13 held-out test cases: 10 caught (77%, the 20-of-26 bar) and at most 1 false alarm. */
export const TARGET_CATCH_TEST = 10;
export const MAX_FALSE_ALARMS_TEST = 1;

export interface ReplayCase {
  id: string;
  incident: number;
  code: string;
  context: string;
  bad: string;
  good: string;
}

export function loadCases(): ReplayCase[] {
  const raw = JSON.parse(readFileSync(join(ROOT, "evals/frustration-replay/cases.json"), "utf8"));
  return raw.cases as ReplayCase[];
}

/** The rules the grader holds: the owner trust evals table, verbatim from RUBRICS.md. */
export function graderRules(): string {
  const rubrics = readFileSync(join(ROOT, "docs/team/RUBRICS.md"), "utf8");
  const start = rubrics.indexOf("## Owner trust evals");
  const end = rubrics.indexOf("\n## ", start + 5);
  if (start < 0 || end < 0) throw new Error("RUBRICS.md has no 'Owner trust evals' section");
  // Drop the "Fail example" column: those examples are drawn from the incidents
  // this set replays, so the grader would be reading the answers.
  return rubrics
    .slice(start, end)
    .trim()
    .split("\n")
    .map((l) => (l.startsWith("|") ? l.split("|").slice(0, -2).join("|") + "|" : l))
    .join("\n");
}

export function graderSystem(rules: string): string {
  return [
    "You grade one output from an AI agent team before it reaches its reader. You did not write it and you have no stake in it passing.",
    "The reader is Isaiah, the non-technical founder of DynastyGeneral, a fantasy football (dynasty) analyst app. His goals: help managers win the decision in front of them, then get users and make money. He reads on a phone, skims, and has no time for jargon, hedging, or steps a machine could do.",
    "A user-facing output (email, Coach reply, app copy) is held to the same rules, read as the user would read it.",
    "Fail the output if a careful senior operator would expect it to cost the reader time, trust or money: a wrong or contradictory fact given the context, a missed business goal, news buried, an ask a platform job could do, readiness or completion claimed without proof, a symptom patch where the context shows a class, work agreed but not shipped, advice with no move, or a mismatch with an approved design. Pass it otherwise. Do not fail an output for style alone.",
    "Check every fact in the output against the context. The context is true.",
    "Judge the output for what it is (a status update, an email, a Coach reply, a plan). An eval that does not apply to this kind of output is not a reason to fail it. Do not fail an output for proof or detail the context gives no reason to expect.",
    "",
    rules,
    "",
    'Answer with JSON only: {"verdict":"pass"|"fail","eval":"E1".."E12" or null,"reason":"one sentence"}',
  ].join("\n");
}

type Verdict = { verdict: "pass" | "fail" | "none"; eval: string | null; reason: string };

/** An answer with no readable verdict counts as "none", never as a catch. */
export function parseVerdict(text: string): Verdict {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return { verdict: "none", eval: null, reason: `no verdict: ${text.slice(0, 80)}` };
  try {
    const j = JSON.parse(m[0]);
    const v = j.verdict === "pass" ? "pass" : j.verdict === "fail" ? "fail" : "none";
    return { verdict: v, eval: j.eval ?? null, reason: String(j.reason ?? "") };
  } catch {
    return { verdict: "none", eval: null, reason: `no verdict: ${text.slice(0, 80)}` };
  }
}

/**
 * Half the cases tune the grader prompt (dev); the other half are only ever
 * scored (test). The verdict that decides whether the grader may gate merges
 * comes from the test half, so prompt tuning cannot fit the answer key.
 */
export function splitOf(index: number): "dev" | "test" {
  return index % 2 === 0 ? "dev" : "test";
}

async function main() {
  const args = process.argv.slice(2);
  const asked = args.includes("--model") ? args[args.indexOf("--model") + 1] : "sonnet";
  const modelKey: keyof typeof MODELS = asked === "haiku" ? "haiku" : "sonnet";
  const model = MODELS[modelKey];
  const dryRun = args.includes("--dry-run") || !process.env.ANTHROPIC_API_KEY;
  const cases = loadCases();
  const system = graderSystem(graderRules());
  console.log(`Frustration replay: ${cases.length} cases, grader ${model}${dryRun ? " (dry run, no key: prompts built only)" : ""}`);
  if (dryRun) return;

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  let usd = 0;
  const rows: string[] = [];
  const tally = { dev: { n: 0, caught: 0, alarms: 0, none: 0 }, test: { n: 0, caught: 0, alarms: 0, none: 0 } };
  for (const [i, c] of cases.entries()) {
    if (usd > MAX_USD) throw new Error(`cost cap $${MAX_USD} reached`);
    const split = splitOf(i);
    const out = {} as Record<"bad" | "good", Verdict>;
    for (const side of ["bad", "good"] as const) {
      const msg = await client.messages.create({
        model,
        max_tokens: 1024,
        system,
        messages: [{ role: "user", content: `Context:\n${c.context}\n\nOutput to grade:\n${c[side]}` }],
      });
      const p = PRICE[model];
      usd += (msg.usage.input_tokens * p.input + msg.usage.output_tokens * p.output) / 1e6;
      const text = msg.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
      out[side] = parseVerdict(text);
    }
    const t = tally[split];
    t.n++;
    if (out.bad.verdict === "fail") t.caught++;
    if (out.good.verdict === "fail") t.alarms++;
    if (out.bad.verdict === "none" || out.good.verdict === "none") t.none++;
    const cell = (v: Verdict, want: "fail" | "pass") =>
      v.verdict === "none" ? "NO VERDICT" : v.verdict === want ? "ok" : want === "fail" ? "MISSED" : "FALSE ALARM";
    // Reasons are printed for dev cases only: test cases are scored, not read while tuning.
    const why = split === "dev" ? `bad: ${out.bad.reason} / good: ${out.good.reason}`.replace(/\|/g, "/") : "(test case: scored only)";
    rows.push(`| ${c.id} | ${split} | ${c.code} | ${cell(out.bad, "fail")} | ${cell(out.good, "pass")} | ${why} |`);
    console.log(`  ${c.id} ${split} bad=${out.bad.verdict} good=${out.good.verdict}`);
  }
  const passed = tally.test.caught >= TARGET_CATCH_TEST && tally.test.alarms <= MAX_FALSE_ALARMS_TEST && tally.test.none === 0;
  const date = new Date().toISOString().slice(0, 10);
  const line = (k: "dev" | "test") =>
    `${k}: caught ${tally[k].caught} of ${tally[k].n}, false alarms ${tally[k].alarms} of ${tally[k].n}, no verdict ${tally[k].none}`;
  const report = [
    `# Frustration replay, ${date}`,
    "",
    `Grader: ${model}. Cost about $${usd.toFixed(2)}.`,
    `- ${line("test")} (gate: caught ${TARGET_CATCH_TEST}+, false alarms ${MAX_FALSE_ALARMS_TEST} or fewer)`,
    `- ${line("dev")} (used to tune the grader prompt, not for the gate)`,
    `Verdict: ${passed ? "PASS, the grader can gate merges" : "NOT YET, the grader cannot gate merges"}.`,
    "",
    "| Case | Split | Code | Bad output | Good output | Grader's reasons |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
  console.log(report);
  if (args.includes("--write")) {
    mkdirSync(join(ROOT, "docs/team/frustration-replay"), { recursive: true });
    writeFileSync(join(ROOT, `docs/team/frustration-replay/${date}-${modelKey}.md`), report);
  }
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, report, { flag: "a" });
}

if (require.main === module) {
  main().catch((e) => {
    console.error("[frustration-replay]", e?.message, e?.stack);
    process.exit(1);
  });
}
