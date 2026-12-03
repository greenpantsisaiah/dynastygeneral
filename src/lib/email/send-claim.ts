/**
 * Per-recipient send claim (2026-12-02, PR #335 review). A broadcast run
 * reads "already sent this week" once, at the start, and writes each
 * recipient's row only after Resend answers. Two overlapping runs (a double
 * tap on Send now, "Send to the rest" while the first run is still going,
 * or Send now overlapping the scheduled cron) would both email the same
 * people. So each run claims a recipient before sending: it inserts the
 * send row as "sending" (do nothing on conflict) and sends only if it won
 * the insert. A row left "failed", or stuck "sending" past
 * STALE_CLAIM_MINUTES (the run died mid-send), can be claimed again by a
 * conditional update, which Postgres applies to the row once.
 */

import { OPT_OUT } from "@/lib/email/unsubscribe";

export const STALE_CLAIM_MINUTES = 15;

// Minimal structural type of the Supabase admin client calls used here.
type Db = {
  from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** True when this run may send `kind` to `userId`. Throws on a database error (the caller counts it failed). */
export async function claimSend(db: Db, userId: string, kind: string, now: Date = new Date()): Promise<boolean> {
  const at = now.toISOString();
  const ins = await db
    .from("notifications")
    .upsert(
      { user_id: userId, league_id: OPT_OUT.league_id, kind, status: "sending", error_message: null, sent_at: at },
      { onConflict: "user_id,league_id,kind", ignoreDuplicates: true },
    )
    .select("user_id");
  if (ins.error) throw new Error(`send claim insert failed: ${ins.error.message}`);
  if ((ins.data ?? []).length > 0) return true;
  const stale = new Date(now.getTime() - STALE_CLAIM_MINUTES * 60_000).toISOString();
  const re = await db
    .from("notifications")
    .update({ status: "sending", error_message: null, sent_at: at })
    .eq("user_id", userId)
    .eq("league_id", OPT_OUT.league_id)
    .eq("kind", kind)
    .or(`status.eq.failed,and(status.eq.sending,sent_at.lt."${stale}")`)
    .select("user_id");
  if (re.error) throw new Error(`send claim retry failed: ${re.error.message}`);
  return (re.data ?? []).length > 0;
}
