/**
 * Coach trade math reads the same numbers the rest of the product does.
 *
 * The case (2026-12-10, Isaiah, Dynasty Disasters): "Sweat91 just put his
 * 2028 1st on the block. Woody Marks for it?" Coach:
 * - priced the 2028 1st at "~100, year-discounted to ~60" and a 2027 2nd at
 *   "~48" from a hardcoded R1=100 / R2=60 table in the system prompt and the
 *   startup-slot curve, while the sell cards' canonical priced them at 22
 *   and 16, so its "fair" offer overpaid by about a third;
 * - called Sweat91 (10-2, first place) "0-13", the user's own record,
 *   because no opponent's record was in its context;
 * - never mentioned that Houston put David Montgomery on IR, making Marks
 *   the lead back.
 *
 *   npx tsx --tsconfig tsconfig.json evals/coach-trade-pricing.test.ts
 */
import { readFileSync } from "node:fs";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { futurePickPriceList } from "../src/lib/players/value-mode";
import { roleOpenings } from "../src/lib/players/role-opening";
import { standingLabel } from "../src/lib/strategy/standings";
import type { SleeperPlayer } from "../src/lib/sleeper/schemas";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

const DYNASTY_DISASTERS = "1315790476086878208";
const MARKS = "12474";
const MONTGOMERY = "5892";
const SWEAT_ROSTER = 11;
const QUESTION =
  "Sweat91 just put his 2028 1st pick on the block. He wants to win this season. Im thinking we get that and young talent for woody marks maybe, but there has to be an offer wherre i gain some value";

function player(id: string, team: string, pos: string, order: number | null, status: string | null, name = id): SleeperPlayer {
  return { player_id: id, full_name: name, team, position: pos, depth_chart_order: order, injury_status: status } as SleeperPlayer;
}

