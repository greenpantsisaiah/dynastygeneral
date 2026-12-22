/**
 * Incident detection + user-facing integrity copy (docs/team/INCIDENTS.md).
 *
 *   npx tsx --tsconfig tsconfig.json evals/incidents.test.ts
 *
 * Locks: (1) fingerprints group the same fault across ids and numbers and
 * separate different faults; (2) tagged console.error lines become
 * incidents and the recorder's own tags never re-enter; (3) every
 * integrity kind has a plain-language user line with no engine vocabulary
 * or em dash; (4) the canonical fantasy position resolves two-way players;
 * (5) the cron wrapper records a 5xx and a throw; (6) a fault reads back
 * from the store as the text it was logged with, through the real client.
 */

import { fingerprintOf, incidentFromConsoleArgs, withCronIncidents, recordIncident, readIncidents, __setIncidentStore, admitClientIncident, CLIENT_ERROR_NEW_PER_HOUR } from "../src/lib/ops/incidents";
import { isSameOriginBeacon, routeKeyFor } from "../src/lib/ops/client-error-guard";
import { classifyRequestError } from "../src/lib/ops/request-errors";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Redis } from "@upstash/redis";
import { userFacingIntegrityNote, userFacingIntegrityNotes, type IntegrityIssue, type IntegrityKind } from "../src/lib/players/integrity";
import { playerPosition } from "../src/lib/strategy/archetypes/schema";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
}

// Minimal in-memory stand-in for the Upstash pipeline calls the recorder uses.
function fakeStore() {
  const hashes = new Map<string, Record<string, unknown>>();
  const writes: string[] = [];
  const pipe = () => {
    const ops: Array<() => void> = [];
    const api = {
      hsetnx: (k: string, f: string, v: unknown) => (ops.push(() => { const h = hashes.get(k) ?? {}; if (!(f in h)) h[f] = v; hashes.set(k, h); }), api),
      hincrby: (k: string, f: string, n: number) => (ops.push(() => { const h = hashes.get(k) ?? {}; h[f] = Number(h[f] ?? 0) + n; hashes.set(k, h); }), api),
      hset: (k: string, o: Record<string, unknown>) => (ops.push(() => { hashes.set(k, { ...(hashes.get(k) ?? {}), ...o }); writes.push(k); }), api),
      expire: () => api,
      zadd: () => api,
      exec: async () => ops.forEach((o) => o()),
    };
    return api;
  };
  return { store: { pipeline: pipe, set: async () => "OK" } as never, hashes, writes };
}

/** An Upstash REST endpoint over an in-memory store, so the real client's own parsing is under test. */
async function fakeUpstash() {
  const hashes = new Map<string, Map<string, string>>();
  const members: string[] = [];
  const run = ([cmd, ...a]: string[]): unknown => {
    const h = hashes.get(a[0]) ?? new Map<string, string>();
    switch (cmd.toLowerCase()) {
      case "hsetnx": if (!h.has(a[1])) h.set(a[1], a[2]); hashes.set(a[0], h); return 1;
      case "hincrby": h.set(a[1], String(Number(h.get(a[1]) ?? 0) + Number(a[2]))); hashes.set(a[0], h); return Number(h.get(a[1]));
      case "hset": for (let i = 1; i < a.length; i += 2) h.set(a[i], a[i + 1]); hashes.set(a[0], h); return 1;
      case "hgetall": return [...h].flat();
      case "zadd": members.push(a[2]); return 1;
      case "zrange": return members;
      case "expire": return 1;
      default: throw new Error(`fakeUpstash: ${cmd}`);
    }
  };
  // The client asks for base64 replies (Upstash-Encoding), so strings go back encoded.
  const enc = (v: unknown): unknown => (typeof v === "string" ? Buffer.from(v).toString("base64") : Array.isArray(v) ? v.map(enc) : v);
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const b64 = req.headers["upstash-encoding"] === "base64";
      const one = (c: unknown[]) => { const r = run(c.map(String)); return { result: b64 ? enc(r) : r }; };
      const body = JSON.parse(raw) as unknown[];
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(req.url?.endsWith("/pipeline") ? (body as unknown[][]).map(one) : one(body)));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

