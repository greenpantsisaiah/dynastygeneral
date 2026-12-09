/**
 * Held recipients in the send ledger (2026-12-07, coordinator via the Game
 * Day thread). On Sat Dec 5 the content check held the game-day email for
 * one manager (Dynasty Equity & Inclusion, a false hold fixed in #443). The
 * cron counted the hold but wrote no `notifications` row, so the ledger had
 * no trace of that person: the next run, the daily stats and the Send now
 * page could all read "done" while someone never got the email.
 *
 * Rule: a person the content check holds gets a `held` row (send-claim.ts
 * recordHeld), and every surface that reports a send reads one helper,
 * `heldWithoutSend`, for "held this week and still not sent". Pure over the
 * rows, so the Send now page, the daily stats and the tests agree.
 */

/** notifications.status for a send the content check held (send-claim.ts recordHeld). */
export const HELD_STATUS = "held";
/** The welcome's closed-row status for a held welcome (welcome-send.ts WELCOME_TERMINAL). */
const WELCOME_HELD_STATUS = "skipped_lint_blocked";

export type LedgerEmail = "weekly_brief" | "game_day" | "welcome";

export interface LedgerRow {
  user_id: string;
  kind: string;
  status: string;
  error_message?: string | null;
}

export interface HeldWithoutSend {
  user_id: string;
  email: LedgerEmail;
  /** "game_day_2026_w14", "weekly_brief_2026_w14", or "welcome". */
  week: string;
  /** The content check's reasons, as recorded on the held row. */
  reasons: string[];
}

/**
 * The email and week a ledger kind belongs to, or null for a preview,
 * notice, hold, opt-out or any other row that is not a broadcast send.
 * "game_day_2026_w14_2026-12-05.gd9" -> { email: "game_day", week: "game_day_2026_w14" }.
 */
export function ledgerWeek(kind: string): { email: LedgerEmail; week: string } | null {
  if (kind === "welcome_brief") return { email: "welcome", week: "welcome" };
  const m = /^(weekly_brief|game_day)_(\d{4})_w(\d+)_(.+)$/.exec(kind);
  if (!m || m[4].startsWith("preview_")) return null;
  return { email: m[1] as LedgerEmail, week: `${m[1]}_${m[2]}_w${m[3]}` };
}

function reasonsOf(msg: string | null | undefined): string[] {
  if (!msg) return [];
  try {
    const v = JSON.parse(msg);
    if (Array.isArray(v)) return v.map(String);
  } catch {
    /* plain text */
  }
  return [msg];
}

/**
 * Everyone held by the content check whose email for that week never went
 * out under any template version. A later "sent" row for the same week
 * clears the hold. Sorted by email, then week.
 */
export function heldWithoutSend(rows: LedgerRow[]): HeldWithoutSend[] {
  const sent = new Set<string>();
  const held = new Map<string, HeldWithoutSend>();
  for (const r of rows) {
    const w = ledgerWeek(r.kind);
    if (!w) continue;
    const key = `${r.user_id}|${w.week}`;
    if (r.status === "sent") sent.add(key);
    else if (r.status === HELD_STATUS || (w.email === "welcome" && r.status === WELCOME_HELD_STATUS)) {
      held.set(key, { user_id: r.user_id, email: w.email, week: w.week, reasons: reasonsOf(r.error_message) });
    }
  }
  return [...held.entries()]
    .filter(([k]) => !sent.has(k))
    .map(([, v]) => v)
    .sort((a, b) => a.email.localeCompare(b.email) || a.week.localeCompare(b.week) || a.user_id.localeCompare(b.user_id));
}

// Minimal structural type of the Supabase admin client calls used here.
type Db = {
  from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/**
 * This week's held-and-not-sent people for one email, with their Sleeper
 * username (the name the owner knows them by). `weekPrefix` is the run's
 * week kind plus "_" ("game_day_2026_w14_"). Throws on a query error.
 */
export async function loadHeldWithoutSend(db: Db, weekPrefix: string): Promise<Array<HeldWithoutSend & { username: string | null }>> {
  const { data, error } = await db
    .from("notifications")
    .select("user_id, kind, status, error_message")
    .like("kind", `${weekPrefix.replace(/_/g, "\\_")}%`)
    .in("status", ["sent", HELD_STATUS]);
  if (error) throw new Error(`held ledger read failed: ${error.message}`);
  const held = heldWithoutSend((data ?? []) as LedgerRow[]);
  if (!held.length) return [];
  const { data: profiles } = await db.from("profiles").select("id, sleeper_username").in("id", held.map((h) => h.user_id));
  const name = new Map(((profiles ?? []) as Array<{ id: string; sleeper_username: string | null }>).map((p) => [p.id, p.sleeper_username]));
  return held.map((h) => ({ ...h, username: name.get(h.user_id) ?? null }));
}
