#!/usr/bin/env node
/**
 * Hourly incident watch. Run by .github/workflows/incident-watch.yml.
 * Plain Node 20+, no dependencies; uses the `gh` CLI the runner provides.
 * Contract and severity rules: docs/team/INCIDENTS.md.
 *
 * 1. Reads production's incident log (/api/ops/incidents, HEALTH_TOKEN).
 * 2. Probes key pages and the email deep links (SMOKE_PATHS) signed out:
 *    any 5xx, timeout, crash page, or raw engine banner is an incident.
 * 3. Flags a cron whose last clean run is older than its allowed gap.
 * 3b. Flags a failing snapshot refresh PR or a stale real-league snapshot
 *    on main (snapshot-watch.mjs) before it turns CI red everywhere.
 * 4. Opens ONE GitHub issue per fingerprint (label `incident`), updates
 *    the counts on an open one, and reopens a closed one that recurred,
 *    without the failed fix's labels, so on-call works it (recurrence.mjs).
 *    Red-tier incidents also get `interrupt` and are assigned to the owner.
 *
 * Env: PROD_URL, HEALTH_TOKEN, GH_TOKEN, GITHUB_REPOSITORY, OWNER_LOGIN,
 *      WINDOW_HOURS (default 2), SMOKE_PATHS (comma list, extra probes),
 *      DRY_RUN=1 (print, do not touch issues).
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { advertisedUrls, redirectFault } from "./redirect-check.mjs";
import { requeueArgs } from "./recurrence.mjs";
import { failedRefreshes, snapshotAgeFault } from "./snapshot-watch.mjs";
import { skipFreshRun } from "./watch-cadence.mjs";

const env = process.env;
// The apex domain 307-redirects to www. fetch drops the Authorization header
// on a cross-origin redirect (WHATWG fetch), so a token sent to the apex
// arrives at www without it and every authed read returns 401 (issue #169:
// six days of "/api/ops/incidents returned 401" with a correct token).
// Resolve the final origin once and send every request there directly.
async function canonicalOrigin(base) {
  try {
    const res = await fetch(`${base}/api/health`, { redirect: "manual" });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (loc) {
      const origin = new URL(loc, base).origin;
      if (origin !== base) console.log(`PROD_URL ${base} redirects to ${origin}; using ${origin}.`);
      return origin;
    }
  } catch (err) {
    console.error("[ops:canonical-origin]", err?.message, err?.stack);
  }
  return base;
}
const PROD_URL = await canonicalOrigin((env.PROD_URL || "https://www.dynastygeneral.app").replace(/\/$/, ""));
const HEALTH_TOKEN = (env.HEALTH_TOKEN || "").trim();
const WINDOW_HOURS = Number(env.WINDOW_HOURS || 2);
const OWNER = env.OWNER_LOGIN || "greenpantsisaiah";
const DRY = env.DRY_RUN === "1";
const MAX_NEW = Number(env.MAX_NEW_ISSUES || 8);

// The Game Day "Apple / Outlook" link (a fixed sample event): a 4xx/5xx here means the calendar file is broken.
// Every email footer and List-Unsubscribe header lands on /api/email/unsubscribe: a crash there (5xx) means nobody can unsubscribe (#371). The probe link is unsigned, so a healthy route answers 400.
const BASE_PROBES = ["/", "/home", "/home?item=trade%3A2026w1%3A0%3Aprobe", "/pricing", "/how-it-works", "/changelog", "/api/health", "/api/calendar/ics?t=Probe&d=20261206T163000Z%2F20261206T164500Z&n=probe", "/api/img/build-map?probe=1", "/home?item=builds", "/api/email/unsubscribe?u=probe&l=weekly_brief&t=probe&v=2"];
const PROBE_TIMEOUT_MS = 90_000;
// Every league in the committed real-league snapshot, opened the way the
// email's league and trade links open it (signed out, ?username=). This is
// the path that showed Isaiah the raw banner on 2026-11-26.
function realLeagueProbes() {
  const dir = "evals/fixtures/real-leagues";
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    try {
      const snap = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
      for (const l of snap.leagues ?? []) {
        out.push(`/leagues/${l.league.league_id}?username=${encodeURIComponent(snap.user.username)}`);
        // Every Game Day "Fix / Open lineup" button lands here (src/lib/email/game-day/links.ts).
        out.push(`/lineup/${l.league.league_id}?u=${encodeURIComponent(snap.user.username)}`);
      }
    } catch {
      /* unreadable fixture: skip */
    }
  }
  return out;
}
const PROBES = [...new Set([...BASE_PROBES, ...realLeagueProbes(), ...(env.SMOKE_PATHS || "").split(",").map((s) => s.trim()).filter(Boolean)])];

