/**
 * Coach test-set scorer. Two modes, one judge.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/coach-eval.ts [--dry-run] [--max-usd 20]
 *     [--ids r010,isaiah-017] [--limit N] [--layout legacy|cached] [--write]
 *     [--test-set path.jsonl]
 *   ... scripts/coach-eval.ts --emit-requests base.json      (no API calls)
 *   ... scripts/coach-eval.ts --compare base.json --max-usd 20 (the PR gate)
 *
 * Weekly mode (default): Coach vs a plain chatbot, the trend in scores.md.
 * 1. Coach answer: the production prompt, built by `buildCoachPrompt` (the
 *    same function the Coach route calls) from the committed real-league
 *    snapshot, sent with the route's model, temperature, max tokens and web
 *    search, then the route's post-model checks (field-name scrub, ownership
 *    and closed-trade corrections).
 * 2. Baseline answer: the same model with no product context, only the
 *    question plus the league's public Sleeper data pasted in, same web search.
 *
 * Gate mode (--compare): the PR's Coach vs main's Coach on the same questions.
 * main's exact Coach requests are built in a checkout of main with
 * --emit-requests (no model calls); this run sends them and its own. A
 * question whose request is byte-identical on both sides is skipped as
 * unchanged. The gate is a one-sided sign test on the decisive pairs
 * (scripts/lib/coach-eval-gate.ts): it fails only when the PR's Coach is
 * worse than main's at the 5% level, and the process exits 1.
 *
 * Judge (both modes): a different model scores each answer on a five-part
 * rubric plus the question's must_include / must_not, twice, with A and B
 * swapped. A side wins a question only when both orders favor it by the
 * margin; otherwise it is a tie. Hard fail before the judge (OR21): a Coach
 * reply that printed a context field name loses that question.
 *
 * Why (reviewer, 2026-12-06): one judge call per question in a fixed order
 * tied about 80% of questions, and two runs with the same prompt hash scored
 * 53% and 60%. Comparing one run's rate with last week's cannot gate a merge.
 *
 * Cost: every call is priced with `costUsd` (src/lib/budget.ts). The run
 * stops starting new questions once the next one could pass `--max-usd`
 * (default 20, the approved per-run cap). Rows whose fixture is not the
 * committed real-league snapshot (synthetic:...) are skipped and counted.
 *
 * Without ANTHROPIC_API_KEY the script builds every Coach prompt (so a broken
 * builder still fails loudly), prints that scoring was skipped, and exits 0.
 *
 * Output: docs/team/coach-quality/runs/<date>.jsonl + .md (gate mode:
 * <date>-gate.*), and in weekly mode with --write a new row in
 * docs/team/coach-quality/scores.md.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { loadRealLeagueSnapshot, type RealLeagueEntry, type RealLeagueSnapshot } from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";
import { combineOrders, JUDGE_SCHEMA, judgeHealth, judgePrompt, parseJudge, runOrder, signGate, total, type JudgeRead } from "./lib/coach-eval-gate";

const ROOT = join(__dirname, "..");
const DIR = join(ROOT, "docs/team/coach-quality");
const SNAPSHOT_USER = "izzydabomb";
const SNAPSHOT_PREFIX = "evals/fixtures/real-leagues/izzydabomb.json#";
/** The route's model and sampling (src/app/api/coach/[leagueId]/route.ts). */
const COACH_MODEL = "claude-sonnet-4-6";
const COACH_MAX_TOKENS = 1500;
const COACH_TEMPERATURE = 0.5;
const WEB_SEARCH = { type: "web_search_20250305" as const, name: "web_search" as const, max_uses: 3 };
/** A different model from the two answers, so the judge is not grading itself. */
const JUDGE_MODEL = "claude-opus-5-5";
/** Room for the judge's (always-on) thinking plus the JSON reply; 600 cut replies off mid-object (#469 design-qa). */
const JUDGE_MAX_TOKENS = 4000;
/** Assumed cost of the first question, before any has been measured. */
const FIRST_QUESTION_USD = 0.6;

