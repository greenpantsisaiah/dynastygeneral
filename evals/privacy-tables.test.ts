/**
 * Privacy page covers every table that holds user or league data (#197, interrupt #170).
 *
 *   npx tsx --tsconfig tsconfig.json evals/privacy-tables.test.ts
 *
 * The 2026-11-27 bug: /privacy said "We do not retain league data
 * server-side" while emailed_decision_items, expectations and
 * play_commitments kept league rows. This test reads every
 * `create table` in supabase/migrations and fails when a table is in
 * neither list below:
 *   - DISCLOSED: user or league data, with the phrase /privacy must carry;
 *   - NO_USER_DATA: public football data or service tables, no person in them;
 *   - UNUSED: legacy tables nothing in src/ reads or writes (checked here).
 * A new migration that stores user or league data must add a DISCLOSED row
 * and the matching privacy text in the same PR (claims steward review).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { WIPE_DELETE, WIPE_KEEP, WIPE_CLEAR_FIELDS } from "../src/lib/account/wipe-plan";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`);
  }
}

/** table -> a phrase the privacy page must contain (normalized whitespace, case-insensitive). */
const DISCLOSED: Record<string, string> = {
  profiles: "store your email, Sleeper username, and Sleeper user ID",
  subscriptions: "subscription status, and plan details",
  webhook_events: "subscription status, and plan details",
  waitlist: "When you join the waitlist",
  chat_history: "Your chat messages with Coach",
  pinned_briefings: "Pinned briefings",
  notifications: "which email went out for which league",
  emailed_decision_items: "The calls an email makes",
  expectations: "Calls the app logs to follow up on later",
  play_commitments: "Plays and draft paths you commit to or dismiss",
  play_dismissals: "Plays and draft paths you commit to or dismiss",
  path_commitments: "Plays and draft paths you commit to or dismiss",
  path_chronicle: "how they changed as the draft went on",
  opponent_notes: "Notes you write about another manager",
  judgment_profiles: "Rankings Lab dial settings",
  league_doctrines: "per-league overrides",
  league_goals: "what you want from the rest of a season",
  mixer_feedback: "dial feedback or suggestion you send",
  mixer_suggestions: "dial feedback or suggestion you send",
  shared_trade_verdicts: "Trade verdicts you choose to share",
  feedback: "Feedback you send",
  funnel_events: "anonymous signup counts",
  product_events: "usage records are kept for 400 days",
  leagues: "saved leagues",
};

/** Public football data or model backtests: no user, no league member. */
const NO_USER_DATA = new Set([
  // Model predictions about NFL players (value_decay@v1), no user or league
  // member. The schema allows league_id: the first writer that logs a
  // league or roster prediction moves this table to DISCLOSED with /privacy
  // text (privacy change, owner tap).
  "prediction_log",
  "player_signals",
  "team_signals",
  "team_signals_history",
  "player_health",
  "signal_changes",
  "historical_outcomes",
  "historical_market_values",
  "historical_consensus_rankings",
  "historical_signal_codes",
  "backtest_runs",
]);

/** Created by 0001_init and never written by the app. Fails if code starts using one. */
const UNUSED = new Set(["decisions", "strategies", "strategy_history"]);

const root = join(__dirname, "..");
const migDir = join(root, "supabase/migrations");
const tables = new Set<string>();
for (const f of readdirSync(migDir).filter((f) => f.endsWith(".sql"))) {
  const sql = readFileSync(join(migDir, f), "utf8");
  for (const m of sql.matchAll(/create\s+table\s+if\s+not\s+exists\s+(?:public\.)?([a-z_]+)/gi)) tables.add(m[1].toLowerCase());
}
check("found the migration tables", tables.size >= 30, `found ${tables.size}`);

const norm = (s: string) =>
  s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/\{" "\}/g, " ").replace(/\s+/g, " ").toLowerCase();
const page = norm(readFileSync(join(root, "src/app/privacy/page.tsx"), "utf8"));

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const src = walk(join(root, "src")).map((f) => readFileSync(f, "utf8")).join("\n");

for (const t of [...tables].sort()) {
  if (DISCLOSED[t]) {
    check(`/privacy discloses ${t}`, page.includes(norm(DISCLOSED[t])), `missing phrase "${DISCLOSED[t]}"`);
  } else if (UNUSED.has(t)) {
    check(`${t} is still unused by src/`, !src.includes(`.from("${t}")`), "now written: disclose it on /privacy and move it to DISCLOSED");
  } else {
    check(`${t} is classified`, NO_USER_DATA.has(t), "new table: add it to DISCLOSED (with /privacy text) or NO_USER_DATA");
  }
}

// Wipe plan (#370): every disclosed table is either wiped or deliberately kept.
const wiped = new Set<string>(WIPE_DELETE);
const kept = new Set<string>(WIPE_KEEP);
for (const t of Object.keys(DISCLOSED)) {
  check(`wipe plan covers ${t}`, wiped.has(t) !== kept.has(t), wiped.has(t) && kept.has(t) ? "in both lists" : "in neither WIPE_DELETE nor WIPE_KEEP");
}
for (const t of Object.keys(WIPE_CLEAR_FIELDS)) check(`cleared-field table ${t} is kept`, kept.has(t));
for (const t of ["chat_history", "opponent_notes", "judgment_profiles", "league_doctrines", "league_goals", "play_commitments", "shared_trade_verdicts", "feedback"])
  check(`wipe deletes ${t} (user-set)`, wiped.has(t));
for (const t of ["emailed_decision_items", "expectations", "notifications", "profiles"])
  check(`wipe keeps ${t} (engine call or account)`, kept.has(t));

check(
  "/privacy never says league data is not retained",
  !page.includes("do not retain league data") && !page.includes("league data: not retained"),
);
check("/privacy never promises a one-click unsubscribe (claims C-015)", !page.includes("one-click unsubscribe"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