// Crash and raw-banner markers. A user must never see these on a default view.
const BAD_MARKERS = [
  { re: /Engine integrity issue/i, what: "raw engine integrity banner on a default view" },
  { re: /Something went wrong/i, what: "error boundary page" },
  { re: /Application error: a (server|client)-side exception/i, what: "Next.js crash page" },
];

// Max hours between clean runs before a cron counts as stopped.
// "incident-watch" is this script's own stamp (end of main): a gap over 2 hours
// means GitHub dropped the schedule and the Vercel kick did not cover it
// (issue #522, src/lib/ops/watch-kick.ts). "incident-watch-kick" is that kick.
const CRON_MAX_GAP_HOURS = { "aar-notifications": 3, "weekly-brief": 24 * 8, "game-day": 24 * 8, "welcome-notice": 3, "incident-watch": 2, "incident-watch-kick": 3 };

// Red tier (docs/team/INCIDENTS.md): money, trust, or every-user impact.
const RED_CRONS = new Set(["weekly-brief", "game-day"]);
const RED_INTEGRITY = new Set(["roster_identity_mismatch", "pool_missing_player", "pricing_unresolved"]);
const RED_PATHS = [/^\/$/, /^\/home/, /signup/, /^\/auth/, /^\/api\/brief-signup/, /stripe|billing|checkout/];
const RED_COUNT = 50;

function sh(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
}

async function fetchT(url, init = {}, ms = 25_000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(t);
  }
}

function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

async function readLog() {
  if (!HEALTH_TOKEN) return { note: "HEALTH_TOKEN not set: incident log not read, probes only.", incidents: [], cron: {} };
  try {
    const res = await fetchT(`${PROD_URL}/api/ops/incidents?hours=${WINDOW_HOURS}&t=${Date.now()}`, {
      headers: { authorization: `Bearer ${HEALTH_TOKEN}` },
    });
    if (res.status === 404) return { note: "/api/ops/incidents not deployed yet.", incidents: [], cron: {} };
    if (!res.ok) return { note: `/api/ops/incidents returned ${res.status}.`, incidents: [], cron: {}, failed: true };
    const body = await res.json();
    return { note: `store: ${body.store}, commit ${String(body.commit).slice(0, 7)}`, incidents: body.incidents ?? [], cron: body.cron_last_ok ?? {}, store: body.store };
  } catch (err) {
    return { note: `incident log unreachable: ${err?.message ?? err}`, incidents: [], cron: {}, failed: true };
  }
}

async function probe(path) {
  const sep = path.includes("?") ? "&" : "?";
  try {
    const res = await fetchT(`${PROD_URL}${path}${sep}watch=${Date.now()}`, {}, PROBE_TIMEOUT_MS);
    if (res.status >= 500) return `${path} returned ${res.status}`;
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("text/html")) {
      const html = await res.text();
      for (const m of BAD_MARKERS) if (m.re.test(html)) return `${path} shows ${m.what}`;
    }
    return null;
  } catch (err) {
    return `${path} ${err?.name === "AbortError" ? "timed out" : "network error"}`;
  }
}

