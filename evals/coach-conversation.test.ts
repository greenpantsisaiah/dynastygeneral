/**
 * Coach keeps one conversation at a time, and never puts a player on the
 * user's roster who is not there.
 *
 * 2026-12-14, Isaiah (Dynasty Disasters, DartFartpocalypse): he offered
 * LeQuint Allen Jr., Brenton Strange and Darnell Washington to Chris (Tight
 * Cheeks Shop) for Colston Loveland. On the next turn Coach answered about
 * "Stroud for the 2027 early 1st", from his Dec 11 chat in the same league,
 * then called Stroud "your scoring engine" four days after Isaiah traded him
 * to Chris. Coach re-sent the last 20 messages of the league's chat, whatever
 * they were about, and nothing checked a "your X" claim against the rosters.
 *
 * Run: npx tsx --tsconfig tsconfig.json evals/coach-conversation.test.ts
 */
import { readFileSync } from "node:fs";
import { CONVERSATION_GAP_MS, conversationStartIndex, currentConversation } from "../src/lib/coach/conversation";
import { parseCoachRequest } from "../src/lib/coach/request";
import {
  findOwnershipContradictions,
  managerIdentities,
  type RosteredPlayer,
} from "../src/lib/coach/league-identity";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";
const ISAIAH = 7;
const CHRIS = 9;
const HOUR = 60 * 60 * 1000;

