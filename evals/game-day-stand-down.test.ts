/**
 * Issue #264, slice 2: Game Day stands down cleanly after the regular season.
 *
 * Game Day is a regular-season email (the Tuesday brief carries the
 * offseason). Three places must agree, or the offseason fills the incident
 * log while nothing is wrong, and the last weeks of the season need their
 * own stand-down:
 *
 *   1. The cron exits before its send gate on the committed real-league
 *      snapshot's NFL state with season_type post and off: no send, no
 *      error tag, the shared note.
 *   2. The pre-send check the hourly incident watch reads expects no Game
 *      Day notice outside the regular season (no "[email:notice-missing]"
 *      alert every offseason Saturday), and looks for the offseason brief's
 *      notice under the offseason version.
 *   3. Send now names the stand-down instead of "refused (unknown)".
 *   4. Late season: when every league of every preview recipient is settled,
 *      the notice run sends the owner a short Hold notice and records it with
 *      its reason (`owner_leagues_settled`), so the broadcast still reaches
 *      the managers playing a title game and nobody gets an empty email.
 *
 *   npx tsx --tsconfig tsconfig.json evals/game-day-stand-down.test.ts
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRealLeagueSnapshot } from "./fixtures/real-leagues/load";
import { installSnapshotFetch } from "../scripts/lib/snapshot-replay";

let passed = 0;
let failed = 0;
function check(id: string, ok: boolean, detail?: string) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${id}${!ok && detail ? ` (${detail})` : ""}`);
}

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

async function main() {
  const season = await import("../src/lib/email/game-day/season");
  const { approvalSlots } = await import("../src/lib/email/approval-slots");
  const { emailSendStatus } = await import("../src/lib/email/send-guard");
  const { OFFSEASON_BRIEF_TEMPLATE_VERSION } = await import("../src/lib/email/offseason-brief");
  const { WEEKLY_BRIEF_TEMPLATE_VERSION } = await import("../src/lib/email/weekly-brief");
  const { GAME_DAY_TEMPLATE_VERSION } = await import("../src/lib/email/game-day/email");

  console.log("1. When Game Day runs");
  check("regular season with a week runs", season.gameDayRuns({ season_type: "regular", week: 16 }));
  check("post, off and pre stand down", ["post", "off", "pre"].every((t) => !season.gameDayRuns({ season_type: t, week: 1 })));
  check("a regular season with no week stands down", !season.gameDayRuns({ season_type: "regular", week: 0 }) && !season.gameDayRuns(null));

  console.log("\n2. The cron on the real-league snapshot after the regular season");
  const base = loadRealLeagueSnapshot("izzydabomb", { allowStale: true });
  for (const [type, week] of [["post", 19], ["off", 0]] as const) {
    const snap = structuredClone(base);
    (snap.nfl_state as Record<string, unknown>).season_type = type;
    (snap.nfl_state as Record<string, unknown>).week = week;
    const restore = installSnapshotFetch(snap, { rubricSignals: false });
    const errors: unknown[][] = [];
    const origError = console.error;
    console.error = (...a: unknown[]) => { errors.push(a); };
    try {
      delete process.env.CRON_SECRET;
      const { GET } = await import("../src/app/api/cron/game-day/route");
      for (const path of ["/api/cron/game-day?dry=1", "/api/cron/game-day/notice?dry=1"]) {
        const res = await GET(new Request(`https://www.dynastygeneral.app${path}`));
        const body = (await res.json()) as { ok?: boolean; note?: string; sent?: number };
        const outside = body.note === "outside_notice_window";
        check(`${type}: ${path} is a quiet 200, no send`, res.status === 200 && body.ok === true && (body.note === season.GAME_DAY_OFF_SEASON_NOTE || (path.includes("notice") && outside)) && !body.sent, JSON.stringify(body));
      }
      check(`${type}: no error tag (no incident)`, errors.length === 0, JSON.stringify(errors.map((a) => a[0])));
    } finally {
      console.error = origError;
      restore();
    }
  }
  const cron = read("src/app/api/cron/game-day/route.ts");
  check("the cron reads the season through gameDayRuns before its send gate", cron.indexOf("gameDayRuns(nfl)") > -1 && cron.indexOf("gameDayRuns(nfl)") < cron.indexOf("readSendGate("));

  console.log("\n3. The pre-send check (/api/ops/email-approvals)");
  // A Friday afternoon, inside the 20-hour alert window before Saturday's Game Day send.
  const friday = new Date("2027-01-15T22:00:00Z");
  const status = (nfl: { season_type: string; week: number } | null) => {
    const { slots, gameDayOff } = approvalSlots(friday, nfl);
    const rows = emailSendStatus({ now: friday, rows: slots.map((s) => ({ email: s.email, deployed: s.version, slot: s.slot, nextSend: s.nextSend, noticeSentAt: null, held: false, waitingSince: null })) });
    return { rows, gameDayOff, slots };
  };
  for (const nfl of [{ season_type: "post", week: 19 }, { season_type: "off", week: 0 }]) {
    const s = status(nfl);
    const gd = s.rows.find((r) => r.email === "game-day")!;
    check(`${nfl.season_type}: no Game Day alert with no notice (not due)`, !gd.alert && gd.next_send === null && s.gameDayOff, JSON.stringify(gd));
    check(`${nfl.season_type}: the brief's notice is looked for under the offseason version`, s.slots.find((x) => x.email === "weekly-brief")!.version === OFFSEASON_BRIEF_TEMPLATE_VERSION);
  }
  const reg = status({ season_type: "regular", week: 16 });
  check("regular season: a missing Game Day notice still alerts", reg.rows.find((r) => r.email === "game-day")!.alert && !reg.gameDayOff);
  check("regular season: the brief's version is the weekly brief's", reg.slots.find((x) => x.email === "weekly-brief")!.version === WEEKLY_BRIEF_TEMPLATE_VERSION);
  const unread = status(null);
  check("NFL state unreadable: keeps the in-season check (alerts)", unread.rows.find((r) => r.email === "game-day")!.alert && unread.slots.find((x) => x.email === "game-day")!.version === GAME_DAY_TEMPLATE_VERSION);
  const approvals = read("src/app/api/ops/email-approvals/route.ts");
  check("the route builds its slots from approvalSlots and marks the stand-down", /approvalSlots\(now, nfl\)/.test(approvals) && /standing_down: GAME_DAY_OFF_SEASON_NOTE/.test(approvals));
  const watch = read("scripts/ops/incident-watch.mjs");
  check("the incident watch logs a stand-down and opens nothing for it", watch.indexOf("a.standing_down") > -1 && watch.indexOf("a.standing_down") < watch.indexOf("if (!a.alert) continue;"));

  console.log("\n4. Send now");
  const sendNow = read("src/app/api/email/send-now/route.ts");
  check("Send now reads the cron's own note", /result\.note === GAME_DAY_OFF_SEASON_NOTE \? GAME_DAY_OFF_SEASON_LINE/.test(sendNow) && !/not_regular_season/.test(sendNow));
  check("the stand-down line is plain", /off until week 1/.test(season.GAME_DAY_OFF_SEASON_LINE) && !season.GAME_DAY_OFF_SEASON_LINE.includes("\u2014"));

  console.log("\n5. Late season: every preview recipient's leagues are settled");
  const base5 = { sent: 0, failed: 0, eligible: 0, lint_blocked: 0, settledPreview: 1 };
  check("fallback when the only preview recipient had nothing to set", season.noticeNeedsSettledFallback(base5));
  check("no fallback once a real preview went out", !season.noticeNeedsSettledFallback({ ...base5, sent: 1, eligible: 1 }));
  check("no fallback on a failed send (that is an incident, not a stand-down)", !season.noticeNeedsSettledFallback({ ...base5, failed: 1 }));
  check("no fallback on a lint block", !season.noticeNeedsSettledFallback({ ...base5, lint_blocked: 1 }));
  check("no fallback with no settled recipient", !season.noticeNeedsSettledFallback({ ...base5, settledPreview: 0 }));
  const slot = { email: "game-day" as const, version: GAME_DAY_TEMPLATE_VERSION, slot: "2027-01-02" };
  const msg = season.ownerSettledNotice({ slot, when: "Sat Jan 2, 9:00 AM CT", week: 18, holdUrl: "https://www.dynastygeneral.app/api/email/hold?x=1", sendNowUrl: "https://www.dynastygeneral.app/api/email/send-now?x=1", unsubscribeUrl: "https://www.dynastygeneral.app/unsubscribe?x=1", mailingAddress: "123 Main St, Chicago IL" });
  check("the settled notice is a preview with Hold and Send now", msg.subject.startsWith("[Preview] Game Day week 18") && msg.html.includes("api/email/hold?x=1") && msg.html.includes("api/email/send-now?x=1") && msg.text.includes("Hold this send:"));
  check("it says why there is no sample and who gets the send", /all settled this week/.test(msg.text) && /still has a lineup to set in week 18/.test(msg.text) && /If nobody has a lineup to set, nothing sends/.test(msg.text));
  check("it carries the mailing address and the unsubscribe link", msg.html.includes("123 Main St") && msg.text.includes("Unsubscribe from Game Day: https://www.dynastygeneral.app/unsubscribe?x=1"));
  check("no em dash and no exclamation point", !`${msg.subject}${msg.text}`.includes("\u2014") && !`${msg.subject}${msg.text}`.includes("!"));
  const fallback = cron.slice(cron.indexOf("noticeNeedsSettledFallback("));
  check("the cron records the settled notice as this slot's notice, with its reason", cron.includes("if (notice) settledPreview.push(") && /kind: sendKind, status: sendErr \? "failed" : "sent", error_message: sendErr\?\.message \?\? SETTLED_NOTICE_REASON/.test(fallback));
  check("only a notice run, never a dry run, sends it", /if \(notice && !dry && resend && noticeNeedsSettledFallback\(/.test(cron));
  check("it respects the Game Day opt-out", /sendAllowed\(\{ userId: r\.userId, list: "game_day", optedOut \}\)/.test(fallback));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