interface Row {
  id: string;
  category?: string;
  league_fixture: string;
  league_name?: string;
  stage?: string;
  question: string;
  must_include?: string[];
  must_not?: string[];
  prior_answer_fault?: string;
  fixture_note?: string;
}

/** One Coach request exactly as the route would send it. */
interface CoachRequest {
  system: Anthropic.MessageCreateParams["system"];
  messages: Anthropic.MessageParam[];
}

/** main's requests, written by --emit-requests in a checkout of main. */
interface EmittedRequests {
  prompt_hash: string;
  layout: string;
  snapshot: string;
  rows: Array<{ id: string; hash: string; request: CoachRequest; keys: string[] }>;
}

interface Result {
  id: string;
  category: string | null;
  league: string;
  question: string;
  /** Weekly mode: Coach vs the plain chatbot. Gate mode: the PR's Coach vs main's. */
  first: string;
  second: string;
  judge: Array<{ first_as: "A" | "B"; raw: string; read: JudgeRead | null }>;
  /** Mean rubric gap, first minus second, across both orders. */
  gap: number | null;
  verdict: "first" | "second" | "tie";
  reason: string;
  hard_fail: string | null;
  cost_usd: number;
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/** Wilson interval for a proportion. */
function wilson(p: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.96;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** The league's public Sleeper data, as a person would paste it into a chatbot. */
function publicLeagueText(snap: RealLeagueSnapshot, entry: RealLeagueEntry): string {
  const { league, rosters, users } = entry;
  const userName = new Map(users.map((u) => [String(u.user_id), String(u.display_name ?? u.user_id)]));
  const teamName = new Map(
    users.map((u) => [String(u.user_id), String((u.metadata as { team_name?: string } | undefined)?.team_name ?? "")]),
  );
  const player = (id: string) => {
    const p = snap.players[id];
    if (!p) return id;
    const name = p.full_name ?? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim();
    const inj = p.injury_status ? `, ${p.injury_status}` : "";
    return `${name} (${p.position ?? "?"}, ${p.team ?? "FA"}${p.age ? `, age ${p.age}` : ""}${inj})`;
  };
  const lines = [
    `League: ${league.name} (Sleeper), season ${league.season ?? ""}, ${rosters.length} teams.`,
    `Starting lineup slots: ${((league.roster_positions as string[] | undefined) ?? []).join(", ")}.`,
    `Scoring: ${JSON.stringify((league as { scoring_settings?: unknown }).scoring_settings ?? {})}`,
    `Settings: ${JSON.stringify(league.settings ?? {})}`,
  ];
  for (const r of rosters) {
    const owner = String(r.owner_id ?? "");
    const isMe = owner === snap.user.user_id || ((r.co_owners as string[] | null) ?? []).includes(snap.user.user_id);
    const label = `${teamName.get(owner) || userName.get(owner) || `Team ${r.roster_id}`}${userName.has(owner) ? ` (@${userName.get(owner)})` : ""}`;
    const s = (r.settings as Record<string, number> | undefined) ?? {};
    const ids = (r.players as string[] | null) ?? [];
    const reserve = new Set((r.reserve as string[] | null) ?? []);
    const taxi = new Set((r.taxi as string[] | null) ?? []);
    lines.push(
      `${isMe ? "MY TEAM: " : ""}${label}, record ${s.wins ?? 0}-${s.losses ?? 0}${s.ties ? `-${s.ties}` : ""}: ` +
        ids.map((id) => `${player(id)}${reserve.has(id) ? " [IR]" : taxi.has(id) ? " [taxi]" : ""}`).join("; "),
    );
  }
  return lines.join("\n");
}

function textOf(msg: Anthropic.Message): string {
  return msg.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

/**
 * Request fingerprint for "did anything Coach reads change". Wall-clock
 * stamps with milliseconds (the identity check's "fetched at") differ on
 * every build of the same request, so they are blanked before hashing.
 */
const hashOf = (x: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(x).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<now>"))
    .digest("hex")
    .slice(0, 16);

async function main() {
  const emitPath = arg("emit-requests");
  const comparePath = arg("compare");
  const dryRun = flag("dry-run") || !process.env.ANTHROPIC_API_KEY || !!emitPath;
  const maxUsd = Number(arg("max-usd") ?? 20);
  const limit = arg("limit") ? Number(arg("limit")) : Infinity;
  const ids = arg("ids")?.split(",").filter(Boolean) ?? null;
  const layout = arg("layout") === "cached" ? "cached" : "legacy";
  const testSet = arg("test-set") ?? join(DIR, "test-set.jsonl");

  const snap = loadRealLeagueSnapshot(SNAPSHOT_USER, { allowStale: true });
  // The model calls go to the network; only Sleeper and the other league reads
  // replay from the snapshot. The replay throws on any uncaptured URL, so the
  // client keeps the real fetch (first CI run, Dec 4: "Connection error").
  const liveFetch = globalThis.fetch;
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  const { buildCoachPrompt, COACH_CONTRACT } = await import("../src/lib/coach/build-prompt");
  const { SYSTEM_PROMPT } = await import("../src/lib/engine/system-prompt");
  const { buildCoachTurn, renderCurrentState } = await import("../src/lib/coach/turn");
  const { contextKeys, scrubFieldNames } = await import("../src/lib/coach/reply-hygiene");
  const { findOwnershipContradictions } = await import("../src/lib/coach/league-identity");
  const { replyRecommendsClosedTrade, tradeClosedCorrection } = await import("../src/lib/coach/trade-closed");
  const { costUsd } = await import("../src/lib/budget");

  const all: Row[] = readFileSync(testSet, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  const leagues = new Map(snap.leagues.map((l) => [l.league.league_id, l]));
  const runnable = runOrder(all.filter((r) => r.league_fixture.startsWith(SNAPSHOT_PREFIX) && (!ids || ids.includes(r.id))));
  const skipped = all.length - runnable.length;
  const promptHash = createHash("sha256").update(`${SYSTEM_PROMPT}${COACH_CONTRACT}`).digest("hex").slice(0, 12);
  const base: EmittedRequests | null = comparePath ? JSON.parse(readFileSync(comparePath, "utf8")) : null;
  const baseById = new Map((base?.rows ?? []).map((r) => [r.id, r]));
  const mode = emitPath ? "emit" : base ? "gate" : "weekly";
  console.log(
    `Coach eval (${mode}): ${runnable.length} questions on the ${snap.captured_at.slice(0, 10)} snapshot, ${skipped} skipped (synthetic or filtered). Prompt ${promptHash}${base ? ` vs main ${base.prompt_hash}` : ""}, layout ${layout}.`,
  );

  const client = dryRun ? null : new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, fetch: liveFetch });
  const price = (model: string, m: Anthropic.Message) =>
    costUsd({
      model,
      input_tokens: m.usage.input_tokens,
      output_tokens: m.usage.output_tokens,
      cache_read_input_tokens: m.usage.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: m.usage.cache_creation_input_tokens ?? 0,
      web_search_requests: m.usage.server_tool_use?.web_search_requests ?? 0,
    });
  const ask = async (req: CoachRequest) => {
    const m = await client!.messages.create({
      model: COACH_MODEL,
      max_tokens: COACH_MAX_TOKENS,
      temperature: COACH_TEMPERATURE,
      ...(req.system ? { system: req.system } : {}),
      tools: [WEB_SEARCH],
      messages: req.messages,
    });
    return { text: textOf(m), cost: price(COACH_MODEL, m) };
  };

  const emitted: EmittedRequests = { prompt_hash: promptHash, layout, snapshot: snap.captured_at, rows: [] };
  const results: Result[] = [];
  let unchanged = 0;
  let missingBase = 0;
  let spent = 0;
  let built = 0;
  for (const row of runnable) {
    if (results.length >= limit) break;
    const leagueId = row.league_fixture.slice(SNAPSHOT_PREFIX.length);
    const entry = leagues.get(leagueId);
    if (!entry) throw new Error(`${row.id}: league ${leagueId} is not in the snapshot`);
    const history = row.prior_answer_fault
      ? [
          { role: "user" as const, content: "(an earlier question in this conversation)" },
          { role: "assistant" as const, content: `Earlier answer, which made this mistake: ${row.prior_answer_fault}` },
        ]
      : [];
    console.warn = () => {};
    console.error = () => {};
    const prompt = await buildCoachPrompt({
      leagueId,
      username: SNAPSHOT_USER,
      message: row.question,
      activePlays: [],
      companionBeat: null,
      userId: "anonymous-dev",
    }).finally(() => Object.assign(console, quiet));
    if (!prompt.ok) throw new Error(`${row.id}: Coach prompt failed (${prompt.status} ${prompt.error})`);
    built++;

    // Coach: the route's exact request.
    const turn =
      layout === "cached"
        ? buildCoachTurn({
            system: prompt.system,
            contextPayload: prompt.contextPayload,
            history,
            guards: prompt.guards,
            message: row.question,
            nextPickLabel: prompt.nextPickLabel,
            standingCallName: prompt.standingCallName,
          })
        : {
            system: [{ type: "text" as const, text: prompt.system, cache_control: { type: "ephemeral" as const } }],
            messages: [
              ...history,
              { role: "user" as const, content: `${renderCurrentState(prompt.contextPayload)}${prompt.guards}\n\n${row.question}` },
            ] as Anthropic.MessageParam[],
          };
    const request: CoachRequest = { system: turn.system, messages: turn.messages as Anthropic.MessageParam[] };
    const keys = contextKeys(prompt.contextPayload);
    const hash = hashOf(request);
    if (emitPath) {
      emitted.rows.push({ id: row.id, hash, request, keys: [...keys] });
      continue;
    }
    const baseRow = baseById.get(row.id);
    if (base && !baseRow) {
      missingBase++;
      continue;
    }
    if (baseRow && baseRow.hash === hash) {
      unchanged++;
      continue;
    }
    if (!client) continue;

    const avg = results.length ? spent / results.length : FIRST_QUESTION_USD;
    if (spent + avg * 1.5 > maxUsd) {
      console.log(`Stopping at $${spent.toFixed(2)}: the next question could pass the $${maxUsd} cap.`);
      break;
    }

    // The route's post-model checks, applied to any Coach reply.
    const post = (raw: string, k: Set<string>) => {
      const scrubbed = scrubFieldNames(raw, k);
      const ownership = findOwnershipContradictions(raw, prompt.identities, prompt.rosteredPlayers);
      const closed = replyRecommendsClosedTrade(raw, prompt.leagueState);
      const text = `${scrubbed.text}${ownership.length ? `\n\nCorrection from your Sleeper rosters: ${ownership.map((i) => i.detail).join(" ")}` : ""}${closed ? tradeClosedCorrection(prompt.leagueState) : ""}`;
      return { text, leaked: scrubbed.leaked };
    };
    const league = publicLeagueText(snap, entry);
    let cost = 0;
    const prAns = await ask(request);
    cost += prAns.cost;
    const first = post(prAns.text, keys);
    let second: { text: string; leaked: string[] };
    if (baseRow) {
      // main's Coach: main's exact request, main's context keys for the scrub.
      const mainAns = await ask(baseRow.request);
      cost += mainAns.cost;
      second = post(mainAns.text, new Set(baseRow.keys));
    } else {
      // Weekly: same model, no product context, the league's public data pasted in.
      const plain = await ask({
        system: undefined,
        messages: [
          ...history,
          {
            role: "user",
            content: `Here is my fantasy football league from Sleeper, as of ${snap.captured_at.slice(0, 10)} (NFL week ${String(snap.nfl_state.week)}):\n\n${league}\n\n${row.question}`,
          },
        ],
      });
      cost += plain.cost;
      second = { text: plain.text, leaked: [] };
    }

    // Judge: blind, both orders, different model, rubric scores.
    const judge: Result["judge"] = [];
    for (const firstAs of ["A", "B"] as const) {
      const [a, b] = firstAs === "A" ? [first.text, second.text] : [second.text, first.text];
      const jm = await client.messages.create({
        model: JUDGE_MODEL,
        max_tokens: JUDGE_MAX_TOKENS,
        output_config: { effort: "low", format: { type: "json_schema", schema: JUDGE_SCHEMA } },
        // No temperature: the judge model rejects it (400, Dec 4). Both orders cancel position bias.
        messages: [
          {
            role: "user",
            content: judgePrompt({
              leagueDate: snap.captured_at.slice(0, 10),
              league,
              question: row.question,
              mustInclude: row.must_include ?? [],
              mustNot: row.must_not ?? [],
              a,
              b,
            }),
          },
        ],
      });
      cost += price(JUDGE_MODEL, jm);
      const raw = textOf(jm);
      if (jm.stop_reason !== "end_turn") console.warn(`  ${row.id}: judge stop_reason ${jm.stop_reason} (${jm.usage.output_tokens} output tokens)`);
      judge.push({ first_as: firstAs, raw, read: parseJudge(raw, (row.must_include ?? []).length, (row.must_not ?? []).length) });
    }
    const combined = combineOrders(judge[0].read, judge[1].read);
    let verdict: Result["verdict"] = combined.verdict;
    const reason = judge.map((j) => j.read?.reason).find((r) => r) ?? "judge reply was not usable JSON; scored a tie";
    // OR21: a printed field name loses the question whatever the judge read.
    let hardFail: string | null = null;
    if (first.leaked.length && !second.leaked.length) {
      hardFail = `OR21: ${base ? "PR" : "Coach"} printed field name(s) ${first.leaked.join(", ")}`;
      verdict = "second";
    } else if (second.leaked.length && !first.leaked.length) {
      hardFail = `OR21: main printed field name(s) ${second.leaked.join(", ")}`;
      verdict = "first";
    } else if (first.leaked.length) {
      hardFail = `OR21: both printed field names (${first.leaked.join(", ")} / ${second.leaked.join(", ")}); judge decides`;
    }
    spent += cost;
    results.push({
      id: row.id,
      category: row.category ?? null,
      league: entry.league.name,
      question: row.question,
      first: first.text,
      second: second.text,
      judge,
      gap: combined.gap,
      verdict,
      reason,
      hard_fail: hardFail,
      cost_usd: Math.round(cost * 1000) / 1000,
    });
    const label = base ? { first: "PR", second: "main", tie: "tie" } : { first: "coach", second: "baseline", tie: "tie" };
    console.log(
      `  ${row.id}: ${label[verdict]}${combined.gap == null ? "" : ` (gap ${combined.gap.toFixed(1)})`}${hardFail ? ` (${hardFail})` : ""}, $${cost.toFixed(2)}`,
    );
  }

  if (emitPath) {
    writeFileSync(emitPath, JSON.stringify(emitted));
    console.log(`Wrote ${emitted.rows.length} Coach requests (prompt ${promptHash}) to ${emitPath}. No model calls.`);
    return;
  }
  if (base && unchanged + missingBase === built && built > 0) {
    // Nothing Coach reads changed: the gate passes without spending.
    console.log(`\nGATE: PASS: Coach input unchanged on all ${unchanged} questions (main's requests are byte-identical).${missingBase ? ` ${missingBase} new questions have no main request.` : ""}`);
    return;
  }
  if (!client) {
    console.log(
      `Built ${built} Coach prompts${base ? `, ${unchanged} unchanged vs main` : ""}. Scoring skipped: ${process.env.ANTHROPIC_API_KEY ? "--dry-run" : "no ANTHROPIC_API_KEY"}.`,
    );
    return;
  }

  const n = results.length;
  // A run that scored nothing (cap too low, every call failed) is not a score.
  if (n === 0) throw new Error("no question was scored, so no score row was written");
  const wins = results.filter((r) => r.verdict === "first").length;
  const losses = results.filter((r) => r.verdict === "second").length;
  const ties = n - wins - losses;
  const rate = (wins + ties / 2) / n;
  const [lo, hi] = wilson(rate, n);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const date = new Date().toISOString().slice(0, 10);
  const gate = signGate(wins, losses, ties);
  const meanGap = (() => {
    const g = results.map((r) => r.gap).filter((x): x is number => x != null);
    return g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0;
  })();
  const unreadable = results.filter((r) => r.judge.some((j) => !j.read)).length;
  const health = judgeHealth(unreadable, n);
  const sideA = base ? "the PR's Coach" : "Coach";
  const sideB = base ? "main's Coach" : "the plain chatbot";
  const scoreRow = `| ${date} | ${n} | ${wins} | ${losses} | ${ties} | ${pct(rate)} (${pct(lo)} to ${pct(hi)}) | ${COACH_MODEL}, judge ${JUDGE_MODEL} both orders + rubric, layout ${layout} | ${promptHash} | $${spent.toFixed(2)} |`;

  const stem = base ? `${date}-gate` : date;
  mkdirSync(join(DIR, "runs"), { recursive: true });
  writeFileSync(join(DIR, "runs", `${stem}.jsonl`), results.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const decisive = results.filter((r) => r.verdict !== "tie").slice(0, 5);
  const note = [
    `# Coach quality run, ${date} (${base ? `gate: PR ${promptHash} vs main ${base.prompt_hash}` : "weekly: Coach vs a plain chatbot"})`,
    "",
    ...(base ? [`GATE: ${health.ok ? gate.line : `FAIL: ${health.line}`}`, ""] : []),
    ...(!base && !health.ok ? [`NOT A SCORE: ${health.line}.`, ""] : []),
    `${sideA} won ${wins}, ${sideB} won ${losses}, ties ${ties}, n ${n}. Win rate ${pct(rate)} with ties as half (95% interval ${pct(lo)} to ${pct(hi)}). Mean rubric gap ${meanGap >= 0 ? "+" : ""}${meanGap.toFixed(2)} points.`,
    `Each question judged twice with the order swapped; a side wins only when both orders favor it. ${unreadable} questions had an unreadable judge reply (scored a tie).`,
    `Snapshot ${snap.captured_at.slice(0, 10)}; ${skipped} rows skipped (synthetic or filtered)${base ? `; ${unchanged} unchanged vs main (not scored)` : ""}. Cost $${spent.toFixed(2)} of the $${maxUsd} cap.`,
    "",
    "## Hard fails",
    ...(results.some((r) => r.hard_fail) ? results.filter((r) => r.hard_fail).map((r) => `- ${r.id}: ${r.hard_fail}`) : ["None."]),
    "",
    `## Questions ${sideB} won`,
    ...(results.some((r) => r.verdict === "second")
      ? results.filter((r) => r.verdict === "second").map((r) => `- ${r.id} (${r.league}, gap ${r.gap?.toFixed(1) ?? "n/a"}): ${r.reason}`)
      : ["None."]),
    "",
    "## Judge spot-check for Isaiah (5 decisive calls)",
    ...decisive.map((r) => {
      const read = r.judge[0].read;
      const t = read ? ` Rubric ${total(read.a)} vs ${total(read.b)} with ${r.judge[0].first_as === "A" ? sideA : sideB} as A.` : "";
      return `- ${r.id}: ${r.verdict === "first" ? sideA : sideB} won. "${r.reason}"${t} Question: ${r.question}`;
    }),
    "",
    ...(base || !health.ok ? [] : ["## Score row", scoreRow]),
  ].join("\n");
  writeFileSync(join(DIR, "runs", `${stem}.md`), `${note}\n`);
  if (flag("write") && !base && health.ok) {
    // Insert under the table header (the file has prose after the table).
    const scores = readFileSync(join(DIR, "scores.md"), "utf8").split("\n");
    const sep = scores.findIndex((l) => /^\|---/.test(l));
    let end = sep + 1;
    while (end < scores.length && scores[end].startsWith("|")) end++;
    scores.splice(end, 0, scoreRow);
    writeFileSync(join(DIR, "scores.md"), scores.join("\n"));
  }
  console.log(`\n${note}`);
  if (!health.ok) process.exit(1);
  if (base && !gate.pass) process.exit(1);
}

main().catch((err) => {
  console.error("[coach-eval]", err?.message, err?.stack);
  process.exit(1);
});