async function main() {
  console.log("1. Pure helpers");
  const list = futurePickPriceList(
    new Map([
      ["2027:1:late", 25.7],
      ["2027:1", 28.4],
      ["2028:1", 22.4],
      ["2026:1", 40],
      ["2027:5", 3],
      ["2027:2", 16.5],
    ]),
    "2026",
  );
  check(
    "future picks: later seasons only, rounds 1-4, season/round/tier order, readable labels",
    JSON.stringify(list.map((p) => p.pick)) === JSON.stringify(["2027 1st (late)", "2027 1st", "2027 2nd", "2028 1st"]),
    list.map((p) => p.pick).join(", "),
  );
  const pool = [
    player("m", "HOU", "RB", 1, "IR", "David Montgomery"),
    player("w", "HOU", "RB", 2, null, "Woody Marks"),
    player("d", "HOU", "RB", 3, null, "Third Back"),
    player("a", "ATL", "RB", 1, "Questionable", "A1"),
    player("b", "ATL", "RB", 2, null, "A2"),
  ];
  const open = roleOpenings({ players: pool, pool });
  check("backup to an IR starter gets a role opening", open.get("w")?.line.includes("David Montgomery (IR)") ?? false, open.get("w")?.line);
  check("third on the chart behind a healthy back does not", !open.has("d"));
  check("Questionable starter is not an opening", !open.has("b"));
  check("the starter himself never gets one", !open.has("m"));
  check("standing labels", standingLabel(1, 12) === "1st of 12" && standingLabel(12, 12) === "12th of 12" && standingLabel(2, 12) === "2nd of 12");

  console.log("\n2. Isaiah's exact question on the real-league snapshot");
  const snap = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  // The snapshot (Dec 4) predates the news; Sleeper tagged Montgomery IR on Dec 9.
  // Replay the Dec 9 state whatever the capture says since (#623: by the Dec 12 capture Houston
  // already listed Marks first, so the opening had closed into a starting job).
  const sp = snap.players as Record<string, { injury_status?: string | null; depth_chart_order?: number | null }>;
  Object.assign(sp[MONTGOMERY], { injury_status: "IR", depth_chart_order: 1 });
  Object.assign(sp[MARKS], { injury_status: null, depth_chart_order: 2 });
  installSnapshotFetch(snap);
  const quiet = { warn: console.warn, error: console.error, log: console.log };
  console.warn = () => {};
  console.error = () => {};
  const { buildCoachPrompt } = await import("../src/lib/coach/build-prompt");
  const { scoredFuturePickValues } = await import("../src/lib/players/value-mode");
  const built = await buildCoachPrompt({
    leagueId: DYNASTY_DISASTERS,
    username: "izzydabomb",
    message: QUESTION,
    activePlays: [],
    companionBeat: null,
    userId: "anonymous-dev",
  }).finally(() => Object.assign(console, quiet));
  check("Coach prompt built", built.ok);
  if (!built.ok) throw new Error("prompt failed");

  type Entry = { name: string; role_opening?: string };
  const payload = built.contextPayload as {
    pricing: {
      pick_values: unknown[];
      future_pick_values: Array<{ pick: string; value: number }>;
      player_values: Record<string, { value: number }>;
    };
    me: { record: string; standing: string; players: Array<Entry & { player_id: string; value: number | null }> };
    opponents: Array<{ roster_id: number; record: string; standing: string; in_playoff_spot: boolean | null; roster: Entry[] }>;
  };
  const fp = new Map(payload.pricing.future_pick_values.map((p) => [p.pick, p.value]));
  check("in season, no startup-slot prices ship (draft is complete)", payload.pricing.pick_values.length === 0, `${payload.pricing.pick_values.length}`);
  check("future picks priced: 2028 1st and 2027 2nd present", fp.has("2028 1st") && fp.has("2027 2nd"), [...fp.keys()].join(", "));

  const scoredById: Record<string, number> = {};
  for (const [id, v] of Object.entries(payload.pricing.player_values)) scoredById[id] = v.value;
  const canonical = await scoredFuturePickValues({ isSuperflex: true, isPpr: false, isHalfPpr: true, scoredById });
  const c2028 = canonical.get("2028:1") ?? NaN;
  check(
    "Coach's 2028 1st is the sell cards' price (scoredFuturePickValues)",
    Math.abs((fp.get("2028 1st") ?? NaN) - c2028) < 0.11,
    `coach ${fp.get("2028 1st")} vs canonical ${c2028.toFixed(1)}`,
  );
  check("the 2028 1st is nowhere near the invented ~60", (fp.get("2028 1st") ?? 99) < 35, `${fp.get("2028 1st")}`);
  const marks = payload.me.players.find((p) => p.player_id === MARKS);
  const fair = (marks?.value ?? 0) + (fp.get("2027 2nd") ?? 0);
  check(
    "Coach's 'realistic' Shape 1 (Marks + 2027 2nd for the 2028 1st) reads as an overpay on these numbers",
    fair > (fp.get("2028 1st") ?? 0) * 1.15,
    `send ${fair.toFixed(1)} vs receive ${fp.get("2028 1st")}`,
  );

  const sweat = payload.opponents.find((o) => o.roster_id === SWEAT_ROSTER);
  // Records come from the capture's own rosters (Sleeper's settings), never a pinned literal (#623).
  type RawRoster = { roster_id: number; owner_id: string | null; settings: { wins?: number; losses?: number; ties?: number } };
  const ddRosters = (snap.leagues as Array<{ league: { league_id: string }; rosters: RawRoster[] }>).find((x) => x.league.league_id === DYNASTY_DISASTERS)!.rosters;
  const rec = (r: RawRoster | undefined) => (r ? `${r.settings.wins ?? 0}-${r.settings.losses ?? 0}${r.settings.ties ? `-${r.settings.ties}` : ""}` : "none");
  const sweatRaw = ddRosters.find((r) => r.roster_id === SWEAT_ROSTER);
  check(`Sweat91's record ships (${rec(sweatRaw)} on the capture)`, sweat?.record === rec(sweatRaw), sweat?.record);
  check("Sweat91's standing ships: 1st of 12, in a playoff spot", sweat?.standing === "1st of 12" && sweat?.in_playoff_spot === true, `${sweat?.standing} ${sweat?.in_playoff_spot}`);
  check("every opponent carries a record and standing", payload.opponents.every((o) => !!o.record && !!o.standing));
  const meRaw = ddRosters.find((r) => r.owner_id === (snap.user as { user_id: string }).user_id);
  check("the user's own record and standing", payload.me.record === rec(meRaw) && payload.me.standing === "12th of 12", `${payload.me.record} ${payload.me.standing} vs ${rec(meRaw)}`);
  check("Woody Marks carries the Montgomery role opening", marks?.role_opening?.includes("David Montgomery (IR)") ?? false, marks?.role_opening);

  console.log("\n3. The rules Coach reads");
  check("system prompt no longer teaches a hand-made pick table", !/R1=100|year decay 1\.0/.test(built.system));
  check("system prompt names future_pick_values", built.system.includes("future_pick_values"));
  check("system prompt bans home-made year discounts", built.system.includes("never apply your own year discount"));
  check("system prompt names opponent standings and role_opening", built.system.includes("opponents[i].standing") && built.system.includes("role_opening"));

  console.log("\n4. One future-pick price across surfaces");
  const callers = ["src/lib/strategy/verdict/load.ts", "src/lib/engine/offer-pricing.ts", "src/lib/engine/llm-contract.ts"];
  for (const f of callers) {
    const src = readFileSync(f, "utf8");
    check(`${f} prices picks through scoredFuturePickValues`, src.includes("scoredFuturePickValues") && !src.includes("resolveFuturePickValues("));
  }
  const ctx = readFileSync("src/lib/engine/context.ts", "utf8");
  check("decision endpoints build pick pricing through buildPickPricing", ctx.includes("buildPickPricing(") && !ctx.includes("startupPickValue("));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
