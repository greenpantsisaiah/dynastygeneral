/**
 * Weekly growth funnel, read-only, counts only (docs/team/FUNNEL.md).
 *
 * Requires `Authorization: Bearer <HEALTH_TOKEN>` (the same token the
 * incident watch uses), so agents never hold a database key: the weekly
 * GitHub workflow calls this and posts the result to the `funnel` issue.
 *
 *   GET /api/ops/funnel?weeks=6            -> JSON
 *   GET /api/ops/funnel?weeks=6&format=md  -> the weekly report (markdown)
 *
 * Returns no email, id, username or league: only per-week counts.
 */
import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { isBetaOpenMode } from "@/lib/billing/beta-mode";
import { isMissingTableError } from "@/lib/growth/funnel";
import { readActiveDays } from "@/lib/growth/activity";
import {
  buildWeeklyFunnel,
  centralDay,
  excludedEmailsFromEnv,
  renderFunnelMarkdown,
  weekWindows,
  type CoachMessage,
  type EmailSendRow,
  type FunnelEventRow,
  type FunnelUser,
  type ResendEmailRow,
  type SubscriptionRow,
} from "@/lib/growth/weekly-funnel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PAGE = 1000;
const MAX_ROWS = 100_000;
const DAY_MS = 86_400_000;

function logErr(tag: string, err: unknown): void {
  console.error(tag, err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
}

type Admin = ReturnType<typeof getAdminClient>;

/** Page through a select until it runs dry. Returns null on a missing table. */
async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[] | null> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) {
      if (isMissingTableError(error)) return null;
      throw error instanceof Error ? error : new Error((error as { message?: string }).message ?? "query failed");
    }
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

async function loadUsers(admin: Admin): Promise<FunnelUser[]> {
  const users: FunnelUser[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(error.message);
    for (const u of data.users) {
      const meta = (u.user_metadata ?? {}) as { signup_source?: string };
      users.push({ id: u.id, email: u.email ?? null, created_at: u.created_at, signup_source: meta.signup_source ?? null });
    }
    if (data.users.length < PAGE) break;
  }
  const profiles =
    (await fetchAll<{ id: string; sleeper_username: string | null }>((a, b) =>
      admin.from("profiles").select("id, sleeper_username").range(a, b),
    )) ?? [];
  const withSleeper = new Set(profiles.filter((p) => p.sleeper_username).map((p) => p.id));
  for (const u of users) u.has_sleeper = withSleeper.has(u.id);
  return users;
}

/**
 * Resend's email list (last_event = delivered / opened / clicked / bounced).
 * Opens and clicks only exist when tracking is on for the sending domain.
 */
async function loadResend(sinceMs: number): Promise<ResendEmailRow[] | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  const out: ResendEmailRow[] = [];
  let after: string | null = null;
  try {
    for (let i = 0; i < 30; i++) {
      const url = new URL("https://api.resend.com/emails");
      url.searchParams.set("limit", "100");
      if (after) url.searchParams.set("after", after);
      const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
      if (!res.ok) {
        console.warn("[ops:funnel:resend]", res.status);
        return null;
      }
      const body = (await res.json()) as {
        data?: Array<{ id: string; to?: string[] | string; created_at: string; last_event?: string | null }>;
        has_more?: boolean;
      };
      const data = body.data ?? [];
      let older = false;
      for (const e of data) {
        if (Date.parse(e.created_at) < sinceMs) {
          older = true;
          continue;
        }
        out.push({ created_at: e.created_at, to: Array.isArray(e.to) ? e.to : e.to ? [e.to] : [], last_event: e.last_event ?? null });
      }
      if (!body.has_more || older || data.length === 0) break;
      after = data[data.length - 1].id;
    }
  } catch (err) {
    logErr("[ops:funnel:resend]", err);
    return null;
  }
  // No row ever opened while emails went out = tracking is off, not 0% opens.
  if (out.length > 0 && !out.some((r) => r.last_event === "opened" || r.last_event === "clicked")) return null;
  return out;
}

export async function GET(req: Request) {
  const token = process.env.HEALTH_TOKEN?.trim();
  const auth = req.headers.get("authorization")?.trim();
  if (!token || auth !== `Bearer ${token}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const raw = Number.parseInt(url.searchParams.get("weeks") ?? "6", 10);
  const weeks = Number.isFinite(raw) ? Math.min(16, Math.max(1, raw)) : 6;
  const nowMs = Date.now();
  const windows = weekWindows(nowMs, weeks);
  const sinceMs = windows[0].start;
  const since = new Date(sinceMs).toISOString();
  const days: string[] = [];
  for (let t = sinceMs + 6 * 3_600_000; t < nowMs + DAY_MS; t += DAY_MS) days.push(centralDay(t));

  try {
    const admin = getAdminClient();
    const [users, events, coach, sends, subscriptions, activeU, activeP, resend] = await Promise.all([
      loadUsers(admin),
      fetchAll<FunnelEventRow>((a, b) =>
        admin.from("funnel_events").select("created_at, event, outcome, visit_id").gte("created_at", since).order("created_at").range(a, b),
      ),
      fetchAll<CoachMessage>((a, b) =>
        admin.from("chat_history").select("user_id, created_at").eq("role", "user").gte("created_at", since).order("created_at").range(a, b),
      ),
      fetchAll<EmailSendRow>((a, b) =>
        admin.from("notifications").select("user_id, kind, status, sent_at").gte("sent_at", since).order("sent_at").range(a, b),
      ),
      fetchAll<SubscriptionRow>((a, b) => admin.from("subscriptions").select("user_id, tier, status, created_at").range(a, b)),
      readActiveDays("u", [...new Set(days)]).catch((err) => (logErr("[ops:funnel:activity]", err), null)),
      readActiveDays("p", [...new Set(days)]).catch((err) => (logErr("[ops:funnel:activity]", err), null)),
      loadResend(sinceMs),
    ]);
    const funnel = buildWeeklyFunnel({
      nowMs,
      weeks,
      excluded: excludedEmailsFromEnv(process.env),
      users,
      events,
      coach: coach ?? [],
      sends: sends ?? [],
      subscriptions: subscriptions ?? [],
      activeUsersByDay: activeU ?? new Map(),
      previewByDay: activeP ?? new Map(),
      resend,
      billingLive: !isBetaOpenMode(),
    });
    if (url.searchParams.get("format") === "md") {
      return new Response(renderFunnelMarkdown(funnel), {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return NextResponse.json({ ok: true, ...funnel }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logErr("[ops:funnel]", err);
    return NextResponse.json({ ok: false, error: "funnel read failed" }, { status: 500 });
  }
}
