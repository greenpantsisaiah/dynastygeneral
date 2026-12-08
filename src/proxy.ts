import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { HOME_PREVIEW_COOKIE, readHomePreview } from "@/lib/auth/home-preview";
import { hasSupabaseAuthCookie, landingRedirect } from "@/lib/auth/landing-route";

/**
 * Homepage routing: a signed-in visitor to "/" goes to their own /home, not
 * the signed-out marketing page (rules in src/lib/auth/landing-route.ts).
 *
 * Runs on "/" only. A visitor with no auth cookie (every first-time and ad
 * visitor) skips the session check entirely. Any auth error or a slow auth
 * server falls through to the homepage, so the front door never breaks.
 */
const AUTH_TIMEOUT_MS = 1500;

type CookieWrite = { name: string; value: string; options?: Record<string, unknown> };

async function hasSession(request: NextRequest, writes: CookieWrite[]): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  if (!hasSupabaseAuthCookie(request.cookies.getAll().map((c) => c.name))) return false;
  try {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        // A refreshed session rides out on the response, so the rotated
        // refresh token is never lost between here and /home.
        setAll(cookies) {
          writes.push(...cookies);
        },
      },
    });
    const check = supabase.auth.getUser().then(({ data, error }) => !error && !!data.user);
    const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), AUTH_TIMEOUT_MS));
    return await Promise.race([check, timeout]);
  } catch (err) {
    const e = err as Error;
    console.warn("[landing:session-check]", e?.message, e?.stack);
    return false;
  }
}

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname !== "/") return NextResponse.next();
  const hasPreview = readHomePreview(request.cookies.get(HOME_PREVIEW_COOKIE)?.value, Date.now()) !== null;
  const writes: CookieWrite[] = [];
  const signedIn = hasPreview ? false : await hasSession(request, writes);
  const target = landingRedirect({ signedIn, hasPreview }, request.nextUrl.search);
  const res = target ? NextResponse.redirect(new URL(target, request.url), 307) : NextResponse.next();
  for (const c of writes) res.cookies.set(c.name, c.value, c.options);
  return res;
}

export const config = {
  matcher: "/",
};
