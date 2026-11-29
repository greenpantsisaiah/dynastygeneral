/**
 * Coach league-identity regression, on the real league it broke in.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-league-identity.test.ts
 *
 * Founder report 2026-11-28 (The Final Countdown, league
 * 1350550831975403520). Isaiah: "KnewJack just offered me Darren Waller for
 * Shadeur Sanders." Coach: "the angle with Mud Crabs (who actually rostered
 * Waller, not KnewJack per the snapshot) ... Check who actually sent this
 * offer." KnewJack's Sleeper team name is "Mud Crabs": one manager, roster
 * 11, who drafted Waller at 30.05 and still holds him. The snapshot's
 * owner label kept only the team name, so Coach could not join the handle
 * the user typed to the roster that holds the player.
 *
 * This test runs the real snapshot pipeline (offline replay of the
 * committed Sleeper capture) and checks:
 *   1. the snapshot keeps team name and handle separately;
 *   2. the identity check resolves "KnewJack" to roster 11 = Mud Crabs and
 *      puts Waller on that roster, Sanders on the user's;
 *   3. the exact reply Coach gave is caught by the post-model check;
 *   4. a correct reply is not flagged.
 */

import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import {
  buildIdentityCheck,
  findManagerMentions,
  findOwnershipContradictions,
  findPlayerMentions,
  managerIdentities,
  managerLabel,
  type RosteredPlayer,
} from "../src/lib/coach/league-identity";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const LEAGUE_ID = "1350550831975403520";

const USER_MESSAGE =
  "KnewJack just offered me Darren Waller for Shadeur Sanders. I want to trust my instincts to auto-decline that because Waller is old, LaPorta is the TE I'll ride through the end of the season, and Sanders is possible future talent. Is that right? Is there an angle with KnewJack we can sell Sanders?";

// Verbatim excerpt of the reply Coach gave (2026-11-28).
const BAD_REPLY = `Your instinct is right. Decline this offer.

Now, the angle with Mud Crabs (who actually rostered Waller, not KnewJack per the snapshot). Worth clarifying which owner made this offer. But here's the sell-Sanders framework regardless:

Mud Crabs has Brock Purdy (64) and Lamar (49) locked, so they don't need Sanders. Check who actually sent this offer and tell me their roster shape.`;

const GOOD_REPLY = `Decline. Mud Crabs (KnewJack) has Brock Purdy and Lamar Jackson locked at QB, so they do not need Sanders as a starter. KnewJack has Darren Waller because he drafted him at 30.05.`;

