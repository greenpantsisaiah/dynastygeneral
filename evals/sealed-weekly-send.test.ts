/**
 * The weekly send, end to end, through the real route on real leagues, with
 * the database and Resend faked at the network edge (2026-12-22).
 *
 * One story: a new sealed version is on hold; Monday's preview reaches the
 * owner alone, with Approve; nobody else gets anything until that tap; after
 * it, Tuesday sends once per person, never to an opted-out one; a week later
 * an approval of any other version sends nothing.
 *   npx tsx --tsconfig tsconfig.json evals/sealed-weekly-send.test.ts
 */
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";
import { loadPlayoffWeekSnapshot } from "./fixtures/real-leagues/load";

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

const OWNER = "00000000-0000-4000-8000-000000000001", READER = "00000000-0000-4000-8000-000000000002", OUT = "00000000-0000-4000-8000-000000000003", TEAM = "00000000-0000-4000-8000-000000000004", OWNER2 = "00000000-0000-4000-8000-000000000005", TESTER = "00000000-0000-4000-8000-000000000006", READER2 = "00000000-0000-4000-8000-000000000007";
/** A customer's own Sleeper name; it replays the same real leagues. */
const FAN = "reader_fan";
type Row = Record<string, string | null>;
const db: Record<string, Row[]> = {
  profiles: [
    { id: OWNER, sleeper_username: "izzydabomb", display_name: null },
    { id: READER, sleeper_username: FAN, display_name: null },
    { id: READER2, sleeper_username: FAN, display_name: null },
    { id: OWNER2, sleeper_username: "izzydabomb", display_name: null },
    { id: TESTER, sleeper_username: FAN, display_name: null },
    { id: OUT, sleeper_username: FAN, display_name: null },
    { id: TEAM, sleeper_username: null, display_name: null },
  ],
  notifications: [{ user_id: OUT, league_id: "*", kind: "weekly_brief_optout", status: "sent", sent_at: "2026-12-01T00:00:00Z" }],
};
const emails: Record<string, string> = { [READER]: "reader@reader-mail.com", [OUT]: "out@reader-mail.com", [TEAM]: "team@reader-mail.com", [OWNER2]: "zz-owner@other-mail.com", [TESTER]: "fan+qa1@reader-mail.com", [READER2]: "reader@work-mail.com" };
const signedInAt: Record<string, string> = { [OWNER]: "2026-12-01T00:00:00Z", [OWNER2]: "2026-12-20T00:00:00Z" };
const sent: Array<{ to: string; subject: string; html: string; text: string }> = [];

const like = (p: string) => new RegExp(`^${p.replace(/\\_/g, "\u0001").replace(/[.*+?^${}()|[\]]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".").replace(/\u0001/g, "_")}$`);
function rows(table: string, q: URLSearchParams): Row[] {
  let out = (db[table] ??= []);
  for (const [k, v] of q) {
    if (["select", "on_conflict", "columns", "order", "limit", "offset"].includes(k)) continue;
    const [op, ...r] = v.split(".");
    const arg = r.join(".");
    if (k === "or") out = out.filter((x) => x.status === "failed" || x.status === "held");
    else if (op === "eq") out = out.filter((x) => x[k] === arg);
    else if (op === "in") out = out.filter((x) => arg.slice(1, -1).split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(x[k])));
    else if (op === "like") out = out.filter((x) => like(arg).test(String(x[k])));
    else if (op === "ilike") out = out.filter((x) => String(x[k]).toLowerCase() === arg.toLowerCase());
    else throw new Error(`fake database: ${k}=${v}`);
  }
  return out;
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

