/**
 * Purpose check for a pull request (docs/purpose/README.md).
 *
 * Maps the PR's changed files to pillars (evals/purpose/pillars.ts) and fails
 * unless the PR body:
 *   1. names every touched pillar on a `Pillar:` line,
 *   2. says on a `Serves:` line how the change serves that pillar's purpose,
 *   3. names the journeys it ran or added on a `Journeys:` line,
 *   4. for a non-trivial change, links a design note under docs/design/
 *      (`Design note: docs/design/<file>.md`) that exists in the PR, or says
 *      `Design note: not needed (<reason>)` for a small change.
 * Also warns (fails when GITHUB_TOKEN can list PRs) when a touched pillar
 * already has more open PRs than WIP_LIMIT_PER_PILLAR.
 *
 * Runs in CI (.github/workflows/ci.yml) on pull_request events. Locally:
 *   npx tsx scripts/purpose/check-pr.ts --body-file body.md --base origin/main
 */

import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { PILLARS, WIP_LIMIT_PER_PILLAR, pillarsForFile, ancestry, type Pillar } from "../../evals/purpose/pillars";

/** A change touching more src lines than this, or adding a src file, needs a design note. */
export const DESIGN_NOTE_LINE_THRESHOLD = 150;

/**
 * Rollout. PRs opened before ENFORCE_FROM were written without the purpose
 * lines, so turning the check on would turn every one of them red on its next
 * push. They get the same findings as warnings (a ::warning annotation on the
 * run) until GRANDFATHER_ENDS, then the check blocks them too. PRs opened on or
 * after ENFORCE_FROM are blocked from their first run.
 */
export const ENFORCE_FROM = "2026-12-05T00:00:00Z";
export const GRANDFATHER_ENDS = "2026-12-14T00:00:00Z";

export type Enforcement = "enforce" | "warn";

export function enforcementFor(prCreatedAt: string | null | undefined, now: Date): Enforcement {
  if (!prCreatedAt) return "enforce";
  const created = Date.parse(prCreatedAt);
  if (Number.isNaN(created)) return "enforce";
  if (created >= Date.parse(ENFORCE_FROM)) return "enforce";
  return now.getTime() >= Date.parse(GRANDFATHER_ENDS) ? "enforce" : "warn";
}

export interface PrCheckInput {
  body: string;
  changedFiles: string[];
  /** Lines added + removed under src/. */
  srcLinesChanged: number;
  /** New files under src/. */
  srcFilesAdded: number;
  /** Files that exist in the PR's tree (for the design note link). */
  fileExists: (path: string) => boolean;
}

export interface PrCheckResult {
  touched: Pillar[];
  errors: string[];
  notes: string[];
}

function lineValue(body: string, key: string): string | null {
  const m = body.match(new RegExp(`^\\s*(?:[-*]\\s*)?\\**${key}\\**\\s*:\\s*(.+)$`, "im"));
  if (!m) return null;
  const v = m[1].trim();
  if (!v || /^<.*>$/.test(v)) return null; // template placeholder left in
  return v;
}

/**
 * Work that never waits on the WIP limit (Isaiah, 2026-12-06: "I keep getting
 * confused by magic words I need to say to get the thing we like to be what
 * users receive"). A PR body line `Kind: fix` (a bug or correctness fix, per
 * his standing autonomy rule) or `Kind: approved <where he approved it>` (it
 * implements something he already approved) turns a WIP-limit failure into a
 * note. The reviewer checks the claim against the diff like any other line;
 * a false Kind line is a block. Nothing here routes to Isaiah.
 */
export function wipExemption(body: string): string | null {
  const kind = lineValue(body, "Kind");
  if (!kind) return null;
  if (/^fix\b/i.test(kind)) return `fix: ${kind}`;
  const approved = kind.match(/^approved\b[\s:,-]*(.+)$/i);
  if (approved && approved[1].trim().length >= 3) return `approved: ${approved[1].trim()}`;
  return null;
}

