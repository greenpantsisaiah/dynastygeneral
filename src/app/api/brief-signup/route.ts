import { z } from "zod";
import { cookies } from "next/headers";
import { after } from "next/server";
import { sendWelcomeBriefIfDue } from "@/lib/email/welcome-send";
import { HOME_PREVIEW_COOKIE, HOME_PREVIEW_TTL_MS, SIGNUP_EMAIL_COOKIE, homePreviewToken, signupEmailToken } from "@/lib/auth/home-preview";
import { sendSignInLink } from "@/lib/auth/signin-link";
import { getAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";
import { getUserByUsername } from "@/lib/sleeper";
import { parseSignupSource } from "@/lib/growth/signup-source";
import {
  buildFunnelRow,
  outcomeForBranch,
  recordFunnelEvent,
  type SignupBranch,
} from "@/lib/growth/funnel";

/**
 * Landing-page signup: email + Sleeper username in one step.
 *
 * Creates the auth account server-side (no password, no confirm click)
 * and writes the verified Sleeper identity onto the profile. The
 * `handle_new_user` trigger (migration 0002) creates the profiles +
 * subscriptions rows, so the weekly brief cron (which reads `profiles`)
 * picks the account up on the next Tuesday with no change to the send.
 * The user gets back in with the sign-in link emailed right after signup
 * (cross-device, see signin-link.ts), Google on the same address, or the
 * "Email me a sign-in link" option on /login.
 *
 * Safety:
 * - Rate limited per IP (shares the waitlist bucket: 3 per minute).
 * - The Sleeper username is verified against the public API before any
 *   write, so a typo never creates a brief that can't render.
 * - An address that already has an account is left untouched (we never
 *   re-point someone's brief at a different Sleeper user from an
 *   unauthenticated form). The response is the same either way, so the
 *   form does not reveal which addresses have accounts.
 * - The response sets a view-only /home preview cookie for the verified
 *   Sleeper username (public Sleeper data only, 24 hours, no session),
 *   identically for new and existing addresses. See home-preview.ts.
 * - Every brief carries a one-click unsubscribe, which covers an address
 *   entered by someone other than its owner.
 */

/** Room for the welcome brief, which runs after the response (next/server `after`). */
export const maxDuration = 120;

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  sleeper_username: z
    .string()
    .trim()
    .transform((s) => s.replace(/^@/, ""))
    .pipe(z.string().min(2).max(60).regex(/^[a-zA-Z0-9_.-]+$/)),
});