async function main() {
  console.log("1. Conversation boundary (Isaiah's two chats, three days apart)");
  const dec11 = Date.UTC(2026, 11, 11, 21, 0);
  const dec14 = Date.UTC(2026, 11, 14, 19, 0);
  const chat = [
    { role: "user" as const, content: "Chris wants Stroud. He holds my 2027 1st... What should I ask for?", ts: dec11 },
    { role: "assistant" as const, content: "Stroud for the 2027 early 1st is close to fair.", ts: dec11 + 60_000 },
    { role: "user" as const, content: "I could send Allen, Strange and Washington for Colston Loveland?", ts: dec14 },
    { role: "assistant" as const, content: "Loveland 42.6 for 28.0 sent.", ts: dec14 + 60_000 },
  ];
  const now = dec14 + 5 * 60_000;
  const kept = currentConversation(chat, { now });
  check("the Dec 11 Stroud chat is not sent with the Loveland turn", kept.length === 2 && kept.every((m) => !m.content.includes("Stroud")), JSON.stringify(kept.map((m) => m.content.slice(0, 20))));
  check("messages within the gap stay together", currentConversation(chat.slice(2), { now }).length === 2);
  check("a quiet chat starts fresh on the next question", conversationStartIndex(chat, { now: dec14 + CONVERSATION_GAP_MS + 60_000 }) === chat.length);
  check("'New conversation' drops everything before the tap", currentConversation(chat, { now, startedAt: dec14 + 30_000 }).length === 1);
  check("a client that sends no times keeps today's history", currentConversation<{ role: string; content: string; ts?: number }>([{ role: "user", content: "a" }, { role: "assistant", content: "b" }], { now }).length === 2);
  check("untimed messages ahead of timed ones are an older chat", currentConversation<{ content: string; ts?: number }>([{ content: "old" }, { content: "new", ts: now - HOUR }], { now }).length === 1);

  const parsed = parseCoachRequest({ message: "He laughed. What picks should I throw in?", history: chat, conversation_started_at: dec14 });
  check("the request keeps each message's time", parsed.ok && parsed.data.history[0].ts === dec11);
  check("the request carries the New conversation time", parsed.ok && parsed.data.conversationStartedAt === dec14);
  check("a bad conversation time is dropped, never a failed turn", (() => {
    const r = parseCoachRequest({ message: "hi", conversation_started_at: "yesterday" });
    return r.ok && r.data.conversationStartedAt === null;
  })());

  const route = readFileSync("src/app/api/coach/[leagueId]/route.ts", "utf8");
  check("the route sends only the current conversation to the model", /currentConversation\(parsed\.data\.history/.test(route));
  const client = readFileSync("src/components/league/coach-chat.tsx", "utf8");
  check("the chat sends each message's time", /ts: m\.ts/.test(client));
  check("the chat sends the New conversation time", /conversation_started_at:/.test(client));
  check("the chat shows where Coach stops reading", client.includes("conversationStartIndex(") && client.includes("Coach does not read the messages above"));
  check("the chat has a New conversation button", />\s*New conversation\s*</.test(client));

  console.log("\n2. Wrong-roster check on the real Dynasty Disasters rosters");
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);
  try {
    const { getRosters, getLeagueUsers, getLeague } = await import("../src/lib/sleeper/client");
    const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
    const { buildLeagueContext } = await import("../src/lib/engine/league-context");
    const { resolvePlayers, humanize } = await import("../src/lib/players/cache");
    const [league, rosters, users] = await Promise.all([
      getLeague(DYNASTY_DISASTERS),
      getRosters(DYNASTY_DISASTERS),
      getLeagueUsers(DYNASTY_DISASTERS),
    ]);
    const draftState = await resolveDraftState(DYNASTY_DISASTERS, snap.user.user_id);
    const ctx = await buildLeagueContext({ league: league!, rosters, users, draftState, mySleeperUserId: snap.user.user_id });
    console.warn = origWarn;
    console.error = origError;
    const identities = managerIdentities(ctx.snapshot.rosters);
    check("the user is roster 7", identities.find((i) => i.is_me)?.roster_id === ISAIAH);
    const resolved = await resolvePlayers(ctx.snapshot.rosters.flatMap((r) => r.player_ids));
    const players: RosteredPlayer[] = [];
    for (const r of ctx.snapshot.rosters) {
      for (const pid of r.player_ids) {
        const p = resolved.get(pid);
        if (p) players.push({ player_id: pid, name: humanize(p).name, roster_id: r.roster_id });
      }
    }
    // The committed snapshot predates the Dec 11 trade: move Stroud to Chris,
    // as Sleeper shows him now.
    const stroud = players.find((p) => p.name === "C.J. Stroud");
    check("the snapshot has Stroud", !!stroud);
    if (stroud) stroud.roster_id = CHRIS;
    const strange = players.find((p) => p.name === "Brenton Strange");
    check("Strange is on Isaiah's roster", strange?.roster_id === ISAIAH, String(strange?.roster_id));

    const bad = [
      "Correct. Stroud stays. He's your scoring engine for the next two weeks, which is exactly the point of the tanking arrangement with Chris.",
      "Stroud is your starter at QB this week.",
      "You still have C.J. Stroud, so your QB room is fine.",
      "Start your Stroud and let the others sit.",
    ];
    for (const r of bad) {
      const issues = findOwnershipContradictions(r, identities, players);
      check(`flags: "${r.slice(0, 60)}"`, issues.some((i) => i.kind === "wrong_owner" && i.detail.startsWith("C.J. Stroud is on") && i.detail.endsWith("not your roster.")), JSON.stringify(issues));
    }
    const good = [
      "You're right. Stroud is on Chris's roster, not yours.",
      "Brenton Strange is your TE, and he goes to Chris in this deal.",
      "Your send side: LeQuint Allen Jr. (3.9) + Brenton Strange (20.0) + Darnell Washington (4.1) = 28.0.",
      "Chris wants Stroud to keep your 1st high, and your Loveland deal is the move that matters.",
      "Strange stays in the offer. He's your best piece in it.",
    ];
    for (const r of good) {
      const issues = findOwnershipContradictions(r, identities, players);
      check(`does not flag: "${r.slice(0, 60)}"`, issues.length === 0, JSON.stringify(issues));
    }
  } finally {
    restore();
    console.warn = origWarn;
    console.error = origError;
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
