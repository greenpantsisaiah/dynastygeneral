/**
 * The freeze (2026-12-22): a guarded email on the approval list never sends
 * on its own. Silence is a no; only a fresh Send now tap sends.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyApproval, GUARDED_EMAILS, readSendGate, sendNowKind, noticeKind, type GuardedEmail, type SendSlot } from "../src/lib/email/holds";
import { resolveSendMode, SEND_NOW_WINDOW_HOURS } from "../src/lib/email/send-guard";

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}`);
  if (!ok) failed++;
};

const now = new Date("2026-12-26T16:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const slotFor = (email: GuardedEmail): SendSlot => ({ email, version: "v1", slot: email === "welcome" ? "live" : "2026-12-26" });
type Row = { kind: string; status: string; sent_at: string };
const db = (rows: Row[]) => ({ from: () => ({ select: () => ({ eq: () => ({ in: async () => ({ data: rows, error: null }) }) }) }) });
const mode = async (s: SendSlot, rows: Row[]) => {
  const gate = await readSendGate(db(rows), s, now);
  return resolveSendMode({ templateVersion: s.version, previewTo: undefined, replyTo: "owner@example.com", requestedMode: null, ...gate, now }).mode;
};

async function main() {
  for (const email of GUARDED_EMAILS) {
    const s = slotFor(email);
    const notice = { kind: noticeKind(s), status: "sent", sent_at: ago(24) };
    const tap = (h: number) => ({ kind: sendNowKind(s), status: "sent", sent_at: ago(h) });
    check(`${email}: previewed a day ago and nobody answered: held`, (await mode(s, [notice])) === "held");
    check(`${email}: no preview at all: held`, (await mode(s, [])) === "held");
    check(`${email}: Send now an hour ago: sends`, (await mode(s, [notice, tap(1)])) === "broadcast");
    check(`${email}: an old Send now does not count`, (await mode(s, [notice, tap(SEND_NOW_WINDOW_HOURS + 1)])) === "held");
    check(`${email}: off the list, the old rule applies`, !applyApproval(s, { noticeSentAt: new Date(ago(24)), held: false, sendNowAt: null }, now, []).held);
  }
  const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  for (const f of ["src/app/api/cron/weekly-brief/route.ts", "src/app/api/cron/game-day/route.ts", "src/lib/email/welcome-send.ts", "src/lib/email/welcome-resend.ts"]) {
    check(`${f} reads the gate and never builds its own`, src(f).includes("readSendGate(") && !src(f).includes("gateFromRows("));
  }
  if (failed) process.exit(1);
}
void main();
