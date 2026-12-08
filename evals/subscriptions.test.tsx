/**
 * Issue #371: per-list email subscriptions. Every sender checks its own list
 * through src/lib/email/subscriptions.ts; the pre-#371 opt-out row stops
 * everything; an unsubscribe link carries its list; an old link (no v=2)
 * still stops everything; one account toggle never re-subscribes the rest;
 * sign-in links never read list state.
 */
import * as React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: unknown }).React = React;

process.env.EMAIL_UNSUBSCRIBE_SECRET = "test-secret";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ""}`);
  }
}

async function main() {
  const s = await import("../src/lib/email/subscriptions");
  const { unsubscribeUrl, unsubscribeToken } = await import("../src/lib/email/unsubscribe");
  const { EmailLists } = await import("../src/components/account/email-lists");
  const U = "11111111-2222-3333-4444-555555555555";

  console.log("Registry");
  check("lists include the brief, Game Day and the welcome", ["weekly_brief", "game_day", "welcome"].every((id) => s.isListId(id)));
  check("every list is on by default", s.LISTS.every((l) => l.defaultOn));
  check("every list names its channel and legal class", s.LISTS.every((l) => !!l.channel && !!l.legal));

  console.log("\nState");
  check("no rows: every list on", Object.values(s.preferences([])).every(Boolean));
  check("legacy weekly_brief_optout stops everything", Object.values(s.preferences(["weekly_brief_optout"])).every((v) => !v));
  check("STOP_ALL_KIND is the legacy kind", s.STOP_ALL_KIND === "weekly_brief_optout");
  const gdOff = s.preferences([s.listOptOutKind("game_day")]);
  check("game day off leaves the brief on", gdOff.game_day === false && gdOff.weekly_brief === true && gdOff.welcome === true);
  const rows = [
    { user_id: "a", kind: s.listOptOutKind("game_day") },
    { user_id: "b", kind: s.STOP_ALL_KIND },
    { user_id: "c", kind: "game_day_2026_w13_gd9_broadcast" },
  ];
  check("brief sender skips only stop-everything", [...s.optedOutUsers(rows, "weekly_brief")].join() === "b");
  check("game-day sender skips its list and stop-everything, not send marks", [...s.optedOutUsers(rows, "game_day")].sort().join() === "a,b");

  console.log("\nAccount toggles");
  const off = s.preferenceChange([], "game_day", false);
  check("turn one list off adds its row", off.add.join() === "optout_game_day" && off.remove.length === 0);
  const on = s.preferenceChange(["optout_game_day"], "game_day", true);
  check("turn it back on removes its row", on.remove.join() === "optout_game_day" && on.add.length === 0);
  const fromAll = s.preferenceChange([s.STOP_ALL_KIND], "weekly_brief", true);
  const after = new Set([s.STOP_ALL_KIND, ...fromAll.add].filter((k) => !fromAll.remove.includes(k)));
  const p = s.preferences(after);
  check("after stop-everything, turning the brief on leaves every other list off", p.weekly_brief && !p.game_day && !p.welcome, p);

  console.log("\nSend guard");
  const errs: unknown[][] = [];
  const oe = console.error;
  console.error = (...a: unknown[]) => errs.push(a);
  const allowed = s.sendAllowed({ userId: "b", list: "game_day", optedOut: new Set(["b"]) });
  console.error = oe;
  check("an opted-out address is not sent and logs the incident tag", !allowed && errs.some((a) => a[0] === "[subscriptions:sent-to-opted-out]"));
  check("a subscribed address is sent", s.sendAllowed({ userId: "x", list: "game_day", optedOut: new Set(["b"]) }));

  console.log("\nUnsubscribe links");
  const gd = new URL(unsubscribeUrl("https://dynastygeneral.app", U, "game_day")!);
  check("game-day link carries its list and v=2", gd.searchParams.get("l") === "game_day" && gd.searchParams.get("v") === "2");
  const pgd = s.parseUnsubscribeLink(gd);
  check("one-click on a game-day link stops game day only", pgd.valid && pgd.l === "game_day" && pgd.scope === "list");
  gd.searchParams.set("scope", "all");
  check("the confirm page's second button stops everything", s.parseUnsubscribeLink(gd).scope === "all");
  const legacy = new URL(`https://dynastygeneral.app/api/email/unsubscribe?u=${U}&l=weekly_brief&t=${unsubscribeToken(U, "weekly_brief")}`);
  const pl = s.parseUnsubscribeLink(legacy);
  check("a link sent before #371 (no v=2) still stops everything", pl.valid && pl.legacy && pl.scope === "all");
  const wl = new URL(unsubscribeUrl("https://dynastygeneral.app", U, "welcome")!);
  const pw = s.parseUnsubscribeLink(wl);
  check("a welcome link stops everything (a one-time email has nothing of its own to stop)", pw.valid && pw.l === "welcome" && pw.stopsAll && pw.scope === "all");
  const writes: Array<{ kind: string }> = [];
  const fakeDb = { from: () => ({ upsert: (rows: Array<{ kind: string }>) => { writes.push(...rows); return Promise.resolve({ error: null }); } }) };
  await s.recordOptOut(fakeDb, U, pw.scope === "all" ? "all" : pw.l!);
  check("one-click on a welcome link writes STOP_ALL_KIND", writes.length === 1 && writes[0].kind === s.STOP_ALL_KIND, writes);
  check("a one-time list's link stops all; recurring lists stop themselves", s.LISTS.every((l) => (l.accountToggle ? l.linkStops === "list" : l.linkStops === "all")));
  check("confirm-page phrases never read 'Stop Weekly brief emails'", s.LISTS.every((l) => !/Stop [A-Z][a-z]+ [a-z]+ emails/.test(l.stop.title + l.stop.button)));

  console.log("\nConfirm pages (route)");
  const route = await import("../src/app/api/email/unsubscribe/route");
  const confirm = async (u: URL) => (await route.GET(new Request(u.toString()))).text();
  const briefPage = await confirm(new URL(unsubscribeUrl("https://dynastygeneral.app", U, "weekly_brief")!));
  check("weekly brief confirm reads 'Stop the weekly brief?'", briefPage.includes("Stop the weekly brief?") && briefPage.includes(">Stop the weekly brief</button>") && briefPage.includes(">Stop all emails</button>"));
  const welcomePage = await confirm(wl);
  check("welcome confirm offers only stop everything", welcomePage.includes("Stop all Dynasty General emails?") && !welcomePage.includes("Welcome email") && (welcomePage.match(/<button/g) ?? []).length === 1);
  const gdPage = await confirm(new URL(unsubscribeUrl("https://dynastygeneral.app", U, "game_day")!));
  check("game day confirm reads 'Stop Game Day emails?'", gdPage.includes("Stop Game Day emails?"));
  const forged = new URL(unsubscribeUrl("https://dynastygeneral.app", U, "game_day")!);
  forged.searchParams.set("l", "weekly_brief");
  check("a token for one list does not unsubscribe another", !s.parseUnsubscribeLink(forged).valid);
  const unknown = new URL(forged);
  unknown.searchParams.set("l", "nope");
  check("an unknown list is invalid", !s.parseUnsubscribeLink(unknown).valid);

  console.log("\nSenders read their own list (source)");
  const src = (f: string) => readFileSync(f, "utf8");
  const brief = src("src/app/api/cron/weekly-brief/route.ts");
  const gday = src("src/app/api/cron/game-day/route.ts");
  const welcome = src("src/lib/email/welcome-send.ts");
  check("weekly brief reads weekly_brief", /optOutKinds\("weekly_brief"\)/.test(brief) && /unsubscribeUrl\(appUrl, userId, "weekly_brief"\)/.test(brief) && /sendAllowed\(\{ userId, list: "weekly_brief"/.test(brief));
  check("game day reads game_day", /optOutKinds\("game_day"\)/.test(gday) && /unsubscribeUrl\(appUrl, userId, "game_day"\)/.test(gday) && /sendAllowed\(\{ userId, list: "game_day"/.test(gday));
  check("welcome reads welcome", /optOutKinds\("welcome"\)/.test(welcome) && /isSubscribed\(.*"welcome"\)/.test(welcome) && !/unsubscribeUrl\(appUrl, userId\)/.test(welcome));
  const signIn = ["src/app/api/auth", "src/app/login", "src/app/auth", "src/lib/auth"].flatMap((d) => {
    try {
      return require("node:fs").readdirSync(d, { recursive: true }).map((f: string) => `${d}/${f}`);
    } catch {
      return [];
    }
  }).filter((f: string) => /\.(ts|tsx)$/.test(f));
  check("sign-in code exists to check", signIn.length >= 3, signIn.length);
  check("sign-in code never reads list state", signIn.every((f: string) => !/email\/subscriptions"|optOutKinds|OPT_OUT/.test(src(f))), signIn.filter((f: string) => /email\/subscriptions"|optOutKinds|OPT_OUT/.test(src(f))));

  console.log("\nAccount panel");
  const html = renderToStaticMarkup(<EmailLists prefs={s.preferences([s.listOptOutKind("game_day")])} action={async () => {}} status="saved" />);
  check("panel lists the brief and Game Day with their state", html.includes("Weekly brief") && html.includes("Game Day") && /Game Day <span[^>]*>· Off/.test(html) && /Weekly brief <span[^>]*>· On/.test(html));
  check("the welcome (one-time) has no toggle", !html.includes("Welcome email"));
  check("each toggle posts its list and the flipped value", html.includes('name="list" value="game_day"') && /value="game_day"\/><input type="hidden" name="on" value="1"/.test(html));
  check("a failed read says so, never shows every list on", renderToStaticMarkup(<EmailLists prefs={null} action={async () => {}} />).includes("did not load"));
  check("no em dashes in the panel", !html.includes("\u2014"));

  console.log("\nPrivacy text");
  const privacy = readFileSync("src/app/privacy/page.tsx", "utf8").replace(/\s+/g, " ");
  const welcomeStopsAll = s.LISTS.find((l) => l.id === "welcome")?.linkStops === "all";
  check("privacy says a link stops that email", privacy.includes("it stops that email"));
  check("privacy names the welcome link exception while the registry has it", !welcomeStopsAll || privacy.includes("the welcome email&apos;s link stops all of them"));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