async function main() {
  console.log("fingerprints");
  const a = fingerprintOf({ source: "logged_error", key: "hub:decision-synthesis", message: "league 1315790476086878208 failed after 3 tries" });
  const b = fingerprintOf({ source: "logged_error", key: "hub:decision-synthesis", message: "league 1183924497274310656 failed after 4 tries" });
  const c = fingerprintOf({ source: "logged_error", key: "hub:decision-synthesis", message: "Cannot read properties of undefined" });
  check("same fault across ids groups to one fingerprint", a === b);
  check("a different message is a different fingerprint", a !== c);
  const i1 = fingerprintOf({ source: "integrity", key: "position_unknown", message: "1 player on your roster" });
  const i2 = fingerprintOf({ source: "integrity", key: "position_unknown", message: "3 players on your roster" });
  check("integrity groups by kind alone", i1 === i2);

  console.log("console capture");
  const inc = incidentFromConsoleArgs(["[cron:weekly-brief:sleeper]", "user-1", new Error("Sleeper 503")]);
  check("tagged console.error becomes an incident", inc?.key === "cron:weekly-brief:sleeper" && /Sleeper 503/.test(inc.message));
  check("untagged noise is ignored", incidentFromConsoleArgs(["something happened"]) === null);
  check("recorder tags never re-enter", incidentFromConsoleArgs(["[incidents] record failed:", "x"]) === null);
  check("integrity log line is left to the explicit recorder", incidentFromConsoleArgs(["[hub:integrity]", "x"]) === null);

  console.log("user-facing integrity copy");
  const kinds: IntegrityKind[] = [
    "pool_missing_player", "drafted_in_available", "roster_not_found", "roster_identity_mismatch",
    "position_unknown", "format_mismatch", "cache_stale", "starter_reqs_drift", "availability_incoherent",
    "cross_source_position", "weak_recommendation", "pricing_unresolved",
  ];
  for (const kind of kinds) {
    const line = userFacingIntegrityNote({ kind, severity: "severe", headline: "", detail: "", evidence: "" });
    const bad = /engine integrity|diagnose|snap\.|player_ids|severe|—/i.test(line) || line.length < 20;
    check(`${kind}: plain line`, !bad, line);
  }

  const iss = (kind: IntegrityKind, value?: number): IntegrityIssue => ({ kind, severity: "severe", headline: "", detail: "", evidence: "", value });
  check("pool line names top 200, not top 100", /top-200/.test(userFacingIntegrityNote(iss("pool_missing_player"))));
  check("pool line counts several players", /^3 top-200 players are/.test(userFacingIntegrityNotes([iss("pool_missing_player"), iss("pool_missing_player"), iss("pool_missing_player")])[0]));
  check("stale line states the real age", /52 hours old/.test(userFacingIntegrityNote(iss("cache_stale", 52))));
  check("no line says nothing for you to do", kinds.every((k) => !/nothing for you/i.test(userFacingIntegrityNote(iss(k)))));
  const many = userFacingIntegrityNotes([iss("cache_stale", 50), iss("drafted_in_available"), iss("format_mismatch"), iss("pricing_unresolved"), iss("roster_identity_mismatch")]);
  check("lines sorted by impact (identity first)", /another manager/.test(many[0]) && /values did not load/.test(many[1]));
  check("cap adds a hidden-count line", many.length === 4 && many[3] === "2 more data issues logged for a fix.", many.join(" | "));

  console.log("canonical player position (two-way players)");
  check("Travis Hunter (DB, [DB, WR]) reads WR", playerPosition({ position: "DB", fantasy_positions: ["DB", "WR"] }) === "WR");
  check("a plain WR is unchanged", playerPosition({ position: "WR", fantasy_positions: ["WR"] }) === "WR");
  check("DEF normalizes to DST", playerPosition({ position: "DEF", fantasy_positions: ["DEF"] }) === "DST");
  check("a pure IDP player has no fantasy position", playerPosition({ position: "LB", fantasy_positions: ["LB"] }) === null);
  check("null position falls back to fantasy_positions", playerPosition({ position: null, fantasy_positions: ["RB"] }) === "RB");

  console.log("cron wrapper + recorder");
  const fake = fakeStore();
  __setIncidentStore(fake.store);
  const failing = withCronIncidents("weekly-brief", async () => new Response("{\"error\":\"send_guard_refused\"}", { status: 503 }));
  const res = await failing(new Request("https://x/api/cron/weekly-brief"));
  check("5xx passes through unchanged", res.status === 503);
  check("5xx records a cron incident", [...fake.hashes.values()].some((h) => h.source === "cron" && h.key === "weekly-brief"));
  const throwing = withCronIncidents("game-day", async () => { throw new Error("boom"); });
  let threw = false;
  try { await throwing(new Request("https://x/api/cron/game-day")); } catch { threw = true; }
  check("a throw is rethrown and recorded", threw && [...fake.hashes.values()].some((h) => h.key === "game-day" && /boom/.test(String(h.message))));
  const now = Date.now();
  const before = fake.writes.length;
  for (let k = 0; k < 5; k++) await recordIncident({ source: "server_error", key: "/x", message: "same" }, now + k);
  await recordIncident({ source: "server_error", key: "/x", message: "same" }, now + 120_000);
  const h = [...fake.hashes.values()].find((x) => x.key === "/x");
  check("throttled writes keep an honest count", fake.writes.length - before === 2 && Number(h?.count) === 6, `writes=${fake.writes.length - before} count=${h?.count}`);
  __setIncidentStore(undefined);

  console.log("a fault reads back as it was logged, through the real Upstash client (#1093, #1094)");
  const upstash = await fakeUpstash();
  __setIncidentStore(new Redis({ url: upstash.url, token: "t", retry: false, enableTelemetry: false }));
  const logged = [
    ["[coach:lineup-matchup]", JSON.stringify({ leagueId: "1360709342365519872", players: ["Tank Bigsby"] })],
    ["[coach:trade-closed]", JSON.stringify({ leagueId: "1360709342365519872", reason: null })],
    ["[some:list]", JSON.stringify(["a", "b"])],
    ["[some:number]", "42"],
    ["[my-league:slow]", "scout took 4694 ms (over 3000 ms)"],
  ];
  for (const line of logged) await recordIncident(incidentFromConsoleArgs(line)!);
  await recordIncident({ source: "integrity", key: "position_unknown", message: "1 player", context: { league: "x", n: 1 } });
  const back = (await readIncidents(0)) ?? [];
  check("every fault reads back", back.length === logged.length + 1, `${back.length}`);
  for (const [tag, text] of logged) {
    const got = back.find((r) => `[${r.key}]` === tag)?.message;
    check(`${tag} keeps its message`, got === text, got);
  }
  check("context reads back as JSON text", back.find((r) => r.source === "integrity")?.context === '{"league":"x","n":1}', back.find((r) => r.source === "integrity")?.context);
  check("no context reads back empty", back.find((r) => r.key === "some:number")?.context === "");
  __setIncidentStore(undefined);
  upstash.close();

  // Client-error beacon abuse guards (issue #162).
  const hdr = (o: Record<string, string>) => new Headers(o);
  check("beacon: same-origin Origin passes", isSameOriginBeacon(hdr({ origin: "https://dynastygeneral.app", host: "dynastygeneral.app", "sec-fetch-site": "same-origin" })));
  check("beacon: preview host matches its own Origin", isSameOriginBeacon(hdr({ origin: "https://dg-abc.vercel.app", host: "dg-abc.vercel.app" })));
  check("beacon: cross-site Origin refused", !isSameOriginBeacon(hdr({ origin: "https://evil.example", host: "dynastygeneral.app" })));
  check("beacon: cross-site fetch metadata refused", !isSameOriginBeacon(hdr({ "sec-fetch-site": "cross-site", host: "dynastygeneral.app" })));
  check("beacon: no Origin falls to the rate limit", isSameOriginBeacon(hdr({ host: "dynastygeneral.app" })));
  check("route key: ids collapse", routeKeyFor("/leagues/1315790476086878208/trade") === "/leagues/[id]/trade" && routeKeyFor("/leagues/1183924497274310656/trade") === "/leagues/[id]/trade");
  check("route key: junk segments collapse", routeKeyFor("/%3Cscript%3E") === "/[x]" && routeKeyFor("/a/b/c/d/e") === "/a/b/c");
  check("route key: non-path is unknown", routeKeyFor("https://x.y/z") === "unknown" && routeKeyFor(null) === "unknown");

  const sets = new Map<string, Set<string>>();
  __setIncidentStore({
    sismember: async (k: string, m: string) => (sets.get(k)?.has(m) ? 1 : 0),
    scard: async (k: string) => sets.get(k)?.size ?? 0,
    sadd: async (k: string, m: string) => { const x = sets.get(k) ?? new Set<string>(); x.add(m); sets.set(k, x); return 1; },
    expire: async () => 1,
  } as never);
  const at = Date.UTC(2026, 10, 27, 3, 0, 0);
  const mk = (i: number) => ({ source: "client_error" as const, key: `page:/r${String.fromCharCode(97 + (i % 26))}${i}`, message: `crash kind ${String.fromCharCode(97 + (i % 26))}` });
  const admitted = [];
  for (let i = 0; i < CLIENT_ERROR_NEW_PER_HOUR + 10; i++) admitted.push(await admitClientIncident(mk(i), at));
  const overflow = admitted.filter((x) => x.key === "overflow").length;
  check("cap: new client fingerprints past the hourly cap fold into overflow", overflow === 10, `overflow=${overflow}`);
  check("cap: a fingerprint already admitted this hour still passes", (await admitClientIncident(mk(0), at)).key === mk(0).key);
  check("cap: the next hour starts a fresh budget", (await admitClientIncident(mk(99), at + 3_600_000)).key === mk(99).key);
  check("cap: overflow is one fingerprint", new Set(admitted.filter((x) => x.key === "overflow").map((x) => fingerprintOf(x))).size === 1);
  check("cap: other sources untouched", (await admitClientIncident({ source: "server_error", key: "k", message: "m" }, at)).key === "k");
  __setIncidentStore(undefined);

  console.log("request errors: only our faults reach the tripwire and the incident log (#654)");
  // The exact error Next threw for the #654 row (multipart POST to "/", E975).
  const e975 = Object.defineProperty(new Error("Failed to find Server Action. This request might be from an older or newer deployment.\nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action"), "__NEXT_ERROR_CODE", { value: "E975", enumerable: false });
  const e974 = Object.defineProperty(new Error('Failed to find Server Action "7f3a9c". This request might be from an older or newer deployment.'), "__NEXT_ERROR_CODE", { value: "E974", enumerable: false });
  check("#654 row (E975, no action id) is not a fault", classifyRequestError(e975) === "unknown_server_action");
  check("unknown action id (E974) is not a fault", classifyRequestError(e974) === "unknown_server_action");
  check("same message without the code (other Next build) is not a fault", classifyRequestError(new Error("Failed to find Server Action. This request might be from an older or newer deployment.")) === "unknown_server_action");
  check("notFound / redirect digests are control flow", classifyRequestError(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/home;307;" })) === "framework_control_flow");
  check("a real throw is a fault", classifyRequestError(new TypeError("Cannot read properties of undefined (reading 'roster_id')")) === "fault");
  check("a message that only mentions server actions is still a fault", classifyRequestError(new Error("save failed in server action: Supabase 500")) === "fault");
  check("non-Error throws are faults", classifyRequestError("boom") === "fault" && classifyRequestError(null) === "fault");
  const instr = readFileSync(new URL("../src/instrumentation.ts", import.meta.url), "utf8");
  const gate = instr.indexOf("classifyRequestError(");
  check("instrumentation classifies before it counts or records", gate > 0 && gate < instr.indexOf("recordServerError(") && gate < instr.indexOf("recordIncident("));
  check("instrumentation returns early for every non-fault", /!==\s*"fault"\)\s*\{?[\s\S]{0,400}?return;/.test(instr));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
