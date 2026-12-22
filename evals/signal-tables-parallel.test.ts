/**
 * Signal tables load together (incident #821).
 *
 *   npx tsx --tsconfig tsconfig.json evals/signal-tables-parallel.test.ts
 *
 * The scout ad page (/my-league) logged `[my-league:slow]` with the context
 * stage at 3,039 ms of a 3,553 ms cold scout. Inside that stage the rubric's
 * enrichment read player_signals, team_signals, player_health and the draft
 * capital map one after another: four cold Supabase round trips in series.
 * The hub, Coach and the brief build the same context, so they paid it too.
 *
 * Locks:
 *   1. `loadSignalTables` starts every read before any of them returns.
 *   2. Four reads of 60 ms each finish in about one read's time, not four.
 *   3. A pre-fetched map skips its read; the results are the reads' own maps.
 *   4. A failed read still fails the batch (no silent empty table).
 *   5. `resolveEnrichedPlayers` reads through `loadSignalTables`, and
 *      `buildLeagueContext` starts the reads before the snapshot.
 *   6. Inside the reads (#1018, "signals 4431" with every other read under
 *      2 s): player_signals is ~1,900 rows, two pages, and each page waited
 *      for the last; draft capital then paged the same table again; and `*`
 *      sent provenance notes nobody reads. On the captured production rows:
 *      pages go out together, each once, ordered, without provenance, and
 *      every row and value still arrives.
 */
import { readFileSync } from "node:fs";
import {
  loadSignalTables,
  SIGNAL_TABLE_READERS,
} from "../src/lib/players/enriched-player";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch, REPLAY_SUPABASE_URL, RUBRIC_SIGNALS } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

type Readers = typeof SIGNAL_TABLE_READERS;

function fakeReaders(delayMs: number, log: string[], fail?: keyof Readers): Readers {
  const read = <T>(name: keyof Readers, value: T) => async (): Promise<T> => {
    log.push(`start:${name}`);
    await new Promise((r) => setTimeout(r, delayMs));
    log.push(`end:${name}`);
    if (fail === name) throw new Error(`${name} read failed`);
    return value;
  };
  return {
    playerSignals: read("playerSignals", new Map([["p1", { player_id: "p1" }]])) as Readers["playerSignals"],
    teamSignals: read("teamSignals", new Map([["ATL", { team: "ATL" }]])) as Readers["teamSignals"],
    health: read("health", new Map()) as Readers["health"],
    healthEmpty: read("healthEmpty", true) as Readers["healthEmpty"],
    draftPicks: read("draftPicks", new Map([["p1", 12]])) as Readers["draftPicks"],
  };
}

