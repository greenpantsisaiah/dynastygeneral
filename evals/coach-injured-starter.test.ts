/**
 * Coach never calls an Out / IR player a starter or usable piece this week
 * (issue #563, coach-quality r003: a Dynasty Disasters trade answer called
 * Drake Maye a usable starter while Sleeper listed him Out).
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-injured-starter.test.ts
 */
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { findInjuredStarterClaims, injuredStarterCorrection, isUnavailable } from "../src/lib/coach/injured-starter";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";

async function main() {
  console.log("1. The post-model check (the issue's exact case)");
  const roster = [
    { name: "Drake Maye", injury_status: "Out" },
    { name: "C.J. Stroud", injury_status: null },
    { name: "Quinshon Judkins", injury_status: "Questionable" },
  ];
  const bad = findInjuredStarterClaims("Keep Stroud. Maye is your starter, so Stroud is a luxury.", roster);
  check("flags 'Maye is your starter' while Maye is Out", bad.length === 1 && bad[0].name === "Drake Maye", JSON.stringify(bad));
  check("the correction names the status", injuredStarterCorrection(bad).includes("Drake Maye is Out, so he does not play this week"));
  for (const line of [
    "Maye is your starter, so the return here is thin.",
    "Keep Maye as your QB1 and counter for more in return.",
    "Maye starts for you, so sell Stroud out of your lineup.",
    "Maye is your starter, and you can deal Stroud later.",
    // design-qa round 2 on #574: a pick year or another player's status in the
    // same sentence must not silence the check on Maye's own clause.
    "Keep Maye as your QB1 and ask for their 2027 1st.",
    "Maye is your starter; offer Stroud for their 2027 2nd.",
    "Maye starts for you, and Stroud is hurt.",
  ]) {
    const hit = findInjuredStarterClaims(line, roster);
    check(`flags a trade line with everyday words: "${line}"`, hit.length === 1 && hit[0].name === "Drake Maye");
  }
  check("passes 'Maye (Out) is your starter once he is back'", findInjuredStarterClaims("Maye (Out) is your starter once he is back.", roster).length === 0);
  check("passes 'Maye was ruled out, so Stroud starts'", findInjuredStarterClaims("Maye was ruled out, so Stroud starts.", roster).length === 0);
  check("passes 'Maye is your starter when he returns'", findInjuredStarterClaims("Maye is your starter when he returns.", roster).length === 0);
  check("passes 'Maye is Out this week'", findInjuredStarterClaims("Maye is Out this week, so Stroud is your starter.", roster).length === 0);
  check("passes a dynasty value line that says the status", findInjuredStarterClaims("Drake Maye is a starter for 2027 once he is back from injury.", roster).length === 0);
  check("passes a status said in a later clause about him", findInjuredStarterClaims("Maye is your starter, but he is out this week.", roster).length === 0);
  check("passes a dynasty value line with the year as his horizon", findInjuredStarterClaims("Maye is a starter for 2027, so hold him.", roster).length === 0);
  check("passes a negated claim", findInjuredStarterClaims("Maye is not a starter for you this week.", roster).length === 0);
  check("Questionable is not unavailable", findInjuredStarterClaims("Judkins starts at RB.", roster).length === 0);
  check("a surname two players share never matches alone", findInjuredStarterClaims("Williams is your starter.", [
    { name: "Javonte Williams", injury_status: "IR" },
    { name: "Jameson Williams", injury_status: null },
  ]).length === 0);

  console.log("\n2. Payload parity on the real-league snapshot (Dynasty Disasters)");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error };
  console.warn = () => {};
  console.error = () => {};
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const built = await buildCoachPrompt({
    leagueId: DYNASTY_DISASTERS,
    username: "izzydabomb",
    message: "jwatts offered me Quinshon Judkins and a pick for C.J. Stroud. Take it or counter?",
    activePlays: [],
    companionBeat: null,
    userId: "anonymous-dev",
  }).finally(() => Object.assign(console, quiet));
  check("Coach prompt built", built.ok);
  if (!built.ok) throw new Error("prompt failed");

  type Entry = { name: string; injury_status?: unknown };
  const payload = built.contextPayload as { me?: { players?: Entry[] }; opponents?: Array<{ roster?: Entry[] }> };
  const mine = payload.me?.players ?? [];
  const theirs = (payload.opponents ?? []).flatMap((o) => o.roster ?? []);
  check("me.players present", mine.length > 0, `${mine.length}`);
  check("opponents' named rosters present", theirs.length > 0, `${theirs.length}`);
  const missing = [...mine, ...theirs].filter((p) => !("injury_status" in p));
  check("every priceable player carries injury_status", missing.length === 0, missing.slice(0, 3).map((p) => p.name).join(", "));
  const byName = new Map(built.statusedPlayers.map((p) => [p.name, p.injury_status]));
  const drift = [...mine, ...theirs].filter((p) => byName.get(p.name) !== p.injury_status);
  check("the post-model check reads the same statuses the payload ships", drift.length === 0, drift.slice(0, 3).map((p) => p.name).join(", "));
  check("the prompt rule names the field for opponents", built.system.includes("opponents[i].roster[]") && built.system.includes("Injured players in trades"));

  const hurt = built.statusedPlayers.find((p) => isUnavailable(p.injury_status));
  check("the league has at least one unavailable rostered player to guard", !!hurt, hurt ? `${hurt.name} ${hurt.injury_status}` : "none");
  if (hurt) {
    const issues = findInjuredStarterClaims(`${hurt.name} is your starter this week.`, built.statusedPlayers);
    check(`flags a real Out/IR player called a starter (${hurt.name})`, issues.length === 1);
    check(
      "passes the same player with his status said",
      findInjuredStarterClaims(`${hurt.name} is ${hurt.injury_status} this week; hold him for when he returns.`, built.statusedPlayers).length === 0,
    );
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