async function main() {
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://db.invalid", SUPABASE_SERVICE_ROLE_KEY: "k", RESEND_API_KEY: "re_test", EMAIL_MAILING_ADDRESS: "1 Sample Street, Chicago, IL", EMAIL_REPLY_TO: "team@reader-mail.com", EMAIL_UNSUBSCRIBE_SECRET: "s", FLAG_OVERRIDES: "weekly_brief_email=on", NEXT_PUBLIC_APP_URL: "https://www.dynastygeneral.app" });
  delete process.env.CRON_SECRET;
  delete process.env.EMAIL_PREVIEW_TO;
  const snap = loadPlayoffWeekSnapshot();
  let restore = installSnapshotFetch(snap, { sleeperWeeks: true });
  const edge = () => {
    const replay = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      if (url.hostname === "api.resend.com") {
        const m = (await req.json()) as { to: string | string[]; subject: string; html: string; text: string };
        sent.push({ ...m, to: String(m.to) });
        return json({ id: "x" });
      }
      if (url.hostname === "db.invalid") {
        if (url.pathname.startsWith("/auth/v1/admin/users")) return json({ users: Object.entries(emails).map(([id, email]) => ({ id, email, app_metadata: {}, last_sign_in_at: signedInAt[id] ?? null })), aud: "" });
        const table = url.pathname.replace("/rest/v1/", "");
        if (req.method === "GET") return json(rows(table, url.searchParams));
        const body = (await req.json()) as Row | Row[];
        if (req.method === "PATCH") {
          const hit = rows(table, url.searchParams);
          for (const x of hit) Object.assign(x, body);
          return json(hit);
        }
        if (req.method === "POST") {
          const ignore = /ignore-duplicates/.test(req.headers.get("prefer") ?? "");
          const wrote: Row[] = [];
          for (const b of Array.isArray(body) ? body : [body]) {
            const old = (db[table] ??= []).find((x) => x.user_id === b.user_id && x.league_id === b.league_id && x.kind === b.kind);
            if (old && ignore) continue;
            if (old) Object.assign(old, b);
            else db[table].push({ ...b });
            wrote.push(b);
          }
          return json(wrote, 201);
        }
        throw new Error(`fake database: ${req.method} ${url.pathname}`);
      }
      if (url.pathname.endsWith(`/user/${FAN}`)) return replay(req.url.replace(FAN, "izzydabomb"));
      return replay(input, init);
    }) as typeof fetch;
  };
  edge();

  // The clock: Monday's preview, then Tuesday's send.
  const RealDate = Date;
  let at = RealDate.parse("2026-12-21T14:00:00Z");
  class FakeDate extends RealDate {
    constructor(...a: unknown[]) {
      super(...((a.length ? a : [at]) as [number]));
    }
    static now() {
      return at;
    }
  }
  globalThis.Date = FakeDate as DateConstructor;

  const { OWNER_PREVIEW_EMAIL } = await import("../src/lib/email/send-guard");
  // As in production on Dec 28: no account uses the owner's preview address.
  emails[OWNER] = "owner@personal-mail.com";
  const { GET } = await import("../src/app/api/cron/weekly-brief/route");
  const approve = await import("../src/app/api/email/approve/route");
  const approvals = await import("../src/app/api/ops/email-approvals/route");
  const { ownerFaults } = await import("../src/lib/ops/owner-alert");
  const { sealedVersion } = await import("../src/lib/email/sealed-read/seal");
  const cron = async (path = "") => {
    const before = sent.length;
    const res = await GET(new Request(`https://www.dynastygeneral.app/api/cron/weekly-brief${path}`));
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, sent: sent.slice(before) };
  };
  const quiet = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const errors: string[] = [];
  const mute = () => {
    console.info = console.warn = () => {};
    console.log = (...a) => (/^(PASS|FAIL)/.test(String(a[0])) ? quiet.log(...a) : undefined);
    console.error = (...a) => void errors.push(a.map(String).join(" ").slice(0, 200));
  };
  mute();

  const mon = await cron("/notice");
  check("Monday's preview goes once, to the owner's inbox only, though no account uses that address", mon.sent.length === 1 && mon.sent[0].to === OWNER_PREVIEW_EMAIL, { body: mon.body, to: mon.sent.map((m) => m.to) });
  signedInAt[OWNER] = "2026-12-21T14:30:00Z";
  const monAgain = await cron("/notice");
  check("the next hourly preview run sends no second preview", monAgain.sent.length === 0, monAgain.sent.map((m) => m.to));
  signedInAt[OWNER] = "2026-12-01T00:00:00Z";
  const preview = mon.sent.find((m) => m.to === OWNER_PREVIEW_EMAIL);
  const link = /https:\S+\/api\/email\/approve\?\S+/.exec(preview?.text ?? "")?.[0] ?? "";
  check("it carries Approve, and no Hold or Send now", !!link && !/api\/email\/(hold|send-now)/.test(preview?.text ?? ""));

  at = RealDate.parse("2026-12-22T13:00:00Z");
  const quietTue = await cron();
  check("Tuesday with no approval: answers 200 held, sends nothing", quietTue.status === 200 && quietTue.body.mode === "held" && quietTue.sent.length === 0, quietTue);

  // The hourly owner alert (#1095) reads this status: a send on hold for approval is not a fault, even with no preview on record.
  const notices = db.notifications;
  db.notifications = notices.filter((r) => !/notice/.test(String(r.kind)));
  const ops = (await (await approvals.GET()).json()) as { emails: Array<{ email: string; slot: string; held: boolean; alert: boolean }> };
  db.notifications = notices;
  const weekly = ops.emails?.find((e) => e.email === "weekly-brief");
  check("a send held for approval raises no owner alert", !!weekly?.held && !ownerFaults({ nowMs: at, incidents: [], heartbeats: {}, emails: [weekly!], probes: [] }).length, ops);

  // An approval of any other version must not open this one.
  const other = { user_id: OWNER, league_id: "*", kind: `email_approved:weekly-brief:${sealedVersion().replace(/.$/, (c) => (c === "0" ? "1" : "0"))}`, status: "sent", sent_at: "2026-12-21T15:00:00Z" };
  db.notifications.push(other);
  const wrong = await cron();
  check("another version's approval sends nothing", wrong.body.mode === "held" && wrong.sent.length === 0, wrong.body);

  const bad = await approve.POST(new Request(link.replace(/t=[^&]+/, "t=forged"), { method: "POST" }));
  check("a forged Approve link is refused", bad.status === 400);
  const look = await approve.GET(new Request(link));
  check("opening the Approve link approves nothing", look.status === 200 && !db.notifications.some((r) => r.kind === `email_approved:weekly-brief:${sealedVersion()}`));
  const yes = await approve.POST(new Request(link, { method: "POST" }));
  check("the owner's tap saves", yes.status === 200 && db.notifications.some((r) => r.kind === `email_approved:weekly-brief:${sealedVersion()}`));

  const tue = await cron();
  const to = tue.sent.map((m) => m.to).sort();
  check("then Tuesday sends to the reader once", to.filter((x) => x === emails[READER]).length === 1, { to, body: tue.body, errors });
  check("two people on one Sleeper name at different inboxes both get theirs", to.includes(emails[READER2]), to);
  check("the founder's two accounts at different inboxes get one copy, at the latest sign-in", to.includes(emails[OWNER2]) && !to.includes(emails[OWNER]), to);
  check("a test account gets no copy", !to.includes(emails[TESTER]) && tue.body.test_accounts === 1 && tue.body.duplicate === 1, tue.body);
  check("never to an opted-out reader", !to.includes(emails[OUT]), to);
  check("never to an account with no Sleeper name", !to.includes(emails[TEAM]), to);
  const got = tue.sent.find((m) => m.to === emails[READER]);
  check("it is the approved layout, with no preview words", !!got && /dynasty teams/.test(got.html) && !/Preview|Approve/.test(got.subject + got.text), got?.subject);
  check("links are counted as email clicks", /src=email_brief/.test(got?.html ?? ""));
  // The founder signs in on the other account between hourly runs.
  signedInAt[OWNER] = "2026-12-22T13:30:00Z";
  const again = await cron();
  check("the next hourly run emails nobody twice", again.sent.length === 0, again.sent.map((m) => m.to));

  // Next week, with projections down: wait, do not send a weaker email.
  globalThis.Date = RealDate;
  restore();
  restore = installSnapshotFetch({ ...snap, nfl_state: { ...snap.nfl_state, week: 16 } }, { sleeperWeeks: false });
  edge();
  globalThis.Date = FakeDate as DateConstructor;
  at = RealDate.parse("2026-12-28T14:00:00Z");
  const mon2 = await cron("/notice");
  const p2 = mon2.sent.find((m) => m.to === OWNER_PREVIEW_EMAIL);
  check("with projections down, nothing goes out and it is logged as an incident", !p2 && errors.some((e) => e.includes("[email:sealed-waiting]")), mon2.body);

  // Projections are back but player values are not: the approved email still waits.
  globalThis.Date = RealDate;
  restore();
  restore = installSnapshotFetch({ ...snap, nfl_state: { ...snap.nfl_state, week: 16 }, fantasycalc: Object.fromEntries(Object.keys(snap.fantasycalc).map((k) => [k, []])) }, { sleeperWeeks: true });
  edge();
  globalThis.Date = FakeDate as DateConstructor;
  at = RealDate.parse("2026-12-29T13:00:00Z");
  errors.length = 0;
  const noValues = await cron();
  check("approved, but player values are down: nobody is emailed, and it is logged", noValues.body.mode !== "held" && noValues.sent.length === 0 && errors.some((e) => e.includes("[email:sealed-waiting]")), { ...noValues, errors });
  Object.assign(console, quiet);
  console.log(failed ? `${failed} failed` : "sealed weekly send: all checks pass");
  process.exit(failed ? 1 : 0);
}
main().catch((err) => {
  console.log("FAIL threw", err);
  process.exit(1);
});