function severityOf(inc) {
  if (inc.source === "email_approval") return "red";
  if (inc.source === "cron" && RED_CRONS.has(inc.key)) return "red";
  if (inc.source === "integrity" && RED_INTEGRITY.has(inc.key)) return "red";
  if (inc.source === "probe" && RED_PATHS.some((re) => re.test(inc.key))) return "red";
  if ((inc.source === "server_error" || inc.source === "client_error") && RED_PATHS.some((re) => re.test(inc.key.replace(/^(page|global):/, "")))) return "red";
  if (inc.count >= RED_COUNT) return "red";
  return "amber";
}

function fmtTime(ms) {
  return ms ? new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "n/a";
}

function issueBody(inc, sev) {
  let ctx = inc.context;
  try {
    ctx = JSON.stringify(JSON.parse(inc.context || "{}"), null, 2);
  } catch {
    /* keep raw */
  }
  return [
    `<!-- incident:${inc.fingerprint} -->`,
    `**${sev === "red" ? "Red" : "Amber"} incident** from the hourly incident watch. Contract: \`docs/team/INCIDENTS.md\`.`,
    "",
    "| Field | Value |",
    "|---|---|",
    `| Source | \`${inc.source}\` |`,
    `| Key | \`${inc.key}\` |`,
    `| Occurrences | ${inc.count} |`,
    `| First seen | ${fmtTime(inc.first_seen)} |`,
    `| Last seen | ${fmtTime(inc.last_seen)} |`,
    `| Commit | \`${String(inc.commit || "").slice(0, 7)}\` |`,
    "",
    "**Message**",
    "```",
    String(inc.message || "").slice(0, 1500),
    "```",
    "**Context**",
    "```json",
    String(ctx || "").slice(0, 2500),
    "```",
    "",
    "Next step: the on-call engineer routine picks this up, states \"the bug is X because Y\" with runtime evidence, adds a failing test that reproduces it, fixes the root cause, and opens a PR that says `Fixes #<this issue>`. Do not close this issue without a fix or a written reason.",
  ].join("\n");
}

function findIssue(fp) {
  const out = sh(["issue", "list", "--label", "incident", "--state", "all", "--search", `"incident:${fp}" in:body`, "--json", "number,state,closedAt,labels", "--limit", "5"]);
  const list = JSON.parse(out || "[]");
  return list.find((i) => i.state === "OPEN") ?? list[0] ?? null;
}

function ensureLabels() {
  const labels = [
    ["incident", "d93f0b", "Production fault recorded by the incident watch"],
    ["severity:red", "b60205", "Red-tier incident: owner is interrupted"],
    ["severity:amber", "fbca04", "Amber incident: on-call fixes, no interrupt"],
    ["interrupt", "b60205", "Needs Isaiah now"],
    ["fix-in-progress", "0e8a16", "On-call engineer has a PR open"],
  ];
  for (const [name, color, desc] of labels) {
    try {
      sh(["label", "create", name, "--color", color, "--description", desc, "--force"]);
    } catch {
      /* exists or no permission: fine */
    }
  }
}

function upsertIssue(inc) {
  const sev = severityOf(inc);
  const title = `Incident (${sev}): ${inc.source} ${inc.key}: ${String(inc.message || "").replace(/\s+/g, " ").slice(0, 80)}`;
  const body = issueBody(inc, sev);
  if (DRY) {
    console.log(`[dry-run] ${sev} ${inc.fingerprint} ${title}`);
    return { action: "dry", sev };
  }
  const existing = findIssue(inc.fingerprint);
  if (!existing) {
    const args = ["issue", "create", "--title", title, "--body-file", "-", "--label", `incident,severity:${sev}`];
    if (sev === "red") args.push("--label", "interrupt", "--assignee", OWNER);
    const url = sh(args, body).trim();
    return { action: "opened", sev, url };
  }
  if (existing.state === "OPEN") {
    sh(["issue", "edit", String(existing.number), "--body-file", "-"], body);
    return { action: "updated", sev, url: `#${existing.number}` };
  }
  // Closed, but the fault happened again after it closed: reopen.
  const closedAt = Date.parse(existing.closedAt || "");
  if (Number.isFinite(closedAt) && inc.last_seen > closedAt) {
    sh(["issue", "reopen", String(existing.number)]);
    sh(requeueArgs(existing.number, (existing.labels ?? []).map((l) => l.name)), body);
    sh(["issue", "comment", String(existing.number), "--body", `Recurred after close: ${inc.count} occurrence(s), last ${fmtTime(inc.last_seen)}. The fix did not hold; on-call re-opens the investigation.`]);
    return { action: "reopened", sev, url: `#${existing.number}` };
  }
  return { action: "closed-no-recurrence", sev };
}

