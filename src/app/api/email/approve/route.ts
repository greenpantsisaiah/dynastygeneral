/**
 * The Approve page behind the button on a preview of an unapproved version
 * (2026-12-22). GET shows what the approval starts and one button; only the
 * POST writes, because mail scanners open links. The link is signed for one
 * recipient, email and version (holds.ts `approveUrl`), and only the version
 * this deploy carries can be approved, so an old preview cannot start it.
 */
import { getAdminClient } from "@/lib/supabase/admin";
import { BRIEF_CRON, nextBriefSend } from "@/lib/email/brief-schedule";
import { EMAIL_LABEL, isGuardedEmail, recordApproval, sendLabel, slotDate, verifyApprove } from "@/lib/email/holds";
import { sealedVersion, shortVersion } from "@/lib/email/sealed-read/seal";
import { btn, p, sendNowPage as page } from "@/lib/email/send-now-result";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function parse(url: URL): { userId: string; version: string } | "invalid" | "stale" {
  const userId = url.searchParams.get("u") ?? "";
  const email = url.searchParams.get("e");
  const version = url.searchParams.get("v") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !isGuardedEmail(email) || !/^[A-Za-z0-9._-]{3,64}$/.test(version)) return "invalid";
  if (!verifyApprove(userId, { email, version }, url.searchParams.get("t") ?? "")) return "invalid";
  return email === "weekly-brief" && version === sealedVersion() ? { userId, version } : "stale";
}

const INVALID = () => page("This link does not work", p("The Approve link is incomplete or was changed. Use the button in the latest preview email."), 400);
const STALE = () => page("A newer version is live", p("This preview is for an older version. Use the button in the newest preview."), 409);
const LABEL = EMAIL_LABEL["weekly-brief"];

export async function GET(request: Request): Promise<Response> {
  const who = parse(new URL(request.url));
  if (who === "invalid") return INVALID();
  if (who === "stale") return STALE();
  // The cron runs hourly to 21:00 UTC on the send day, so a tap that afternoon still sends today.
  const now = new Date();
  const today = now.getUTCDay() === BRIEF_CRON.weekdayUtc && now.getUTCHours() >= BRIEF_CRON.hourUtc && now.getUTCHours() < 21;
  const when = today ? "today" : sendLabel(slotDate(BRIEF_CRON, nextBriefSend(now)), BRIEF_CRON.hourUtc);
  return page(
    `Approve the ${LABEL}?`,
    p(`Every subscriber gets version ${shortVersion(who.version)} each Tuesday, starting ${when}. Only the numbers change from week to week. Any other change is a new version and waits for your approval again.`) +
      p("You still get a preview the day before each send, with a button to stop it.") +
      btn("Approve this version"),
  );
}

export async function POST(request: Request): Promise<Response> {
  const who = parse(new URL(request.url));
  if (who === "invalid") return INVALID();
  if (who === "stale") return STALE();
  if (!(await recordApproval(getAdminClient(), who.userId, { email: "weekly-brief", version: who.version }))) {
    return page("That did not save", p("The database did not answer. Nothing was approved. Try again in a minute."), 503);
  }
  console.info("[email:approved]", "weekly-brief", who.version);
  return page("Approved", p(`Version ${shortVersion(who.version)} goes out every Tuesday. Use the Hold button in any preview to stop that week's send.`));
}
