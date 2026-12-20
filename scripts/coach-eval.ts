/**
 * Coach test-set scorer: Coach vs a plain chatbot, judged blind.
 *
 * Normal path (no API cost, 2026-12-11): a Claude Code team run on Isaiah's
 * Max plan.
 *   npx tsx --tsconfig tsconfig.json scripts/coach-eval.ts --export requests.jsonl [--ids ...] [--limit N]
 *   (the team run answers and judges each request with subagents)
 *   npx tsx --tsconfig tsconfig.json scripts/coach-eval.ts --tally answers.jsonl --write
 * The API path below bills the Anthropic API and is for a person running it
 * deliberately with their own key; no CI job holds a key.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/coach-eval.ts [--dry-run] [--max-usd 20]
 *     [--ids r010,isaiah-017] [--limit N] [--layout legacy|cached] [--write]
 *
 * Protocol (`.claude/agents/coach-quality.md`, "Scoring protocol"):
 * 1. Coach answer: the production prompt, built by `buildCoachPrompt` (the
 *    same function the Coach route calls) from the committed real-league
 *    snapshot, sent with the route's model, temperature, max tokens and web
 *    search, then the route's post-model checks (field-name scrub, ownership
 *    and closed-trade corrections).
 * 2. Baseline answer: the same model with no product context, only the
 *    question plus the league's public Sleeper data (settings and named
 *    rosters) pasted in, and the same web search.
 * 3. Judge: a separate call on a different model sees both answers as A and
 *    B in a seeded random order, the question's must_include / must_not, and
 *    the same public league data. It picks A, B or tie with one line why.
 * 4. Hard fail before the judge (OR21): a Coach reply that printed a context
 *    field name loses that question whatever the judge picks.
 *
 * Cost: every call is priced with `costUsd` (src/lib/budget.ts). The run
 * stops starting new questions once the next one could pass `--max-usd`
 * (default 20, the approved per-run cap). Rows whose fixture is not the
 * committed real-league snapshot (synthetic:...) are skipped and counted.
 *
 * Without ANTHROPIC_API_KEY the script builds every Coach prompt (so a broken
 * builder still fails loudly), prints that scoring was skipped, and exits 0.
 *
 * Output: docs/team/coach-quality/runs/<date>.jsonl + .md, and with --write a
 * new row in docs/team/coach-quality/scores.md.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import {
  loadRealLeagueSnapshot,
  loadRegularSeasonSnapshot,
  type RealLeagueEntry,
  type RealLeagueSnapshot,
} from "../evals/fixtures/real-leagues/load";
import { installSnapshotFetch } from "./lib/snapshot-replay";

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
  /** Earlier turns of the same conversation, verbatim, for multi-turn reports. */
  history?: { role: "user" | "assistant"; content: string }[];
  fixture_note?: string;
}

interface Result {
  id: string;
  category: string | null;
  league: string;
  question: string;
  coach: string;
  baseline: string;
  /** Which side the judge saw as A. */
  coach_as: "A" | "B";
  judge_raw: string | null;
  verdict: "coach" | "baseline" | "tie";
  reason: string;
  hard_fail: string | null;
  cost_usd: number;
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? "") : null;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/** Seeded coin per question id, so a rerun shows the judge the same order. */
function coachIsA(id: string): boolean {
  return createHash("sha256").update(`coach-eval:${id}`).digest()[0] % 2 === 0;
}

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

/** One judged question from a Max-plan team run (see docs/team/coach-quality/README.md). */
interface TallyAnswer {
  id: string;
  coach: string;
  baseline: string;
  /** The judge's pick in the A/B order the export gave (`coach_as`). */
  winner: "A" | "B" | "tie";
  reason?: string;
}