/** True when the kick ran after the watch's gap passed its limit, so it logged the gap itself. */
function kickLoggedGap(lastWatchMs, lastKickMs, maxH) {
  return typeof lastWatchMs === "number" && typeof lastKickMs === "number" && lastKickMs > lastWatchMs + maxH * 3_600_000;
}

async function main() {
  const log = await readLog();
  console.log(`incident log: ${log.note}`);
  // Piggyback runs (after ci, on push to main) cover the hours GitHub drops
  // the schedule; when the watch ran recently they exit (watch-cadence.mjs).
  const event = env.GITHUB_EVENT_NAME || "";
  if (skipFreshRun({ event, lastRunMs: log.cron["incident-watch"], nowMs: Date.now() })) {
    console.log(`skip: ${event} run, the watch last ran ${fmtTime(log.cron["incident-watch"])}`);
    return;
  }
  const incidents = [...log.incidents];

  // Probes, signed out. One retry so a single network blip is not an incident.
  for (const path of PROBES) {
    let fail = await probe(path);
    if (fail) fail = await probe(path);
    if (fail) {
      const now = Date.now();
      incidents.push({ fingerprint: fnv1a(`probe|${path}`), source: "probe", key: path, message: fail, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
    }
    console.log(`probe ${path}: ${fail ?? "ok"}`);
  }

  // Cron heartbeats. A null heartbeat means "never stamped since this
  // shipped"; only a stale stamp counts as stopped.
  for (const [name, maxH] of Object.entries(CRON_MAX_GAP_HOURS)) {
    const last = log.cron[name];
    if (typeof last === "number" && Date.now() - last > maxH * 3_600_000) {
      const now = Date.now();
      // One fault, one issue (#944, #945): the Vercel kick logs its own
      // `[incident-watch:gap]` (with why it could not restart the watch) on
      // any run after the gap passed 2 hours. When it did, that logged
      // incident is the report; a second heartbeat issue is noise.
      if (name === "incident-watch" && kickLoggedGap(last, log.cron["incident-watch-kick"], maxH)) {
        console.log(`cron ${name}: last ok ${fmtTime(last)} (gap reported by the kick)`);
        continue;
      }
      const message = name === "incident-watch"
        ? `[incident-watch:gap] the incident watch last ran ${fmtTime(last)} (allowed gap ${maxH}h): detection was off in between. Check the Vercel cron /api/cron/incident-watch and GH_WATCH_TOKEN.`
        : `cron ${name} has not finished cleanly since ${fmtTime(last)} (allowed gap ${maxH}h)`;
      incidents.push({ fingerprint: fnv1a(`cron-stale|${name}`), source: "cron", key: name, message, context: "{}", count: 1, first_seen: last, last_seen: now, commit: "" });
    }
    console.log(`cron ${name}: last ok ${typeof last === "number" ? fmtTime(last) : "never stamped"}`);
  }

  // Pre-send notice check (auto-send unless held, 2026-12-01): a send whose
  // preview notice (Hold button) never went out goes to Isaiah only, so users
  // miss it. Red; the team re-runs the notice, Isaiah does nothing.
  let approvals = [];
  try {
    const res = await fetchT(`${PROD_URL}/api/ops/email-approvals?t=${Date.now()}`);
    if (res.ok) approvals = (await res.json()).emails ?? [];
    else console.log(`email approvals: /api/ops/email-approvals returned ${res.status}`);
  } catch (err) {
    console.log(`email approvals unreachable: ${err?.message ?? err}`);
  }
  for (const a of approvals) {
    if (a.standing_down) {
      console.log(`email ${a.email}: off until the regular season (${a.standing_down}), no notice due`);
      continue;
    }
    console.log(`email ${a.email}: deployed ${a.deployed}, send ${a.slot}, notice ${a.notice_sent ? "sent" : "missing"}${a.held ? ", HELD" : ""}${a.alert ? " (ALERT)" : ""}`);
    if (!a.alert) continue;
    const now = Date.now();
    const when = a.next_send ? `the ${fmtTime(Date.parse(a.next_send))} send` : "new signups";
    if (a.email === "welcome") {
      incidents.push({ fingerprint: fnv1a(`email-welcome-wait|${a.deployed}`), source: "email_approval", key: a.email, message: `welcome: a signup from ${a.waiting_since ? fmtTime(Date.parse(a.waiting_since)) : "over a day ago"} is still waiting for its welcome email (version ${a.deployed}, preview notice ${a.notice_sent ? "sent" : "missing"}). The hourly /api/cron/welcome-notice run sends the preview, then every waiting signup once the version clears; check its logs ([welcome-notice:*], [welcome-pending:*]). No owner action needed.`, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
      continue;
    }
    incidents.push({ fingerprint: fnv1a(`email-notice|${a.email}|${a.deployed}|${a.slot}`), source: "email_approval", key: a.email, message: `${a.email}: the preview notice with the Hold button for ${a.deployed} never went out, so ${when} goes to Isaiah only as a preview. Fix: run the notice (${a.email === "welcome" ? "/api/cron/welcome-notice" : `/api/cron/${a.email}/notice`}) with the cron secret, then let the send run; no owner action needed.`, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
  }

  // Founder Pro prices (src/lib/billing/founder-pro-stripe.ts): POST makes
  // sure Stripe has the $10 a month and $90 a year prices (created by lookup
  // key when missing), then reports them. Not ready, or a test-mode key, is
  // an incident: checkout would refuse or could not take real money.
  if (HEALTH_TOKEN) {
    try {
      const res = await fetchT(`${PROD_URL}/api/ops/stripe-prices?t=${Date.now()}`, { method: "POST", headers: { authorization: `Bearer ${HEALTH_TOKEN}` } });
      const body = res.ok ? await res.json() : null;
      const now = Date.now();
      if (!body) {
        console.log(`stripe prices: /api/ops/stripe-prices returned ${res.status}`);
      } else {
        for (const [plan, p] of Object.entries(body.prices ?? {})) {
          console.log(`stripe ${plan}: ${p ? `${p.price_id} ${p.unit_amount} per ${p.interval} (${p.source}, ${p.livemode ? "live" : "test"})` : "missing"}`);
        }
        if (!body.ready) {
          incidents.push({ fingerprint: fnv1a("stripe-prices|not-ready"), source: "billing", key: "/api/checkout", message: `Founder Pro prices are not ready in Stripe, so checkout refuses Pro plans. Errors: ${JSON.stringify(body.errors ?? {})}`, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
        } else if (body.livemode === false) {
          incidents.push({ fingerprint: fnv1a("stripe-prices|test-mode"), source: "billing", key: "/api/checkout", message: "Founder Pro prices exist, but production's Stripe key is in test mode, so checkout cannot take real payments. Production needs a live STRIPE_SECRET_KEY before the offer turns on.", context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
        }
      }
    } catch (err) {
      console.log(`stripe prices unreachable: ${err?.message ?? err}`);
    }
  }

  // Configured URLs never redirect (scripts/ops/redirect-check.mjs, rules in
  // src/lib/site-url.ts): every URL the homepage, robots.txt and sitemap
  // advertise must answer without a 3xx. Catches an apex URL creeping back
  // through code or a Vercel env value (Isaiah, 2026-12-11: fix the www vs
  // non-www class).
  try {
    const [html, robots, sitemap] = await Promise.all(
      ["/", "/robots.txt", "/sitemap.xml"].map((p) => fetchT(`${PROD_URL}${p}`).then((r) => (r.ok ? r.text() : "")).catch(() => "")),
    );
    const urls = advertisedUrls({ html, robots, sitemap }).slice(0, 60);
    const faults = [];
    for (const u of urls) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 15_000);
        const r = await fetch(u, { method: "GET", redirect: "manual", signal: ctrl.signal }).finally(() => clearTimeout(t));
        const f = redirectFault(u, r.status, r.headers.get("location"));
        if (f) faults.push(f);
      } catch (err) {
        console.log(`redirect check: ${u} unreachable: ${err?.message ?? err}`);
      }
    }
    console.log(`redirect check: ${urls.length} advertised URL(s), ${faults.length} redirect(s)`);
    if (faults.length) {
      const now = Date.now();
      incidents.push({ fingerprint: fnv1a("site-url|redirects"), source: "probe", key: "/", message: `Advertised URLs redirect (they should name https://www.dynastygeneral.app, see src/lib/site-url.ts): ${faults.slice(0, 8).join("; ")}${faults.length > 8 ? `; and ${faults.length - 8} more` : ""}. Check NEXT_PUBLIC_APP_URL / NEXT_PUBLIC_SITE_URL and any literal URL in code.`, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
    }
  } catch (err) {
    console.log(`redirect check failed: ${err?.message ?? err}`);
  }

  // Stripe webhook delivery (src/lib/stripe/webhook-health.ts): POST points
  // our endpoint at the www URL if it drifted (the apex 307 redirect Stripe
  // will not follow, 2026-12-11), resends undelivered events, and writes any
  // paid subscription the webhook missed. Still unhealthy after the repair is
  // an incident, so the team hears before Stripe emails Isaiah.
  if (HEALTH_TOKEN) {
    try {
      const res = await fetchT(`${PROD_URL}/api/ops/stripe-webhook?t=${Date.now()}`, { method: "POST", headers: { authorization: `Bearer ${HEALTH_TOKEN}` } }, 60_000);
      const body = await res.json().catch(() => null);
      const now = Date.now();
      if (!body || !body.ok) {
        console.log(`stripe webhook: /api/ops/stripe-webhook returned ${res.status} ${body?.error ?? ""}`);
        if (res.status !== 404) incidents.push({ fingerprint: fnv1a("stripe-webhook|check-failed"), source: "billing", key: "/api/stripe/webhook", message: `The Stripe webhook check could not run (${res.status} ${body?.error ?? ""}). Payments may not be reaching the app.`, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
      } else {
        for (const e of body.endpoints ?? []) console.log(`stripe webhook ${e.id}: ${e.url} (${e.status})`);
        for (const r of body.repaired ?? []) console.log(`stripe webhook repaired: ${r}`);
        for (const f of body.fulfilled ?? []) console.log(`stripe subscription fulfilled: ${f}`);
        if ((body.resent ?? []).length) console.log(`stripe events resent: ${body.resent.length}`);
        if (!body.healthy) {
          const parts = [
            ...(body.issues ?? []).map((i) => `endpoint ${i.id} ${i.url}: ${i.detail}`),
            ...(body.probes ?? []).filter((p) => !p.ok).map((p) => `probe ${p.url}: ${p.status} ${p.detail}`),
            ...((body.undelivered_events ?? []).length ? [`${body.undelivered_events.length} event(s) Stripe could not deliver in the last 24 hours`] : []),
            ...((body.unsynced_subscriptions ?? []).length ? [`${body.unsynced_subscriptions.length} paid subscription(s) not Pro in the app`] : []),
            ...(body.errors ?? []),
            ...(!(body.endpoints ?? []).some((e) => e.url === body.canonical && e.status === "enabled") ? [`no enabled Stripe endpoint at ${body.canonical}`] : []),
          ];
          incidents.push({ fingerprint: fnv1a("stripe-webhook|unhealthy"), source: "billing", key: "/api/stripe/webhook", message: `Stripe webhooks are not reaching the app after the automatic repair: ${parts.join("; ")}. Paid users may not get Pro and money alerts may not send. See /api/ops/stripe-webhook.`, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
        }
      }
    } catch (err) {
      console.log(`stripe webhook unreachable: ${err?.message ?? err}`);
    }
  }

  // Real-league snapshot (scripts/ops/snapshot-watch.mjs): a refresh PR that
  // fails CI, or a snapshot on main near its age limit, is found here days
  // before it fails CI on every branch (2026-12-12: PRs 483 and 518).
  {
    const now = Date.now();
    const dir = "evals/fixtures/real-leagues";
    if (existsSync(dir)) {
      for (const f of readdirSync(dir).filter((x) => x.endsWith(".json") && !x.startsWith("sleeper-weeks"))) {
        let capturedAt = null;
        try {
          capturedAt = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")).captured_at ?? null;
        } catch {
          /* unreadable: the fault below says so */
        }
        const fault = snapshotAgeFault({ file: `${dir}/${f}`, capturedAt, nowMs: now });
        console.log(`snapshot ${f}: ${fault ?? "fresh"}`);
        if (fault) incidents.push({ fingerprint: fnv1a(`snapshot-stale|${f}`), source: "snapshot", key: f, message: fault, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
      }
    }
    const repo = env.GITHUB_REPOSITORY;
    if (repo) {
      try {
        const pulls = JSON.parse(sh(["api", `repos/${repo}/pulls?state=open&per_page=100`]) || "[]");
        const checksFor = (sha) => JSON.parse(sh(["api", `repos/${repo}/commits/${sha}/check-runs?per_page=100`]) || "{}").check_runs ?? [];
        for (const r of failedRefreshes(pulls, checksFor)) {
          console.log(`snapshot refresh #${r.number}: CI failed`);
          incidents.push({ fingerprint: fnv1a(`snapshot-refresh-failed|${r.ref}`), source: "snapshot", key: `PR #${r.number}`, message: r.message, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
        }
      } catch (err) {
        console.log(`snapshot refresh check could not run: ${err?.stderr || err?.message || err}`);
      }
    }
  }

  if (log.failed) {
    const now = Date.now();
    incidents.push({ fingerprint: fnv1a("watch|incident-log"), source: "probe", key: "/api/ops/incidents", message: log.note, context: "{}", count: 1, first_seen: now, last_seen: now, commit: "" });
  }

  if (!DRY) ensureLabels();
  // Red first, then by count. At most MAX_NEW new issues per run so a
  // first run over a noisy log cannot flood the tracker; anything left
  // over is still in the log and gets its issue on the next run.
  incidents.sort((a, b) => (severityOf(b) === "red") - (severityOf(a) === "red") || b.count - a.count);
  const results = [];
  let opened = 0;
  for (const inc of incidents) {
    if (opened >= MAX_NEW && !DRY) {
      try {
        if (!findIssue(inc.fingerprint)) {
          results.push({ inc, action: "deferred", sev: severityOf(inc) });
          continue;
        }
      } catch {
        continue;
      }
    }
    try {
      const r = upsertIssue(inc);
      if (r.action === "opened") opened++;
      results.push({ inc, ...r });
    } catch (err) {
      console.log(`issue upsert failed for ${inc.fingerprint}: ${err?.stderr || err?.message || err}`);
    }
  }
  const lines = results.map((r) => `- ${r.action} (${r.sev}) ${r.inc.source} ${r.inc.key}${r.url ? ` ${r.url}` : ""}`);
  const summary = `${incidents.length} incident(s) in the last ${WINDOW_HOURS}h window.\n${lines.join("\n")}`;
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `## Incident watch\n\n${log.note}\n\n${summary}\n`);
  await stampRun();
}

// The watch's own heartbeat (issue #522): the Vercel kick dedupes on it and
// the next run flags a gap over 2 hours. A dry run does not count as a run.
async function stampRun() {
  if (DRY || !HEALTH_TOKEN) return;
  try {
    const res = await fetchT(`${PROD_URL}/api/ops/incidents`, { method: "POST", headers: { authorization: `Bearer ${HEALTH_TOKEN}` } });
    console.log(`watch heartbeat: ${res.ok ? "stamped" : `POST /api/ops/incidents returned ${res.status}`}`);
  } catch (err) {
    console.log(`watch heartbeat not stamped: ${err?.message ?? err}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