async function main() {
  const origWarn = console.warn;
  const origError = console.error;
  console.warn = () => {};
  console.error = () => {};

  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  const restore = installSnapshotFetch(snap);
  try {
    const { getLeague, getRosters, getLeagueUsers } = await import("../src/lib/sleeper/client");
    const { resolveDraftState } = await import("../src/lib/sleeper/draft-state");
    const { buildLeagueContext } = await import("../src/lib/engine/league-context");
    const { resolvePlayers, humanize } = await import("../src/lib/players/cache");

    const [league, rosters, users] = await Promise.all([
      getLeague(LEAGUE_ID),
      getRosters(LEAGUE_ID),
      getLeagueUsers(LEAGUE_ID),
    ]);
    const draftState = await resolveDraftState(LEAGUE_ID, snap.user.user_id);
    const ctx = await buildLeagueContext({
      league: league!,
      rosters,
      users,
      draftState,
      mySleeperUserId: snap.user.user_id,
    });
    console.warn = origWarn;
    console.error = origError;

    console.log("\n1. Snapshot keeps team name and handle separately");
    const r11 = ctx.snapshot.rosters.find((r) => r.roster_id === 11);
    check("roster 11 team_name is Mud Crabs", r11?.team_name === "Mud Crabs", String(r11?.team_name));
    check("roster 11 manager_name is KnewJack", r11?.manager_name === "KnewJack", String(r11?.manager_name));
    check("owner_name label unchanged for existing surfaces", r11?.owner_name === "Mud Crabs");

    const identities = managerIdentities(ctx.snapshot.rosters);
    const id11 = identities.find((i) => i.roster_id === 11)!;
    check("display reads Mud Crabs (KnewJack)", id11.display === "Mud Crabs (KnewJack)", id11.display);
    check("labels carry both names", id11.labels.includes("Mud Crabs") && id11.labels.includes("KnewJack"));
    check("managerLabel equals the identity display (one label everywhere, #187)", managerLabel(r11!) === id11.display, managerLabel(r11!));
    check("managerLabel: a spacing-only difference is one name", managerLabel({ roster_id: 4, team_name: "Texas Mustangs", manager_name: "TexasMustangs" }) === "Texas Mustangs");
    check("managerLabel: no team name reads as the handle", managerLabel({ roster_id: 3, team_name: null, manager_name: "izzydabomb", owner_name: "izzydabomb" }) === "izzydabomb");
    check("managerLabel: Roster N only when Sleeper has no name", managerLabel({ roster_id: 9, owner_name: null }) === "Roster 9");
    const me = identities.find((i) => i.is_me);
    check("the user is roster 3", me?.roster_id === 3, String(me?.roster_id));

    const allIds = ctx.snapshot.rosters.flatMap((r) => r.player_ids);
    const resolved = await resolvePlayers(allIds);
    const players: RosteredPlayer[] = [];
    for (const r of ctx.snapshot.rosters) {
      for (const pid of r.player_ids) {
        const p = resolved.get(pid);
        if (p) players.push({ player_id: pid, name: humanize(p).name, roster_id: r.roster_id });
      }
    }
    const waller = players.find((p) => p.name === "Darren Waller");
    check("Waller is on roster 11 in the live rosters", waller?.roster_id === 11, String(waller?.roster_id));

    console.log("\n2. Identity check resolves the user's message");
    const managers = findManagerMentions(USER_MESSAGE, identities);
    check("'KnewJack' resolves to roster 11", managers.some((m) => m.mention === "KnewJack" && m.roster_id === 11));
    const named = findPlayerMentions(USER_MESSAGE, players);
    check("Waller found on roster 11", named.some((p) => p.name === "Darren Waller" && p.roster_id === 11));
    check(
      "misspelled 'Shadeur Sanders' still finds Shedeur Sanders on the user's roster",
      named.some((p) => p.name === "Shedeur Sanders" && p.roster_id === 3),
    );
    check("LaPorta found on the user's roster", named.some((p) => p.name === "Sam LaPorta" && p.roster_id === 3));
    const block = buildIdentityCheck({
      message: USER_MESSAGE,
      identities,
      players,
      fetchedAt: "2026-11-28T16:45:00.000Z",
    });
    console.log(block?.split("\n").map((l) => `      ${l}`).join("\n"));
    check("block says KnewJack and Mud Crabs are one team", !!block && /"KnewJack" = roster 11.*"Mud Crabs".*Same manager/.test(block));
    check("block places Waller with Mud Crabs (KnewJack)", !!block && block.includes("Darren Waller: on roster 11, Mud Crabs (KnewJack)."));
    check("block places Sanders on the user's roster", !!block && block.includes("Shedeur Sanders: on the user's roster."));
    check("no block for a message naming nobody", buildIdentityCheck({ message: "How is my team doing?", identities, players, fetchedAt: "x" }) === null);

    console.log("\n3. The reply Coach actually gave is caught");
    const issues = findOwnershipContradictions(BAD_REPLY, identities, players);
    for (const i of issues) console.log(`      ${i.kind}: ${i.detail}`);
    check("alias split flagged", issues.some((i) => i.kind === "alias_split" && i.detail.includes("Mud Crabs") && i.detail.includes("KnewJack")));

    const wrong = findOwnershipContradictions("KnewJack has Shedeur Sanders on the bench.", identities, players);
    check("wrong owner flagged (Sanders is the user's)", wrong.some((i) => i.kind === "wrong_owner" && i.detail.includes("your roster")));

    const endName = findOwnershipContradictions("Mud Crabs holds Shedeur Sanders.", identities, players);
    check("full name at sentence end is caught", endName.some((i) => i.kind === "wrong_owner"));

    console.log("\n4. A correct reply is not flagged");
    const mustNotFlag = [
      "After the trade, KnewJack has Sanders and you have Waller.",
      "If you accept, Mud Crabs owns Sanders through 2028.",
      "Mud Crabs had Sanders before? No.",
      "Mud Crabs would hold Shedeur Sanders as a QB3 after this deal.",
      "Once KnewJack gets Sanders, he has three QBs.",
      "KnewJack rostered Shedeur Sanders in an earlier mock.",
    ];
    for (const line of mustNotFlag) {
      const got = findOwnershipContradictions(line, identities, players);
      check(`not flagged: "${line}"`, got.length === 0, got.map((i) => i.detail).join(" | "));
    }
    const clean = findOwnershipContradictions(GOOD_REPLY, identities, players);
    check("no issues on a correct reply", clean.length === 0, clean.map((i) => i.detail).join(" | "));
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