export function checkPr(input: PrCheckInput): PrCheckResult {
  const errors: string[] = [];
  const notes: string[] = [];
  const touchedIds = new Set<string>();
  for (const f of input.changedFiles) for (const p of pillarsForFile(f)) touchedIds.add(p.id);
  const touched = PILLARS.filter((p) => touchedIds.has(p.id));

  if (touched.length === 0) {
    notes.push("No pillar code touched (docs, tests, scripts or config only). Purpose lines are optional.");
    return { touched, errors, notes };
  }

  const pillarLine = lineValue(input.body, "Pillar");
  if (!pillarLine) {
    errors.push(
      `Add a "Pillar:" line naming: ${touched.map((p) => p.id).join(", ")}. Purposes are in docs/purpose/PURPOSE_TREE.md.`,
    );
  } else {
    const named = pillarLine.toLowerCase();
    const missing = touched.filter((p) => !named.includes(p.id));
    if (missing.length) {
      errors.push(
        `"Pillar:" must name every pillar whose code changed. Missing: ${missing.map((p) => p.id).join(", ")}.`,
      );
    }
  }

  if (!lineValue(input.body, "Serves")) {
    const lines = touched.map((p) => `  ${p.id}: ${p.purpose}`).join("\n");
    errors.push(`Add a "Serves:" line saying how this change serves the purpose of:\n${lines}`);
  }

  if (!lineValue(input.body, "Journeys")) {
    const ids = touched.flatMap((p) => (p.journeys ?? []).map((j) => `${j.id} (${j.status})`));
    errors.push(
      `Add a "Journeys:" line naming the journeys this PR ran or added${ids.length ? `: ${ids.join(", ")}` : ""}. A change with no journey must add one to evals/purpose/pillars.ts.`,
    );
  }

  const nonTrivial =
    input.srcLinesChanged > DESIGN_NOTE_LINE_THRESHOLD || input.srcFilesAdded > 0;
  const design = lineValue(input.body, "Design note");
  if (nonTrivial) {
    if (!design) {
      errors.push(
        `This change is non-trivial (${input.srcLinesChanged} src lines, ${input.srcFilesAdded} new src files). Add "Design note: docs/design/<file>.md" (template: docs/purpose/DESIGN_NOTE_TEMPLATE.md).`,
      );
    } else if (/^not needed/i.test(design)) {
      errors.push(
        `A change of ${input.srcLinesChanged} src lines with ${input.srcFilesAdded} new src files needs a design note, not "${design}".`,
      );
    } else {
      const path = design.match(/docs\/design\/[\w./-]+\.md/)?.[0];
      if (!path) errors.push(`"Design note:" must link a file under docs/design/, got "${design}".`);
      else if (!input.fileExists(path)) errors.push(`Design note ${path} is not in this PR's tree.`);
    }
  } else if (!design) {
    notes.push('Small change: a "Design note:" line is optional.');
  }

  for (const p of touched) {
    const chain = ancestry(p.id).map((a) => a.name).join(" > ");
    notes.push(`${p.id} (owner ${p.owner ?? "none"}): ${chain}`);
  }
  return { touched, errors, notes };
}

async function openPrCountsByPillar(token: string, repo: string, selfNumber: number): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
  });
  if (!res.ok) return out;
  const prs = (await res.json()) as Array<{ number: number; draft: boolean }>;
  for (const pr of prs) {
    if (pr.number === selfNumber || pr.draft) continue;
    const fr = await fetch(`https://api.github.com/repos/${repo}/pulls/${pr.number}/files?per_page=100`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    });
    if (!fr.ok) continue;
    const files = (await fr.json()) as Array<{ filename: string }>;
    const ids = new Set(files.flatMap((f) => pillarsForFile(f.filename).map((p) => p.id)));
    for (const id of ids) out.set(id, [...(out.get(id) ?? []), pr.number]);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };

  let body = "";
  let prNumber = 0;
  let prCreatedAt: string | null = null;
  let base = arg("--base") ?? "origin/main";
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (arg("--body-file")) body = readFileSync(arg("--body-file")!, "utf8");
  else if (eventPath && existsSync(eventPath)) {
    const ev = JSON.parse(readFileSync(eventPath, "utf8"));
    if (!ev.pull_request) {
      console.log("[purpose] not a pull request event; skipping");
      return;
    }
    body = ev.pull_request.body ?? "";
    prNumber = ev.pull_request.number;
    prCreatedAt = ev.pull_request.created_at ?? null;
    base = `origin/${ev.pull_request.base.ref}`;
  }

  const diff = (cmd: string) => execSync(cmd, { encoding: "utf8" }).trim();
  const changedFiles = diff(`git diff --name-only ${base}...HEAD`).split("\n").filter(Boolean);
  let srcLinesChanged = 0;
  for (const line of diff(`git diff --numstat ${base}...HEAD -- src`).split("\n").filter(Boolean)) {
    const [a, d] = line.split("\t");
    srcLinesChanged += (Number(a) || 0) + (Number(d) || 0);
  }
  const srcFilesAdded = diff(`git diff --name-only --diff-filter=A ${base}...HEAD -- src`)
    .split("\n")
    .filter(Boolean).length;

  const result = checkPr({ body, changedFiles, srcLinesChanged, srcFilesAdded, fileExists: (p) => existsSync(p) });

  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (token && repo && prNumber && result.touched.length) {
    const open = await openPrCountsByPillar(token, repo, prNumber);
    const override = lineValue(body, "WIP override") ?? wipExemption(body);
    for (const p of result.touched) {
      const others = open.get(p.id) ?? [];
      if (others.length >= WIP_LIMIT_PER_PILLAR) {
        (override ? result.notes : result.errors).push(
          `WIP limit: ${p.id} already has ${others.length} open PRs (${others.map((n) => `#${n}`).join(", ")}). Finish or close one first, mark this PR draft, or (for a bug fix or something Isaiah already approved) add "Kind: fix" or "Kind: approved <where>"; any other overload needs "WIP override: <reason>". The reviewer decides; none of these go to Isaiah.${override ? ` Override: ${override}` : ""}`,
        );
      }
    }
  }

  for (const n of result.notes) console.log(`[purpose] ${n}`);
  if (result.errors.length && enforcementFor(prCreatedAt, new Date()) === "warn") {
    console.log(
      `[purpose] PR opened before ${ENFORCE_FROM} (grandfathered): these findings block from ${GRANDFATHER_ENDS}. Add the lines now (docs/purpose/README.md).`,
    );
    for (const e of result.errors) console.log(`::warning title=Purpose check::${e}`);
    console.log("[purpose] ok (warn only)");
    return;
  }
  if (result.errors.length) {
    console.error(`[purpose] PR does not meet the purpose check (docs/purpose/README.md):`);
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log("[purpose] ok");
}

if (process.argv[1]?.includes("check-pr")) {
  main().catch((err) => {
    console.error("[purpose] check crashed", err?.message, err?.stack);
    process.exit(1);
  });
}