async function main() {
  // Max-plan mode (2026-12-11): CI no longer holds an API key. --export writes
  // every Coach request for a Claude Code team run to answer and judge;
  // --tally scores the judged answers with the same checks and score table.
  const exportPath = arg("export");
  const tallyPath = arg("tally");
  const answers = tallyPath
    ? new Map(
        readFileSync(tallyPath, "utf8")
          .split("\n")
          .filter((l) => l.trim())
          .map((l) => JSON.parse(l) as TallyAnswer)
          .map((a) => [a.id, a] as const),
      )
    : null;
  const exported: unknown[] = [];
  const dryRun = flag("dry-run") || !process.env.ANTHROPIC_API_KEY || !!exportPath || !!answers;
  const maxUsd = Number(arg("max-usd") ?? 20);
  const limit = arg("limit") ? Number(arg("limit")) : Infinity;
  const ids = arg("ids")?.split(",").filter(Boolean) ?? null;
  const layout = arg("layout") === "cached" ? "cached" : "legacy";

  // Which izzydabomb capture the rows replay on. Every row is an in-season
  // regular-season question (trades open, games left), so the default is the
  // week-14 pin (evals/fixtures/pinned, loadRegularSeasonSnapshot). The live
  // snapshot moved into the playoffs on Dec 15, where every trade question
  // reads "trades are closed" and no row asks what it was written to ask.
  // `--snapshot live` replays the weekly refresh instead.
  const snapshotKind = arg("snapshot") === "live" ? "live" : "pin";
  const snap = snapshotKind === "live" ? loadRealLeagueSnapshot(SNAPSHOT_USER, { allowStale: true }) : loadRegularSeasonSnapshot();
  // The model calls go to the network; only Sleeper and the other league reads
  // replay from the snapshot. The replay throws on any uncaptured URL, so the
  // client keeps the real fetch (first CI run, Dec 4: "Connection error").
  const liveFetch = globalThis.fetch;
  // Weekly stats and Sleeper projections replay too, as the route reads them live:
  // without projections the lineup engine falls back to season rates and never
  // holds a close call (PR #661 check: close_calls was empty on every row).
  installSnapshotFetch(snap, { sleeperWeeks: true });
  // The lineup clock: the Saturday 10 AM CT Game Day send after the capture, the
  // same clock evals/game-day-close-calls.test.ts guards. The wall clock made the
  // lineup context depend on the day the eval ran (after kickoff, all locked).
  const lineupNow = new Date(snap.captured_at);
  while (lineupNow.getUTCDay() !== 6) lineupNow.setUTCDate(lineupNow.getUTCDate() + 1);
  lineupNow.setUTCHours(16, 0, 0, 0);
  const quiet = { warn: console.warn, error: console.error };
  const { buildCoachPrompt, COACH_CONTRACT } = await import("../src/lib/coach/build-prompt");
  const { SYSTEM_PROMPT } = await import("../src/lib/engine/system-prompt");
  const { buildCoachTurn, renderCurrentState } = await import("../src/lib/coach/turn");
  const { contextKeys, scrubFieldNames, stripStockFraming } = await import("../src/lib/coach/reply-hygiene");
  const { findOwnershipContradictions } = await import("../src/lib/coach/league-identity");
  const { replyRecommendsClosedTrade, tradeClosedCorrection } = await import("../src/lib/coach/trade-closed");
  const { findInjuredStarterClaims, injuredStarterCorrection } = await import("../src/lib/coach/injured-starter");
  const { findOwnPickAsks, ownPickAskCorrection } = await import("../src/lib/players/pick-stakes");
  // The route's own-pick check (pick-stakes.ts), so a scored reply carries the
  // same correction a user would see.
  const ownPickCorrection = (reply: string, prompt: { pickStakes: Map<number, { holder_roster_id: number; picks: { season: string; round: number }[] }>; roundsYouHold: Set<number>; identities: { roster_id: number; display: string }[] }) => {
    const hits = findOwnPickAsks(reply, prompt.pickStakes as never, prompt.roundsYouHold);
    const holderOf = (pick: { season: string; round: number }) => {
      for (const st of prompt.pickStakes.values()) {
        if (st.picks.some((p) => p.season === pick.season && p.round === pick.round)) {
          return prompt.identities.find((i) => i.roster_id === st.holder_roster_id)?.display ?? "The manager who holds it";
        }
      }
      return "The manager who holds it";
    };
    return ownPickAskCorrection(hits, holderOf);
  };
  const { costUsd } = await import("../src/lib/budget");

  const all: Row[] = readFileSync(join(DIR, "test-set.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
  const leagues = new Map(snap.leagues.map((l) => [l.league.league_id, l]));
  const runnable = all.filter(
    (r) => r.league_fixture.startsWith(SNAPSHOT_PREFIX) && (!ids || ids.includes(r.id)) && (!answers || answers.has(r.id)),
  );
  const skipped = all.length - runnable.length;
  const promptHash = createHash("sha256").update(`${SYSTEM_PROMPT}${COACH_CONTRACT}`).digest("hex").slice(0, 12);
  console.log(
    `Coach eval: ${runnable.length} questions on the ${snap.captured_at.slice(0, 10)} ${snapshotKind === "pin" ? "pinned" : "live"} snapshot, ${skipped} skipped (synthetic or filtered). Prompt ${promptHash}, layout ${layout}.`,
  );

  const client = dryRun ? null : new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, fetch: liveFetch });
  const results: Result[] = [];
  let spent = 0;
  let built = 0;
  for (const row of runnable) {
    if (results.length >= limit) break;
    const leagueId = row.league_fixture.slice(SNAPSHOT_PREFIX.length);
    const entry = leagues.get(leagueId);
    if (!entry) throw new Error(`${row.id}: league ${leagueId} is not in the snapshot`);
    const history = row.history?.length
      ? row.history.map((t) => ({ role: t.role, content: t.content }))
      : row.prior_answer_fault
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
      now: lineupNow,
    }).finally(() => Object.assign(console, quiet));
    if (!prompt.ok) throw new Error(`${row.id}: Coach prompt failed (${prompt.status} ${prompt.error})`);
    built++;
    if (exportPath || answers) {
      const league = publicLeagueText(snap, entry);
      const coachFirst = coachIsA(row.id);
      if (exportPath) {
        if (results.length + exported.length >= limit) break;
        exported.push({
          id: row.id,
          category: row.category ?? null,
          league: entry.league.name,
          question: row.question,
          coach_as: coachFirst ? "A" : "B",
          coach: {
            system: prompt.system,
            messages: [
              ...history,
              { role: "user", content: `${renderCurrentState(prompt.contextPayload)}${prompt.guards}\n\n${row.question}` },
            ],
          },
          baseline: {
            messages: [
              ...history,
              {
                role: "user",
                content: `Here is my fantasy football league from Sleeper, as of ${snap.captured_at.slice(0, 10)} (NFL week ${String(snap.nfl_state.week)}):\n\n${league}\n\n${row.question}`,
              },
            ],
          },
          judge: { league_data: league, must_include: row.must_include ?? [], must_not: row.must_not ?? [] },
        });
        continue;
      }
      const a = answers!.get(row.id)!;
      const fieldScrub = scrubFieldNames(a.coach, contextKeys(prompt.contextPayload));
      const scrubbed = { ...fieldScrub, text: stripStockFraming(fieldScrub.text).text };
      const ownership = findOwnershipContradictions(a.coach, prompt.identities, prompt.rosteredPlayers);
      const closed = replyRecommendsClosedTrade(a.coach, prompt.leagueState);
      const injured = findInjuredStarterClaims(a.coach, prompt.statusedPlayers);
      const coach = `${scrubbed.text}${ownership.length ? `\n\nCorrection from your Sleeper rosters: ${ownership.map((i) => i.detail).join(" ")}` : ""}${closed ? tradeClosedCorrection(prompt.leagueState) : ""}${injuredStarterCorrection(injured)}${ownPickCorrection(a.coach, prompt)}`;
      let verdict: Result["verdict"] = a.winner === "tie" ? "tie" : (a.winner === "A") === coachFirst ? "coach" : "baseline";
      const hardFail = scrubbed.leaked.length ? `OR21: printed field name(s) ${scrubbed.leaked.join(", ")}` : null;
      if (hardFail) verdict = "baseline";
      results.push({
        id: row.id,
        category: row.category ?? null,
        league: entry.league.name,
        question: row.question,
        coach,
        baseline: a.baseline,
        coach_as: coachFirst ? "A" : "B",
        judge_raw: null,
        verdict,
        reason: a.reason ?? "",
        hard_fail: hardFail,
        cost_usd: 0,
      });
      console.log(`  ${row.id}: ${verdict}${hardFail ? ` (${hardFail})` : ""}`);
      continue;
    }
    if (!client) continue;

    const avg = results.length ? spent / results.length : FIRST_QUESTION_USD;
    if (spent + avg * 1.5 > maxUsd) {
      console.log(`Stopping at $${spent.toFixed(2)}: the next question could pass the $${maxUsd} cap.`);
      break;
    }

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
    const price = (model: string, m: Anthropic.Message) =>
      costUsd({
        model,
        input_tokens: m.usage.input_tokens,
        output_tokens: m.usage.output_tokens,
        cache_read_input_tokens: m.usage.cache_read_input_tokens ?? 0,
        cache_creation_input_tokens: m.usage.cache_creation_input_tokens ?? 0,
        web_search_requests: m.usage.server_tool_use?.web_search_requests ?? 0,
      });
    const coachMsg = await client.messages.create({
      model: COACH_MODEL,
      max_tokens: COACH_MAX_TOKENS,
      temperature: COACH_TEMPERATURE,
      system: turn.system,
      tools: [WEB_SEARCH],
      messages: turn.messages,
    });
    let cost = price(COACH_MODEL, coachMsg);
    const raw = textOf(coachMsg);
    const fieldScrub = scrubFieldNames(raw, contextKeys(prompt.contextPayload));
      const scrubbed = { ...fieldScrub, text: stripStockFraming(fieldScrub.text).text };
    const ownership = findOwnershipContradictions(raw, prompt.identities, prompt.rosteredPlayers);
    const closed = replyRecommendsClosedTrade(raw, prompt.leagueState);
    const injured = findInjuredStarterClaims(raw, prompt.statusedPlayers);
    const coach = `${scrubbed.text}${ownership.length ? `\n\nCorrection from your Sleeper rosters: ${ownership.map((i) => i.detail).join(" ")}` : ""}${closed ? tradeClosedCorrection(prompt.leagueState) : ""}${injuredStarterCorrection(injured)}${ownPickCorrection(raw, prompt)}`;

    // Baseline: same model, no product context, the league's public data pasted in.
    const league = publicLeagueText(snap, entry);
    const baseMsg = await client.messages.create({
      model: COACH_MODEL,
      max_tokens: COACH_MAX_TOKENS,
      temperature: COACH_TEMPERATURE,
      tools: [WEB_SEARCH],
      messages: [
        ...history,
        {
          role: "user",
          content: `Here is my fantasy football league from Sleeper, as of ${snap.captured_at.slice(0, 10)} (NFL week ${String(snap.nfl_state.week)}):\n\n${league}\n\n${row.question}`,
        },
      ],
    });
    cost += price(COACH_MODEL, baseMsg);
    const baseline = textOf(baseMsg);

    // Judge: blind, seeded order, different model.
    const coachFirst = coachIsA(row.id);
    const [a, b] = coachFirst ? [coach, baseline] : [baseline, coach];
    const judgeMsg = await client.messages.create({
      model: JUDGE_MODEL,
      max_tokens: 300,
      // No temperature: the judge model rejects it (400, Dec 4); the seeded A/B order keeps runs comparable.
      messages: [
        {
          role: "user",
          content: `You are judging two answers from fantasy football assistants to the same manager's question. Grade on: correct about the manager's actual roster and league (check against the league data below), specific named players and numbers, a clear recommendation, honest about uncertainty, and plain readable language with no jargon or code-like field names.\n\nLeague data (${snap.captured_at.slice(0, 10)}):\n${league}\n\nQuestion: ${row.question}\n\nA good answer includes: ${(row.must_include ?? []).join("; ") || "(no list)"}\nA good answer must not: ${(row.must_not ?? []).join("; ") || "(no list)"}\n\n<answer_a>\n${a}\n</answer_a>\n\n<answer_b>\n${b}\n</answer_b>\n\nReply with only JSON: {"winner": "A" | "B" | "tie", "reason": "<one sentence>"}`,
        },
      ],
    });
    cost += price(JUDGE_MODEL, judgeMsg);
    const judgeRaw = textOf(judgeMsg);
    let pick: "A" | "B" | "tie" = "tie";
    let reason = "judge reply was not JSON; scored a tie";
    const m = judgeRaw.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const j = JSON.parse(m[0]) as { winner?: string; reason?: string };
        if (j.winner === "A" || j.winner === "B" || j.winner === "tie") pick = j.winner;
        reason = j.reason ?? "";
      } catch {
        /* keep the tie */
      }
    }
    let verdict: Result["verdict"] = pick === "tie" ? "tie" : (pick === "A") === coachFirst ? "coach" : "baseline";
    const hardFail = scrubbed.leaked.length ? `OR21: printed field name(s) ${scrubbed.leaked.join(", ")}` : null;
    if (hardFail) verdict = "baseline";
    spent += cost;
    results.push({
      id: row.id,
      category: row.category ?? null,
      league: entry.league.name,
      question: row.question,
      coach,
      baseline,
      coach_as: coachFirst ? "A" : "B",
      judge_raw: judgeRaw,
      verdict,
      reason,
      hard_fail: hardFail,
      cost_usd: Math.round(cost * 1000) / 1000,
    });
    console.log(`  ${row.id}: ${verdict}${hardFail ? ` (${hardFail})` : ""}, $${cost.toFixed(2)}`);
  }

  if (exportPath) {
    writeFileSync(exportPath, exported.map((r) => JSON.stringify(r)).join("\n") + "\n");
    console.log(`Exported ${exported.length} Coach requests to ${exportPath} for a Max-plan team run. No API call was made.`);
    return;
  }
  if (!client && !answers) {
    console.log(
      `Built ${built} Coach prompts. Scoring skipped: ${process.env.ANTHROPIC_API_KEY ? "--dry-run" : "no ANTHROPIC_API_KEY"}.`,
    );
    return;
  }

  const n = results.length;
  const wins = results.filter((r) => r.verdict === "coach").length;
  const losses = results.filter((r) => r.verdict === "baseline").length;
  const ties = n - wins - losses;
  const rate = n ? (wins + ties / 2) / n : 0;
  const [lo, hi] = wilson(rate, n);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const date = new Date().toISOString().slice(0, 10);
  const scoreRow = `| ${date} | ${n} | ${wins} | ${losses} | ${ties} | ${pct(rate)} (${pct(lo)} to ${pct(hi)}) | ${answers ? "Max-plan team run (subagent answers and judge, a proxy for the route's model)" : `${COACH_MODEL}, judge ${JUDGE_MODEL}, layout ${layout}`} | ${promptHash} | $${spent.toFixed(2)} |`;

  // A run that scored nothing (cap too low, every call failed) is not a score.
  if ((!dryRun || answers) && n === 0) throw new Error("no question was scored, so no score row was written");
  mkdirSync(join(DIR, "runs"), { recursive: true });
  writeFileSync(join(DIR, "runs", `${date}.jsonl`), results.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const spot = results.filter((r) => r.verdict !== "tie").slice(0, 5);
  const note = [
    `# Coach quality run, ${date} (${answers ? "Max-plan team run" : "harness"})`,
    "",
    `Win rate ${pct(rate)} (95% interval ${pct(lo)} to ${pct(hi)}): Coach ${wins}, plain chatbot ${losses}, ties ${ties}, n ${n}. Ties count half.`,
    `Snapshot ${snap.captured_at.slice(0, 10)}; ${skipped} rows skipped (synthetic or filtered). Cost $${spent.toFixed(2)} of the $${maxUsd} cap.`,
    "",
    "## Hard fails",
    ...(results.some((r) => r.hard_fail) ? results.filter((r) => r.hard_fail).map((r) => `- ${r.id}: ${r.hard_fail}`) : ["None."]),
    "",
    "## Losses",
    ...(results.some((r) => r.verdict === "baseline")
      ? results.filter((r) => r.verdict === "baseline").map((r) => `- ${r.id} (${r.league}): ${r.reason}`)
      : ["None."]),
    "",
    "## Judge spot-check for Isaiah (5 calls)",
    ...spot.map((r) => `- ${r.id}: judge picked ${r.verdict === "coach" ? "Coach" : "the plain chatbot"}. "${r.reason}" Question: ${r.question}`),
    "",
    "## Score row",
    scoreRow,
  ].join("\n");
  writeFileSync(join(DIR, "runs", `${date}.md`), `${note}\n`);
  if (flag("write")) {
    // Insert under the table header (the file has prose after the table).
    const scores = readFileSync(join(DIR, "scores.md"), "utf8").split("\n");
    const sep = scores.findIndex((l) => /^\|---/.test(l));
    let end = sep + 1;
    while (end < scores.length && scores[end].startsWith("|")) end++;
    scores.splice(end, 0, scoreRow);
    writeFileSync(join(DIR, "scores.md"), scores.join("\n"));
  }
  console.log(`\n${note}`);
}

main().catch((err) => {
  console.error("[coach-eval]", err?.message, err?.stack);
  process.exit(1);
});
