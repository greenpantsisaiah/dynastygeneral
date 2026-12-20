/**
 * Live Coach probe: the production prompt (buildCoachPrompt) on LIVE Sleeper
 * data, sent to the Coach model with the route's request, replies printed.
 * For design-qa on Coach copy when no signed-in preview is reachable
 * (reviewer on #392, 2026-12-04). Prints the lineup call it read, so a reply
 * can be checked against /home.
 *
 *   COACH_PROBE='Dynasty Disasters|what should I change in my lineup this week?' \
 *   npx tsx --tsconfig tsconfig.json scripts/coach-probe.ts [--user izzydabomb]
 *
 * COACH_PROBE holds one "League name|question" per line. Without
 * ANTHROPIC_API_KEY it builds the prompts and prints the lineup call only.
 */
import Anthropic from "@anthropic-ai/sdk";

const COACH_MODEL = "claude-sonnet-4-6";
const COACH_MAX_TOKENS = 1500;
const COACH_TEMPERATURE = 0.5;
const WEB_SEARCH = { type: "web_search_20250305" as const, name: "web_search" as const, max_uses: 3 };

async function main() {
  const i = process.argv.indexOf("--user");
  const username = i >= 0 ? process.argv[i + 1] : "izzydabomb";
  const probes = (process.env.COACH_PROBE ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => { const [league, ...q] = l.split("|"); return { league: league.trim(), question: q.join("|").trim() }; });
  if (!probes.length) throw new Error("COACH_PROBE is empty");
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const { renderCurrentState } = await import("../src/lib/coach/turn");
  const { contextKeys, scrubFieldNames, stripStockFraming } = await import("../src/lib/coach/reply-hygiene");
  const { getUserByUsername, getLeaguesForUser, getNflState } = await import("../src/lib/sleeper/client");
  const user = await getUserByUsername(username);
  const state = await getNflState();
  if (!user || !state) throw new Error(`Sleeper read failed (user ${!!user}, nfl state ${!!state})`);
  const leagues = await getLeaguesForUser(user.user_id, state.season);
  const client = process.env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null;
  for (const p of probes) {
    const lg = leagues.find((l) => l.name.trim() === p.league);
    if (!lg) { console.log(`=== ${p.league}: not one of ${username}'s leagues`); continue; }
    const prompt = await buildCoachPrompt({ leagueId: lg.league_id, username, message: p.question, activePlays: [], companionBeat: null, userId: "anonymous-dev" });
    if (!prompt.ok) { console.log(`=== ${p.league}: prompt failed (${prompt.status} ${prompt.error})`); continue; }
    const me = (prompt.contextPayload as { me?: { lineup_call?: unknown; lineup_call_skipped?: unknown } }).me;
    console.log(`\n=== ${p.league} | ${p.question}`);
    console.log(`lineup_call: ${JSON.stringify(me?.lineup_call ?? null)}`);
    console.log(`lineup_call_skipped: ${JSON.stringify(me?.lineup_call_skipped ?? null)}`);
    console.log(`guards: ${prompt.guards.trim().split("\n").filter((l) => l.startsWith("[GUARD]")).map((l) => l.slice(0, 90)).join(" || ") || "(none)"}`);
    if (!client) continue;
    const msg = await client.messages.create({
      model: COACH_MODEL,
      max_tokens: COACH_MAX_TOKENS,
      temperature: COACH_TEMPERATURE,
      system: [{ type: "text" as const, text: prompt.system, cache_control: { type: "ephemeral" as const } }],
      tools: [WEB_SEARCH],
      messages: [{ role: "user", content: `${renderCurrentState(prompt.contextPayload)}${prompt.guards}\n\n${p.question}` }],
    });
    const raw = msg.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("");
    console.log(`--- reply\n${stripStockFraming(scrubFieldNames(raw, contextKeys(prompt.contextPayload)).text).text}`);
  }
}
main().catch((err) => { console.error("[coach:probe]", err instanceof Error ? `${err.message}\n${err.stack}` : err); process.exit(1); });
