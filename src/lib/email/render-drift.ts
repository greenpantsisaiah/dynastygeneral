/**
 * Render drift between a preview notice and its broadcast (#696).
 *
 * Gate 15 keys on the template version, which is set by hand: a PR that
 * changes what an email renders without bumping the version passes by
 * construction, and the preview Isaiah approved is not what customers get.
 * The build stamps a render fingerprint per guarded email (a hash of every
 * source file its cron imports, scripts/lib/render-fingerprint.cjs, set in
 * next.config.ts). The notice run stores it with the notice; the broadcast
 * compares. A different fingerprint logs `[email:render-drift]` (opens an
 * incident) and the send report names it. It still sends: auto-send unless
 * Isaiah holds is the rule (product lead, 2026-12-15).
 *
 * `notifications` has no payload column, so the render row keeps the
 * fingerprint and the build's commit in `error_message` on its own kind.
 */
import type { SendSlot } from "@/lib/email/holds";
import { OPT_OUT } from "@/lib/email/unsubscribe";

export type GuardedEmail = "weekly-brief" | "game-day";

export interface RenderStamp {
  fingerprint: string;
  /** The deployment's commit, when the build knew it. */
  sha: string | null;
}

/** This deployment's stamp, inlined at build by next.config.ts; null when the build did not set it (tests, dev). */
export function currentRenderStamp(email: GuardedEmail): RenderStamp | null {
  const fingerprint = email === "weekly-brief" ? process.env.EMAIL_RENDER_FP_WEEKLY_BRIEF : process.env.EMAIL_RENDER_FP_GAME_DAY;
  if (!fingerprint) return null;
  return { fingerprint, sha: process.env.EMAIL_RENDER_SHA || null };
}

export const renderKind = (s: SendSlot) => `email_render:${s.email}:${s.version}:${s.slot}`;

/** The row the notice run writes beside each admin's notice. */
export function renderRow(userId: string, s: SendSlot, stamp: RenderStamp) {
  return { user_id: userId, league_id: OPT_OUT.league_id, kind: renderKind(s), status: "sent", error_message: JSON.stringify(stamp), sent_at: new Date().toISOString() };
}

export function parseRenderStamp(raw: string | null | undefined): RenderStamp | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<RenderStamp>;
    return typeof v.fingerprint === "string" && v.fingerprint ? { fingerprint: v.fingerprint, sha: typeof v.sha === "string" ? v.sha : null } : null;
  } catch {
    return null;
  }
}

export type RenderDrift =
  | { status: "same"; fingerprint: string }
  | { status: "drift"; notice: RenderStamp; current: RenderStamp; compare: string | null }
  | { status: "unknown"; reason: string };

const REPO = "https://github.com/greenpantsisaiah/dynastygeneral";

/**
 * Pure: the notice stamps (one per admin who got the preview) against this
 * build's. Drift when any notice was rendered by different code. `compare`
 * is the GitHub page listing every commit (and PR) merged in between.
 */
export function judgeRenderDrift(notices: RenderStamp[], current: RenderStamp | null): RenderDrift {
  if (!current) return { status: "unknown", reason: "this build has no render fingerprint" };
  if (notices.length === 0) return { status: "unknown", reason: "no render stamp stored with the notice" };
  const other = notices.find((n) => n.fingerprint !== current.fingerprint);
  if (!other) return { status: "same", fingerprint: current.fingerprint };
  return { status: "drift", notice: other, current, compare: other.sha && current.sha && other.sha !== current.sha ? `${REPO}/compare/${other.sha}...${current.sha}` : null };
}

type Db = {
  from: (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/**
 * The broadcast's check: reads the notice stamps, judges, and logs. Drift
 * is an incident (`[email:render-drift]`); a missing stamp in production is
 * one too (`[email:render-stamp]`), so a broken build stamp cannot hide the
 * class. Never throws and never blocks the send.
 */
export async function checkRenderDrift(db: Db, email: GuardedEmail, s: SendSlot): Promise<RenderDrift> {
  let stamps: RenderStamp[] = [];
  try {
    const { data, error } = await db.from("notifications").select("error_message").eq("league_id", OPT_OUT.league_id).eq("kind", renderKind(s));
    if (error) throw new Error(error.message);
    stamps = ((data ?? []) as Array<{ error_message: string | null }>).map((r) => parseRenderStamp(r.error_message)).filter((x): x is RenderStamp => !!x);
  } catch (err) {
    console.error("[email:render-stamp]", email, s.version, s.slot, `read failed: ${err instanceof Error ? err.message : err}`);
    return { status: "unknown", reason: "render stamp read failed" };
  }
  const verdict = judgeRenderDrift(stamps, currentRenderStamp(email));
  if (verdict.status === "drift") {
    console.error(
      "[email:render-drift]",
      JSON.stringify({ email, version: s.version, slot: s.slot, notice: verdict.notice, current: verdict.current, compare: verdict.compare, note: "the broadcast renders with code merged after the preview notice; it still sends" }),
    );
  } else if (verdict.status === "unknown" && process.env.VERCEL_ENV === "production") {
    console.error("[email:render-stamp]", email, s.version, s.slot, verdict.reason);
  }
  return verdict;
}


/** The notice run, after each admin's preview went out: store what rendered it. Best-effort. */
export async function recordRenderStamp(db: Db, userId: string, email: GuardedEmail, s: SendSlot): Promise<void> {
  const stamp = currentRenderStamp(email);
  if (!stamp) {
    if (process.env.VERCEL_ENV === "production") console.error("[email:render-stamp]", email, s.version, s.slot, "this build has no render fingerprint");
    return;
  }
  const { error } = await db.from("notifications").upsert(renderRow(userId, s, stamp), { onConflict: "user_id,league_id,kind" });
  if (error) console.error("[email:render-stamp]", email, s.version, s.slot, `write failed: ${error.message}`);
}