async function run() {
  console.log("1-3. Reads start together");
  {
    const log: string[] = [];
    const t0 = Date.now();
    const tables = await loadSignalTables({}, fakeReaders(60, log));
    const ms = Date.now() - t0;
    const firstEnd = log.findIndex((e) => e.startsWith("end:"));
    const startsBeforeFirstEnd = log.slice(0, firstEnd).filter((e) => e.startsWith("start:")).length;
    check("all five reads start before any returns", startsBeforeFirstEnd === 5, log.slice(0, 6).join(", "));
    check("four 60 ms reads take about one read, not four", ms < 180, `${ms} ms`);
    check("player signals come from the read", tables.playerSignalsMap.get("p1") != null);
    check("draft capital comes from the read", tables.draftPickByPlayerId.get("p1") === 12);
    check("health emptiness comes from the read", tables.healthTableEmpty === true);
  }
  {
    const log: string[] = [];
    const pre = new Map([["p9", { player_id: "p9" }]]) as never;
    const tables = await loadSignalTables({ playerSignalsMap: pre, playerHealthMap: new Map() }, fakeReaders(5, log));
    check("a pre-fetched signals map skips its read", !log.includes("start:playerSignals"));
    check("a pre-fetched health map skips both health reads", !log.includes("start:health") && !log.includes("start:healthEmpty"));
    check("the pre-fetched map is the one returned", tables.playerSignalsMap === pre);
    check("an empty pre-fetched health map reads as an empty table", tables.healthTableEmpty === true);
  }

  console.log("4. A failed read fails the batch");
  {
    let threw = false;
    try {
      await loadSignalTables({}, fakeReaders(5, [], "teamSignals"));
    } catch (err) {
      threw = err instanceof Error && err.message.includes("teamSignals");
    }
    check("team_signals failure rejects with its error", threw);
  }

  console.log("5. Every enrichment reads through it");
  {
    const src = readFileSync("src/lib/players/enriched-player.ts", "utf8");
    const body = src.slice(src.indexOf("export async function resolveEnrichedPlayers("));
    check("resolveEnrichedPlayers calls loadSignalTables", body.includes("loadSignalTables(args)"));
    check(
      "resolveEnrichedPlayers awaits no table getter one by one",
      !/await (getPlayerSignalsMap|getTeamSignalsMap|getPlayerHealthMap|isPlayerHealthTableEmpty|getDraftPickMap)\(/.test(src),
    );
    const ctx = readFileSync("src/lib/engine/league-context.ts", "utf8");
    check(
      "buildLeagueContext starts the reads before the snapshot",
      ctx.indexOf("prewarmSignalTables()") > 0 && ctx.indexOf("prewarmSignalTables()") < ctx.indexOf("await buildStrategySnapshot(args)"),
    );
  }

  console.log("6. Each table is read in one round trip, once (#1018)");
  {
    installSnapshotFetch(loadRealLeagueSnapshot("izzydabomb", { allowStale: true }));
    const replay = globalThis.fetch;
    const reads: { url: URL; startedAfterAnEnd: boolean }[] = [];
    let ended = 0;
    let bytes = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.origin !== REPLAY_SUPABASE_URL) return replay(input, init);
      reads.push({ url, startedAfterAnEnd: ended > 0 });
      await new Promise((r) => setTimeout(r, 100));
      ended++;
      const res = await replay(input, init);
      bytes += (await res.clone().text()).length;
      return res;
    }) as typeof fetch;
    const tables = await loadSignalTables({});
    const captured = JSON.parse(readFileSync(RUBRIC_SIGNALS, "utf8")) as Record<string, Array<Record<string, unknown>>>;
    const players = captured.player_signals;
    const playerReads = reads.filter((r) => r.url.pathname.endsWith("/player_signals"));
    const offsets = playerReads.map((r) => r.url.searchParams.get("offset") ?? "0");

    check("the capture needs more than one page", players.length > 1000, `${players.length} rows`);
    check("no signal read waits for another to finish", reads.every((r) => !r.startedAfterAnEnd), `${reads.filter((r) => r.startedAfterAnEnd).length} of ${reads.length} waited`);
    check("each player_signals page is read once", new Set(offsets).size === offsets.length, `offsets ${offsets.join(", ")}`);
    check("pages are ordered by the primary key", playerReads.every((r) => (r.url.searchParams.get("order") ?? "").startsWith("player_id")));
    check("no read asks for provenance columns", reads.every((r) => {
      const select = r.url.searchParams.get("select") ?? "*";
      return r.url.pathname.endsWith("/player_health") || (select !== "*" && !/source_attribution|confidence_per_field/.test(select));
    }), `${Math.round(bytes / 1024)} KB read`);

    // A name the table does not have fails the whole read in Postgres, and the
    // replay would only return nulls. The capture is a full row, so check there.
    const unknown = reads.flatMap((r) => {
      const select = r.url.searchParams.get("select") ?? "*";
      const table = captured[r.url.pathname.split("/").at(-1)!] ?? [];
      return select === "*" || !table.length ? [] : select.split(",").filter((c) => !(c in table[0]));
    });
    check("every column asked for exists in the production table", unknown.length === 0, unknown.join(", "));

    const PROVENANCE = new Set(["source_attribution", "confidence_per_field"]);
    const same = (got: object | undefined, want: Record<string, unknown>) =>
      !!got && Object.keys(want).every((k) => PROVENANCE.has(k) || JSON.stringify((got as Record<string, unknown>)[k]) === JSON.stringify(want[k]));
    check("every captured player row arrives with every value", tables.playerSignalsMap.size === players.length && players.every((p) => same(tables.playerSignalsMap.get(String(p.player_id)), p)), `${tables.playerSignalsMap.size} of ${players.length}`);
    check("every captured team row arrives with every value", captured.team_signals.every((t) => same(tables.teamSignalsMap.get(String(t.team)), t)), `${tables.teamSignalsMap.size} teams`);
    const drafted = players.filter((p) => p.draft_pick_no != null);
    check("draft capital matches the captured column", tables.draftPickByPlayerId.size === drafted.length && drafted.every((p) => tables.draftPickByPlayerId.get(String(p.player_id)) === p.draft_pick_no), `${drafted.length} picks`);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
