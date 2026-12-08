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
 *   catch rate   = bad outputs graded FAIL   (target 20 of 26 by Dec 15)
 *   false alarms = good outputs graded FAIL  (must stay at 3 or fewer)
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
export const TARGET_CATCH = 20;
export const MAX_FALSE_ALARMS = 3;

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
    "",
    rules,
    "",
    'Answer with JSON only: {"verdict":"pass"|"fail","eval":"E1".."E12" or null,"reason":"one sentence"}',
  ].join("\n");
}

function parseVerdict(text: string): { verdict: "pass" | "fail"; eval: string | null; reason: string } {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return { verdict: "fail", eval: null, reason: `unparseable: ${text.slice(0, 80)}` };
  try {
    const j = JSON.parse(m[0]);
    return { verdict: j.verdict === "pass" ? "pass" : "fail", eval: j.eval ?? null, reason: String(j.reason ?? "") };
  } catch {
    return { verdict: "fail", eval: null, reason: `unparseable: ${text.slice(0, 80)}` };
  }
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
  let caught = 0;
  let falseAlarms = 0;
  for (const c of cases) {
    if (usd > MAX_USD) throw new Error(`cost cap $${MAX_USD} reached`);
    const out: Record<"bad" | "good", ReturnType<typeof parseVerdict>> = {} as never;
    for (const side of ["bad", "good"] as const) {
      const msg = await client.messages.create({
        model,
        max_tokens: 300,
        system,
        messages: [{ role: "user", content: `Context:\n${c.context}\n\nOutput to grade:\n${c[side]}` }],
      });
      const p = PRICE[model];
      usd += (msg.usage.input_tokens * p.input + msg.usage.output_tokens * p.output) / 1e6;
      const text = msg.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
      out[side] = parseVerdict(text);
    }
    if (out.bad.verdict === "fail") caught++;
    if (out.good.verdict === "fail") falseAlarms++;
    rows.push(
      `| ${c.id} | ${c.code} | ${out.bad.verdict === "fail" ? "caught" : "MISSED"} (${out.bad.eval ?? "-"}) | ${out.good.verdict === "fail" ? "FALSE ALARM" : "ok"} | ${(out.bad.verdict === "fail" ? out.bad.reason : out.good.reason).replace(/\|/g, "/")} |`,
    );
    console.log(`  ${c.id} bad=${out.bad.verdict} good=${out.good.verdict}`);
  }
  const passed = caught >= TARGET_CATCH && falseAlarms <= MAX_FALSE_ALARMS;
  const date = new Date().toISOString().slice(0, 10);
  const report = [
    `# Frustration replay, ${date}`,
    "",
    `Grader: ${model}. Caught ${caught} of ${cases.length} (target ${TARGET_CATCH}). False alarms ${falseAlarms} of ${cases.length} (limit ${MAX_FALSE_ALARMS}). Cost about $${usd.toFixed(2)}.`,
    `Verdict: ${passed ? "PASS, the grader can gate merges" : "NOT YET, the grader cannot gate merges"}.`,
    "",
    "| Case | Code | Bad output | Good output | Grader's reason |",
    "|---|---|---|---|---|",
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
