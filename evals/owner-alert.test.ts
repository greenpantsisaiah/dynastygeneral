/**
 * Isaiah hears about a broken send or outage with every agent off.
 *
 *   npx tsx --tsconfig tsconfig.json evals/owner-alert.test.ts
 *
 * Locks: (1) a failed or stopped send, a page down and a quiet watch are
 * faults; (2) an email held on purpose is not; (3) noise stays out; (4) one
 * email per fault per day, a daily cap, and a failed send tries again;
 * (5) the hourly cron runs it and only the owner is mailed.
 */
import { readFileSync } from "node:fs";
import { emailSendStatus } from "../src/lib/email/send-guard";
import type { IncidentRecord } from "../src/lib/ops/incidents";
import { DAILY_CAP, ownerAlertEmail, ownerFaults, probePages, runOwnerAlert, type OwnerFault, type OwnerFaultInput } from "../src/lib/ops/owner-alert";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` (${detail})` : ""}`);
}

const H = 3_600_000;
const NOW = Date.parse("2026-12-29T15:37:00Z"); // a Tuesday, mid-send
const healthy: OwnerFaultInput = {
  nowMs: NOW,
  incidents: [],
  heartbeats: { "weekly-brief": NOW - H, "game-day": NOW - 70 * H, "welcome-notice": NOW - H, "incident-watch": NOW - 8 * H },
  emails: [],
  probes: [],
};
const inc = (o: Partial<IncidentRecord>): IncidentRecord => ({ fingerprint: "x", source: "cron", key: "weekly-brief", message: "cron weekly-brief returned 503", context: "", count: 1, first_seen: NOW, last_seen: NOW - H / 2, commit: "", ...o });
const keys = (o: Partial<OwnerFaultInput>) => ownerFaults({ ...healthy, ...o }).map((f) => f.key).join(",");

/** An in-memory store with expiry, and a mailbox. */
function rig(opts: { store?: boolean; mailOk?: () => boolean } = {}) {
  const taken = new Map<string, number>();
  const mail: Array<{ subject: string; text: string }> = [];
  const run = (nowMs: number, faults: OwnerFault[]) =>
    runOwnerAlert({
      nowMs,
      faults,
      claim: async (k, ttl) => {
        if (opts.store === false) return null;
        if ((taken.get(k) ?? 0) > nowMs) return false;
        taken.set(k, nowMs + ttl * 1000);
        return true;
      },
      release: async (k) => void taken.delete(k),
      send: async (m) => {
        if (opts.mailOk && !opts.mailOk()) return false;
        mail.push(m);
        return true;
      },
    });
  return { run, mail };
}

async function main() {
  console.log("1. faults he should hear about");
  check("a healthy hour is silent, with an 8 hour GitHub gap", keys({}) === "", keys({}));
  check("a failed Tuesday job", keys({ incidents: [inc({})] }) === "email:weekly-brief");
  check("one person's send failing", keys({ incidents: [inc({ source: "logged_error", key: "cron:weekly-brief:send" })] }) === "email:weekly-brief");
  check("a stopped Saturday job", keys({ heartbeats: { ...healthy.heartbeats, "game-day": NOW - 9 * 24 * H } }) === "email:game-day");
  check("a key page down", keys({ probes: [{ path: "/", why: "error 500" }] }) === "page:/");
  check("/home failing again and again", keys({ incidents: [inc({ source: "server_error", key: "/home", count: 3 })] }) === "errors:/home");
  check("the GitHub watch quiet for a day", keys({ heartbeats: { ...healthy.heartbeats, "incident-watch": NOW - 25 * H } }) === "watch");
  check("an unreadable error log is itself a fault", keys({ incidents: null, heartbeats: null }) === "store");

  console.log("2. held on purpose is not a fault");
  const row = { email: "weekly-brief" as const, deployed: "v1", slot: "2026-12-29", nextSend: new Date(NOW + 2 * H), noticeSentAt: null };
  const status = (held: boolean) => emailSendStatus({ now: new Date(NOW), rows: [{ ...row, held }] });
  check("a send with no preview is a fault", keys({ emails: status(false) }) === "notice:weekly-brief:2026-12-29");
  check("the same send on hold is not", keys({ emails: status(true) }) === "");
  for (const r of ["weekly-brief", "game-day"]) {
    const src = readFileSync(`src/app/api/cron/${r}/route.ts`, "utf8");
    check(`${r}: a held run answers 200, so its heartbeat stays fresh`, /NextResponse\.json\(\{ ok: true, mode: "held"[^)]*\}\)/.test(src));
  }

  console.log("3. noise stays out");
  check("an amber logged error", keys({ incidents: [inc({ source: "logged_error", key: "my-league:slow", count: 90 })] }) === "");
  check("a lint note on an email", keys({ incidents: [inc({ source: "logged_error", key: "cron:weekly-brief:lint" })] }) === "");
  check("one bad request on /home", keys({ incidents: [inc({ source: "server_error", key: "/home", count: 1 })] }) === "");
  check("yesterday's failure", keys({ incidents: [inc({ last_seen: NOW - 20 * H })] }) === "");

  console.log("4. repeats");
  const f = (key: string): OwnerFault => ({ key, line: key });
  const a = rig();
  const first = await a.run(NOW, []);
  check("the first run sends one test", first.test === "sent" && a.mail.length === 1);
  for (let h = 1; h < 24; h++) await a.run(NOW + h * H, [f("page:/")]);
  check("a 23 hour outage is one email", a.mail.length === 2, `${a.mail.length}`);
  await a.run(NOW + 26 * H, [f("page:/")]);
  check("and one more the next day", a.mail.length === 3, `${a.mail.length}`);
  const b = rig();
  await b.run(NOW, []);
  const start = Date.parse("2026-12-30T00:37:00Z");
  for (let h = 0; h < 10; h++) await b.run(start + h * H, [f(`k${h}`)]);
  check(`ten different faults in a day stop at ${DAILY_CAP} emails`, b.mail.length === 1 + DAILY_CAP, `${b.mail.length}`);
  await b.run(start + 24 * H, [f("k9")]);
  check("a fault past the cap is reported the next day", b.mail.at(-1)?.text.includes("- k9") === true);
  let up = false;
  const c = rig({ mailOk: () => up });
  check("a failed test send says so", (await c.run(NOW, [f("x")])).test === "failed" && c.mail.length === 0);
  up = true;
  await c.run(NOW + H, [f("x")]);
  check("the next hour sends both", c.mail.length === 2, `${c.mail.length}`);
  const d = rig({ store: false });
  for (let h = 0; h < 24; h++) await d.run(NOW + h * H, [f("store")]);
  check("with the store down, one email a day", d.mail.length === 1, `${d.mail.length}`);

  console.log("5. wiring");
  const route = readFileSync("src/app/api/cron/incident-watch/route.ts", "utf8");
  check("the hourly cron runs it, in production only", route.includes("await alertOwner(") && route.includes('VERCEL_ENV !== "production"'));
  const sender = readFileSync("src/lib/ops/alert.ts", "utf8").split("export async function sendOwnerEmail")[1] ?? "";
  check("it mails the owner's own inbox, never an env list", sender.includes("to: OWNER_PREVIEW_EMAIL") && !sender.includes("recipients("));
  check("one red list for the watch and the alert", readFileSync("scripts/ops/incident-watch.mjs", "utf8").includes('from "./red-tier.mjs"'));
  let calls = 0;
  const flaky = (async () => new Response("", { status: ++calls <= 3 ? 500 : 200 })) as typeof fetch;
  check("a page counts as down only after two failures", (await probePages("https://x.test", flaky)).length === 0);
  const dead = (async () => new Response("", { status: 503 })) as typeof fetch;
  check("a dead site reports every key page", (await probePages("https://x.test", dead)).length === 3);
  const mail = ownerAlertEmail(ownerFaults({ ...healthy, incidents: [inc({})], probes: [{ path: "/", why: "error 500" }] }));
  check("the email counts the faults", mail.subject === "Dynasty General: 2 things are broken", mail.subject);
  console.log(`\n${mail.subject}\n${mail.text}\n`);

  console.log(`${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
void main();