export async function POST(req: Request) {
  // Funnel attribution (issue #231). Filled once the body parses; every
  // exit goes through `done`, which logs the outcome without ever
  // blocking or failing the response.
  const funnelMeta: { visitId?: unknown; source?: unknown } = {};
  const done = (branch: SignupBranch, res: Response): Response => {
    const write = () =>
      recordFunnelEvent(
        buildFunnelRow({
          event: "signup_result",
          outcome: outcomeForBranch(branch),
          visitId: funnelMeta.visitId,
          source: funnelMeta.source,
        }),
      );
    try {
      // Runs after the response so a slow insert never delays the signup.
      after(write);
    } catch {
      void write();
    }
    return res;
  };

  const rate = await checkRateLimit("waitlist", clientIpFrom(req));
  if (!rate.allowed) {
    return done("rate_limited", Response.json(
      { ok: false, error: "Too many signups from this connection. Wait a minute and retry." },
      { status: 429, headers: { "retry-after": String(Math.ceil(rate.reset_ms / 1000)) } },
    ));
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return done("unreadable_body", Response.json(
      { ok: false, error: "Signup was unreadable. Refresh and retry." },
      { status: 400 },
    ));
  }
  {
    const b = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
    funnelMeta.visitId = b.visit_id;
    funnelMeta.source = b.source;
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return done(field === "email" ? "invalid_email" : "invalid_username", Response.json(
      {
        ok: false,
        error:
          field === "email"
            ? "Check the email address."
            : "Check the Sleeper username. Letters, numbers, dots, dashes and underscores only.",
      },
      { status: 400 },
    ));
  }
  const { email, sleeper_username } = parsed.data;
  // Channel attribution rides outside the schema and is salvaged per
  // field, so a malformed `source` never fails the signup.
  const signupUtm = parseSignupSource((json as { source?: unknown } | null)?.source);

  let sleeperUser;
  try {
    sleeperUser = await getUserByUsername(sleeper_username);
  } catch (err) {
    console.error("[brief-signup:sleeper]", err instanceof Error ? err.message : err);
    return done("sleeper_down", Response.json(
      { ok: false, error: "Sleeper didn't respond. Retry in a moment." },
      { status: 502 },
    ));
  }
  if (!sleeperUser) {
    return done("username_not_found", Response.json(
      { ok: false, error: `No Sleeper account matches "${sleeper_username}".` },
      { status: 404 },
    ));
  }

  let admin;
  try {
    admin = getAdminClient();
  } catch (err) {
    console.error("[brief-signup:config]", err instanceof Error ? err.message : err);
    return done("offline", Response.json(
      { ok: false, error: "Signups are offline right now. Retry later." },
      { status: 503 },
    ));
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    // No confirm click by design (founder decision: lowest-friction start).
    // Marking the address confirmed lets a later Google
    // sign-in on the same address land on this account instead of
    // forking a second one.
    email_confirm: true,
    user_metadata: signupUtm
      ? { signup_source: "landing_brief", signup_utm: signupUtm }
      : { signup_source: "landing_brief" },
  });

  if (createErr || !created?.user) {
    const msg = createErr?.message ?? "";
    const exists =
      createErr?.code === "email_exists" ||
      createErr?.status === 422 ||
      /already (been )?registered|already exists/i.test(msg);
    if (exists) {
      // Existing account: change nothing, answer the same as a new one
      // (the same view-only preview cookie, so nothing reveals the account).
      await setHomePreview(sleeperUser.username ?? sleeper_username, email);
      return done("existing", Response.json({ ok: true, username: sleeperUser.username ?? sleeper_username }));
    }
    console.error("[brief-signup:create]", createErr?.code, msg);
    return done("create_failed", Response.json(
      { ok: false, error: "Couldn't create the account. Retry in a moment." },
      { status: 500 },
    ));
  }

  const { error: profileErr } = await admin
    .from("profiles")
    .update({
      sleeper_user_id: sleeperUser.user_id,
      sleeper_username: sleeperUser.display_name ?? sleeperUser.username ?? sleeper_username,
    })
    .eq("id", created.user.id);
  if (profileErr) {
    // The account exists but the brief can't find leagues without the
    // Sleeper id. Log loudly; the user can still connect from /connect.
    console.error("[brief-signup:profile]", created.user.id, profileErr.message);
  }

  await setHomePreview(sleeperUser.username ?? sleeper_username, email);

  // The way back: a cross-device sign-in link (generateLink + /auth/confirm,
  // see signin-link.ts). New accounts only, so the form never reveals which
  // addresses exist. Best-effort and after the response; never throws.
  after(async () => {
    const link = await sendSignInLink(email);
    console.info("[brief-signup:signin-link]", created.user.id, link);
  });

  // The welcome brief (teams characterized + the first call) goes out after
  // the response, so the signup never waits on Sleeper. Held until Isaiah
  // approves its template version (welcome-send.ts); never throws.
  const userId = created.user.id;
  after(async () => {
    const outcome = await sendWelcomeBriefIfDue(userId);
    console.info("[brief-signup:welcome]", userId, outcome);
  });
  console.info("[brief-signup:created]", JSON.stringify({ user: created.user.id, utm: signupUtm }));
  return done("created", Response.json({ ok: true, username: sleeperUser.username ?? sleeper_username }));
}

/**
 * View-only /home preview of this Sleeper username's public leagues
 * (`src/lib/auth/home-preview.ts`). Not a session: no account data, no
 * writes. Best-effort; without a signing secret the button still opens
 * /home and asks the visitor to sign in.
 */
async function setHomePreview(username: string, email: string): Promise<void> {
  try {
    const token = homePreviewToken(username, Date.now());
    if (!token) {
      console.error("[brief-signup:preview]", "no signing secret; preview cookie not set");
      return;
    }
    const jar = await cookies();
    const emailToken = signupEmailToken(email, Date.now());
    if (emailToken) {
      // Lets the /home banner mail a fresh sign-in link (signed, HttpOnly).
      jar.set(SIGNUP_EMAIL_COOKIE, emailToken, {
        maxAge: Math.floor(HOME_PREVIEW_TTL_MS / 1000),
        path: "/",
        sameSite: "lax",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
      });
    }
    jar.set(HOME_PREVIEW_COOKIE, token, {
      maxAge: Math.floor(HOME_PREVIEW_TTL_MS / 1000),
      path: "/home",
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    });
  } catch (err) {
    console.error("[brief-signup:preview]", err instanceof Error ? err.message : err);
  }
}
